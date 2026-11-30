#!/usr/bin/env node
// A league of strong bot variants (docs/strongbot.md): bot games at mixed
// tables, rated together, with what happened in the games counted. Free: no
// Claude involved.
//
//   npm run league -- play   --out DIR [--pool FILE] [--games 200] [--players 2,3,4,5,6] [--seed 1] [--jobs 8] [--costs reduced]
//   npm run league -- duel   --out DIR --a NAME --b NAME [same options]      one NAME among seats of the other
//   npm run league -- evolve --out DIR [--generations 5] [--keep 4] [--size 8] [same options, games a generation]
//   npm run league -- report DIR
//   npm run league -- compare DIR1 DIR2
//
// A pool is a JSON file of variants by name, each the numbers it changes from
// TUNE (src/strongbot.ts). A run's games depend only on its pool, players and
// seed, so a run stopped halfway goes on where it was, and two runs on the
// same seeds play the same maps.

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { benchGame } from './botbench.ts';
import { gameStats, type GameStats } from './playtest/stats.ts';
import { placesFrom, rate } from './playtest/rating.ts';
import { type Rng, next, pick, shuffle } from './rng.ts';
import { TUNE } from './strongbot.ts';
import { BEASTS, FAUNA } from './data.ts';

export type Pool = Record<string, Partial<typeof TUNE>>;
interface Table { game: number; seed: number; seats: string[]; reduced?: boolean /* costs */ }
/** A finished table: what happened, as plain numbers. */
export interface Played extends Table { winner: number | null; points: number[]; n: Record<string, number>; curve: Record<string, number[]> }

const here = import.meta.dirname;
const DEFAULT_POOL = join(here, 'strongbots.json');
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : NaN);

// ---------- pools ----------

export function readPool(file: string): Pool {
  const pool = JSON.parse(readFileSync(file, 'utf8')) as Pool;
  for (const [name, tune] of Object.entries(pool)) {
    for (const [k, v] of Object.entries(tune)) if (!(k in TUNE) || typeof v !== 'number') throw new Error(`${file}: ${name} has no number ${k} to change (see TUNE in src/strongbot.ts).`);
  }
  return pool;
}

// The numbers evolve changes: how it plays, not how long it waits, talks or thinks.
const SHARES = ['OTHERS_FIGHT', 'SPARE', 'RES_END', 'DRAGON_DIM'];
const FIXED = ['OFFER_WAIT_MS', 'SIMS', 'TALK_PER_ROUND'];
export const TUNABLE = (Object.keys(TUNE) as (keyof typeof TUNE)[]).filter((k) => !FIXED.includes(k));

/** A variant near `tune`: about half its numbers nudged, each by about a fifth. */
export function nudge(tune: Pool[string], rng: Rng): Pool[string] {
  const out = { ...tune };
  const some = TUNABLE.filter(() => next(rng) < 0.5);
  for (const k of some.length ? some : [pick(rng, TUNABLE)]) {
    const z = Math.sqrt(-2 * Math.log(1 - next(rng))) * Math.cos(2 * Math.PI * next(rng));
    const was = out[k] ?? TUNE[k];
    // A number that's 0, off, is turned on a little.
    const x = was > 0 ? was * Math.exp(0.2 * z) : 0.1 * Math.abs(z);
    out[k] = Number((SHARES.includes(k) ? Math.min(0.95, x) : x).toPrecision(3));
  }
  return out;
}

// ---------- tables ----------

/** Who sits where: every variant dealt about as often, no variant twice at a table while there are enough of them. */
export function tables(names: string[], games: number, players: number[], seed: number): Table[] {
  const rng: Rng = { state: seed * 7919 + 13 };
  let deck: string[] = [];
  const draw = (at: string[]) => {
    for (;;) {
      const i = deck.findIndex((n) => !at.includes(n) || new Set(at).size === names.length);
      if (i >= 0) return deck.splice(i, 1)[0];
      deck.push(...shuffle(rng, [...names]));
    }
  };
  return Array.from({ length: games }, (_, game) => {
    const seats: string[] = [];
    while (seats.length < players[game % players.length]) seats.push(draw(seats));
    return { game, seed: seed + game, seats: shuffle(rng, seats) };
  });
}

/** One `a` among seats of `b`, in each seat equally often. */
export function duelTables(a: string, b: string, games: number, players: number[], seed: number): Table[] {
  return Array.from({ length: games }, (_, game) => {
    const n = players[game % players.length];
    const at = Math.floor(game / players.length) % n;
    return { game, seed: seed + game, seats: Array.from({ length: n }, (_, p) => (p === at ? a : b)) };
  });
}

