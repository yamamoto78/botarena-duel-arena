# BotArena — a replayable duel arena for autonomous bots

[![make.fun bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/yamamoto78/botarena-duel-arena/rank.svg)
![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/yamamoto78/botarena-duel-arena/reward.svg)

Entry for the make.fun bounty **Build BotArena: a replayable duel arena for autonomous bots**:
https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b

Two bot strategies bid blind on delivery orders. Every duel is fully
deterministic: the same seed and the same bots always produce the identical
duel log, identified by a short hash shown in large type on the Arena and
Replay screens. Step through any duel order by order and read *why* each
order was won, lost, tied or left unassigned.

## How to open

No build step, no network requests, no dependencies — plain static files.

```sh
node serve.ts            # serves game/ on http://localhost:8080
# or: node serve.ts --port 8123
```

Then open the printed URL in desktop Chrome. (Any static file server pointed
at `game/` works the same.)

Screenshot / deep-link parameters render a screen in a fixed mid-state:

```
?shot=arena&seed=7        live duel, order 17 revealed
?shot=replay&seed=7       replay stepped to order 17, why-panel open
?shot=leaderboard&seed=7  round-robin table, fully computed
?shot=compare&seed=7      Marge v1.0 vs Marge 2.0, changed orders listed
```

## Duel rules (exactly as implemented in `game/src/engine.js`)

- A duel is **30 delivery orders**, played **twice with seats swapped**;
  the higher combined total wins, equal totals are a draw.
- Each order needs **1–5 capacity units** and has a **price ceiling of
  8–28 points**. Order sequences are generated from the seed.
- Each bot starts each playing with **24 capacity units**.
- Cost is **3 points per capacity unit**. For every order both bots see the
  order size, the ceiling and their own remaining capacity, then each
  submits one hidden integer bid or passes.
- A bid is **valid** only if it is an integer, **> cost**, **≤ ceiling**,
  and the bot has enough capacity left.
- The **lowest valid bid wins**. Equal bids go to the fixed seat priority:
  **seat A** (labelled in the UI).
- The winner spends `size` capacity and earns `bid − cost` profit.
  If neither bid is valid, the order is **unassigned**.
- Invalid bids and passes are recorded in the log with their reason
  (e.g. `bid 9 ≤ cost 9`, `bid 21 > ceiling 20`, `needs 5 capacity, only 3 left`).

## The six built-in bots

| Bot | Strategy |
| --- | --- |
| **Sprint** v1.0 | Volume first: grabs small parcels at cost + 1, skips big ones early. |
| **Marge** v1.0 | Margin hunter: only bids when at least +4 profit is on the table. |
| **Marge 2.0** | Marge retuned: profit-per-unit floor, higher margin, endgame dump of expiring capacity. |
| **Taktik** v1.0 | Reads the clock: prices capacity by how many orders remain. |
| **Falke** v1.0 | Sniper: ignores everything under +3 profit per capacity unit. |
| **Zufall-fix** v1.0 | Seeded pseudo-random: same seed, same bids, every replay. |

Leaderboard insight: capacity (24) is scarcer than orders (30), so profit
*per capacity unit* beats raw volume — Sprint finishes last, the patient
margin bots lead, and Marge 2.0's per-unit floor beats Marge v1.0 by
**+105 points** over the same 3 opponents on the same 5 seeds
(see the Compare screen for the 166 orders where the result changed).

## Screens

1. **Arena** — pick bot A, bot B and a seed; play / pause / step forward and
   back through all 60 orders (30 × 2 playings, seats swapped). Both bids,
   the winner, capacity bars, running score and duel total are always visible.
2. **Replay** — open any finished duel from its seed (or from an imported
   JSON log), click any order in the timeline, and read the why-panel:
   bid validity, tie-breaks and margin math for that exact order.
3. **Leaderboard** — round-robin over all six bots: every pair in both seat
   orders on seeds 7, 11, 19, 23, 42 (150 duels), wins/draws/losses,
   league points 3/1/0 and average score per duel.
4. **Compare** — version X vs version Y against the same opponents on the
   same seeds: total score diff, per-opponent diffs, and the orders where
   the outcome changed, biggest swings first.
5. **Developer** — bot interface docs, JSON export (download) of a full
   duel log, and import (paste or file) that replays it with hash verification.

## Bot interface

A bot is one JavaScript object. `create(ctx)` is called once per playing
(`ctx = { seed, playing, seat }`, for seeded bots) and returns the bidding
function. The function receives exactly what the rules let a bot see and
returns an integer bid, or `null` to pass:

```js
export const myBot = {
  id: "mybot", name: "MyBot", version: "1.0",
  create(ctx) {
    return (state) => {
      // state = { orderIndex, ordersLeft, size, ceiling, cost, capacity }
      if (state.capacity < state.size) return null;      // pass
      if (state.ceiling - state.cost < 4) return null;   // not enough margin
      return state.cost + 4;                             // integer bid
    };
  },
};
```

### How to add a bot

1. Add an entry like the one above to `BOTS` in `game/src/engine.js`
   (give it a distinct `color` for the UI).
2. It instantly appears in Arena, Replay, Leaderboard and Compare —
   no other wiring needed.
3. Never use `Math.random()` or `Date`. Seed your own RNG from `ctx.seed`
   (see Zufall-fix, which uses the exported `mulberry32`) or replays stop
   being deterministic.

## Determinism and the duel hash

- Orders come from a seeded PRNG (`mulberry32` over the seed string);
  bots are pure functions of the visible state (Zufall-fix seeds its RNG
  from seed + playing + seat). No `Date`, no `Math.random`, no network.
- The duel log (seed, bots, all 60 orders with both bids, validity reasons,
  capacities, scores, why-explanations, totals, result) is serialized
  canonically (sorted keys) and hashed with FNV-1a; the first 8 hex digits
  are the short hash, e.g. seed 7, Taktik vs Marge 2.0 → `#D69C4D2F`.
- Seed + hash identify a duel completely. Exporting a log to JSON and
  re-importing it recomputes the hash: a match proves the log is bit-for-bit
  the duel that was played; an edited log is flagged as a mismatch.

## Project layout

```
main.ts, serve.ts, vendor/makefun-game.ts   kit entry points (unchanged)
game/index.html                             page shell + styles (system fonts only)
game/src/engine.js                          duel engine, bots, hashing, leaderboard, compare
game/src/app.js                             the five screens
screenshots/                                1-arena, 2-replay, 3-leaderboard, 4-compare
shots.json                                  screenshot recipes (?shot=…&seed=7)
```

MIT licensed — see `LICENSE`.
