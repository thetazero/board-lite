// The tuning datasheet: the raw game rules, every number in data.ts as the
// game has it (costs, outputs, stats, points), so bad tuning shows up without
// a playtest. Nothing here is simulated: no generated maps, fights or bot
// games, only what data.ts says. `npm run datasheet` writes docs/datasheet.md, and a
// test fails when that file is out of date.

import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import {
  ACTIONS, BEASTS, BUILDINGS, CLASS_NAMES, DECKS, DRAGONS, ELEMENT_BEATS, ELEMENT_WEAK, FAUNA, FAUNA_WEIGHTS, RESOURCES, STAGE_NAMES, TARGETS, TERRAINS, TERRAIN_NOUN, TUNING, UNITS, UNIT_ELEMENTS, UPGRADES, avgDamage, combatPower, orList, targetPower,
  type BuildingClass, type Bundle, type Resource,
} from './data.ts';
import { besideText, bundleText, specialProjectCost } from './engine.ts';
import { distance, landHexes, mapRadius, parseKey, terrainCounts, towerSpots } from './map.ts';


// ---------- plain numbers ----------

// Every number is shown as the game has it: costs, outputs, loot and points
// in their own resources. Nothing is converted into a common unit.
const perPoint = (b: Bundle, pts: number): string => {
  const parts = RESOURCES.filter((r) => (b[r] ?? 0) > 0).map((r) => `${n1(b[r]! / pts)} ${r}`);
  return parts.length ? parts.join(', ') : 'nothing';
};
const avgAttack = avgDamage;
const cost = (b: Bundle) => bundleText(b) || 'free';
const n1 = (x: number) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toString() : '∞');
const pct = (x: number) => `${Math.round(x * 100)}%`;
// A terrain as the cards name it: "crystal field", not the code's "ley".
const terrainName = (t: keyof typeof TERRAIN_NOUN) => TERRAIN_NOUN[t].replace(/ hex$/, '');