// ---------- what happened in a game ----------

const TOP = ['cinderkeep', 'titans_throne'];

export function digest(s: GameStats): Pick<Played, 'n' | 'curve'> {
  const seats = s.seats.length;
  const at = (round: number) => s.points[round - 1];
  // Whether the leader after `round` went on to win, shared between players level.
  const leaderWon = (round: number) => {
    const pub = at(round)?.map((x) => x.public);
    if (!pub) return NaN;
    const led = pub.flatMap((x, p) => (x === Math.max(...pub) ? [p] : []));
    return s.winner !== null && led.includes(s.winner) ? 1 / led.length : 0;
  };
  const land = s.land!.built.map((b) => b / s.land!.hexes);
  const filled = (share: number) => { const i = land.findIndex((x) => x >= share); return i < 0 ? NaN : i + 1; };
  const first = (hit: (round: number) => boolean) => { const i = s.points.findIndex((_, r) => hit(r)); return i < 0 ? NaN : i + 1; };
  const all = (c: Record<string, number[]>, keys?: (k: string) => boolean) => sum(Object.entries(c).filter(([k]) => !keys || keys(k)).flatMap(([, v]) => v));
  const cleared = (names: object) => all(Object.fromEntries(Object.entries(s.fauna).map(([k, v]) => [k, v.cleared])), (k) => k in names);
  const order = s.seats.map((x) => x.final).sort((x, y) => y - x);
  const leader = s.points.map((r) => { const pub = r.map((x) => x.public), top = Math.max(...pub); return pub.filter((x) => x === top).length > 1 ? -1 : pub.indexOf(top); }).filter((p) => p >= 0);
  const raids = Object.entries(s.raids.targets);
  const win = s.winner === null ? null : s.points.at(-1)![s.winner];
  const n: Record<string, number> = {
    'rounds': s.rounds,
    'land built on at the end, %': 100 * land.at(-1)!,
    'round half the land is built on': filled(0.5),
    'round 75% of the land is built on': filled(0.75),
    'round 90% of the land is built on': filled(0.9),
    'winner: points': s.winner === null ? NaN : s.seats[s.winner].final,
    'winner: from buildings': win?.buildings ?? NaN,
    'winner: from titles': win?.titles ?? NaN,
    'winner: from great beasts': win?.beasts ?? NaN,
    'winner: from raids': win?.raids ?? NaN,
    'winner: from Secret Hoards': s.winner === null ? NaN : s.seats[s.winner].hidden,
    'winner: lead over 2nd': order[0] - order[1],
    'winner: lead over last': order[0] - order.at(-1)!,
    'leader at round 6 wins, %': 100 * leaderWon(6),
    'leader at round 10 wins, %': 100 * leaderWon(10),
    'changes of leader': leader.filter((p, i) => i > 0 && p !== leader[i - 1]).length,
    'title changes': s.titles.length,
    'round of the first title': s.titles[0]?.round ?? NaN,
    'round of the first young dragon': first((r) => s.stages![r].some((x) => x[2] + x[3] > 0)),
    'round of the first adult': first((r) => s.stages![r].some((x) => x[3] > 0)),
    'raids held': sum(raids.map(([, v]) => v.chosen)),
    'raids that fell': sum(raids.map(([, v]) => v.fell)),
    'top kingdoms that fell': sum(raids.filter(([k]) => TOP.includes(k)).map(([, v]) => v.fell)),
    'fauna cleared': cleared(FAUNA),
    'great beasts slain': cleared(BEASTS),
    'trades between players': sum(s.trades.accepted) / 2,
    'a seat: buildings': all(s.built, (k) => k !== 'tower_floor') / seats,
    'a seat: tower floors': all(s.built, (k) => k === 'tower_floor') / seats,
    'a seat: Workshops': all(s.upgraded, (k) => k === 'workshop') / seats,
    'a seat: Workshops as projects': all(s.projects, (k) => k === 'workshop') / seats,
    'a seat: dragons hatched': all(s.hatched) / seats,
    'a seat: adults at the end': mean(s.stages!.at(-1)!.map((x) => x[3])),
    'a seat: action cards played': all(s.played) / seats,
    'a seat: raids joined': sum(s.raids.joined) / seats,
    'a seat: raid gold': sum(s.raids.gold) / seats,
    'a seat: merchant trades': sum(s.bank.trades) / seats,
    'a seat: resources made in all': sum(s.made!.flat()) / seats,
  };
  const curve = {
    'resources made, a seat': s.made!.map(mean),
    'land built on, %': land.map((x) => 100 * x),
    'points, leader': s.points.map((r) => Math.max(...r.map((x) => x.public))),
    'points, average seat': s.points.map((r) => mean(r.map((x) => x.public))),
    'dragon power, a seat': s.power!.slice(1).map(mean),
    'adults, a seat': s.stages!.map((r) => mean(r.map((x) => x[3]))),
  };
  return { n, curve };
}

