// BotArena engine — deterministic duel core. No DOM, no network, no Date/Math.random.
// Rules (fixed, shown in the UI):
//   30 delivery orders · each bot starts a playing with 24 capacity units
//   cost = 3 points per capacity unit · order size 1–5 · price ceiling 8–28
//   a bid is valid only if integer, > cost, <= ceiling, and capacity suffices
//   lowest valid bid wins · equal bids -> seat A (fixed priority)
//   winner spends `size` capacity and earns bid - cost
//   every order sequence is played twice with seats swapped; higher total wins

export const RULES = Object.freeze({
  ordersPerPlaying: 30,
  startCapacity: 24,
  costPerUnit: 3,
  minSize: 1,
  maxSize: 5,
  minCeiling: 8,
  maxCeiling: 28,
  tieSeat: "A",
  playingsPerDuel: 2,
});

// ---------- deterministic RNG ----------
export function hashSeed(value) {
  const s = String(value);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = hashSeed(seed);
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrders(seed) {
  const rand = mulberry32(`orders:${seed}`);
  const orders = [];
  for (let i = 0; i < RULES.ordersPerPlaying; i++) {
    const size = RULES.minSize + Math.floor(rand() * (RULES.maxSize - RULES.minSize + 1));
    const ceiling =
      RULES.minCeiling + Math.floor(rand() * (RULES.maxCeiling - RULES.minCeiling + 1));
    orders.push({ index: i + 1, size, ceiling, cost: size * RULES.costPerUnit });
  }
  return orders;
}

// ---------- bots ----------
// Developer interface: a bot is { id, name, create(ctx) -> bid(state) }.
//   ctx   = { seed, playing, seat }            (for seeded bots)
//   state = { orderIndex, ordersLeft, size, ceiling, cost, capacity }
//           — exactly what the rules let a bot see: the order, its own
//             remaining capacity, and how many orders are left.
//   return an integer bid, or null to pass.
const clampBid = (bid, state) =>
  bid > state.cost && bid <= state.ceiling && state.capacity >= state.size ? bid : null;

export const BOTS = [
  {
    id: "sprint",
    name: "Sprint",
    version: "1.0",
    family: "Sprint",
    color: "#ffb020",
    tagline: "Volume first: grabs small parcels at cost + 1, skips big ones early.",
    create() {
      return (s) => {
        if (s.size >= 4 && s.ordersLeft > 8) return null;
        return clampBid(s.cost + (s.size >= 3 ? 2 : 1), s);
      };
    },
  },
  {
    id: "marge",
    name: "Marge",
    version: "1.0",
    family: "Marge",
    color: "#ff5d73",
    tagline: "Margin hunter: only bids when at least +4 profit is on the table.",
    create() {
      return (s) => {
        if (s.ceiling - s.cost < 4) return null;
        return clampBid(Math.min(s.ceiling, s.cost + Math.max(4, 2 * s.size)), s);
      };
    },
  },
  {
    id: "marge2",
    name: "Marge 2.0",
    version: "2.0",
    family: "Marge",
    color: "#ff8fa3",
    tagline: "Marge retuned: profit-per-unit floor, higher margin, endgame dump.",
    create() {
      return (s) => {
        const headroom = s.ceiling - s.cost;
        if (headroom < 2) return null;
        const late = s.ordersLeft <= 6;
        // endgame: capacity that would expire is spent at cost + 1
        if (late && s.capacity >= s.ordersLeft) return clampBid(s.cost + 1, s);
        // v1 flaw fixed: judge orders by profit per capacity unit, not total
        if (!late && headroom / s.size < 1.3) return null;
        const margin = Math.max(4, Math.ceil(2.2 * s.size));
        return clampBid(Math.min(s.ceiling, s.cost + margin), s);
      };
    },
  },
  {
    id: "taktik",
    name: "Taktik",
    version: "1.0",
    family: "Taktik",
    color: "#38d6c4",
    tagline: "Reads the clock: prices capacity by how many orders remain.",
    create() {
      return (s) => {
        const headroom = s.ceiling - s.cost;
        if (headroom < 1) return null;
        if (s.ordersLeft <= 5 && s.capacity >= s.ordersLeft) return clampBid(s.cost + 1, s);
        // capacity per remaining order: high = capacity is cheap, bid keen;
        // low = capacity is scarce, demand real profit per unit or pass
        const ratio = s.capacity / Math.max(1, s.ordersLeft);
        if (ratio < 0.7 && headroom / s.size < 1.4) return null;
        let margin;
        if (ratio >= 1.1) margin = 2;
        else if (ratio >= 0.8) margin = Math.max(3, Math.ceil(1.4 * s.size));
        else if (ratio >= 0.55) margin = Math.max(4, Math.ceil(1.9 * s.size));
        else margin = Math.max(5, Math.ceil(2.3 * s.size));
        return clampBid(Math.min(s.ceiling, s.cost + margin), s);
      };
    },
  },
  {
    id: "falke",
    name: "Falke",
    version: "1.0",
    family: "Falke",
    color: "#9b7bff",
    tagline: "Sniper: ignores everything under +3 profit per capacity unit.",
    create() {
      return (s) => {
        if (s.ordersLeft <= 5 && s.capacity >= s.ordersLeft * 1.5) {
          return clampBid(s.cost + 2, s); // endgame: spend stranded capacity
        }
        const want = Math.ceil(3 * s.size);
        if (s.ceiling - s.cost < want) return null;
        return clampBid(s.cost + want, s);
      };
    },
  },
  {
    id: "zufall",
    name: "Zufall-fix",
    version: "1.0",
    family: "Zufall-fix",
    color: "#5db4ff",
    tagline: "Seeded pseudo-random: same seed, same bids, every replay.",
    create(ctx) {
      const rand = mulberry32(`zufall:${ctx.seed}:${ctx.playing}:${ctx.seat}`);
      return (s) => {
        const roll = rand();
        if (s.capacity < s.size || s.ceiling <= s.cost) return null;
        if (roll < 0.15) return null;
        const headroom = s.ceiling - s.cost;
        const margin = Math.max(1, Math.ceil(headroom * (0.3 + 0.6 * rand())));
        return clampBid(s.cost + margin, s);
      };
    },
  },
];

export const botById = (id) => BOTS.find((b) => b.id === id) || null;

// ---------- bid validation ----------
export function evaluateBid(rawBid, order, capacity) {
  const cost = order.size * RULES.costPerUnit;
  if (rawBid === null || rawBid === undefined || rawBid === "pass") {
    return { bid: null, valid: false, passed: true, reason: "pass — no bid submitted" };
  }
  if (!Number.isInteger(rawBid)) {
    return { bid: rawBid, valid: false, passed: false, reason: `invalid — bid ${rawBid} is not an integer` };
  }
  if (capacity < order.size) {
    return {
      bid: rawBid, valid: false, passed: false,
      reason: `invalid — needs ${order.size} capacity, only ${capacity} left`,
    };
  }
  if (rawBid <= cost) {
    return {
      bid: rawBid, valid: false, passed: false,
      reason: `invalid — bid ${rawBid} ≤ cost ${cost} (3 × ${order.size} units)`,
    };
  }
  if (rawBid > order.ceiling) {
    return {
      bid: rawBid, valid: false, passed: false,
      reason: `invalid — bid ${rawBid} > ceiling ${order.ceiling}`,
    };
  }
  return { bid: rawBid, valid: true, passed: false, reason: `valid — margin ${rawBid - cost} if it wins` };
}

// ---------- one playing (30 orders, fixed seats) ----------
export function playPlaying({ orders, botA, botB, seed, playing }) {
  const seats = [
    { seat: "A", bot: botA, capacity: RULES.startCapacity, score: 0, won: 0 },
    { seat: "B", bot: botB, capacity: RULES.startCapacity, score: 0, won: 0 },
  ];
  const bidFns = seats.map((s) => s.bot.create({ seed, playing, seat: s.seat }));
  const entries = [];

  orders.forEach((order, i) => {
    const evals = seats.map((s, k) => {
      const state = {
        orderIndex: i + 1,
        ordersLeft: orders.length - i,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        capacity: s.capacity,
      };
      let raw;
      try {
        raw = bidFns[k](state);
      } catch {
        raw = null;
      }
      return evaluateBid(raw, order, s.capacity);
    });

    const [ea, eb] = evals;
    let winner = null;
    let tieBreak = false;
    if (ea.valid && eb.valid) {
      if (ea.bid < eb.bid) winner = seats[0];
      else if (eb.bid < ea.bid) winner = seats[1];
      else {
        winner = seats[0]; // fixed seat priority: A wins equal bids
        tieBreak = true;
      }
    } else if (ea.valid) winner = seats[0];
    else if (eb.valid) winner = seats[1];

    let profit = 0;
    if (winner) {
      const winningBid = winner.seat === "A" ? ea.bid : eb.bid;
      profit = winningBid - order.cost;
      winner.capacity -= order.size;
      winner.score += profit;
      winner.won += 1;
    }

    const why = explainOrder({ order, ea, eb, winner, tieBreak, profit, seats });
    entries.push({
      orderIndex: i + 1,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bids: {
        A: { botId: botA.id, ...ea },
        B: { botId: botB.id, ...eb },
      },
      winnerSeat: winner ? winner.seat : null,
      winnerBotId: winner ? winner.bot.id : null,
      tieBreak,
      profit,
      capacityAfter: { A: seats[0].capacity, B: seats[1].capacity },
      scoreAfter: { A: seats[0].score, B: seats[1].score },
      why,
    });
  });

  return {
    playing,
    seatA: botA.id,
    seatB: botB.id,
    entries,
    scores: { A: seats[0].score, B: seats[1].score },
    capacityLeft: { A: seats[0].capacity, B: seats[1].capacity },
    ordersWon: { A: seats[0].won, B: seats[1].won },
  };
}

function explainOrder({ order, ea, eb, winner, tieBreak, profit, seats }) {
  const parts = [`Order: ${order.size} units, ceiling ${order.ceiling}, cost 3×${order.size}=${order.cost}.`];
  parts.push(`Seat A (${seats[0].bot.name}): ${ea.bid === null ? "pass" : "bid " + ea.bid} — ${ea.reason}.`);
  parts.push(`Seat B (${seats[1].bot.name}): ${eb.bid === null ? "pass" : "bid " + eb.bid} — ${eb.reason}.`);
  if (!winner) {
    parts.push("No valid bid → order unassigned, nobody spends capacity.");
  } else if (tieBreak) {
    parts.push(
      `Equal bids ${ea.bid} = ${eb.bid} → fixed seat priority: seat A (${winner.bot.name}) wins. ` +
        `Profit ${ea.bid} − ${order.cost} = +${profit}, capacity −${order.size}.`,
    );
  } else {
    const loser = winner.seat === "A" ? eb : ea;
    const winBid = winner.seat === "A" ? ea.bid : eb.bid;
    parts.push(
      loser.valid
        ? `Lowest valid bid wins: ${winBid} < ${loser.bid} → ${winner.bot.name} (seat ${winner.seat}). ` +
            `Profit ${winBid} − ${order.cost} = +${profit}, capacity −${order.size}.`
        : `Only one valid bid → ${winner.bot.name} (seat ${winner.seat}) wins unopposed. ` +
            `Profit ${winBid} − ${order.cost} = +${profit}, capacity −${order.size}.`,
    );
  }
  return parts.join(" ");
}

// ---------- a duel = same 30 orders twice, seats swapped ----------
export function playDuel(botAId, botBId, seed) {
  const botA = botById(botAId);
  const botB = botById(botBId);
  if (!botA || !botB) throw new Error(`unknown bot: ${!botA ? botAId : botBId}`);
  const orders = generateOrders(seed);
  const p1 = playPlaying({ orders, botA, botB, seed, playing: 1 });
  const p2 = playPlaying({ orders, botA: botB, botB: botA, seed, playing: 2 });
  const totals = {
    [botAId]: p1.scores.A + p2.scores.B,
    [botBId]: p1.scores.B + p2.scores.A,
  };
  const winnerBotId =
    totals[botAId] === totals[botBId] ? null : totals[botAId] > totals[botBId] ? botAId : botBId;
  const log = {
    app: "BotArena",
    logVersion: 1,
    seed: String(seed),
    botA: botAId,
    botB: botBId,
    rules: { ...RULES },
    orders,
    playings: [p1, p2],
    totals,
    summary: null, // filled below, before hashing, so the hash covers it
    winnerBotId,
    result:
      winnerBotId === null
        ? `Draw ${totals[botAId]} : ${totals[botBId]}`
        : `${botById(winnerBotId).name} wins ${totals[winnerBotId]} : ${totals[winnerBotId === botAId ? botBId : botAId]}`,
  };
  log.summary = summarizeDuel(log);
  log.hash = hashLog(log);
  return log;
}

// ---------- duel summary: per-bot totals derived from the log entries ----------
// ordersWon / capacitySpent / profit count only orders the bot actually won;
// passes and invalidBids count its non-winning submissions across both playings.
// profitPerUnit = profit / capacitySpent (0 when nothing was spent) — the
// efficiency number that decides this game, since capacity is the scarce resource.
export function summarizeDuel(log) {
  const summary = {};
  const rowFor = (botId) =>
    (summary[botId] ??= {
      botId,
      ordersWon: 0,
      capacitySpent: 0,
      profit: 0,
      profitPerUnit: 0,
      passes: 0,
      invalidBids: 0,
    });
  rowFor(log.botA);
  rowFor(log.botB);
  for (const playing of log.playings) {
    for (const entry of playing.entries) {
      for (const seat of ["A", "B"]) {
        const bid = entry.bids[seat];
        const row = rowFor(bid.botId);
        if (bid.passed) row.passes += 1;
        else if (!bid.valid) row.invalidBids += 1;
        if (entry.winnerSeat === seat) {
          row.ordersWon += 1;
          row.capacitySpent += entry.size;
          row.profit += entry.profit;
        }
      }
    }
  }
  for (const row of Object.values(summary)) {
    row.profitPerUnit = row.capacitySpent
      ? Math.round((row.profit / row.capacitySpent) * 10000) / 10000
      : 0;
  }
  return summary;
}

// ---------- hashing / export / import ----------
export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const keys = Object.keys(value).filter((k) => k !== "hash").sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}

