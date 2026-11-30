import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILDINGS, UPGRADES } from '../src/data.ts';
import { apply, buildableHexes, newGame } from '../src/engine.ts';
import { publicState, rulebook, seatState } from '../src/state.ts';

const total = (b: object) => Object.values(b).reduce((x: number, y: number) => x + y, 0);

test('a new game charges the costs as they are, and a save from before they came down its old ones', () => {
  for (const old of [false, true]) {
    const g = newGame(2, 1, 0);
    if (old) delete g.reducedCosts;
    for (const p of [0, 1]) if (g.players[p].choice.length) apply(g, p, { do: 'keep', card: g.players[p].choice[0].id });
    const key = Object.keys(BUILDINGS).find((k) => BUILDINGS[k].basic && BUILDINGS[k].produces && buildableHexes(g, 0, k).length)!;
    const want = old ? BUILDINGS[key].oldCost! : BUILDINGS[key].cost;
    g.players[0].resources = { stone: 20, timber: 20, crystal: 20, livestock: 20, gold: 0 };
    assert.deepEqual(seatState(g, 0).basics.find((b) => b.key === key)!.cost, want);
    apply(g, 0, { do: 'build_basic', building: key, hex: buildableHexes(g, 0, key)[0] });
    for (const r of ['stone', 'timber', 'crystal', 'livestock'] as const) assert.equal(g.players[0].resources[r], 20 - (want[r] ?? 0), `${key} ${r}`);
    assert.equal(publicState(g).oldCosts ?? false, old);
    assert.deepEqual(rulebook(old).buildings.find((b) => b.key === key)!.cost, want);
  }
});

test('the old costs are dearer, and the Workshop costs the same in both', () => {
  for (const b of Object.values(BUILDINGS)) if (b.oldCost) assert.ok(total(b.oldCost) > total(b.cost), b.name);
  assert.deepEqual(rulebook(true).upgrades.find((u) => u.key === 'workshop')!.cost, UPGRADES.workshop.cost);
});
