// BotArena UI — five screens over the deterministic engine in engine.js.
import {
  BOTS, RULES, botById, playDuel, roundRobin, compareVersions,
  exportLog, importLog, hashLog, summarizeDuel,
} from "./engine.js";

const params = new URLSearchParams(location.search);
const shot = params.get("shot");
const shotSeed = params.get("seed") || "7";

const state = {
  tab: shot === "leaderboard" ? "leaderboard"
     : shot === "compare" ? "compare"
     : shot === "replay" ? "replay"
     : shot === "dev" ? "dev" : "arena",
  arena: { a: "taktik", b: "marge2", seed: shotSeed, log: null, step: 0, playing: false, timer: null },
  replay: { a: "taktik", b: "marge2", seed: shotSeed, log: null, step: 0, source: "seed" },
  compare: { x: "marge", y: "marge2", opponents: ["sprint", "taktik", "falke"] },
  devMsg: "", devMsgOk: true,
};
state.arena.log = playDuel(state.arena.a, state.arena.b, state.arena.seed);
state.replay.log = playDuel(state.replay.a, state.replay.b, state.replay.seed);
if (shot === "arena" || shot === "replay") {
  state.arena.step = 17; // mid-duel, bids revealed (a tie-break order on seed 7)
  state.replay.step = 17;
}

const $app = document.getElementById("app");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nameV = (b) => (b.name.endsWith(b.version) ? b.name : `${b.name} v${b.version}`);
const botOptions = (sel) => BOTS.map((b) =>
  `<option value="${b.id}"${b.id === sel ? " selected" : ""}>${esc(nameV(b))}</option>`).join("");

// step 0 = before order 1; step k (1..60) = order k revealed. Playing 2 = seats swapped.
function viewAt(log, step) {
  const playing = step > 30 ? 2 : 1;
  const idx = step === 0 ? 0 : (step - 1) % 30;
  const p = log.playings[playing - 1];
  const entry = p.entries[idx];
  const revealed = step > 0;
  const prev = idx > 0 ? p.entries[idx - 1] : null;
  const score = revealed ? entry.scoreAfter : { A: 0, B: 0 };
  const cap = revealed ? entry.capacityAfter : { A: RULES.startCapacity, B: RULES.startCapacity };
  // duel totals so far: finished playing 1 (if in playing 2) + current playing
  const totals = {};
  for (const id of [log.botA, log.botB]) {
    let t = 0;
    if (playing === 2) t += log.playings[0].scores[log.playings[0].seatA === id ? "A" : "B"];
    t += score[p.seatA === id ? "A" : "B"];
    totals[id] = t;
  }
  return { playing, idx, p, entry, revealed, score, cap, totals, prev };
}

function seedStrip(log, note) {
  return `<div class="seedstrip">
    <div><div class="lab">SEED</div><div class="big">${esc(log.seed)}</div></div>
    <div><div class="lab">DUEL LOG HASH</div><div class="big hash">#${esc(log.hash)}</div></div>
    <div class="note">${note}</div>
  </div>`;
}

const RULE_CHIPS = `<div class="rules">
  <span class="chip"><b>30</b> orders</span>
  <span class="chip"><b>24</b> capacity each</span>
  <span class="chip">cost <b>3 / unit</b></span>
  <span class="chip"><b>cost &lt; bid ≤ ceiling</b></span>
  <span class="chip"><b>lowest</b> valid bid wins</span>
  <span class="chip">tie → <b>seat A</b></span>
  <span class="chip">played <b>twice, seats swapped</b></span>
</div>`;

// Full-duel summary for a bot (both playings); imported logs may lack one.
const duelStat = (log, botId) => (log.summary ?? summarizeDuel(log))[botId];
const statText = (s) => `<b>${s.ordersWon}</b> orders won · <b>${s.profitPerUnit.toFixed(2)}</b> profit / unit`;

