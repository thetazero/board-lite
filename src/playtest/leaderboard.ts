#!/usr/bin/env node
// The leaderboard: a rating for every model, and every person, from the games
// they finished. It reads two places, and runs no games:
//
// - playtests and eval games (each game's results.json, under
//   ~/.cache/board-lite/playtests by default): which model sat where;
// - games played on `npm run serve` (~/.cache/board-lite/rooms): people on
//   phones or the CLI, bots, and Claude or Codex players a runner seated with
//   --room (named from that runner's results.json).
//
//   node src/playtest/leaderboard.ts [DIR ...] [--since 2026-11-01] [--no-rooms] [--rooms DIR] [--out FILE]
//
// See docs/eval.md for how the rating works and how to read it.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resultsLabel } from './players.ts';
import { BOT, placesFrom, rate, type RatedGame } from './rating.ts';

export const CACHE = join(homedir(), '.cache', 'board-lite');

interface ResultSeat { seat: string; name?: string; model: string; options?: string[]; modelId?: string; points?: number; costUsd?: number; tokens?: number }
interface Results { status: string; room?: string; effort?: string; advice?: string; winner: { seat: string } | null; seats: ResultSeat[]; at?: number /* not in the file: when it was written, ms */ }

/** A finished game, ready to rate, with what it cost each AI seat. */
export interface Played extends RatedGame {
  source: string; // the directory or room file it came from
  ended?: number; // when it finished (its results' or room file's time), ms
  spent: { player: string; costUsd?: number; tokens?: number }[];
}

export interface Collected { games: Played[]; skipped: Record<string, number> }

/**
 * Who a results.json seat is on the leaderboard: a model with its Claude player
 * options (and effort, if set), a person, or the bot. A seat's model is its
 * label, like "opus+expected"; when the runner saw the model the alias ran
 * ("claude-opus-5-5"), that name stands in for the alias, options kept.
 * A seat with +advice is named by its advice too ("+advice:3f2a", from the
 * text), since two advice texts make two different players.
 * `at` is when the results were written (ms): see PLAIN_NAMES.
 */
export function playerOf(s: ResultSeat, effort?: string, advice?: string, at?: number): string | null {
  if (s.model === 'bot') return BOT;
  if (s.model.startsWith('player: ')) return person(s.model.slice('player: '.length));
  if (s.model.startsWith('open')) return null;
  const options = s.options ?? s.model.split('+').slice(1);
  const named = options.map((o) => (o === 'advice' && advice ? `advice:${adviceTag(advice)}` : o));
  const name = [s.modelId ?? (options.length ? undefined : plainModel(s.model, at)) ?? s.model.split('+')[0], ...named].join('+');
  return `${SAME_PLAYER[name] ?? name}${effort ? ` @${effort}` : ''}`;
}

/**
 * Configurations the leaderboard counts as another player: a model with these
 * options is rated as the player it names, not on a row of its own.
 */
const SAME_PLAYER: Record<string, string> = { 'claude-fable-5-2+expected': 'claude-fable-5-2' };

/**
 * The model each plain name ran in games from before results recorded it
 * (modelId), as their transcripts say. Only results written before
 * PLAIN_NAMES_UNTIL: a later plain name may mean a newer model.
 */
const PLAIN_NAMES: Record<string, string> = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' };
const PLAIN_NAMES_UNTIL = Date.parse('2026-11-12T00:00:00Z'); // the last such game ended Nov 11, 19:18 UTC
function plainModel(name: string, at?: number): string | undefined {
  return at !== undefined && at < PLAIN_NAMES_UNTIL && Object.hasOwn(PLAIN_NAMES, name) ? PLAIN_NAMES[name] : undefined;
}

/** A short tag that tells advice texts apart: the first 4 hex digits of its SHA-1. */
export const adviceTag = (advice: string) => createHash('sha1').update(advice).digest('hex').slice(0, 4);

/**
 * People who have played under several names: the name each is rated under, and
 * the other names they joined with (whatever the case). The games keep the names
 * joined with; only the leaderboard reads them as one person.
 */
const OTHER_NAMES: Record<string, string[]> = {
  losha: ['shoggoth', 'thetazero', 'Bob', 'dario amodei', 'tom donnelly', 'fable 6', 'Rowan2'],
};

// People are told apart by the name they joined with, whatever its case, or the
// name they're rated under if it's one of their other names.
const people = new Map<string, string>();
for (const [name, others] of Object.entries(OTHER_NAMES)) {
  for (const n of [name, ...others]) people.set(n.toLowerCase(), `${name} (person)`);
}
function person(name: string): string {
  const key = name.trim().toLowerCase();
  if (!people.has(key)) people.set(key, `${name.trim()} (person)`);
  return people.get(key)!;
}

// The final scores the engine logged when the game ended.
function finalScores(game: any): { totals: number[]; winner: number } | null {
  const ev = [...(game?.log ?? [])].reverse().find((e: any) => e?.ev?.k === 'final')?.ev;
  return ev && Array.isArray(ev.totals) && typeof ev.winner === 'number' ? { totals: ev.totals, winner: ev.winner } : null;
}