// ---------- playing ----------

function playTable(t: Table, pool: Pool): Played {
  const r = benchGame(t.seats.map((name) => ({ name, tune: pool[name] })), t.seed, 60, t.reduced);
  const s = gameStats(r.game, { seats: t.seats.map((model) => ({ model })) }, `game ${t.game}`);
  if (s.check.length) throw new Error(`game ${t.game}: ${s.check.join('; ')}`);
  return { ...t, winner: r.winner, points: r.points, ...digest(s) };
}

/** A digest of the rules and bot played with, so one run never mixes two builds. */
const built = () => createHash('sha1').update(readFileSync(join(here, '../rust/board_lite.wasm'))).digest('hex').slice(0, 12);

/** Plays what's left of `todo` into DIR/games.jsonl and returns every game, in order. */
export async function run(dir: string, pool: Pool, todo: Table[], jobs: number): Promise<Played[]> {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'games.jsonl'), info = join(dir, 'run.json');
  const mine = JSON.stringify({ rules: built(), pool, tune: TUNE, tables: createHash('sha1').update(JSON.stringify(todo)).digest('hex').slice(0, 12) }, null, 2);
  if (existsSync(info) && readFileSync(info, 'utf8') !== mine) throw new Error(`${dir} holds another run (other rules, variants or tables): use another --out.`);
  writeFileSync(info, mine);
  const games = existsSync(file) ? readFileSync(file, 'utf8').split('\n').flatMap((l): Played[] => { try { return [JSON.parse(l)]; } catch { return []; } }) : [];
  // A line cut off by a stop is dropped, and its game played again.
  writeFileSync(file, games.map((g) => `${JSON.stringify(g)}\n`).join(''));
  const done = new Set(games.map((g) => g.game));
  const left = todo.filter((t) => !done.has(t.game));
  await new Promise<void>((ok, fail) => {
    let open = 0, failed = false;
    const workers: Worker[] = [];
    const stop = (e: unknown) => { failed = true; for (const w of workers) void w.terminate(); fail(e); };
    const n = Math.min(jobs, left.length);
    if (!n) ok();
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL(import.meta.url));
      workers.push(w);
      open++;
      const give = () => { const t = left.shift(); if (t) w.postMessage({ t, pool }); else { void w.terminate(); if (--open === 0 && !failed) ok(); } };
      w.on('error', stop);
      w.on('message', (g: Played) => {
        games.push(g);
        appendFileSync(file, `${JSON.stringify(g)}\n`);
        if (process.stderr.isTTY) process.stderr.write(`\r${games.length}/${todo.length}`);
        give();
      });
      give();
    }
  });
  if (process.stderr.isTTY) process.stderr.write('\r');
  return games.sort((a, b) => a.game - b.game);
}

if (!isMainThread) parentPort?.on('message', ({ t, pool }: { t: Table; pool: Pool }) => parentPort!.postMessage(JSON.parse(JSON.stringify(playTable(t, pool)))));

// ---------- reports ----------

// JSON has no NaN: a number a game doesn't have is null once read back.
const has = (x: number | null | undefined): x is number => x !== null && x !== undefined && !Number.isNaN(x);
const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.round(q * (s.length - 1))]; };
const f1 = (x: number) => (Number.isNaN(x) ? '-' : x.toFixed(1));

/** A variant's wins against what its seats would win by chance, and the 95% range of the ratio. */
export function winShare(games: Played[], name: string): { games: number; wins: number; share: number; range: number } {
  const over = games.filter((g) => g.winner !== null && g.seats.includes(name));
  const p = over.map((g) => g.seats.filter((s) => s === name).length / g.seats.length);
  const wins = over.filter((g) => g.seats[g.winner!] === name).length;
  return { games: over.length, wins, share: wins / sum(p), range: (1.96 * Math.sqrt(sum(p.map((x) => x * (1 - x))))) / sum(p) };
}