function table(head: string[], rows: (string | number)[][]): string {
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

// ---------- sections ----------

function economy(): string {
  return `## Economy baseline

- Start: ${cost(TUNING.startingResources)}. Tower income: ${cost(TUNING.towerProduction)} a round, no dice.
- Cards: each round, draw ${TUNING.buildingCardsDrawn} building cards and keep 1, plus ${TUNING.actionCardsPerRound} card from the action deck (action cards and dragons; see Decks); hand cap ${TUNING.handCap}. Basic buildings (${Object.values(BUILDINGS).filter((b) => b.basic).map((b) => b.name).join(', ')}) need no card.
- Win at ${TUNING.pointsToWin} points. Titles are ${TUNING.titlePoints} points each, from a minimum (see Points).
- Each hatched dragon eats ${TUNING.livestockPerDragon} livestock a round; eggs don't eat. The tower makes ${TUNING.towerProduction.livestock ?? 0}.
- Gold: no basic building makes it. It comes from raids${goldMakers().length ? `, ${goldMakers().join(', ')}` : ''} and clearing fauna. The merchants don't trade it.
- Merchants: ${TUNING.bankRate}:1, basic resources only (not gold). With a port, its resource at ${orList([...new Set(Object.values(BUILDINGS).filter((b) => b.bankRate).map((b) => `${b.bankRate!.rate}:1`))])}: ${Object.values(BUILDINGS).filter((b) => b.bankRate).map((b) => b.name).join(', ')}.`;
}

// What a game with reduced costs charges instead: only what differs.
function reducedCosts(): string {
  const rows = Object.values(BUILDINGS).filter((b) => b.reducedCost).map((b) => [b.name, cost(b.cost), cost(b.reducedCost!)]);
  return `## Reduced costs

Being tried out: in a game made with reduced costs (a TV opened at \`/tv?costs=reduced\`), these cost less. Everything else costs the same, and the rest of this sheet is without them.

${table(['Name', 'Cost', 'Reduced cost'], rows)}`;
}

// Every building, upgrade, action card and dragon: what it costs and does.
function costs(): string {
  const pts = (n?: number) => (n ? String(n) : '—');
  const row = (c: { name: string; copies?: number; cost: Bundle }, does: string, points: string) => [c.name, kindOf(c), deckOf(c), c.copies ?? '—', cost(c.cost), does, points];
  const rows: (string | number)[][] = [
    ...Object.values(BUILDINGS).map((b) => row(b, b.beside ? `${b.text} Build adjacent to ${besideText(b.beside)}.` : b.text, pts(b.points))),
    ...Object.values(UPGRADES).map((u) => row(u, u.text, pts(u.points))),
    ...Object.values(ACTIONS).map((a) => row(a, a.text, a.effect === 'hidden_point' ? String(a.amount) : '—')),
    ...Object.values(DRAGONS).map((d) => row(d, `${d.element}, grows a stage every ${d.growthTime} rounds`, '—')),
  ];
  return `## Costs

Everything that can be bought, as the game has it. Deck is the deck its cards are in (see Decks); a kind isn't a deck, and dragons are in the action deck. Basic buildings have no copies and are in no deck: anyone may build them, no card needed. Dragons are worth no points; they count toward Strongest Dragon Army (see Points).

${table(['Name', 'Kind', 'Deck', 'Copies', 'Cost', 'Does', 'Points'], rows)}`;
}

function goldMakers(): string[] {
  return Object.values(BUILDINGS).filter((c) => c.makes?.gold).map((c) => `${c.name}s`);
}

function production(): string {
  const workshop = Object.values(UPGRADES).find((u) => u.baseBonus);
  const rows = Object.values(BUILDINGS).filter((b) => b.produces).map((b) => {
    const p = b.produces!;
    return [b.name, terrainName(b.terrain!), cost(b.cost), `${p.base ? `${p.base} + ` : ''}d${p.die} ${p.resource} (avg ${n1(p.base + (p.die + 1) / 2)})`];
  });
  const extra = workshop ? `\n\n${workshop.name} (${cost(workshop.cost)}): makes ${workshop.baseBonus} more a round${workshop.stackBonus !== undefined ? `, and each more ${workshop.name} on the same building ${workshop.stackBonus} more` : ''}.${workshop.base ? ` Also added without the card, as a special project, for ${cost(specialProjectCost('upgrade', workshop.cost))}.` : ''}` : '';
  return `## Basic production buildings

Anyone may build these, no card needed.

${table(['Building', 'Terrain', 'Cost', 'Makes each round'], rows)}${extra}`;
}

// Building cards whose effect counts their neighbours.
function neighbourCards(): string {
  const cards = Object.values(BUILDINGS).filter((b) => b.per);
  const terrains = new Set<string>(TERRAINS);
  const rows = cards.map((b) => {
    const noun = b.per === 'production' ? 'production building' : CLASS_NAMES[b.per as BuildingClass];
    const counted = terrains.has(b.per!) ? `${TERRAIN_NOUN[b.per as keyof typeof TERRAIN_NOUN]}es` : `${noun.replace(/y$/, 'ie')}s (${b.perOwn ? 'your own' : "anyone's"})${b.perMax ? `, up to ${b.perMax}` : ''}`;
    return [b.name, CLASS_NAMES[b.class], counted, cost(b.cost), `${cost(b.makes!)} a round`];
  });
  return `## Building cards that count their neighbours

Each effect is multiplied by how many of the building's six neighbouring hexes count: hexes of a terrain (built on or not), or buildings of a class, whoever owns them unless the card says yours (the tower is a monument and a dragon building).

${table(['Card', 'Class', 'Counts', 'Cost', 'Each one adds'], rows)}`;
}

function land(): string {
  const terrains = TERRAINS.filter((t) => t !== 'ocean');
  const counts = [2, 3, 4, 5, 6];
  const deal = counts.map(terrainCounts);
  const rows = terrains.map((t) => [terrainName(t), Object.values(BUILDINGS).filter((b) => b.terrain === t).map((b) => b.name).join(', ') || '—', ...deal.map((d, i) => t === 'harbor' ? '6' : t === 'mountain' ? `${d[t]} + peak` : t === 'desert' ? `${d[t]} + ${counts[i]} towers` : `${d[t]}`)]);
  const size = counts.map((p) => `${p}p radius ${mapRadius(p)}${p === 2 ? ' less a row off two opposite sides, the ones away from the towers' : ''} (${landHexes(p).length} land hexes)`).join(', ');
  return `## Land

The land is ringed by ocean, where nothing is built. Each of its six coasts has one natural harbor at a random spot between its corners; ports go only on harbors. Land: ${size}. The rest of the land is dealt a fixed number of each terrain, shuffled: each terrain gets an equal share, rounded down, and the remainder is desert. So every map for a player count has the same mix; only where each hex lies is random.

Towers sit on desert hexes at fixed spots by player count: on corners of the ring one in from the coast, except with 5 players: then they spread evenly around the ring 4 from the centre, since five of six corners would give the two seats beside the empty one far more land.

Where the terrain lies is random, but the map is shuffled again until every start has about as much room for basic buildings as the others: in each ring from 1 to ${TUNING.fairStart.rings} steps out from its tower, and in those rings together, a start's opportunity is within ${pct(TUNING.fairStart.tolerance)} of the average across starts. Opportunity is the hexes a basic building can go on, plus ${n1(1 - TUNING.fairStart.oceanCost)} for each ocean hex (desert and harbor hexes count nothing). The average can differ from game to game, and which resources lie near each start is still random.

${table(['Players', 'Towers', 'From the centre', 'Land within 3 steps', 'Land nearest each tower'], counts.map(towerRow))}

${table(['Terrain', 'For', ...counts.map((p) => `${p}p`)], rows)}`;
}

// Each seat's land at the start: within 3 steps of its tower, and nearest its
// tower (a hex as near two towers counts half to each).
function towerRow(p: number): string[] {
  const towers = towerSpots(p).map((k) => parseKey(k)!);
  const land = landHexes(p);
  const near = towers.map(() => 0);
  for (const [q, r] of land) {
    const d = towers.map(([a, b]) => distance(q - a, r - b));
    const m = Math.min(...d);
    const ties = d.filter((x) => x === m).length;
    d.forEach((x, i) => { if (x === m) near[i] += 1 / ties; });
  }
  const span = (xs: number[]) => { const lo = Math.min(...xs), hi = Math.max(...xs); return lo === hi ? `${lo}` : `${lo}–${hi}`; };
  const within3 = towers.map(([a, b]) => land.filter(([q, r]) => distance(q - a, r - b) <= 3).length);
  return [`${p}`, towerSpots(p).join(' '), span(towers.map(([q, r]) => distance(q, r))), span(within3), span(near.map((x) => Math.round(x)))];
}

function growth(gt: number, perRound: number, stage: number) {
  return Math.ceil((stage * gt) / perRound);
}

// Every way to make points that can be bought, with what it pays.
type PointSource = { name: string; pays: Bundle; shown: string; points: number; ready: string };
function pointSources(): PointSource[] {
  const out: PointSource[] = [];
  for (const b of Object.values(BUILDINGS).filter((b) => b.points)) {
    out.push({ name: b.beside ? `${b.name}, adjacent to ${besideText(b.beside)}` : b.name, pays: b.cost, shown: cost(b.cost), points: b.points!, ready: b.makes || b.produces ? 'now, and makes resources' : 'now' });
  }
  for (const a of Object.values(ACTIONS).filter((a) => a.effect === 'hidden_point')) {
    out.push({ name: `${a.name} (action card)`, pays: a.cost, shown: cost(a.cost), points: a.amount!, ready: 'now, uses a hand slot' });
  }
  return out;
}

function points(): string {
  const rows = pointSources().map((s) => [s.name, s.shown, s.points, perPoint(s.pays, s.points), s.ready]);
  return `## Points

Every way to buy points. Building points are flat: they never count what's adjacent. Dragons are worth no points. Great beasts are worth their points to whoever slays them (see Great beasts), and the top kingdoms theirs each time they fall, to the most combat power standing (see Raids).

${table(['Source', 'Pays', 'Points', 'Pays per point', 'Ready'], rows)}

Titles: ${TUNING.titlePoints} points each, for most combat power across your dragons (at least ${TUNING.titleMinimum.army}; a dragon counts its stage's power, as in Dragons, hurt or not, eggs 0), most tower floors (at least ${TUNING.titleMinimum.tower}) and most gold (at least ${TUNING.titleMinimum.hoard}). Tower floors are worth no other points (each houses ${BUILDINGS.tower_floor.dragonCapacity} more dragon); gold held is worth points only through Largest Hoard.`;
}

function dragons(): string {
  const rows = Object.values(DRAGONS).filter((d, i, all) => !d.base || all.findIndex((x) => x.base) === i).map((d) => [
    d.base ? 'Base dragon (any element)' : d.name, d.base ? 'any' : d.element, cost(d.cost), d.growthTime, d.targeting,
    ...d.stages.map((s) => `**${combatPower(s)}**: ${s.hp}hp ${s.targets}×${s.dice}d${s.sides} (${n1(avgAttack(s))})`),
  ]);
  return `## Dragons

Each stage: combat power (see Raids), health, targets × dice (average damage a combat round, before elements).

${table(['Dragon', 'Element', 'Cost', 'Growth time', 'Targets', 'Hatchling', 'Young', 'Adult'], rows)}

The element wheel, for everything that fights (dragons, defenders, fauna, great beasts), whichever side strikes: a hit from an element that beats what it hits deals double damage. That's the only element effect. Neutral beats nothing, and nothing beats it.

${table(['Element', 'Beats', 'Weak to'], UNIT_ELEMENTS.map((e) => [e, e === 'neutral' ? '—' : ELEMENT_BEATS[e], ELEMENT_WEAK[e].join(', ') || '—']))}`;
}

// Fed productions a dragon with this much damage takes to be whole again.
const roundsToWhole = (damage: number) => Math.ceil(damage / TUNING.healPerRound);

function healing(): string {
  const base = Object.keys(DRAGONS).find((k) => DRAGONS[k].base)!;
  const ko = [1, 2, 3].map((st) => `${STAGE_NAMES[st]} ${roundsToWhole(DRAGONS[base].stages[st - 1].hp)}`).join(', ');
  const big = Object.values(DRAGONS).reduce((m, d) => (d.stages[2].hp > m.stages[2].hp ? d : m));
  return `Healing: a hurt dragon heals ${TUNING.healPerRound} health at each production it's fed, instead of growing. It fights with the health it has left; only a knocked-out one (0 health) can't fight, and its next fed production brings it back. From knocked out to whole, a base dragon takes: ${ko} rounds of not growing; the ${big.name}, the toughest adult, ${roundsToWhole(big.stages[2].hp)}.`;
}

function raids(): string {
  const targetRows = Object.keys(TARGETS).map((k) => {
    const t = TARGETS[k];
    const units = t.units.map((u) => UNITS[u]);
    return [
      t.name, t.units.map((u) => UNITS[u].name).join(', '), `**${targetPower(k)}**`, units.reduce((s, u) => s + u.hp, 0),
      n1(units.reduce((s, u) => s + avgAttack(u), 0)), cost(t.loot), t.points ?? '—',
    ];
  });
  const unitRows = Object.values(UNITS).map((u) => [u.name, combatPower(u), u.hp, `${u.targets}×${u.dice}d${u.sides} (${n1(avgAttack(u))})`, u.element]);
  return `## Raids

Defenders:

${table(['Unit', 'Power', 'Health', 'Attack (avg)', 'Element'], unitRows)}

Everything that fights, on either side, hits up to its targets number of different enemies each combat round. Dragons, perched ones too, pick them by their targeting rule; defenders and beasts pick at random.

Combat power is √(health × average damage a combat round), rounded; a kingdom's is its defenders' summed, and raiders' powers add up the same way. It ignores elements and targeting, so it is a rough guide on purpose.

Kingdoms (all are on the ballot each raid; average damage is the defenders' total a combat round). Loot is the printed loot below plus the gold the kingdom has hoarded: each round, raid or not, each kingdom that didn't fall that round adds 1 gold (once, however many raids), and one that falls goes back to its printed loot. Shared loot is split by the combat power each player has in the raid not knocked out at the end, fought or held back (each resource rounded down; what's left over is handed out 1 at a time, the most power first and equal powers in the round's turn order, carrying on from one resource to the next). A kingdom with points scores them each time it falls, for the player with the most of that power (a dragon counts its stage's power, hurt or not; equal powers go in the round's turn order).

${table(['Kingdom', 'Defenders', 'Power', 'Total health', 'Avg damage a round', 'Loot', 'Points'], targetRows)}

${healing()}`;
}

function fauna(): string {
  const unitRows = Object.entries(FAUNA).map(([k, f]) => {
    const odds = FAUNA_WEIGHTS[k] ? pct(FAUNA_WEIGHTS[k] / Object.values(FAUNA_WEIGHTS).reduce((a, b) => a + b)) : 'cards only';
    return [f.name, combatPower(f), f.hp, `${f.targets}×${f.dice}d${f.sides} (${n1(avgAttack(f))})`, f.element, cost(f.loot), odds];
  });
  const cardRows = Object.values(ACTIONS).filter((a) => a.effect === 'send_fauna').map((a) => [a.name, FAUNA[a.fauna!].name, cost(a.cost), a.copies]);
  return `## Fauna

Beasts on the map. Nothing is built on a hex with fauna, and a building under fauna is suppressed: it counts as if it weren't there (see the rules). On their turn, any player may send raid-ready dragons against any beast, in the raids' combat; the hits they take stay on them, into the round's raids, as after a raid. If the beast falls, it is gone and its loot goes to that player, even if they lose to a dragon perched beside it, unless a card placed it: then there is no loot. If not, it stays at full health. In production, each beast has a 1 in ${TUNING.faunaWanderOdds} chance to move to a random adjacent land hex with no tower or beast; one beside no other beast is ${TUNING.faunaSpreadWeight === 2 ? 'twice' : `${TUNING.faunaSpreadWeight} times`} as likely. A beast adjacent to another, great beasts aside, always moves if it can. New fauna comes only from cards.

${table(['Beast', 'Power', 'Health', 'Attack (avg)', 'Element', 'Loot', 'Starting odds'], unitRows)}

On the starting map: one beast per ${TUNING.landHexesPerFauna} land hexes, none within 1 step of a tower. Each one's kind is rolled by the odds above. Where they lie and their kinds are rolled again until every start is hit about as hard: its penalty is within ${pct(TUNING.fairFauna.tolerance)} of the average across starts. A start's penalty is the power of each beast near its tower, times ${TUNING.fairFauna.weights.map((w, i) => `${w} at ${i + 2} steps`).join(', ')}; farther beasts and great beasts count nothing. The average can differ from game to game.

Cards that send fauna (action cards; see Decks for how often they come):

${table(['Card', 'Sends', 'Cost', 'Copies'], cardRows)}`;
}

// The great beasts: their stats, and when a grown dragon can exist.
function beasts(): string {
  const unitRows = Object.entries(BEASTS).map(([k, b]) => [
    b.name, b.hp, `${b.targets}×${b.dice}d${b.sides} (${n1(avgAttack(b))})`, b.element, b.points,
    k === 'thunderbird' ? 'the mountain peak at the centre' : 'the ocean, starting beside one harbor; in production it moves to another ocean hex, each as likely as it is far',
  ]);
  const base = Object.values(DRAGONS).find((d) => d.base)!;
  const hatchery = Object.values(BUILDINGS).find((b) => b.growthBonus)!;
  const adult = growth(base.growthTime, 1, 3);
  const fast = growth(base.growthTime, 1 + hatchery.growthBonus!, 3);
  return `## Great beasts

Two on every map, the top tier of the fauna: fought like fauna (on your turn, your dragons, to the end), and it is at full health for every fight. Each holds its hex and every hex next to it: nothing is built there while it lives, and a building there is suppressed while it's held. The player who slays one scores its points for good; it never comes back. Once the Thunderbird falls, every production building on or next to its peak makes ${TUNING.peakBonus} more a round. The Leviathan keeps to ocean hexes whose hold is clear of every tower's adjacent hexes.

${table(['Beast', 'Health', 'Attack (avg)', 'Element', 'Points', 'Lives in'], unitRows)}

A single beast takes one hit per dragon a combat round, so a dragon's extra targets don't help here; nor do a beast's against a lone dragon.

When that force exists: a base egg (any element, by special project, or a dragon card of the element) is an adult ${adult} rounds after it is hatched, ${fast} with a ${hatchery.name}. `;
}

// Every card in a deck, in deck order (as DECKS lists them), with its kind.
type DeckName = keyof typeof DECKS;
const DECK_TITLE: Record<DeckName, string> = { building: 'Building deck', action: 'Action deck' };
function deckCards(d: DeckName): { name: string; kind: string; copies: number }[] {
  return DECKS[d].flatMap((defs) => Object.values(defs as Record<string, { name: string; copies?: number }>))
    .filter((c) => c.copies)
    .map((c) => ({ name: c.name, kind: kindOf(c), copies: c.copies! }));
}
const deckOf = (c: object): string => (Object.keys(DECKS) as DeckName[]).find((d) => DECKS[d].some((defs) => Object.values(defs).includes(c as never) && (c as { copies?: number }).copies)) ?? 'none';
function kindOf(c: object): string {
  if (Object.values(BUILDINGS).includes(c as never)) return (c as { basic?: boolean }).basic ? 'basic building' : 'building card';
  if (Object.values(UPGRADES).includes(c as never)) return 'upgrade';
  if (Object.values(ACTIONS).includes(c as never)) return 'action card';
  return (c as { base?: boolean }).base ? 'base dragon' : 'dragon card';
}

function deck(): string {
  const decks = (Object.keys(DECKS) as DeckName[]).map((d) => {
    const cards = deckCards(d);
    const total = cards.reduce((s, c) => s + c.copies, 0);
    const kinds = [...new Set(cards.map((c) => c.kind))].map((k) => {
      const of = cards.filter((c) => c.kind === k);
      return `${of.length} kinds of ${k} (${of.reduce((s, c) => s + c.copies, 0)} cards)`;
    });
    const rows: (string | number)[][] = cards.map((c) => [c.name, c.kind, c.copies, pct(c.copies / total)]);
    rows.push(['**Total**', '', `**${total}**`, '**100%**']);
    return `### ${DECK_TITLE[d]}: ${total} cards

${kinds.join(' + ')} = ${total} cards.

${table(['Card', 'Kind', 'Copies', 'Share of deck'], rows)}`;
  });
  return `## Decks

There are ${Object.keys(DECKS).length} decks, and these tables are all of each one: every card in it, its copies, and the total. The building deck holds every building card and upgrade. The action deck holds every action card and every dragon, base dragons included. Basic buildings are in neither deck. A card goes to its deck's discards when it's built, played or discarded, so a copy's count doesn't cap how many of it can be on the board. When a deck runs out, its discards are shuffled into a new one.

${decks.join('\n\n')}`;
}

function demand(): string {
  // Where each resource is wanted: summed over every card's cost, weighted by
  // copies in the deck, against where it comes from.
  const spend = Object.fromEntries(RESOURCES.map((r) => [r, 0])) as Record<Resource, number>;
  const all = [...Object.values(BUILDINGS), ...Object.values(UPGRADES), ...Object.values(ACTIONS), ...Object.values(DRAGONS)];
  for (const c of all) for (const r of RESOURCES) spend[r] += (c.cost[r] ?? 0) * (c.copies ?? 0);
  const total = RESOURCES.reduce((s, r) => s + spend[r], 0);
  const sources = (r: Resource) => {
    const s: string[] = [];
    if (TUNING.towerProduction[r]) s.push(`tower ${TUNING.towerProduction[r]}`);
    for (const b of Object.values(BUILDINGS)) if (b.produces?.resource === r || b.makes?.[r]) s.push(b.name);
    const loot = Object.values(TARGETS).filter((t) => t.loot[r]).length;
    if (loot) s.push(`raid loot (${loot} of ${Object.keys(TARGETS).length} kingdoms)`);
    if (Object.values(FAUNA).some((f) => f.loot[r])) s.push('clearing fauna');
    return s.join(', ') || 'nothing';
  };
  const rows = RESOURCES.map((r) => [r, spend[r], pct(spend[r] / total), sources(r)]);
  return `## Resource demand

How much of each resource every card in both decks costs in total (each card counted once per copy; basic buildings aren't cards and aren't counted), plus where it comes from. Dragon upkeep (${TUNING.livestockPerDragon} livestock per hatched dragon a round) comes on top.

${table(['Resource', 'In all card costs', 'Share', 'Comes from'], rows)}`;
}

export function datasheet(): string {
  return `# Tuning datasheet

Generated from \`src/data.ts\` by \`npm run datasheet\`; don't edit by hand. \`npm test\` fails when it is out of date, so after changing any number, rerun \`npm run datasheet\` and read the diff. It holds the raw rules only: every number as \`src/data.ts\` has it, with nothing simulated.

${[economy(), deck(), costs(), reducedCosts(), production(), land(), neighbourCards(), points(), dragons(), raids(), fauna(), beasts(), demand()].join('\n\n')}
`;
}

export const DATASHEET_PATH = fileURLToPath(new URL('../docs/datasheet.md', import.meta.url));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(DATASHEET_PATH, datasheet());
  console.log(`Wrote ${DATASHEET_PATH}`);
}
