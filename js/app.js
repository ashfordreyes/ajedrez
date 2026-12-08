import { Chess } from '../vendor/chess.js';
import { joinRoom } from './transport.js';
import { createMatchmaker } from './matchmaker.js';

const MODE = new URLSearchParams(location.search).has('local') ? 'local' : 'p2p';
const GLYPH = { wk:'♔', wq:'♕', wr:'♖', wb:'♗', wn:'♘', wp:'♙', bk:'♚', bq:'♛', br:'♜', bb:'♝', bn:'♞', bp:'♟' };
const $ = (id) => document.getElementById(id);
const ui = { play: $('play'), cancel: $('cancel'), status: $('status'), game: $('game'), board: $('board'),
  resign: $('resign'), leave: $('leave'), moves: $('moves'), menu: $('menu') };

let lobby = null, mm = null, game = null;

const setStatus = (t) => { ui.status.textContent = t; };

// ---------- lobby ----------
async function startSearch() {
  ui.play.disabled = true;
  ui.cancel.hidden = false;
  setStatus('Connecting to lobby…');
  try {
    lobby = await joinRoom('lobby', MODE);
  } catch (e) {
    console.error(e);
    setStatus('Could not reach the lobby: ' + e.message);
    return resetMenu();
  }
  mm = createMatchmaker(lobby, {
    onChange: ({ phase, waiting }) => {
      if (phase === 'seeking' || phase === 'proposing')
        setStatus(waiting > 1 ? `In the pool with ${waiting - 1} other player${waiting > 2 ? 's' : ''}…` : 'Waiting for an opponent…');
    },
    onMatch: ({ gid, opponent, color }) => {
      setStatus('Opponent found!');
      const l = lobby; lobby = null; mm = null;
      setTimeout(() => l.leave(), 1000); // let the accept message flush
      startGame(gid, opponent, color);
    },
  });
}

function cancelSearch() {
  if (mm) mm.stop();
  if (lobby) lobby.leave();
  mm = lobby = null;
  setStatus('');
  resetMenu();
}

function resetMenu() {
  ui.play.disabled = false;
  ui.cancel.hidden = true;
  ui.menu.hidden = false;
}

// ---------- game ----------
async function startGame(gid, opponentId, color) {
  ui.menu.hidden = true; ui.cancel.hidden = true;
  ui.game.hidden = false; ui.leave.hidden = true; ui.resign.hidden = false; ui.resign.disabled = true;
  const room = await joinRoom('game-' + gid, MODE);
  game = { room, chess: new Chess(), color, opponentId, connected: false, over: false, sel: null, last: null };
  render();
  setStatus('Connecting to opponent…');

  const connectTimer = setTimeout(() => {
    if (!game.connected) endGame('Opponent never connected.');
  }, 20000);

  const markConnected = () => {
    game.connected = true; clearTimeout(connectTimer); ui.resign.disabled = false; updateStatus();
  };
  room.onJoin((id) => { if (id === opponentId) markConnected(); });
  room.onLeave((id) => { if (id === opponentId && !game.over) endGame('Opponent disconnected.'); });
  room.onMessage((m, from) => {
    if (from !== opponentId || !m || game.over) return;
    if (m.k === 'move') {
      if (game.chess.turn() === game.color) return; // not their turn
      try { const mv = game.chess.move({ from: m.from, to: m.to, promotion: m.promotion }); game.last = mv; }
      catch { return setStatus('Opponent sent an illegal move; ignored.'); }
      afterMove();
    } else if (m.k === 'resign') endGame('Opponent resigned. You win!');
  });
}

function playerMove(from, to) {
  const g = game;
  const piece = g.chess.get(from);
  const promotion = piece && piece.type === 'p' && (to[1] === '8' || to[1] === '1') ? 'q' : undefined; // auto-queen
  try { g.last = g.chess.move({ from, to, promotion }); } catch { return false; }
  g.room.send({ k: 'move', from, to, promotion });
  afterMove();
  return true;
}

function afterMove() {
  game.sel = null;
  const c = game.chess;
  if (c.isCheckmate()) endGame(c.turn() === game.color ? 'Checkmate. You lose.' : 'Checkmate. You win!');
  else if (c.isDraw()) endGame('Draw (' + (c.isStalemate() ? 'stalemate' : c.isThreefoldRepetition() ? 'repetition' : c.isInsufficientMaterial() ? 'insufficient material' : '50-move rule') + ').');
  else { updateStatus(); render(); }
  ui.moves.textContent = c.history().map((m, i) => (i % 2 ? '' : (i / 2 + 1) + '. ') + m).join(' ');
}

function updateStatus() {
  const mine = game.chess.turn() === game.color;
  setStatus(`You are ${game.color === 'w' ? 'White' : 'Black'} — ${mine ? 'your move' : "opponent's move"}${game.chess.inCheck() ? ' (check)' : ''}`);
}

function endGame(msg) {
  if (game.over) return;
  game.over = true;
  setStatus(msg);
  ui.resign.hidden = true; ui.leave.hidden = false;
  render();
}

function leaveGame() {
  if (game) game.room.leave();
  game = null;
  ui.game.hidden = true; ui.moves.textContent = '';
  setStatus('');
  resetMenu();
}

function render() {
  const g = game, flip = g.color === 'b';
  const targets = new Set(g.sel ? g.chess.moves({ square: g.sel, verbose: true }).map((m) => m.to) : []);
  ui.board.replaceChildren();
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const file = flip ? 7 - f : f, rank = flip ? r : 7 - r;
    const sq = 'abcdefgh'[file] + (rank + 1);
    const p = g.chess.get(sq);
    const el = document.createElement('div');
    el.className = 'sq ' + ((file + rank) % 2 ? 'l' : 'd');
    if (g.sel === sq) el.classList.add('sel');
    if (targets.has(sq)) el.classList.add('hint');
    if (g.last && (g.last.from === sq || g.last.to === sq)) el.classList.add('last');
    if (p) el.innerHTML = '<span>' + GLYPH[p.color + p.type] + '</span>';
    el.onclick = () => onSquare(sq);
    ui.board.append(el);
  }
}

function onSquare(sq) {
  const g = game;
  if (!g || g.over || !g.connected || g.chess.turn() !== g.color) return;
  if (g.sel && g.sel !== sq && playerMove(g.sel, sq)) return;
  const p = g.chess.get(sq);
  g.sel = p && p.color === g.color && g.sel !== sq ? sq : null;
  render();
}

ui.play.onclick = startSearch;
ui.cancel.onclick = cancelSearch;
ui.resign.onclick = () => { game.room.send({ k: 'resign' }); endGame('You resigned.'); };
ui.leave.onclick = leaveGame;
addEventListener('pagehide', () => { if (mm) mm.stop(); });
