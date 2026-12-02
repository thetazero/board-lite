import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { botStep, playToEnd } from '../src/bot.ts';
import { TARGETS, targetPower } from '../src/data.ts';
import { newGame, score, standings, titleValues } from '../src/engine.ts';
import { buildRecap } from '../src/recap.ts';
import { Room } from '../src/host.ts';
import { startServer } from '../src/host.ts';
import type { Recap } from '../src/state.ts';
import { save } from '../src/store.ts';

const dir = mkdtempSync(join(tmpdir(), 'board-lite-recap-'));
after(() => rmSync(dir, { recursive: true, force: true }));

function finished(seed: number, players: number) {
  const g = newGame(players, seed);
  const rng = { state: seed * 13 };
  playToEnd(g, () => botStep(g, rng)); // ends whatever the win target
  assert.equal(g.phase, 'over');
  return g;
}

test("a recap tells the race round by round, ends on the final scores, and lists what happened", () => {
  const g = finished(3, 4);
  const r = buildRecap(g, ['Ada', 'Bram', 'Cora', 'Dax'], 'abc', new Date(0));
  assert.equal(r.race.length, g.round + 1, 'the start, then each round');
  assert.deepEqual(r.race[0], [0, 0, 0, 0]);
  assert.deepEqual(r.race.at(-1), g.players.map((_, p) => score(g, p).total), 'the last row is the final scores, cards in hand too');
  assert.deepEqual(r.standings.map((s) => s.p), standings(g).map((s) => s.p));
  // Dragon power, from the start to the end, as Strongest Dragon Army counts it.
  assert.equal(r.power!.length, g.round + 1);
  assert.deepEqual(r.power!.at(-1), titleValues(g, 'army'));
  assert.ok(r.power!.some((row) => row.some((v) => v > 0)), 'dragons grow');
  // What production made, each round from round 1, as the log says.
  assert.equal(r.made!.length, g.round);
  assert.ok(r.made!.every((row) => row.every((v) => v >= 0)) && r.made!.flat().some((v) => v > 0));
  for (const s of r.standings) assert.equal(s.buildings + s.titles + s.beasts + s.raids + s.hidden, s.total);
  for (const s of r.standings) assert.equal(s.monuments, score(g, s.p).monuments, 'monuments, their share of the buildings');
  assert.ok(r.moments.length > 0);
  assert.ok(r.moments.every((m, i) => m.round >= 1 && m.round <= g.round && (i === 0 || r.moments[i - 1].round <= m.round)), 'in round order');
  // A title's holder at each round's end is told once, when it changes.
  const titles = r.moments.filter((m) => m.k === 'title');
  for (const t of ['army', 'tower', 'hoard']) {
    const holders = titles.filter((m) => m.t === t).map((m) => m.p);
    assert.ok(holders.every((p, i) => i === 0 || p !== holders[i - 1]), `${t} changes hands each time it's told`);
  }
  // Kingdoms: only the turning points, not every fall. A fall that scores no
  // points is told only when it's the strongest kingdom to fall yet.
  const falls = g.log.filter((e) => e.ev?.k === 'raidEnd' && e.ev.won && !e.to);
  const powerOf = (name: string) => targetPower(Object.keys(TARGETS).find((k) => TARGETS[k].name === name)!);
  const plain = r.moments.filter((m) => m.k === 'fall' && m.scorer === undefined).map((m) => m.k === 'fall' ? powerOf(m.name) : 0);
  assert.ok(plain.every((v, i) => i === 0 || v > plain[i - 1]), 'each plain fall told is a stronger kingdom than the last');
  assert.ok(falls.length > r.moments.filter((m) => m.k === 'fall').length, 'routine falls are left out');
  assert.ok(JSON.stringify(r).length < 20000, 'small enough to keep and share');
});