function botCard(log, v, seat) {
  const bot = botById(seat === "A" ? v.p.seatA : v.p.seatB);
  const e = v.entry;
  const bid = e.bids[seat];
  const isWinner = v.revealed && e.winnerSeat === seat;
  let bidHtml, verdict;
  if (!v.revealed) {
    bidHtml = `<div class="bid pass">hidden</div>`;
    verdict = `<div class="verdict">sealed bid…</div>`;
  } else if (bid.bid === null) {
    bidHtml = `<div class="bid pass">PASS</div>`;
    verdict = `<div class="verdict lose">${esc(bid.reason)}</div>`;
  } else {
    bidHtml = `<div class="bid${bid.valid ? "" : " invalid"}">${bid.bid}</div>`;
    verdict = isWinner
      ? `<div class="verdict win">✓ wins · profit ${bid.bid} − ${e.cost} = +${e.profit}</div>`
      : bid.valid
        ? `<div class="verdict lose">${e.tieBreak ? "equal bid — seat A priority wins" : "valid, but not lowest"}</div>`
        : `<div class="verdict bad">✗ ${esc(bid.reason)}</div>`;
  }
  const cap = v.cap[seat];
  const ticks = Array.from({ length: RULES.startCapacity }, (_, i) =>
    `<i class="${i < cap ? "full" : "spent"}"></i>`).join("");
  return `<div class="botcard${isWinner ? " winner" : ""}" style="--c:${bot.color}">
    <span class="seat">SEAT <b>${seat}</b>${seat === "A" ? " · TIE PRIORITY" : ""}</span>
    <h2 style="color:${bot.color}">${esc(bot.name)}</h2>
    <div class="tag">v${bot.version} · ${esc(bot.tagline)}</div>
    <div class="scorerow">
      <div class="score"><small>SCORE · PLAYING ${v.playing}</small>${v.score[seat]}</div>
      <div class="bidbox"><div class="lab">HIDDEN BID</div>${bidHtml}</div>
    </div>
    ${verdict}
    <div class="caplab"><span>CAPACITY LEFT</span><b>${cap} / ${RULES.startCapacity}</b></div>
    <div class="capbar">${ticks}</div>
    <div class="statline"><span>DUEL TOTAL</span>${statText(duelStat(log, bot.id))}</div>
  </div>`;
}

function orderCard(v) {
  const e = v.entry;
  const units = "▰".repeat(e.size) + "▱".repeat(5 - e.size);
  let banner;
  if (!v.revealed) banner = `<div class="banner none">Both bots bid blind — reveal order ${e.orderIndex}</div>`;
  else if (!e.winnerSeat) banner = `<div class="banner none">No valid bid → order unassigned</div>`;
  else if (e.tieBreak) banner = `<div class="banner tie">TIE ${e.bids.A.bid} = ${e.bids.B.bid} → SEAT A WINS · +${e.profit}</div>`;
  else {
    const w = botById(e.winnerBotId);
    banner = `<div class="banner">${esc(w.name)} (seat ${e.winnerSeat}) wins · +${e.profit} profit</div>`;
  }
  return `<div class="ordercard">
    <div class="ord">ORDER <b>${e.orderIndex} / 30</b> · PLAYING ${v.playing} / 2${v.playing === 2 ? " · SEATS SWAPPED" : ""}</div>
    <div class="units">${units}</div>
    <div class="ordernums">
      <div>${e.size}<small>UNITS NEEDED</small></div>
      <div>${e.ceiling}<small>PRICE CEILING</small></div>
    </div>
    <div class="math">cost = 3 × ${e.size} = <b>${e.cost}</b> · bid must be <b>${e.cost + 1}–${e.ceiling}</b></div>
    ${banner}
  </div>`;
}

function progress(log, step, action) {
  const rows = log.playings.map((p, pi) => {
    const dots = p.entries.map((e, i) => {
      const s = pi * 30 + i + 1;
      const winner = e.winnerBotId ? botById(e.winnerBotId) : null;
      const bg = winner ? winner.color : "#3a2340";
      return `<i data-action="${action}" data-step="${s}" title="Playing ${pi + 1} order ${i + 1}"
        class="${s === step ? "cur" : ""}${s > step ? " future" : ""}" style="background:${bg}"></i>`;
    }).join("");
    return `<div class="plab"><span>PLAYING ${pi + 1} · seat A = <b>${esc(botById(p.seatA).name)}</b> · seat B = <b>${esc(botById(p.seatB).name)}</b></span>
      <span>${p.scores.A} : ${p.scores.B}</span></div><div class="dots">${dots}</div>`;
  }).join('<div style="height:4px"></div>');
  return `<div class="progress">${rows}</div>`;
}

