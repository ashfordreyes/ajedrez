# ajedrez

ajedrez is an experiment in distributed compute/p2p to see if its possible to host a completely free chess website, probably one already exists but this is an experiment for myself.

## How it works

Click **Play**, wait in the queue, and you're put into a game with the next person who clicks Play. There are no accounts, no ratings and no game server.

- **Hosting:** plain static files (`index.html`, `style.css`, `dist/app.js`), so any free static host works (e.g. GitHub Pages).
- **Finding other players:** every browser in the queue joins one shared "lobby" room using [Trystero](https://github.com/dmotz/trystero). Trystero uses free public Nostr relays only to introduce browsers to each other; after that they talk directly over WebRTC.
- **Matchmaking** (`src/lobby.js`): waiting players announce themselves in the lobby. In each pair, the player with the smaller id sends an invite; the other accepts only if it is still free. This keeps anyone from ending up in two games at once. The two players then move to a private room for their game.
- **The game** (`src/game.js`): both browsers run [chess.js](https://github.com/jhlywa/chess.js) and check every move they receive, so illegal moves are rejected.

## Run it locally

```bash
npm install
npm run dev        # serves on http://localhost:8000 and rebuilds on change
```

Open the page in two tabs and click Play in both. Each tab counts as a separate player.

Add `?transport=local` to the URL to skip the network entirely: tabs in the same browser talk over a `BroadcastChannel`. That's useful for working on the UI offline.

## Test

```bash
npm run build && npm test
```

The test drives several browser tabs with Playwright over the local transport. It checks queueing, pairing (including 8 players clicking at once), a full game to checkmate, cancelling and resigning.

## Deploy

`dist/app.js` is committed, so the repository root is the site. To publish on GitHub Pages: **Settings → Pages → Deploy from a branch → `main` / root**. Run `npm run build` and commit `dist/` after changing anything in `src/`.

## Known limits

- If the direct WebRTC connection between two players fails (strict NAT or firewalls), the game can't start. After 20 seconds the player is told and can queue again. There is no relay fallback yet.
- If a player disconnects, the game ends and the opponent wins. There's no reconnecting.
- There are no clocks, draw offers, ratings or spectators.
