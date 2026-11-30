import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { compare, duelTables, nudge, readPool, report, run, tables, TUNABLE, winShare, type Played, type Pool } from '../src/league.ts';

const dir = mkdtempSync(join(tmpdir(), 'board-lite-league-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('tables: the same seed deals the same ones, variants sit about equally often, and none twice at a table', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const ts = tables(names, 70, [2, 3, 4], 5);
  assert.deepEqual(ts, tables(names, 70, [2, 3, 4], 5));
  for (const t of ts) assert.equal(new Set(t.seats).size, t.seats.length);
  const sat = names.map((n) => ts.filter((t) => t.seats.includes(n)).length);
  assert.ok(Math.max(...sat) - Math.min(...sat) <= 3, sat.join());
  assert.ok(tables(['a', 'b'], 4, [5], 1).every((t) => t.seats.length === 5));
});

test('a duel sits its challenger in each seat equally often', () => {
  const ts = duelTables('x', 'y', 24, [4], 1);
  assert.deepEqual([0, 1, 2, 3].map((p) => ts.filter((t) => t.seats[p] === 'x').length), [6, 6, 6, 6]);
});

test('a nudged variant changes only numbers that shape its play', () => {
  const rng = { state: 3 };
  for (let i = 0; i < 50; i++) {
    const v = nudge({ KAPPA: 0.1 }, rng);
    for (const [k, x] of Object.entries(v)) assert.ok((TUNABLE as string[]).includes(k) && x! >= 0 && Number.isFinite(x));
    assert.ok((v.OTHERS_FIGHT ?? 0) <= 1);
  }
});

test('a pool with a number the bot lacks is refused; the one in the repo is fine', () => {
  const file = join(dir, 'bad.json');
  writeFileSync(file, '{"x": {"KAPA": 1}}');
  assert.throws(() => readPool(file), /KAPA/);
  assert.ok(readPool(join(import.meta.dirname, '../src/strongbots.json')).base);
});

test('win share: a variant that wins as often as its seats would is at 1', () => {
  const g = (winner: number) => ({ seats: ['a', 'b', 'b', 'b'], winner }) as unknown as Played;
  assert.equal(winShare([g(0), g(1), g(2), g(3)], 'a').share, 1);
  assert.equal(winShare([g(0), g(0), g(2), g(3)], 'a').share, 2);
});

test('a run stopped halfway goes on to the same games, and another run is refused its folder', { timeout: 60_000 }, async () => {
  const pool: Pool = { base: {}, dragons: { KAPPA: 0.11 } };
  const todo = tables(Object.keys(pool), 2, [2], 3);
  const whole = await run(join(dir, 'r'), pool, todo, 2);
  const file = join(dir, 'r', 'games.jsonl');
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  writeFileSync(file, `${lines[0]}\n${lines[1].slice(0, 40)}`);
  assert.deepEqual(await run(join(dir, 'r'), pool, todo, 1), whole);
  await assert.rejects(run(join(dir, 'r'), { base: {} }, todo, 1), /another run/);
  assert.match(report(whole, pool), /rounds, middle 80%/);
  assert.match(compare(whole, whole), /2 players/);
});
