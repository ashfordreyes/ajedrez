// End-to-end test of the queue and a full game, using the local
// (BroadcastChannel) transport so it needs no network.
// Run: npm run build && npm test
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
// Uses a playwright install found via NODE_PATH or node_modules.
const { chromium } = createRequire(import.meta.url)('playwright')

const root = fileURLToPath(new URL('..', import.meta.url))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' }
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '')
  try {
    const body = await readFile(join(root, path === '/' ? 'index.html' : path))
    res.writeHead(200, { 'content-type': types[extname(path)] || 'text/html' }).end(body)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise(r => server.listen(0, r))
const url = `http://localhost:${server.address().port}/?transport=local`

const browser = await chromium.launch()
const context = await browser.newContext()
let failed = false
const check = (cond, msg) => {
  console.log((cond ? 'ok   ' : 'FAIL ') + msg)
  if (!cond) failed = true
}

async function newPlayer() {
  const page = await context.newPage()
  page.on('pageerror', e => console.log('page error:', e.message))
  await page.goto(url)
  return page
}
const inGame = p => p.locator('#game').isVisible()
const gameOf = p => p.evaluate(() => document.body.dataset.game || null)
const colorOf = async p => ((await p.textContent('#you-are')).includes('White') ? 'w' : 'b')
const waitGame = p => p.waitForSelector('#game:not([hidden])', { timeout: 15000 })
const status = p => p.textContent('#game-status')

async function move(page, from, to) {
  await page.click(`[data-square="${from}"]`)
  await page.click(`[data-square="${to}"]`)
}

// --- 1. Two players queue, get matched, and play fool's mate -------------
{
  const a = await newPlayer()
  const b = await newPlayer()
  await a.click('#play')
  await a.waitForSelector('#queue:not([hidden])')
  check((await a.textContent('#queue-status')).includes('Waiting'), 'lone player waits in queue')
  await b.click('#play')
  await Promise.all([waitGame(a), waitGame(b)])
  check((await gameOf(a)) === (await gameOf(b)), 'both players are in the same game')
  const [ca, cb] = [await colorOf(a), await colorOf(b)]
  check(ca !== cb, `players got opposite colours (${ca}/${cb})`)
  const white = ca === 'w' ? a : b
  const black = ca === 'w' ? b : a
  await white.waitForFunction(() => document.querySelector('#game-status').textContent === 'Your move.')
  check(true, 'white is told it is their move')
  check((await status(black)).startsWith('Waiting for White'), 'black is waiting')

  // Black can't move out of turn.
  await move(black, 'e7', 'e5')
  check((await black.locator('[data-square="e5"] .piece').count()) === 0, 'out-of-turn move is refused')

  for (const [p, f, t] of [[white, 'f2', 'f3'], [black, 'e7', 'e5'], [white, 'g2', 'g4'], [black, 'd8', 'h4']]) {
    const other = p === white ? black : white
    await move(p, f, t)
    await other.waitForSelector(`[data-square="${t}"] .piece`, { timeout: 5000 })
  }
  await white.waitForFunction(() => document.querySelector('#game-status').textContent.includes('Checkmate'))
  check((await status(white)) === 'Checkmate. Black wins.', 'white sees checkmate')
  check((await status(black)) === 'Checkmate. Black wins.', 'black sees checkmate')
  check(await black.locator('#again').isVisible(), '"Play again" is offered')
  await a.close(); await b.close()
}

// --- 2. Odd player out waits, then gets the next newcomer ----------------
{
  const ps = [await newPlayer(), await newPlayer(), await newPlayer()]
  for (const p of ps) await p.click('#play')
  await ps[0].waitForTimeout(4000)
  const states = await Promise.all(ps.map(inGame))
  check(states.filter(Boolean).length === 2, `3 players -> 2 in a game, 1 waiting (${states})`)
  const waiter = ps[states.indexOf(false)]
  const d = await newPlayer()
  await d.click('#play')
  await Promise.all([waitGame(waiter), waitGame(d)])
  check((await gameOf(waiter)) === (await gameOf(d)), 'waiting player is matched with the newcomer')
  for (const p of [...ps, d]) await p.close()
}

// --- 3. Many players clicking at once: everyone in exactly one game -------
{
  const N = 8
  const ps = []
  for (let i = 0; i < N; i++) ps.push(await newPlayer())
  await Promise.all(ps.map(p => p.click('#play')))
  await Promise.all(ps.map(waitGame))
  const ids = await Promise.all(ps.map(gameOf))
  const counts = {}
  ids.forEach(id => (counts[id] = (counts[id] || 0) + 1))
  check(Object.values(counts).every(c => c === 2) && Object.keys(counts).length === N / 2,
    `${N} simultaneous players -> ${N / 2} games of exactly 2`)
  for (const p of ps) await p.close()
}

// --- 4. Cancel leaves the queue; resign / leaving ends the game ----------
{
  const a = await newPlayer()
  await a.click('#play')
  await a.waitForSelector('#queue:not([hidden])')
  await a.click('#cancel')
  await a.waitForSelector('#home:not([hidden])')
  check(true, 'cancel returns to the home screen')
  const b = await newPlayer()
  const c = await newPlayer()
  await b.click('#play'); await c.click('#play')
  await a.waitForTimeout(3000)
  check(await inGame(b) && await inGame(c), 'cancelled player is not matched')
  check(!(await inGame(a)), 'cancelled player stays home')
  b.once('dialog', dlg => dlg.accept())
  await b.click('#resign')
  await c.waitForFunction(() => document.querySelector('#game-status').textContent.includes('resigned'))
  check(true, 'opponent is told about the resignation')
  await a.close(); await b.close(); await c.close()
}

await browser.close()
server.close()
console.log(failed ? '\nSOME CHECKS FAILED' : '\nall checks passed')
process.exit(failed ? 1 : 0)