export function hashLog(log) {
  // FNV-1a 64-bit over the canonical log (hash field excluded), shown short.
  const s = canonical(log);
  let h1 = 0xcbf29ce4, h2 = 0x84222325; // offset basis, split in 32-bit halves
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h2 ^= c;
    // multiply by FNV prime 0x100000001b3 using 32-bit parts
    const lo = Math.imul(h2, 0x1b3);
    const hi = Math.imul(h1, 0x1b3) + Math.imul(h2, 0x100) + Math.floor((h2 >>> 0) * 0x1b3 / 4294967296);
    h1 = hi >>> 0;
    h2 = lo >>> 0;
  }
  const hex = (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
  return hex.slice(0, 8).toUpperCase();
}

export function exportLog(log) {
  // Always carry a fresh summary, recomputed from the entries, so the exported
  // JSON is self-describing even for a log object built without one.
  return JSON.stringify({ ...log, summary: summarizeDuel(log) }, null, 2);
}

export function importLog(text) {
  const log = JSON.parse(text);
  if (!log || log.app !== "BotArena" || !Array.isArray(log.playings) || log.playings.length !== 2) {
    throw new Error("Not a BotArena duel log (expected app=BotArena, 2 playings).");
  }
  for (const p of log.playings) {
    if (!Array.isArray(p.entries) || p.entries.length !== RULES.ordersPerPlaying) {
      throw new Error("Duel log must contain exactly 30 orders per playing.");
    }
  }
  const recomputed = hashLog(log);
  return { log, hashOk: log.hash === recomputed, recomputedHash: recomputed };
}

