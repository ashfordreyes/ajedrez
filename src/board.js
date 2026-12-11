// A small click-to-move chess board. Click one of your pieces, then a
// highlighted square. Pawns reaching the last rank ask which piece to become.

// Both sides use the solid glyphs; CSS colours them white or black.
const SOLID = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟\uFE0E' }
const GLYPHS = { w: SOLID, b: SOLID }
const FILES = 'abcdefgh'

export function createBoard(el, { onMove }) {
  let state = null
  let selected = null

  el.classList.add('board')
  el.addEventListener('click', e => {
    const sq = e.target.closest('[data-square]')?.dataset.square
    if (sq) click(sq)
  })

  function legalTargets(from) {
    return state.chess.moves({ square: from, verbose: true })
  }

  async function click(sq) {
    if (!state?.myTurn) return
    const piece = state.chess.get(sq)
    if (selected) {
      const moves = legalTargets(selected).filter(m => m.to === sq)
      if (moves.length) {
        const from = selected
        selected = null
        let promotion
        if (moves.some(m => m.promotion)) {
          promotion = await askPromotion(state.color)
          if (!promotion) return render()
        }
        onMove(from, sq, promotion)
        return
      }
    }
    selected = piece && piece.color === state.color && sq !== selected ? sq : null
    render()
  }

  function askPromotion(color) {
    return new Promise(resolve => {
      const box = document.createElement('div')
      box.className = 'promo'
      for (const p of ['q', 'r', 'b', 'n']) {
        const b = document.createElement('button')
        b.textContent = GLYPHS[color][p]
        b.onclick = ev => {
          ev.stopPropagation()
          box.remove()
          resolve(p)
        }
        box.append(b)
      }
      const x = document.createElement('button')
      x.textContent = '✕'
      x.className = 'promo-cancel'
      x.onclick = ev => {
        ev.stopPropagation()
        box.remove()
        resolve(null)
      }
      box.append(x)
      el.append(box)
    })
  }

  function render() {
    if (!state) return
    const { chess, color } = state
    const targets = selected ? new Set(legalTargets(selected).map(m => m.to)) : new Set()
    const last = chess.history({ verbose: true }).at(-1)
    const checkSq =
      chess.inCheck() &&
      chess
        .board()
        .flat()
        .find(p => p && p.type === 'k' && p.color === chess.turn())?.square

    const ranks = color === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8]
    const files = color === 'w' ? [...FILES] : [...FILES].reverse()
    el.replaceChildren()
    for (const r of ranks) {
      for (const f of files) {
        const sq = f + r
        const cell = document.createElement('div')
        cell.dataset.square = sq
        const dark = (FILES.indexOf(f) + r) % 2 === 1
        cell.className = 'sq ' + (dark ? 'dark' : 'light')
        if (sq === selected) cell.classList.add('selected')
        if (targets.has(sq)) cell.classList.add('target')
        if (last && (sq === last.from || sq === last.to)) cell.classList.add('last')
        if (sq === checkSq) cell.classList.add('check')
        const p = chess.get(sq)
        if (p) {
          const span = document.createElement('span')
          span.className = 'piece ' + p.color
          span.textContent = GLYPHS[p.color][p.type]
          cell.append(span)
        }
        if (f === files[0]) cell.dataset.rank = r
        if (r === ranks[7]) cell.dataset.file = f
        cell.setAttribute('aria-label', sq + (p ? ' ' + p.color + p.type : ''))
        el.append(cell)
      }
    }
  }

  return {
    update(next) {
      state = next
      if (!state.myTurn) selected = null
      render()
    },
  }
}
