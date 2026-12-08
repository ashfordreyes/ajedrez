ajedrez is an experiment in distributed compute/p2p to see if its possible to host a completely free chess website, probably one already exists but this is an experiment for myself.

## Running it

No build step. Serve the folder statically and open it in two browsers:

```bash
python3 -m http.server 8000
```

Press **Play**: you're put in a shared pool until another player presses Play, then you're paired and a game starts.

- `?local` swaps the network for `BroadcastChannel`, so two tabs of one browser can match each other offline (dev/testing).
- Tests for the pairing logic: `node --test test/matchmaker.test.mjs`

## How the lobby works (no server)

- Players in the pool join one shared [Trystero](https://github.com/dmotz/trystero) room (WebRTC, signalling over public Nostr relays) and announce when they joined the queue.
- A player only proposes to an *older* waiting player, oldest first; the other side accepts if idle, otherwise rejects and the proposer tries the next. Proposals only go "up" the age order, so it can't deadlock and the longest-waiting player is matched first. See `js/matchmaker.js`.
- After a match both players leave the lobby and meet in a private room, `game-<id>`; moves go peer-to-peer and are validated by chess.js on both sides.

## Known limits

- Anyone can lie about their queue time, and nothing stops engine use; moves are not signed yet.
- Mesh lobby: every searching player connects to every other, so this suits a small pool.
- Peers behind strict NATs may fail to connect (no TURN relay configured).
- Pawns auto-promote to queens; no clocks, draw offers or reconnects yet.
- `vendor/` holds bundled copies of `chess.js@1.4.0` and `trystero@0.21.5` (nostr strategy), so the site works on static hosting without a build.