// ---------- leaderboard: round-robin, both seat orders, several seeds ----------
export function roundRobin(botIds = BOTS.map((b) => b.id), seeds = [7, 11, 19, 23, 42]) {
  const table = new Map(
    botIds.map((id) => [
      id,
      { botId: id, played: 0, wins: 0, draws: 0, losses: 0, points: 0, totalScore: 0, avgScore: 0 },
    ]),
  );
  const matches = [];
  for (const a of botIds) {
    for (const b of botIds) {
      if (a === b) continue; // ordered pairs = both seat orders
      for (const seed of seeds) {
        const log = playDuel(a, b, seed);
        matches.push({ botA: a, botB: b, seed: String(seed), totals: log.totals, winnerBotId: log.winnerBotId, hash: log.hash });
        for (const id of [a, b]) {
          const row = table.get(id);
          row.played += 1;
          row.totalScore += log.totals[id];
          if (log.winnerBotId === null) { row.draws += 1; row.points += 1; }
          else if (log.winnerBotId === id) { row.wins += 1; row.points += 3; }
          else row.losses += 1;
        }
      }
    }
  }
  const rows = [...table.values()];
  for (const r of rows) r.avgScore = r.played ? r.totalScore / r.played : 0;
  rows.sort((x, y) => y.points - x.points || y.wins - x.wins || y.avgScore - x.avgScore);
  return { rows, matches, seeds: seeds.map(String), duels: matches.length };
}

