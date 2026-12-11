// Matchmaking queue with no server.
//
// Everyone who clicks "Play" joins one shared lobby room and tells the others
// "I'm waiting". Pairing is a two-step handshake so that a player is never put
// into two games at once:
//
//   1. To avoid two players inviting each other at the same moment, only the
//      player with the *smaller* id sends the invite in any pair.
//   2. The invited player accepts only if it is still free (not already
//      matched and not waiting on an answer to its own invite). Otherwise it
//      declines and the inviter tries someone else.
//
// The inviter picks a random game id and colours. Once both sides agree they
// leave the lobby and meet in a private room named after the game id.

const LOBBY_ROOM = 'lobby'
const INVITE_TIMEOUT_MS = 6000 // give up on an unanswered invite
const DECLINE_COOLDOWN_MS = 3000 // don't re-invite someone who just said no
const TICK_MS = 1000 // re-check who we could invite
const REANNOUNCE_MS = 5000 // repeat "I'm waiting" in case a message was lost
const LEAVE_DELAY_MS = 1500 // let the final message get out before leaving

export function findMatch(join, { onStatus = () => {} } = {}) {
  let cancel = () => {}

  const promise = new Promise((resolve, reject) => {
    let room = null
    let matched = false
    let cancelled = false
    let pending = null // our outstanding invite: { peerId, gameId, color, timer }
    const waiting = new Set() // peers that told us they are waiting
    const cooldown = new Map() // peerId -> time we may invite them again
    const timers = []

    const cleanup = () => {
      timers.forEach(clearInterval)
      if (pending) clearTimeout(pending.timer)
    }

    cancel = async () => {
      if (matched || cancelled) return
      cancelled = true
      cleanup()
      if (room) await room.leave()
      reject(new Error('cancelled'))
    }

    ;(async () => {
      onStatus('Connecting to the lobby…')
      room = await join(LOBBY_ROOM)
      if (cancelled) return room.leave()

      const status = room.action('status')
      const invite = room.action('invite')
      const answer = room.action('answer')

      const updateStatus = () => {
        if (matched || cancelled) return
        const n = waiting.size
        onStatus(
          n === 0
            ? 'In the queue. Waiting for another player…'
            : `In the queue. ${n} other player${n === 1 ? '' : 's'} waiting, pairing…`
        )
      }

      const finish = async (gameId, color, opponentId) => {
        matched = true
        cleanup()
        onStatus('Opponent found! Starting game…')
        // Tell everyone else we are no longer available.
        status.send({ waiting: false }).catch(() => {})
        setTimeout(() => room.leave(), LEAVE_DELAY_MS)
        resolve({ gameId, color, opponentId })
      }

      const tryInvite = () => {
        if (matched || cancelled || pending) return
        const now = Date.now()
        const candidates = [...waiting]
          .filter(id => room.selfId < id && (cooldown.get(id) || 0) <= now)
          .sort()
        const peerId = candidates[0]
        if (!peerId) return
        const gameId = crypto.randomUUID()
        const color = Math.random() < 0.5 ? 'w' : 'b' // inviter's colour
        pending = {
          peerId,
          gameId,
          color,
          timer: setTimeout(() => {
            if (pending?.gameId !== gameId) return
            cooldown.set(peerId, Date.now() + DECLINE_COOLDOWN_MS)
            pending = null
            tryInvite()
          }, INVITE_TIMEOUT_MS),
        }
        invite.send({ gameId, inviterColor: color }, peerId).catch(() => {})
      }

      room.onPeerJoin(peerId => {
        if (!matched) status.send({ waiting: true }, peerId).catch(() => {})
      })

      room.onPeerLeave(peerId => {
        waiting.delete(peerId)
        if (pending?.peerId === peerId) {
          clearTimeout(pending.timer)
          pending = null
        }
        updateStatus()
        tryInvite()
      })

      status.onMessage((data, peerId) => {
        if (data?.waiting) waiting.add(peerId)
        else waiting.delete(peerId)
        updateStatus()
        tryInvite()
      })

      invite.onMessage((data, peerId) => {
        const ok = !matched && !cancelled && !pending && typeof data?.gameId === 'string'
        answer.send({ gameId: data?.gameId, ok }, peerId).catch(() => {})
        if (ok) finish(data.gameId, data.inviterColor === 'w' ? 'b' : 'w', peerId)
      })

      answer.onMessage((data, peerId) => {
        if (!pending || pending.peerId !== peerId || pending.gameId !== data?.gameId) return
        const { gameId, color, timer } = pending
        clearTimeout(timer)
        pending = null
        if (data.ok && !matched && !cancelled) {
          finish(gameId, color, peerId)
        } else {
          cooldown.set(peerId, Date.now() + DECLINE_COOLDOWN_MS)
          tryInvite()
        }
      })

      timers.push(setInterval(tryInvite, TICK_MS))
      timers.push(
        setInterval(() => {
          if (!matched) status.send({ waiting: true }).catch(() => {})
        }, REANNOUNCE_MS)
      )
      status.send({ waiting: true }).catch(() => {})
      updateStatus()
    })().catch(err => {
      cleanup()
      reject(err)
    })
  })

  return { promise, cancel: () => cancel() }
}
