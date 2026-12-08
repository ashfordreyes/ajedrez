// Serverless matchmaking pool.
//
// Everyone who pressed "Play" sits in a shared lobby room and announces { since } (their queue-join time).
// Pairing rule, which needs no central coordinator and cannot deadlock:
//   - A seeker only ever proposes to a seeker that is OLDER than itself (ordered by [since, id]).
//   - It proposes to the oldest one that isn't known to be busy.
//   - A seeker accepts a proposal only if it is idle (still seeking, no proposal of its own in flight);
//     otherwise it rejects and the proposer tries the next-oldest.
// Since proposals only go "up" the age order, two peers never propose to each other, and the oldest
// waiting player is always matched first (FIFO).

const HEARTBEAT_MS = 3000;
const STALE_MS = 10000;
const PROPOSE_TIMEOUT_MS = 4000;
const BUSY_MS = 3000;

const older = (a, b) => (a.since - b.since) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function createMatchmaker(room, { onMatch, onChange, now = Date.now, rand = Math.random } = {}) {
  const me = { id: room.selfId, since: now() };
  const seekers = new Map(); // id -> { id, since, seen }
  const busyUntil = new Map(); // id -> timestamp
  let phase = 'seeking'; // seeking | proposing | matched | stopped
  let pending = null; // { id, gid, color, timer }
  const timers = new Set();

  const emit = () => onChange && onChange({ phase, waiting: seekers.size + 1 });
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  const hello = (to) => room.send({ k: 'seek', since: me.since }, to);

  function finish(opponent, gid, color) {
    phase = 'matched';
    clearTimeout(pending && pending.timer);
    pending = null;
    emit();
    onMatch({ gid, opponent, color });
  }

  function tryPropose() {
    if (phase !== 'seeking') return;
    const t = now();
    const target = [...seekers.values()]
      .filter((s) => older(s, me) < 0 && (busyUntil.get(s.id) || 0) <= t)
      .sort(older)[0];
    if (!target) return;
    const gid = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
    const color = rand() < 0.5 ? 'w' : 'b'; // proposer's colour
    phase = 'proposing';
    pending = { id: target.id, gid, color, timer: later(() => giveUp(target.id), PROPOSE_TIMEOUT_MS) };
    room.send({ k: 'propose', gid, color }, target.id);
    emit();
  }

  function giveUp(id) {
    if (phase !== 'proposing' || !pending || pending.id !== id) return;
    busyUntil.set(id, now() + BUSY_MS);
    pending = null;
    phase = 'seeking';
    emit();
    tryPropose();
  }

  room.onJoin((id) => { if (phase !== 'stopped') hello(id); });
  room.onLeave((id) => {
    seekers.delete(id);
    if (phase === 'proposing' && pending && pending.id === id) { clearTimeout(pending.timer); giveUp(id); }
    emit();
  });
  room.onMessage((m, from) => {
    if (phase === 'stopped' || !m) return;
    if (m.k === 'seek') {
      seekers.set(from, { id: from, since: m.since, seen: now() });
      emit();
      tryPropose();
    } else if (m.k === 'cancel') {
      seekers.delete(from);
      emit();
    } else if (m.k === 'propose') {
      if (phase === 'seeking') {
        room.send({ k: 'accept', gid: m.gid }, from);
        finish(from, m.gid, m.color === 'w' ? 'b' : 'w');
      } else room.send({ k: 'reject', gid: m.gid }, from);
    } else if (m.k === 'accept') {
      if (phase === 'proposing' && pending && pending.gid === m.gid && pending.id === from) finish(from, m.gid, pending.color);
    } else if (m.k === 'reject') {
      if (phase === 'proposing' && pending && pending.gid === m.gid) { clearTimeout(pending.timer); giveUp(from); }
    }
  });

  // Heartbeat: re-announce, and drop seekers we haven't heard from (crashed tabs).
  const hb = setInterval(() => {
    if (phase === 'stopped' || phase === 'matched') return;
    hello();
    const t = now();
    for (const [id, s] of seekers) if (t - s.seen > STALE_MS) seekers.delete(id);
    emit();
    tryPropose();
  }, HEARTBEAT_MS);

  hello();
  emit();

  return {
    me,
    stop() {
      if (phase !== 'matched') room.send({ k: 'cancel' });
      phase = 'stopped';
      clearInterval(hb);
      timers.forEach(clearTimeout);
      timers.clear();
    },
  };
}