// ---------- version comparison: X vs Y, same opponents, same seeds ----------
export function compareVersions(botXId, botYId, opponentIds, seeds = [7, 11, 19, 23, 42]) {
  const sides = {
    X: { botId: botXId, total: 0, wins: 0, draws: 0, losses: 0 },
    Y: { botId: botYId, total: 0, wins: 0, draws: 0, losses: 0 },
  };
  const perOpponent = [];
  const changed = [];

  for (const oppId of opponentIds) {
    const row = { opponentId: oppId, xTotal: 0, yTotal: 0, diff: 0 };
    for (const seed of seeds) {
      const logX = playDuel(botXId, oppId, seed);
      const logY = playDuel(botYId, oppId, seed);
      row.xTotal += logX.totals[botXId];
      row.yTotal += logY.totals[botYId];
      sides.X.total += logX.totals[botXId];
      sides.Y.total += logY.totals[botYId];
      for (const [side, log, focal] of [["X", logX, botXId], ["Y", logY, botYId]]) {
        if (log.winnerBotId === null) sides[side].draws += 1;
        else if (log.winnerBotId === focal) sides[side].wins += 1;
        else sides[side].losses += 1;
      }
      // align order by order: focal bot is seat A in playing 1, seat B in playing 2
      for (let p = 0; p < 2; p++) {
        const focalSeat = p === 0 ? "A" : "B";
        for (let i = 0; i < RULES.ordersPerPlaying; i++) {
          const ex = logX.playings[p].entries[i];
          const ey = logY.playings[p].entries[i];
          const out = (e) =>
            e.winnerSeat === null ? "unassigned" : e.winnerSeat === focalSeat ? "won" : "lost";
          const px = out(ex) === "won" ? ex.profit : 0;
          const py = out(ey) === "won" ? ey.profit : 0;
          if (out(ex) !== out(ey) || px !== py) {
            changed.push({
              opponentId: oppId,
              seed: String(seed),
              playing: p + 1,
              orderIndex: i + 1,
              size: ex.size,
              ceiling: ex.ceiling,
              xOutcome: out(ex),
              yOutcome: out(ey),
              xBid: ex.bids[focalSeat].bid,
              yBid: ey.bids[focalSeat].bid,
              xProfit: px,
              yProfit: py,
              profitDiff: py - px,
            });
          }
        }
      }
    }
    row.diff = row.yTotal - row.xTotal;
    perOpponent.push(row);
  }
  changed.sort((a, b) => Math.abs(b.profitDiff) - Math.abs(a.profitDiff));
  return {
    botX: botXId,
    botY: botYId,
    opponents: opponentIds,
    seeds: seeds.map(String),
    sides,
    totalDiff: sides.Y.total - sides.X.total,
    perOpponent,
    changed,
  };
}
