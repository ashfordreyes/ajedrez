// One game between two players in a private room.
//
// Each side keeps its own copy of the game with chess.js and checks every
// move it receives, so a broken or modified client can't play an illegal move.
// Moves carry their ply number so an out-of-turn or duplicate move is ignored.

import { Chess } from 'chess.js'

const CONNECT_TIMEOUT_MS = 20000

export async function startGame(join, { gameId, color }, handlers) {
  const { onUpdate, onEnd } = handlers
  const chess = new Chess()
  const room = await join('game-' + gameId)
  const moveAction = room.action('move')
  const resignAction = room.action('resign')
  let opponent = null
  let over = false
  let result = null

  const state = () => ({
    chess,
    color,
    connected: !!opponent,
    over,
    result,
    myTurn: !!opponent && !over && chess.turn() === color,
  })
  const emit = () => onUpdate(state())

  const end = text => {
    if (over) return
    over = true
    result = text
    clearTimeout(connectTimer)
    emit()
    onEnd(text)
  }

  const checkGameOver = () => {
    if (!chess.isGameOver()) return
    if (chess.isCheckmate()) {
      const winner = chess.turn() === 'w' ? 'Black' : 'White'
      end(`Checkmate. ${winner} wins.`)
    } else if (chess.isStalemate()) end('Draw by stalemate.')
    else if (chess.isThreefoldRepetition()) end('Draw by threefold repetition.')
    else if (chess.isInsufficientMaterial()) end('Draw by insufficient material.')
    else end('Draw (50-move rule).')
  }

  const connectTimer = setTimeout(() => {
    if (!opponent) end('Could not connect to your opponent.')
  }, CONNECT_TIMEOUT_MS)

  room.onPeerJoin(peerId => {
    if (opponent || over) return
    opponent = peerId
    clearTimeout(connectTimer)
    emit()
  })

  room.onPeerLeave(peerId => {
    if (peerId === opponent && !over) end('Your opponent left. You win.')
  })

  moveAction.onMessage((m, peerId) => {
    if (peerId !== opponent || over) return
    if (chess.turn() === color) return // not their turn
    if (m?.ply !== chess.history().length) return // stale or duplicate
    try {
      chess.move({ from: m.from, to: m.to, promotion: m.promotion })
    } catch {
      return // illegal move: ignore it
    }
    emit()
    checkGameOver()
  })

  resignAction.onMessage((_, peerId) => {
    if (peerId === opponent) end('Your opponent resigned. You win.')
  })

  emit()

  return {
    // Returns true if the move was legal and sent.
    move(from, to, promotion) {
      if (!state().myTurn) return false
      const ply = chess.history().length
      let mv
      try {
        mv = chess.move({ from, to, promotion })
      } catch {
        return false
      }
      moveAction.send({ ply, from: mv.from, to: mv.to, promotion: mv.promotion }, opponent)
      emit()
      checkGameOver()
      return true
    },
    resign() {
      if (over) return
      if (opponent) resignAction.send({}, opponent).catch(() => {})
      end('You resigned.')
    },
    leave() {
      clearTimeout(connectTimer)
      over = true
      // Small delay so a final move/resign message isn't cut off.
      setTimeout(() => room.leave(), 1000)
    },
  }
}