function readJson(f: string): any {
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; }
}

function resultsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory() || /\.failed\d+$/.test(d.name) || d.name === 'tmp' || /^seat-\d+$/.test(d.name)) continue;
    const sub = join(dir, d.name);
    if (existsSync(join(sub, 'results.json'))) out.push(join(sub, 'results.json'));
    else out.push(...resultsFiles(sub)); // a batch or an eval: its games are a level down
  }
  if (existsSync(join(dir, 'results.json'))) out.push(join(dir, 'results.json'));
  return out;
}

const roomCode = (url: string) => /\/([A-Za-z]{4})\/?$/.exec(url)?.[1]?.toUpperCase();

/** Every finished game in the playtest dirs and the rooms dir, and how many were left out and why. */
export function collect(opts: { dirs: string[]; rooms: string | null; since?: number }): Collected {
  const games: Played[] = [];
  const skipped: Record<string, number> = {};
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1; };
  const recent = (f: string) => !opts.since || statSync(f).mtimeMs >= opts.since;
  // Runners that seated AI players in someone's room: their seats get their models' names there.
  const runners = new Map<string, Results[]>();

  const files = [...new Set(opts.dirs.flatMap(resultsFiles))];
  for (const f of files) {
    const r = readJson(f) as Results | null;
    if (!r || !recent(f)) continue;
    r.at = statSync(f).mtimeMs;
    if (r.room) {
      const code = roomCode(r.room);
      if (code) runners.set(code, [...(runners.get(code) ?? []), r]);
      continue;
    }
    fromResults(r, join(f, '..'), r.at);
  }

  function fromResults(r: Results, dir: string, ended?: number) {
    if (r.status !== 'over' || !r.winner) return skip('not finished');
    // Before seats had options (#476), --advice went to every seat with nothing in its name to say so.
    if (r.advice && !r.seats.some((s) => s.options?.includes('advice'))) return skip('played with --advice before seats were named by it');
    const final = dir ? finalScores(readJson(join(dir, 'game.json'))) : null;
    const winner = r.seats.findIndex((s) => s.seat === r.winner!.seat);
    const places = final ? placesFrom(final.totals, final.winner) : placesFrom(r.seats.map((s) => s.points ?? 0), winner);
    add(dir, r.seats.map((s, p) => ({ player: playerOf(s, r.effort, r.advice, r.at), place: places[p], costUsd: s.costUsd, tokens: s.tokens })), ended);
  }

  function add(source: string, seats: { player: string | null; place: number; costUsd?: number; tokens?: number }[], ended?: number) {
    const held = seats.filter((s): s is typeof s & { player: string } => !!s.player);
    if (new Set(held.map((s) => s.player)).size < 2) return skip('fewer than two different players');
    games.push({
      source,
      ...(ended ? { ended } : {}),
      seats: held.map(({ player, place }) => ({ player, place })),
      spent: held.filter((s) => s.player !== BOT && (s.costUsd || s.tokens)).map(({ player, costUsd, tokens }) => ({ player, costUsd, tokens })),
    });
  }

  const seen = new Set<string>();
  if (opts.rooms && existsSync(opts.rooms)) {
    for (const n of readdirSync(opts.rooms)) {
      if (!n.endsWith('.seats.json')) continue;
      const file = join(opts.rooms, `${n.slice(0, -'.seats.json'.length)}.json`);
      const saved = readJson(join(opts.rooms, n));
      if (!saved || !existsSync(file) || !recent(file)) continue;
      const game = readJson(file);
      if (game?.phase !== 'over') { skip('not finished'); continue; }
      const final = finalScores(game);
      if (!final || saved.seats.length !== final.totals.length) { skip('no final scores'); continue; }
      const code = String(saved.code).toUpperCase();
      seen.add(code);
      const ran = runners.get(code) ?? [];
      const places = placesFrom(final.totals, final.winner);
      add(file, saved.seats.map((s: { name: string; kind: string; left?: boolean; strong?: boolean }, p: number) => {
        // A player who quit had a bot finish for them: that seat isn't theirs to rate.
        if (s.left) return { player: null, place: places[p] };
        if (s.kind === 'bot') return { player: s.strong ? 'strongbot' : BOT, place: places[p] };
        if (s.kind !== 'player') return { player: null, place: places[p] };
        for (const r of ran) {
          const mine = r.seats.find((x) => x.name?.toLowerCase() === s.name.toLowerCase() && !x.model.startsWith('player: ') && x.model !== 'bot' && x.model !== 'strongbot');
          if (mine) return { player: playerOf(mine, r.effort, r.advice, r.at), place: places[p], costUsd: mine.costUsd, tokens: mine.tokens };
        }
        return { player: person(s.name), place: places[p] };
      }), statSync(file).mtimeMs);
    }
  }
  // A room game whose room file is gone: its runner's results still say who sat where.
  for (const [code, rs] of runners) if (!seen.has(code)) for (const r of rs) fromResults(r, '');
  return { games, skipped };
}