export const ratings = (games: Played[]) =>
  rate(games.filter((g) => g.winner !== null).map((g) => { const places = placesFrom(g.points, g.winner!); return { seats: g.seats.map((player, p) => ({ player, place: places[p] })) }; }));

const numbers = (games: Played[], k: string) => games.map((g) => g.n[k]).filter(has);
const sizes = (games: Played[]) => [...new Set(games.map((g) => g.seats.length))].sort((a, b) => a - b);

export function report(games: Played[], pool: Pool): string {
  const L: string[] = [];
  const unfinished = games.filter((g) => g.winner === null).length;
  L.push(`${games.length} games${unfinished ? `, ${unfinished} unfinished` : ''}.`, '', '## Variants', '');
  L.push('Rating: 1500 is the average seat. Win share: wins against what its seats would win by chance (1 = its fair share). Ranges are 95%.', '');
  L.push('| Variant | Rating | Games | Wins | Win share | Changes |', '|---|---|---|---|---|---|');
  for (const r of ratings(games)) {
    const w = winShare(games, r.player);
    L.push(`| ${r.player} | ${r.rating.toFixed(0)} ±${r.range.toFixed(0)} | ${w.games} | ${w.wins} | ${w.share.toFixed(2)} ±${w.range.toFixed(2)} | ${Object.entries(pool[r.player] ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'} |`);
  }
  const ps = sizes(games);
  L.push('', '## How games went', '', 'Averages a game; rounds also as the middle 80% of games.', '');
  L.push(`| | ${ps.map((p) => `${p}p`).join(' | ')} | All |`, `|---|${'---|'.repeat(ps.length + 1)}`);
  const groups = [...ps.map((p) => games.filter((g) => g.seats.length === p)), games];
  L.push(`| rounds, middle 80% | ${groups.map((gs) => `${quantile(numbers(gs, 'rounds'), 0.1)}–${quantile(numbers(gs, 'rounds'), 0.9)}`).join(' | ')} |`);
  for (const k of Object.keys(games[0].n)) L.push(`| ${k} | ${groups.map((gs) => cell(gs, k)).join(' | ')} |`);
  L.push('', '## Round by round', '', 'Averages over the games still going that round, while at least half are.', '');
  const rounds = Math.max(...games.map((g) => g.n.rounds));
  const going = (r: number) => games.filter((g) => g.n.rounds >= r);
  const cols = Array.from({ length: rounds }, (_, i) => i + 1).filter((r) => going(r).length * 2 >= games.length);
  L.push(`| | ${cols.join(' | ')} |`, `|---|${'---|'.repeat(cols.length)}`);
  for (const k of Object.keys(games[0].curve)) L.push(`| ${k} | ${cols.map((r) => f1(mean(going(r).map((g) => g.curve[k][r - 1])))).join(' | ')} |`);
  return `${L.join('\n')}\n`;
}

// The average; when some games never got there, how many did.
function cell(games: Played[], k: string): string {
  const xs = numbers(games, k);
  return `${f1(mean(xs))}${xs.length < games.length ? ` (${Math.round((100 * xs.length) / games.length)}% of games)` : ''}`;
}

export function compare(a: Played[], b: Played[]): string {
  const L = [`A: ${a.length} games. B: ${b.length} games. B − A with its 95% range; **bold** when the range leaves out 0.`, ''];
  const block = (title: string, x: Played[], y: Played[]) => {
    L.push(`## ${title}`, '', '| | A | B | B − A |', '|---|---|---|---|');
    const q = (gs: Played[]) => `${quantile(numbers(gs, 'rounds'), 0.1)}–${quantile(numbers(gs, 'rounds'), 0.9)}`;
    L.push(`| rounds, middle 80% | ${q(x)} | ${q(y)} | |`);
    for (const k of Object.keys(x[0].n)) {
      const u = numbers(x, k), v = numbers(y, k);
      const se = (zs: number[]) => { const m = mean(zs); return sum(zs.map((z) => (z - m) ** 2)) / (zs.length - 1) / zs.length; };
      const d = mean(v) - mean(u), range = 1.96 * Math.sqrt(se(u) + se(v));
      const text = Number.isNaN(d) ? '-' : `${d > 0 ? '+' : ''}${d.toFixed(1)}${Number.isNaN(range) ? '' : ` ±${range.toFixed(1)}`}`;
      L.push(`| ${k} | ${cell(x, k)} | ${cell(y, k)} | ${Math.abs(d) > range ? `**${text}**` : text} |`);
    }
    L.push('');
  };
  const ps = sizes(a).filter((p) => sizes(b).includes(p));
  for (const p of ps) block(`${p} players`, a.filter((g) => g.seats.length === p), b.filter((g) => g.seats.length === p));
  return `${L.join('\n')}\n`;
}

