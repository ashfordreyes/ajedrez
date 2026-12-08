// Transport adapters. Both expose the same tiny room interface:
//   { selfId, onJoin(cb), onLeave(cb), onMessage(cb(msg, fromId)), send(msg, toId?), leave() }
//
// "p2p"   : Trystero (WebRTC, signaling via public Nostr relays). Works across the internet, no server of ours.
// "local" : BroadcastChannel. Works between tabs of one browser; handy for development and tests (?local).

const APP_ID = 'ajedrez-p2p-experiment';

export async function joinRoom(roomId, mode) {
  return mode === 'local' ? joinLocal(roomId) : joinTrystero(roomId);
}

async function joinTrystero(roomId) {
  const { joinRoom: tJoin, selfId } = await import('../vendor/trystero.js');
  const room = tJoin({ appId: APP_ID }, roomId);
  const [sendRaw, getRaw] = room.makeAction('m');
  return {
    selfId,
    onJoin: (cb) => room.onPeerJoin(cb),
    onLeave: (cb) => room.onPeerLeave(cb),
    onMessage: (cb) => getRaw((data, peerId) => cb(data, peerId)),
    send: (msg, to) => sendRaw(msg, to),
    leave: () => room.leave(),
  };
}

const LOCAL_ID = Math.random().toString(36).slice(2, 10); // stable per page, like Trystero's selfId

function joinLocal(roomId) {
  const selfId = LOCAL_ID;
  const ch = new BroadcastChannel('ajedrez:' + roomId);
  const peers = new Set();
  const cbs = { join: [], leave: [], msg: [] };
  const addPeer = (id) => { if (!peers.has(id)) { peers.add(id); cbs.join.forEach((f) => f(id)); } };
  ch.onmessage = ({ data: d }) => {
    if (d.from === selfId || (d.to && d.to !== selfId)) return;
    if (d.t === 'hello') { addPeer(d.from); ch.postMessage({ t: 'hi', from: selfId, to: d.from }); }
    else if (d.t === 'hi') addPeer(d.from);
    else if (d.t === 'bye') { if (peers.delete(d.from)) cbs.leave.forEach((f) => f(d.from)); }
    else if (d.t === 'm') cbs.msg.forEach((f) => f(d.data, d.from));
  };
  const bye = () => ch.postMessage({ t: 'bye', from: selfId });
  addEventListener('pagehide', bye);
  ch.postMessage({ t: 'hello', from: selfId });
  return {
    selfId,
    onJoin: (cb) => cbs.join.push(cb),
    onLeave: (cb) => cbs.leave.push(cb),
    onMessage: (cb) => cbs.msg.push(cb),
    send: (data, to) => ch.postMessage({ t: 'm', from: selfId, to, data }),
    leave: () => { bye(); removeEventListener('pagehide', bye); ch.close(); },
  };
}