export function leaderboard(c: Collected): string {
  const rows = rate(c.games);
  const lines = [
    '# Leaderboard',
    '',
    `${c.games.length} finished games. The average seat here is 1500, and a player 400 points above another is expected to finish ahead of it 10 times in 11. The range is where the rating is, 95% sure, from these games. See docs/eval.md.`,
    '',
    '| # | Player | Rating | 95% range | Games | Wins | Average place | Cost a game |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const [i, r] of rows.entries()) {
    const spent = c.games.flatMap((g) => g.spent.filter((s) => s.player === r.player));
    const usd = spent.reduce((t, s) => t + (s.costUsd ?? 0), 0), tokens = spent.reduce((t, s) => t + (s.tokens ?? 0), 0);
    const cost = !spent.length ? '' : usd ? `$${(usd / spent.length).toFixed(2)}` : `${Math.round(tokens / spent.length / 1000)}k tokens`;
    const range = `${Math.round(r.rating - r.range)} to ${Math.round(r.rating + r.range)}`;
    lines.push(`| ${i + 1} | ${r.player} | ${Math.round(r.rating)} | ${range} | ${r.games} | ${r.wins} | ${r.place.toFixed(2)} | ${cost} |`);
  }
  const left = Object.entries(c.skipped);
  if (left.length) lines.push('', `Left out: ${left.map(([why, n]) => `${n} ${why}`).join('; ')}.`);
  return `${lines.join('\n')}\n`;
}

/**
 * Whether every focus entry (eval.ts --focus, as written in --models) of the
 * contest in dir is rated as surely as the rest were when the focus began at
 * game `from`: its 95% range, from the games finished, no wider than the middle
 * one (the median) of the other players' ranges from the games before `from`.
 * A fixed bar: the rest keep playing and narrowing, so a bar that moved with
 * them would ask the newcomers to catch up game for game. Says so when it is
 * met; null while it isn't.
 */
export function sureEnough(dir: string, focusEntries: string[], from: number): string | null {
  const c = collect({ dirs: [dir], rooms: null });
  const rows = rate(c.games);
  const before = rate(c.games.filter((g) => Number(/[/\\]g(\d+)$/.exec(g.source)?.[1] ?? Infinity) < from));
  // Each entry's name on the leaderboard, from a game it finished (a model's alias resolves to its full name there).
  const names = new Map<string, string>();
  for (const n of readdirSync(dir).filter((n) => /^g\d+$/.test(n))) {
    const f = join(dir, n, 'results.json');
    let r: any;
    try { r = { ...JSON.parse(readFileSync(f, 'utf8')), at: statSync(f).mtimeMs }; } catch { continue; }
    if (r?.status !== 'over') continue;
    for (const s of r.seats ?? []) { const p = playerOf(s, r.effort, r.advice, r.at); if (p) names.set(s.model, p); }
  }
  const mine = focusEntries.map((f) => names.get(resultsLabel(f)));
  if (mine.some((m) => !m)) return null;
  const range = (p: string) => rows.find((r) => r.player === p)?.range ?? Infinity;
  const rest = before.filter((r) => !mine.includes(r.player)).map((r) => r.range).sort((a, b) => a - b);
  if (!rest.length) return null;
  const middle = rest.length % 2 ? rest[(rest.length - 1) / 2] : (rest[rest.length / 2 - 1] + rest[rest.length / 2]) / 2;
  if (mine.some((m) => range(m!) > middle)) return null;
  return `Every --focus entry's 95% range is now within ±${Math.round(middle)}, the middle of the rest's before game ${from}.`;
}


const USAGE = `node src/playtest/leaderboard.ts [DIR ...] [options]

  DIR ...        playtest, batch or eval directories to read (default ~/.cache/board-lite/playtests, all of it)
  --since DATE   only games that ended on or after DATE (e.g. 2026-11-01): rules change, old games may not count
  --rooms DIR    where npm run serve keeps its games (default ~/.cache/board-lite/rooms)
  --no-rooms     leave out the games played on npm run serve
  --out FILE     also write the leaderboard to FILE`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) { console.log(USAGE); process.exit(0); }
  const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const valued = new Set(['--since', '--rooms', '--out']);
  const dirs = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1])).map((d) => resolve(d));
  const since = opt('--since') ? Date.parse(opt('--since')!) : undefined;
  if (since !== undefined && Number.isNaN(since)) throw new Error(`--since takes a date like 2026-11-01, not ${opt('--since')}.`);
  const text = leaderboard(collect({
    dirs: dirs.length ? dirs : [join(CACHE, 'playtests')],
    rooms: args.includes('--no-rooms') ? null : resolve(opt('--rooms') ?? join(CACHE, 'rooms')),
    since,
  }));
  if (opt('--out')) writeFileSync(resolve(opt('--out')!), text);
  console.log(text);
}