test("the server keeps a finished game's recap and serves it after the room is gone", async () => {
  const g = finished(5, 3);
  const file = join(dir, 'RCAP.json');
  save(file, g);
  const { server, rooms } = startServer(0, { dir }, [file], '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const room = [...rooms.values()][0];
    room.seats.forEach((s, i) => (s.name = ['Ada', 'Bram', 'Cora'][i]));
    room.changed();
    const id = room.snapshot(null).recap!;
    assert.match(id, /^[0-9a-f]{12}$/);
    const r = (await fetch(`${base}/api/recaps/${id}`).then((x) => x.json())) as Recap;
    assert.equal(r.id, id);
    assert.deepEqual(r.names, ['Ada', 'Bram', 'Cora']);
    assert.equal(r.standings[0].p, g.winner);
    const page = await fetch(`${base}/recap/${id}`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /recap\.ts/);
    // Only a device that was in the game is told of its recap; the list's line of one is told by its id.
    const ask = (b: object) => fetch(`${base}/api/saved`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((x) => x.json());
    const games = [{ code: room.code, token: room.hostToken }];
    assert.deepEqual((await ask({ games })).over, { [room.code]: id });
    assert.deepEqual(await ask({ games: [{ code: room.code, token: 'nobody' }] }), { games: [], gone: [room.code], over: {}, recaps: [] });
    assert.deepEqual((await ask({ recaps: [id, '000000000000', '../../x'] })).recaps, [{ id, ended: r.ended, names: r.names, winner: g.winner }]);
    // A new game at the table: the old room is gone, its recap stays.
    room.close();
    rooms.clear();
    assert.equal((await fetch(`${base}/api/recaps/${id}`)).status, 200);
    assert.equal((await fetch(`${base}/api/recaps/000000000000`)).status, 404);
    assert.equal((await fetch(`${base}/api/recaps/..%2F..%2Fx`)).status, 404);
    // Nor does a device away at the end miss it, while the room's files last.
    writeFileSync(join(dir, `${room.code}.seats.json`), readFileSync(join(dir, 'RCAP.seats.json')));
    assert.deepEqual((await ask({ games })).over, { [room.code]: id });
    assert.deepEqual((await ask({ games: [{ code: room.code, token: 'nobody' }, { code: '../R', token: room.hostToken }] })).over, {});
    // The same room hosted again (a restart) keeps the same recap.
    assert.equal(new Room(room.code, { file, dir }).recapId, id);
  } finally {
    server.close();
  }
});

test("no recap until the game is over", () => {
  const room = new Room('NOPE', { dir });
  room.join('Ada');
  room.join('Bram');
  room.start(room.hostToken, 1);
  assert.equal(room.snapshot(null).recap ?? null, null);
  room.close();
});

test("the recap's charts leave room at the right for the longest name and its number", async () => {
  const { madeSvg, powerSvg, raceSvg } = await import('../web/recap-view.ts');
  const g = finished(3, 4);
  const r = buildRecap(g, ['Maximilianus', 'Wilhelmina W', 'tom donnelly', 'Ada'], 'abc', new Date(0));
  for (const svg of [raceSvg(r, { width: 600, height: 400 }), powerSvg(r, { width: 600, height: 300 }), madeSvg(r, { width: 600, height: 300 })]) {
    const W = Number(svg.match(/viewBox="0 0 (\d+)/)![1]);
    for (const [, x, name, n] of svg.matchAll(/<text class="who"[^>]* x="([\d.]+)"[^>]*>([^<]*) <tspan class="pts">(\d+)</g)) {
      // Heavy 22px letters run about 12 wide on average (Maximilianus 156 measures 192 on a phone): the label ends inside the chart.
      assert.ok(Number(x) + 13 * `${name} ${n}`.length <= W, `${name} ${n} fits`);
    }
  }
  // The three charts line up: the same room on the right.
  const right = (svg: string) => Number(svg.match(/<line class="grid" x1="[\d.]+" x2="([\d.]+)"/)![1]);
  assert.equal(right(raceSvg(r, { width: 600 })), right(powerSvg(r, { width: 600 })));
});

test('a part of a final score with more points is never drawn narrower, in any bar, and every bar fits', async () => {
  const { pointWidth } = await import('../web/recap-view.ts');
  // The KLSS game's bars (#640), then games that hold more or fewer parts at the least width.
  const games = [
    [[50, 14, 4, 2], [31, 2, 7, 4, 1, 2], [27, 8, 2], [19, 6, 2], [19, 2]],
    [[20, 19, 18, 1, 1, 1], [60], []],
    [[1], [1, 1, 1, 1, 1, 1]],
  ];
  for (const bars of games) {
    for (const [full, least] of [[206, 16], [110, 16], [800, 30]]) {
      const css = pointWidth(bars).replaceAll('100%', `${full}`).replaceAll('var(--least)', `${least}`);
      const point = new Function('min', `return ${css}`)(Math.min) as number;
      const width = (n: number) => Math.max(least, n * point);
      const sums = bars.map((parts) => parts.reduce((w, n) => w + width(n), 0));
      assert.ok(point >= 0 && Math.max(...sums) <= full + 1e-6, `${css}: every bar fits ${full}`);
      if (point > 0) assert.ok(Math.abs(Math.max(...sums) - full) < 1e-6, 'the longest bar fills the row');
    }
  }
  const klss = new Function('min', `return ${pointWidth(games[0]).replaceAll('100%', '206').replaceAll('var(--least)', '16')}`)(Math.min) as number;
  assert.ok(31 * klss > 27 * klss && 27 * klss > 16, "Quinn's 31 is wider than Sage's 27");
  assert.equal(pointWidth([[], []]), 'min(0px)');
});
