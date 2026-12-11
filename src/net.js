// Network layer. Everything else in the app talks to a small "room" interface:
//
//   room.selfId                     this tab's id in the room
//   room.onPeerJoin(cb(peerId))
//   room.onPeerLeave(cb(peerId))
//   room.action(name) -> { send(data, toPeerId?), onMessage(cb(data, fromPeerId)) }
//   room.leave()
//
// Two implementations:
//   - trystero: real peer-to-peer over WebRTC, using public Nostr relays only to
//     introduce peers to each other. This is what the live site uses.
//   - local: BroadcastChannel between tabs of the same browser. No network at
//     all; used for development and automated tests (?transport=local).

import { joinRoom as trysteroJoinRoom } from 'trystero'

const APP_ID = 'ajedrez.p2p-chess.v1'

export async function joinTrysteroRoom(roomId) {
  // identity: 'none' gives every tab a throwaway id, so two tabs in one
  // browser count as two players (handy for trying it out alone).
  const room = trysteroJoinRoom({ appId: APP_ID, identity: 'none' }, roomId)
  const self = await room.getSelf()
  return {
    selfId: self.peerId,
    onPeerJoin: cb => room.onPeerJoin(({ peerId }) => cb(peerId), { replay: true }),
    onPeerLeave: cb => room.onPeerLeave(({ peerId }) => cb(peerId)),
    action(name) {
      const a = room.makeAction(name)
      return {
        send: (data, to) => a.send(data, to ? { target: to } : undefined),
        onMessage: cb => a.onMessage((data, { peerId }) => cb(data, peerId)),
      }
    },
    leave: () => room.leave(),
  }
}

export async function joinLocalRoom(roomId) {
  const selfId = 'local-' + crypto.randomUUID()
  const channel = new BroadcastChannel('ajedrez:' + roomId)
  const peers = new Set()
  const joinCbs = []
  const leaveCbs = []
  const actionCbs = new Map()
  let open = true

  const post = msg => open && channel.postMessage({ ...msg, from: selfId })
  const addPeer = id => {
    if (peers.has(id)) return
    peers.add(id)
    joinCbs.forEach(cb => cb(id))
  }

  channel.onmessage = ({ data: m }) => {
    if (!open || m.from === selfId) return
    if (m.to && m.to !== selfId) return
    if (m.type === 'hello') {
      post({ type: 'hello-back', to: m.from })
      addPeer(m.from)
    } else if (m.type === 'hello-back') {
      addPeer(m.from)
    } else if (m.type === 'bye') {
      if (peers.delete(m.from)) leaveCbs.forEach(cb => cb(m.from))
    } else if (m.type === 'msg' && peers.has(m.from)) {
      ;(actionCbs.get(m.action) || []).forEach(cb => cb(m.data, m.from))
    }
  }
  const onUnload = () => post({ type: 'bye' })
  addEventListener('pagehide', onUnload)
  post({ type: 'hello' })

  return {
    selfId,
    onPeerJoin: cb => {
      joinCbs.push(cb)
      peers.forEach(id => cb(id))
    },
    onPeerLeave: cb => leaveCbs.push(cb),
    action(name) {
      if (!actionCbs.has(name)) actionCbs.set(name, [])
      return {
        send: async (data, to) => post({ type: 'msg', action: name, data, to }),
        onMessage: cb => actionCbs.get(name).push(cb),
      }
    },
    async leave() {
      post({ type: 'bye' })
      open = false
      removeEventListener('pagehide', onUnload)
      channel.close()
    },
  }
}

export function pickTransport() {
  const t = new URLSearchParams(location.search).get('transport')
  return t === 'local' ? joinLocalRoom : joinTrysteroRoom
}
