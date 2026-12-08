import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatchmaker } from '../js/matchmaker.js';

// In-memory transport with the same interface as js/transport.js. Delivery is async (like a network).
function makeHub() {
  const rooms = new Map();
  return (roomId, id) => {
    if (!rooms.has(roomId)) rooms.set(roomId, new Map());
    const room = rooms.get(roomId);
    const cbs = { join: [], leave: [], msg: [] };
    const peer = { id, cbs };
    const tick = (fn) => setTimeout(fn, Math.random() * 5);
    for (const other of room.values()) {
      tick(() => other.cbs.join.forEach((f) => f(id)));
      tick(() => cbs.join.forEach((f) => f(other.id)));
    }
    room.set(id, peer);
    return {
      selfId: id,
      onJoin: (cb) => cbs.join.push(cb),
      onLeave: (cb) => cbs.leave.push(cb),
      onMessage: (cb) => cbs.msg.push(cb),
      send: (data, to) => {
        for (const o of room.values()) if (o.id !== id && (!to || o.id === to)) tick(() => o.cbs.msg.forEach((f) => f(data, id)));
      },
      leave: () => { room.delete(id); for (const o of room.values()) tick(() => o.cbs.leave.forEach((f) => f(id))); },
    };
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(n, stagger) {
  const join = makeHub();
  const matches = new Map();
  const mms = [];
  for (let i = 0; i < n; i++) {
    const id = 'p' + i;
    mms.push(createMatchmaker(join('lobby', id), { onMatch: (m) => matches.set(id, m) }));
    if (stagger) await sleep(stagger);
  }
  const deadline = Date.now() + 8000;
  while (matches.size < n - (n % 2) && Date.now() < deadline) await sleep(20);
  mms.forEach((m) => m.stop());
  return matches;
}

function assertValidPairing(matches, n) {
  assert.equal(matches.size, n - (n % 2), 'all but at most one player are matched');
  for (const [id, m] of matches) {
    const other = matches.get(m.opponent);
    assert.ok(other, `${id}'s opponent ${m.opponent} was matched too`);
    assert.equal(other.opponent, id, 'pairing is symmetric');
    assert.equal(other.gid, m.gid, 'both share a game id');
    assert.notEqual(other.color, m.color, 'opposite colours');
  }
}

test('two players get matched', async () => assertValidPairing(await run(2, 10), 2));
test('simultaneous join of 10 players pairs everyone exactly once', async () => assertValidPairing(await run(10, 0), 10));
test('staggered join of 7 players leaves exactly one waiting', async () => assertValidPairing(await run(7, 30), 7));
test('a lone player stays in the pool', async () => {
  const join = makeHub();
  let matched = false;
  const m = createMatchmaker(join('lobby', 'solo'), { onMatch: () => { matched = true; } });
  await sleep(300);
  m.stop();
  assert.equal(matched, false);
});
