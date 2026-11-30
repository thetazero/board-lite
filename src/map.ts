// Hex map in axial coordinates (q, r). Keys are "q,r".

import { BASIC_BUILDINGS, BEASTS, BUILDINGS, FAUNA, TERRAIN_WEIGHTS, TUNING, combatPower, type Terrain } from './data.ts';
import { ask } from './wasm.ts';
import type { Rng } from './rng.ts';

export interface Hex {
  q: number;
  r: number;
  terrain: Terrain;
  fauna?: string; // a beast on this hex, a FAUNA or BEASTS key
  sent?: true; // the beast here came from a card: it gives no loot
}

// The Thunderbird's peak: the mountain at the centre of the map.
export const PEAK = '0,0';

export const DIRECTIONS: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export const key = (q: number, r: number) => `${q},${r}`;

export function parseKey(k: string): [number, number] | null {
  const m = /^(-?\d+),(-?\d+)$/.exec(k.trim());
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export function neighbors(k: string): string[] {
  const [q, r] = parseKey(k)!;
  return DIRECTIONS.map(([dq, dr]) => key(q + dq, r + dr));
}

// Radius of the land; the ocean is one more ring around it.
export function mapRadius(players: number): number {
  return players <= 3 ? 4 : players === 4 ? 5 : 6;
}

// Is (q, r) land? A hexagon of that radius, but with 2 players the two opposite
// sides away from the towers are each trimmed by a row, so each player has about
// as many hexes to build on as with other player counts (#628).
export function isLand(players: number, q: number, r: number): boolean {
  const R = mapRadius(players);
  return distance(q, r) <= R && !(players === 2 && Math.abs(r) === R);
}

export function landHexes(players: number): [number, number][] {
  const R = mapRadius(players);
  const out: [number, number][] = [];
  for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) if (isLand(players, q, r)) out.push([q, r]);
  return out;
}

// Tower spots, fixed by player count, so each seat has as much land around it
// as the others. With 2, 3, 4 or 6 players: corners of the ring one in from
// the coast. Five can't share six corners fairly (#376: the two seats beside
// the empty one got half as much land again), so they spread evenly around the
// ring 4 from the centre, each with the same land within 3 steps.
const CORNERS: Record<number, number[]> = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 6: [0, 1, 2, 3, 4, 5] };
const FIVE = ['4,-1', '3,-4', '-2,-2', '-4,2', '-1,4'];

export function towerSpots(players: number): string[] {
  if (players === 5) return FIVE;
  const d = mapRadius(players) - 1;
  return CORNERS[players].map((i) => key(DIRECTIONS[i][0] * d, DIRECTIONS[i][1] * d));
}

export const distance = (q: number, r: number) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));

// The hexes of ring d, starting at corner 0 and walking each side in turn:
// side i runs from corner i towards corner i+1 (d hexes, its corner first).
export function ring(d: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const [cq, cr] = DIRECTIONS[i];
    const [sq, sr] = DIRECTIONS[(i + 2) % 6];
    for (let j = 0; j < d; j++) out.push([cq * d + sq * j, cr * d + sr * j]);
  }
  return out;
}

// The fixed deck of terrains dealt onto the open land (#434): every hex but the
// towers, the peak and the harbors. Each terrain gets its share of
// TERRAIN_WEIGHTS, rounded down; the remainder is desert.
export function terrainCounts(players: number): Partial<Record<Terrain, number>> {
  const open = landHexes(players).length - towerSpots(players).length - 1 - 6;
  const weights = Object.entries(TERRAIN_WEIGHTS) as [Terrain, number][];
  const total = weights.reduce((s, [, w]) => s + w, 0);
  const counts: Partial<Record<Terrain, number>> = {};
  for (const [t, w] of weights) if (t !== 'desert') counts[t] = Math.floor((open * w) / total);
  counts.desert = open - Object.values(counts).reduce((a, b) => a + b!, 0)!;
  return counts;
}


export function generateMap(rng: Rng, players: number): Record<string, Hex> {
  const r = ask('generateMap', null, { state: rng.state, players });
  rng.state = r.state;
  return r.map;
}

// Terrains a basic building goes on.
const BASIC_TERRAINS = new Set(BASIC_BUILDINGS.map((b) => BUILDINGS[b].terrain).filter((t) => t));

// A start's opportunity in ring d around its tower: each hex there a basic
// building can go on counts 1, each ocean hex 1 less TUNING.fairStart.oceanCost,
// and any other hex (desert, harbor) nothing. Past the ocean is off the map.
export function opportunity(hexes: Record<string, Hex>, tower: string, d: number): number {
  const [tq, tr] = parseKey(tower)!;
  let sum = 0;
  for (const [q, r] of ring(d)) {
    const h = hexes[key(tq + q, tr + r)];
    if (!h) continue;
    if (BASIC_TERRAINS.has(h.terrain)) sum += 1;
    else if (h.terrain === 'ocean') sum += 1 - TUNING.fairStart.oceanCost;
  }
  return sum;
}

// Each start's opportunity in rings 1 to TUNING.fairStart.rings, then in their total.
export function startOpportunity(hexes: Record<string, Hex>, players: number): number[][] {
  return towerSpots(players).map((t) => {
    const rings = Array.from({ length: TUNING.fairStart.rings }, (_, i) => opportunity(hexes, t, i + 1));
    return [...rings, rings.reduce((a, b) => a + b, 0)];
  });
}

// Each start's fauna penalty: the combat power of the beasts near its tower, by
// TUNING.fairFauna's weights.
export function faunaPenalty(hexes: Record<string, Hex>, players: number): number[] {
  const fauna = Object.values(hexes).filter((h) => h.fauna && FAUNA[h.fauna]);
  return towerSpots(players).map((t) => {
    const [tq, tr] = parseKey(t)!;
    return fauna.reduce((s, h) => s + (TUNING.fairFauna.weights[distance(h.q - tq, h.r - tr) - 2] ?? 0) * combatPower(FAUNA[h.fauna!]), 0);
  });
}

// The furthest any start's opportunity is from the average across starts, as
// a share of that average, over every ring and the total.
export function startSpread(hexes: Record<string, Hex>, players: number): number {
  const rows = startOpportunity(hexes, players);
  let worst = 0;
  for (let c = 0; c < rows[0].length; c++) {
    const col = rows.map((row) => row[c]);
    const avg = col.reduce((a, b) => a + b, 0) / col.length;
    if (avg === 0) continue;
    for (const x of col) worst = Math.max(worst, Math.abs(x - avg) / avg);
  }
  return worst;
}

// Is hex k held by a great beast: on it, or next to it?
export function nearBeast(hexes: Record<string, Hex>, k: string): boolean {
  return [k, ...neighbors(k)].some((n) => !!hexes[n]?.fauna && !!BEASTS[hexes[n].fauna!]);
}

// Where the Leviathan may be: the ocean hexes whose hold keeps clear of every
// tower's adjacent hexes, so each player's first ring stays open (all of the
// ocean if none does).
export function leviathanWaters(hexes: Record<string, Hex>, players: number): string[] {
  const towers = towerSpots(players);
  const nearTower = (k: string) => towers.some((t) => t === k || neighbors(t).includes(k));
  const sea = Object.keys(hexes).filter((k) => hexes[k].terrain === 'ocean').sort();
  const clear = sea.filter((s) => !neighbors(s).some((n) => hexes[n] && nearTower(n)));
  return clear.length ? clear : sea;
}