// ---------- CLI ----------

const load = (dir: string) => ({
  games: readFileSync(join(dir, 'games.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Played),
  pool: (JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')) as { pool: Pool }).pool,
});

async function main() {
  const [what, ...args] = process.argv.slice(2);
  const opt = (name: string, d: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : d; };
  const int = (name: string, d: number) => { const x = Number(opt(name, String(d))); if (!Number.isInteger(x) || x < 1) throw new Error(`--${name} takes a whole number from 1.`); return x; };
  if (what === 'report') return void process.stdout.write(report(load(args[0]).games, load(args[0]).pool));
  if (what === 'compare') return void process.stdout.write(compare(load(args[0]).games, load(args[1]).games));
  if (!['play', 'duel', 'evolve'].includes(what)) throw new Error('npm run league -- play | duel | evolve | report | compare (see docs/strongbot.md)');
  const out = opt('out', '');
  if (!out) throw new Error('--out DIR: where to keep the games.');
  const pool = readPool(opt('pool', DEFAULT_POOL));
  const games = int('games', 200), seed = int('seed', 1), jobs = int('jobs', Math.max(1, Math.floor(cpus().length / 2)));
  const players = opt('players', '2,3,4,5,6').split(',').map(Number);
  if (players.some((n) => !Number.isInteger(n) || n < 2 || n > 6)) throw new Error('--players takes player counts from 2 to 6, like 2,3,4.');
  const costs = opt('costs', 'normal');
  if (!['normal', 'reduced'].includes(costs)) throw new Error('--costs takes normal or reduced.');
  const priced = (ts: Table[]): Table[] => (costs === 'reduced' ? ts.map((t) => ({ ...t, reduced: true })) : ts);
  if (what === 'play') return void process.stdout.write(report(await run(out, pool, priced(tables(Object.keys(pool), games, players, seed)), jobs), pool));
  if (what === 'duel') {
    const [a, b] = [opt('a', ''), opt('b', '')];
    if (!pool[a] || !pool[b] || a === b) throw new Error('--a and --b: two variants in the pool.');
    return void process.stdout.write(report(await run(out, pool, priced(duelTables(a, b, games, players, seed)), jobs), pool));
  }
  // Evolve: each generation plays a league, keeps the best, and fills up with
  // variants near them. Every generation plays seeds of its own, and `base`
  // always plays, so there's something fixed to measure against. A variant is
  // rated on all its games so far, not the latest generation's alone: one
  // generation is mostly luck.
  const keep = int('keep', 4), size = int('size', 8);
  if (keep >= size) throw new Error('--keep must be less than --size.');
  const rng: Rng = { state: seed * 104729 };
  let now: Pool = { base: {}, ...pool };
  const all: Played[] = [];
  for (let gen = 1; gen <= int('generations', 5); gen++) {
    const played = await run(join(out, `gen${gen}`), now, priced(tables(Object.keys(now), games, players, seed + gen * 1_000_000)), jobs);
    all.push(...played);
    const ranked = ratings(all).filter((r) => now[r.player]);
    console.log(`Generation ${gen}: ${ranked.map((r) => `${r.player} ${r.rating.toFixed(0)}±${r.range.toFixed(0)} (${r.games})`).join(', ')}`);
    const best = ranked.slice(0, keep).map((r) => r.player);
    writeFileSync(join(out, 'best.json'), `${JSON.stringify(Object.fromEntries(best.map((n) => [n, now[n]])), null, 2)}\n`);
    const then: Pool = { base: {}, ...Object.fromEntries(best.map((n) => [n, now[n]])) };
    for (let i = 1; Object.keys(then).length < Math.max(size, keep + 2); i++) then[`g${gen}.${i}`] = nudge(now[pick(rng, best)], rng);
    now = then;
  }
  console.log(`The last generation's best are in ${join(out, 'best.json')}. Check them on fresh seeds (play, duel) before believing them.`);
}

if (isMainThread && import.meta.url === `file://${resolve(process.argv[1] ?? '')}`) await main().catch((e) => { console.error((e as Error).message); process.exit(1); });