function stepControls(prefix, step, playing) {
  return `<button class="btn" data-action="${prefix}-back" ${step <= 0 ? "disabled" : ""}>◀ Step back</button>
    ${playing !== undefined ? `<button class="btn primary" data-action="${prefix}-play">${playing ? "⏸ Pause" : "▶ Play"}</button>` : ""}
    <button class="btn" data-action="${prefix}-fwd" ${step >= 60 ? "disabled" : ""}>Step forward ▶</button>
    <span class="chip">step <b>${step} / 60</b></span>`;
}

// ---------- Arena ----------
function arenaScreen() {
  const A = state.arena, log = A.log, v = viewAt(log, A.step);
  const done = A.step >= 60;
  return `
  ${seedStrip(log, `same seed + same bots<br>= <b>identical duel, every time</b>`)}
  <div class="controls">
    <label>BOT A</label><select id="arena-a">${botOptions(A.a)}</select>
    <label>BOT B</label><select id="arena-b">${botOptions(A.b)}</select>
    <label>SEED</label><input type="number" id="arena-seed" value="${esc(A.seed)}">
    <button class="btn primary" data-action="arena-new">New duel</button>
    ${stepControls("arena", A.step, A.playing)}
  </div>
  ${RULE_CHIPS}
  <div class="stage">${botCard(log, v, "A")}${orderCard(v)}${botCard(log, v, "B")}</div>
  <div class="totalstrip">
    <span style="color:${botById(log.botA).color}">${esc(botById(log.botA).name)}</span>
    <span class="tot">${v.totals[log.botA]} : ${v.totals[log.botB]}</span>
    <span style="color:${botById(log.botB).color}">${esc(botById(log.botB).name)}</span>
    <span>${done ? "🏆 " + esc(log.result) : "duel total so far (both playings)"}</span>
  </div>
  ${progress(log, A.step, "arena-goto")}`;
}

// ---------- Replay ----------
function replayScreen() {
  const R = state.replay, log = R.log, v = viewAt(log, R.step);
  const hashOk = hashLog(log) === log.hash;
  return `
  ${seedStrip(log, `replay: <b>${R.source === "import" ? "imported JSON log" : "seed " + esc(log.seed)}</b> ·
    hash <b>${hashOk ? "✓ verified" : "✗ MISMATCH"}</b><br>final: <b>${esc(log.result)}</b>`)}
  <div class="controls">
    <label>BOT A</label><select id="replay-a">${botOptions(R.a)}</select>
    <label>BOT B</label><select id="replay-b">${botOptions(R.b)}</select>
    <label>SEED</label><input type="number" id="replay-seed" value="${esc(R.seed)}">
    <button class="btn primary" data-action="replay-open">Open replay</button>
    ${stepControls("replay", R.step)}
  </div>
  ${RULE_CHIPS}
  <div class="stage">${botCard(log, v, "A")}${orderCard(v)}${botCard(log, v, "B")}</div>
  <div class="why"><h3>WHY THIS ORDER? · PLAYING ${v.playing} · ORDER ${v.entry.orderIndex} / 30</h3>
    <p>${v.revealed ? esc(v.entry.why) : "Step forward to reveal the first order."}</p>
    <div class="whystats">Duel summary — <span style="color:${botById(log.botA).color}">${esc(botById(log.botA).name)}</span>: ${statText(duelStat(log, log.botA))}
      · <span style="color:${botById(log.botB).color}">${esc(botById(log.botB).name)}</span>: ${statText(duelStat(log, log.botB))}</div></div>
  ${progress(log, R.step, "replay-goto")}`;
}

// ---------- Leaderboard ----------
function leaderboardScreen() {
  const lb = roundRobin();
  const maxPts = lb.rows[0].points;
  const rows = lb.rows.map((r, i) => {
    const bot = botById(r.botId);
    return `<div class="lbrow${i === 0 ? " first" : ""}">
      <div class="rank">${i + 1}</div>
      <div><div class="lbname" style="color:${bot.color}">${i === 0 ? "👑 " : ""}${esc(nameV(bot))}</div>
        <small style="color:var(--muted);font-weight:700">${esc(bot.tagline)}</small>
        <div class="bar"><i style="width:${(r.points / maxPts) * 100}%;background:${bot.color}"></i></div></div>
      <div class="wdl">${r.wins}W · ${r.draws}D · ${r.losses}L<small>${r.played} DUELS</small></div>
      <div class="avg">${r.avgScore.toFixed(1)}<small>AVG SCORE / DUEL</small></div>
      <div class="pts">${r.points}<small>LEAGUE POINTS</small></div>
    </div>`;
  }).join("");
  return `<h1 class="screen">🏆 Leaderboard</h1>
  <div class="sub"><b>${lb.duels} duels</b> · round-robin, every pair in <b>both seat orders</b> ·
    seeds <b>${lb.seeds.join(" · ")}</b> · league points <b>win 3 · draw 1 · loss 0</b> ·
    each duel = 30 orders × 2 playings, seats swapped</div>
  ${rows}
  <div class="sub" style="margin-top:6px">Deterministic — same table every run. Capacity (24) is the scarce resource, not orders (30): patient margin bots win.</div>`;
}

