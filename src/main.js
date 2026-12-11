import { pickTransport } from './net.js'
import { findMatch } from './lobby.js'
import { startGame } from './game.js'
import { createBoard } from './board.js'

const join = pickTransport()
const $ = id => document.getElementById(id)

const views = { home: $('home'), queue: $('queue'), game: $('game') }
const show = name => {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name
  document.body.dataset.view = name
}

let search = null
let game = null

const board = createBoard($('board'), {
  onMove: (from, to, promotion) => game?.move(from, to, promotion),
})

function describe(s) {
  if (s.over) return s.result
  if (!s.connected) return 'Connecting to your opponent…'
  const side = s.chess.turn() === 'w' ? 'White' : 'Black'
  const check = s.chess.inCheck() ? ' Check!' : ''
  return (s.myTurn ? 'Your move.' : `Waiting for ${side}…`) + check
}

async function play() {
  show('queue')
  $('queue-status').textContent = 'Connecting to the lobby…'
  search = findMatch(join, { onStatus: t => ($('queue-status').textContent = t) })
  let match
  try {
    match = await search.promise
  } catch (err) {
    if (err.message !== 'cancelled') {
      console.error(err)
      $('home-msg').textContent = 'Could not reach the lobby. Please try again.'
    }
    show('home')
    return
  } finally {
    search = null
  }

  show('game')
  document.body.dataset.game = match.gameId
  $('you-are').textContent = `You are ${match.color === 'w' ? 'White' : 'Black'}.`
  $('resign').hidden = false
  $('again').hidden = true
  game = await startGame(join, match, {
    onUpdate: s => {
      $('game-status').textContent = describe(s)
      board.update(s)
    },
    onEnd: () => {
      $('resign').hidden = true
      $('again').hidden = false
    },
  })
}

$('play').onclick = () => {
  $('home-msg').textContent = ''
  play()
}
$('cancel').onclick = () => search?.cancel()
$('resign').onclick = () => {
  if (confirm('Resign this game?')) game?.resign()
}
$('again').onclick = () => {
  game?.leave()
  game = null
  play()
}

show('home')
