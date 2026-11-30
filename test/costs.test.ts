import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILDINGS, UPGRADES } from '../src/data.ts';
import { apply, buildableHexes, newGame } from '../src/engine.ts';
import { publicState, rulebook, seatState } from '../src/state.ts';

test('a game with reduced costs charges them, and one without does not', () => {
  for (const reduced of [false, true]) {
    const g = newGame(2, 1, 0, reduced);
    for (const p of [0, 1]) if (g.players[p].choice.length) apply(g, p, { do: 'keep', card: g.players[p].choice[0].id });
    const key = Object.keys(BUILDINGS).find((k) => BUILDINGS[k].basic && BUILDINGS[k].produces && buildableHexes(g, 0, k).length)!;
    const want = reduced ? BUILDINGS[key].reducedCost! : BUILDINGS[key].cost;
    g.players[0].resources = { stone: 20, timber: 20, crystal: 20, livestock: 20, gold: 0 };
    assert.deepEqual(seatState(g, 0).basics.find((b) => b.key === key)!.cost, want);
    apply(g, 0, { do: 'build_basic', building: key, hex: buildableHexes(g, 0, key)[0] });
    for (const r of ['stone', 'timber', 'crystal', 'livestock'] as const) assert.equal(g.players[0].resources[r], 20 - (want[r] ?? 0), `${key} ${r}`);
    assert.equal(publicState(g).reducedCosts ?? false, reduced);
    assert.equal('reducedCosts' in g, reduced);
    assert.deepEqual(rulebook(reduced).buildings.find((b) => b.key === key)!.cost, want);
  }
});

test('reduced costs cut the production buildings and monuments, and leave the Workshop', () => {
  const total = (b: object) => Object.values(b).reduce((x: number, y: number) => x + y, 0);
  for (const b of Object.values(BUILDINGS)) if (b.reducedCost) assert.ok(total(b.reducedCost) < total(b.cost), b.name);
  assert.deepEqual(rulebook(true).upgrades.find((u) => u.key === 'workshop')!.cost, UPGRADES.workshop.cost);
});