// ---------- Version comparison ----------
function compareScreen() {
  const C = state.compare;
  const cmp = compareVersions(C.x, C.y, C.opponents);
  const bx = botById(C.x), by = botById(C.y);
  const yBetter = cmp.totalDiff >= 0;
  const oppRows = cmp.perOpponent.map((r) => {
    const opp = botById(r.opponentId);
    return `<div class="vsrow">
      <div>vs <span style="color:${opp.color}">${esc(opp.name)}</span>
        <span style="color:var(--muted);font-size:16px">· seeds ${cmp.seeds.join(", ")}</span></div>
      <div class="num">${r.xTotal}<small>${esc(nameV(bx))}</small></div>
      <div class="num">${r.yTotal}<small>${esc(nameV(by))}</small></div>
      <div class="num" style="color:${r.diff >= 0 ? "var(--good)" : "var(--bad)"}">${r.diff >= 0 ? "+" : ""}${r.diff}<small>DIFF</small></div>
    </div>`;
  }).join("");
  const changed = cmp.changed.slice(0, 4).map((c) => {
    const opp = botById(c.opponentId);
    const fmt = (outcome, bid, profit) =>
      outcome === "won" ? `won +${profit} (bid ${bid})` : outcome === "lost" ? `lost (bid ${bid ?? "pass"})` : `unassigned (bid ${bid ?? "pass"})`;
    return `<div class="chrow">vs <b>${esc(opp.name)}</b> · seed <b>${c.seed}</b> · playing ${c.playing} · order <b>#${c.orderIndex}</b>
      (${c.size} units, ceiling ${c.ceiling})<br>
      v${bx.version}: ${fmt(c.xOutcome, c.xBid, c.xProfit)} → v${by.version}: ${fmt(c.yOutcome, c.yBid, c.yProfit)}
      <span class="${c.profitDiff >= 0 ? "gain" : "loss"}">(${c.profitDiff >= 0 ? "+" : ""}${c.profitDiff})</span></div>`;
  }).join("");
  const oppChecks = BOTS.filter((b) => b.id !== C.x && b.id !== C.y).map((b) =>
    `<label style="font-size:16px;letter-spacing:0;color:var(--ink)">
      <input type="checkbox" class="opp-check" value="${b.id}"${C.opponents.includes(b.id) ? " checked" : ""}>
      <span style="color:${b.color};font-weight:900">${esc(b.name)}</span></label>`).join("");
  return `<h1 class="screen">Version comparison</h1>
  <div class="controls">
    <label>VERSION X</label><select id="cmp-x">${botOptions(C.x)}</select>
    <label>VERSION Y</label><select id="cmp-y">${botOptions(C.y)}</select>
    <label>OPPONENTS</label>${oppChecks}
  </div>
  <div class="diffbanner">
    <div class="diff">${cmp.totalDiff >= 0 ? "+" : ""}${cmp.totalDiff}</div>
    <div class="who">${esc(nameV(by))} ${yBetter ? "beats" : "trails"} ${esc(nameV(bx))}
      <small>same ${C.opponents.length} opponents · same seeds ${cmp.seeds.join(", ")} · totals ${cmp.sides.X.total} → ${cmp.sides.Y.total} ·
      records ${cmp.sides.X.wins}W/${cmp.sides.X.draws}D/${cmp.sides.X.losses}L → ${cmp.sides.Y.wins}W/${cmp.sides.Y.draws}D/${cmp.sides.Y.losses}L</small></div>
  </div>
  ${oppRows}
  <h2 class="sec">Orders where the result changed <small>· ${cmp.changed.length} changed orders in total, biggest swings first</small></h2>
  <div class="changed">${changed}</div>`;
}

// ---------- Developer ----------
function devScreen() {
  const log = state.arena.log;
  return `<h1 class="screen">Developer</h1>
  <div class="sub">Write a bot as one JavaScript function. It sees only what the rules allow —
    the order, its own remaining capacity, and how many orders are left — and returns a bid or passes.</div>
  <div class="devgrid">
    <div>
      <div class="devcard"><h2 class="sec" style="margin-top:0">Bot interface</h2>
      <pre><span class="c">// create(ctx) is called once per playing;</span>
<span class="c">// ctx = { seed, playing, seat } for seeded bots.</span>
<span class="k">export const</span> myBot = {
  id: <span class="k">"mybot"</span>, name: <span class="k">"MyBot"</span>, version: <span class="k">"1.0"</span>,
  create(ctx) {
    <span class="k">return</span> (state) =&gt; {
      <span class="c">// state = { orderIndex, ordersLeft,</span>
      <span class="c">//   size, ceiling, cost, capacity }</span>
      <span class="k">if</span> (state.capacity &lt; state.size) <span class="k">return null</span>; <span class="c">// pass</span>
      <span class="k">if</span> (state.ceiling - state.cost &lt; 4) <span class="k">return null</span>;
      <span class="k">return</span> state.cost + 4; <span class="c">// integer bid</span>
    };
  },
};</pre>
      <p style="margin-top:12px">A bid is <b>valid</b> only if it is an integer, <b>&gt; cost</b> (3 × size),
      <b>≤ ceiling</b>, and you have the capacity. Lowest valid bid wins; equal bids go to <b>seat A</b>.
      Invalid bids and passes are recorded in the duel log with their reason — open the Replay tab to see them.</p></div>
      <div class="devcard"><h2 class="sec" style="margin-top:0">Add your bot</h2>
      <ul>
        <li>Add an entry like the one above to <b>BOTS</b> in <b>game/src/engine.js</b>.</li>
        <li>It instantly appears in Arena, Replay, Leaderboard and Compare.</li>
        <li>Never use <b>Math.random()</b> or <b>Date</b> — seed your own RNG from
            <b>ctx.seed</b> (see Zufall-fix) or replays stop being deterministic.</li>
        <li>Tip from the leaderboard: capacity (24) is scarcer than orders (30).
            Profit <b>per capacity unit</b> beats raw volume.</li>
      </ul></div>
    </div>
    <div>
      <div class="devcard"><h2 class="sec" style="margin-top:0">Export duel log (JSON)</h2>
      <p>Current arena duel: <b>${esc(botById(log.botA).name)} vs ${esc(botById(log.botB).name)}</b>,
        seed <b>${esc(log.seed)}</b>, hash <b>#${esc(log.hash)}</b>. The log contains every order,
        both bids, validity reasons, capacities, scores and the why-explanation.</p>
      <div class="controls">
        <button class="btn primary" data-action="dev-download">⬇ Download JSON</button>
        <button class="btn" data-action="dev-fill">Show in box</button>
      </div>
      <textarea id="dev-json" placeholder="Duel log JSON appears here — or paste one to import."></textarea>
      <h2 class="sec">Import &amp; replay</h2>
      <div class="controls">
        <button class="btn primary" data-action="dev-import">Import pasted log → Replay</button>
        <label class="btn" style="cursor:pointer">Import from file
          <input type="file" id="dev-file" accept=".json,application/json" class="hidden"></label>
      </div>
      <div class="msg ${state.devMsgOk ? "ok" : "err"}">${esc(state.devMsg)}</div>
      <p>Import re-computes the log hash. If it matches the stored hash, the log is
        bit-for-bit the duel that was played — seed <b>+</b> hash identify a duel completely.</p>
      </div>
    </div>
  </div>`;
}

// ---------- shell + events ----------
const TABS = [["arena", "⚔ Arena"], ["replay", "↺ Replay"], ["leaderboard", "🏆 Leaderboard"],
              ["compare", "⇄ Compare"], ["dev", "</> Developer"]];

function render() {
  const screen = { arena: arenaScreen, replay: replayScreen, leaderboard: leaderboardScreen,
                   compare: compareScreen, dev: devScreen }[state.tab]();
  $app.innerHTML = `<header>
      <div class="logo">BOT<span>ARENA</span><small>REPLAYABLE DUEL ARENA FOR AUTONOMOUS BOTS</small></div>
      <nav>${TABS.map(([id, label]) =>
        `<button data-action="tab" data-tab="${id}" class="${state.tab === id ? "on" : ""}">${label}</button>`).join("")}</nav>
    </header>${screen}`;
  bind();
}

function stopPlay() {
  state.arena.playing = false;
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null;
}

function bind() {
  const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
  on("arena-a", "change", (e) => { state.arena.a = e.target.value; });
  on("arena-b", "change", (e) => { state.arena.b = e.target.value; });
  on("replay-a", "change", (e) => { state.replay.a = e.target.value; });
  on("replay-b", "change", (e) => { state.replay.b = e.target.value; });
  on("cmp-x", "change", (e) => { state.compare.x = e.target.value; render(); });
  on("cmp-y", "change", (e) => { state.compare.y = e.target.value; render(); });
  document.querySelectorAll(".opp-check").forEach((el) => el.addEventListener("change", () => {
    state.compare.opponents = [...document.querySelectorAll(".opp-check:checked")].map((c) => c.value);
    if (state.compare.opponents.length === 0) state.compare.opponents = ["sprint"];
    render();
  }));
  on("dev-file", "change", async (e) => {
    const file = e.target.files[0];
    if (file) doImport(await file.text());
  });
}

function doImport(text) {
  try {
    const { log, hashOk, recomputedHash } = importLog(text);
    state.replay.log = log;
    state.replay.step = 0;
    state.replay.source = "import";
    state.replay.a = log.botA; state.replay.b = log.botB; state.replay.seed = log.seed;
    state.devMsg = hashOk
      ? `Imported ✓ hash #${log.hash} verified — opening in Replay.`
      : `Imported, but hash mismatch: stored #${log.hash}, recomputed #${recomputedHash}. Log may be edited.`;
    state.devMsgOk = hashOk;
    state.tab = "replay";
  } catch (err) {
    state.devMsg = "Import failed: " + err.message;
    state.devMsgOk = false;
  }
  render();
}

$app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const a = el.dataset.action;
  const A = state.arena, R = state.replay;
  if (a === "tab") { stopPlay(); state.tab = el.dataset.tab; }
  else if (a === "arena-new") {
    stopPlay();
    A.seed = document.getElementById("arena-seed").value || "7";
    A.log = playDuel(A.a, A.b, A.seed); A.step = 0;
  }
  else if (a === "arena-fwd") { stopPlay(); A.step = Math.min(60, A.step + 1); }
  else if (a === "arena-back") { stopPlay(); A.step = Math.max(0, A.step - 1); }
  else if (a === "arena-goto") { stopPlay(); A.step = Number(el.dataset.step); }
  else if (a === "arena-play") {
    if (A.playing) stopPlay();
    else {
      if (A.step >= 60) A.step = 0;
      A.playing = true;
      A.timer = setInterval(() => {
        A.step = Math.min(60, A.step + 1);
        if (A.step >= 60) stopPlay();
        render();
      }, 850);
    }
  }
  else if (a === "replay-open") {
    R.seed = document.getElementById("replay-seed").value || "7";
    R.log = playDuel(R.a, R.b, R.seed); R.step = 0; R.source = "seed";
  }
  else if (a === "replay-fwd") R.step = Math.min(60, R.step + 1);
  else if (a === "replay-back") R.step = Math.max(0, R.step - 1);
  else if (a === "replay-goto") R.step = Number(el.dataset.step);
  else if (a === "dev-download") {
    const blob = new Blob([exportLog(state.arena.log)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `botarena-duel-seed${state.arena.log.seed}-${state.arena.log.hash}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
    state.devMsg = "Downloaded duel log JSON."; state.devMsgOk = true;
  }
  else if (a === "dev-fill") {
    render();
    document.getElementById("dev-json").value = exportLog(state.arena.log);
    return;
  }
  else if (a === "dev-import") {
    doImport(document.getElementById("dev-json").value);
    return;
  }
  render();
});

document.addEventListener("keydown", (e) => {
  if (e.target.matches("input,select,textarea")) return;
  const cur = state.tab === "arena" ? state.arena : state.tab === "replay" ? state.replay : null;
  if (!cur) return;
  if (e.key === "ArrowRight") cur.step = Math.min(60, cur.step + 1);
  else if (e.key === "ArrowLeft") cur.step = Math.max(0, cur.step - 1);
  else return;
  render();
});

render();
