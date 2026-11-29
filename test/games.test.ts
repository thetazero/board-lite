// The games a device remembers (web/games.ts, #622): its own only, each on its
// own seat, and taken off its list without touching the table's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forgetGame, gameLink, gameRows, keepRecap, keepSeat, lastSeat, likelySeat, myGames, myRecaps, recapRows, seatIn, type Store } from '../web/games.ts';

function device(with_: Record<string, string> = {}): Store {
  const m = new Map(Object.entries(with_));
  return {
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k),
    key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; },
  };
}

// A server that knows these tokens, by code; null: the game is in progress.
async function served<T>(rooms: Record<string, { tokens: string[]; savedAt: number | null }>, fn: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = (async (_: string, init: { body: string }) => {
    const asked = JSON.parse(init.body).games as { code: string; token: string }[];
    const own = asked.filter((h) => rooms[h.code]?.tokens.includes(h.token));
    return Response.json({ games: own.map((h) => ({ code: h.code, savedAt: rooms[h.code].savedAt, round: 3, names: ['Ada', 'Bram'] })), gone: asked.filter((h) => !own.includes(h)).map((h) => h.code) });
  }) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
}

test('several games are listed, newest first, each on its own seat; the last one joined is the one to reopen', async () => {
  const d = device();
  keepSeat(d, 'AAAA', 'a1');
  keepSeat(d, 'BBBB', 'b1');
  keepSeat(d, 'CCCC', 'c1');
  assert.deepEqual(lastSeat(d), { code: 'CCCC', token: 'c1' });
  const list = await served({ AAAA: { tokens: ['a1'], savedAt: 10 }, BBBB: { tokens: ['b1'], savedAt: 20 }, CCCC: { tokens: ['c1'], savedAt: null }, DDDD: { tokens: ['d1'], savedAt: 5 } }, () => myGames(d));
  assert.deepEqual(list.map((g) => g.code), ['CCCC', 'BBBB', 'AAAA']);
  assert.deepEqual(list.map(gameLink), ['/CCCC', '/BBBB', '/AAAA']);
  assert.equal(seatIn(d, 'AAAA'), 'a1');
  assert.equal(seatIn(d, 'DDDD'), null);
});

test('removing a game, or losing its seat, takes it off this device only', async () => {
  const rooms = { AAAA: { tokens: ['a1', 'a2'], savedAt: 10 }, BBBB: { tokens: ['other'], savedAt: 20 } };
  const d = device(), friend = device();
  keepSeat(friend, 'AAAA', 'a2');
  keepSeat(d, 'BBBB', 'b1'); // someone else has the seat now
  keepSeat(d, 'AAAA', 'a1');
  const [g, ...rest] = await served(rooms, () => myGames(d));
  assert.deepEqual([g.code, rest.length, seatIn(d, 'BBBB')], ['AAAA', 0, null]);
  forgetGame(d, g);
  assert.equal(lastSeat(d), null, 'nor does the site reopen it');
  assert.deepEqual(await served(rooms, () => myGames(d)), []);
  assert.equal((await served(rooms, () => myGames(friend))).length, 1);
});

test('a TV lists the games it was the TV of; a phone from before the list keeps its seat', async () => {
  const rooms = { AAAA: { tokens: ['host', 'seat'], savedAt: 10 }, BBBB: { tokens: ['host2'], savedAt: 20 } };
  const d = device({ 'tv:AAAA': 'host', 'tv:BBBB': 'host2', 'tv:': '', seat: JSON.stringify({ code: 'AAAA', token: 'seat' }) });
  assert.deepEqual((await served(rooms, () => myGames(d, true))).map(gameLink), ['/tv?room=BBBB', '/tv?room=AAAA']);
  assert.deepEqual((await served(rooms, () => myGames(d))).map(gameLink), ['/tv?room=BBBB', '/AAAA'], 'a game it plays in opens on its seat');
});

test('a server that does not answer costs nothing on the list', async () => {
  const d = device();
  keepSeat(d, 'AAAA', 'a1');
  const real = globalThis.fetch;
  globalThis.fetch = () => Promise.reject(new Error('down'));
  try {
    assert.deepEqual(await myGames(d), []);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(seatIn(d, 'AAAA'), 'a1');
});

test('a row says the round and whether it is saved; removing says how to come back', () => {
  const g = { code: 'AAAA', savedAt: null, round: 3, names: ['<Ada>', 'Bram'], tv: false };
  assert.match(gameRows([g], null, 'h'), /&lt;Ada&gt;, Bram.*Round 3, in progress/);
  assert.match(gameRows([g], 'AAAA', 'h'), /open <b class="url">h\/AAAA/);
});

test("a finished game's recap stays on this device's list, whether it saw the end or was away for it", async () => {
  const d = device(), stranger = device();
  keepRecap(d, 'aaaaaaaaaaaa');
  keepRecap(d, 'aaaaaaaaaaaa');
  keepSeat(d, 'BBBB', 'b1');
  const row = (id: string, ended: string) => ({ id, ended, names: ['<Ada>', 'Bram'], winner: 1 });
  const all = [row('aaaaaaaaaaaa', '2026-01-01T12:00:00Z'), row('bbbbbbbbbbbb', '2026-02-01T12:00:00Z')];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_: string, init: { body: string }) => {
    const b = JSON.parse(init.body) as { games?: unknown[]; recaps?: string[] };
    return Response.json({ games: [], gone: b.games ? ['BBBB'] : [], over: b.games ? { BBBB: 'bbbbbbbbbbbb' } : {}, recaps: all.filter((r) => b.recaps?.includes(r.id)) });
  }) as typeof fetch;
  try {
    assert.deepEqual(await myGames(d), []);
    assert.equal(seatIn(d, 'BBBB'), null);
    assert.deepEqual((await myRecaps(d)).map((r) => r.id), ['bbbbbbbbbbbb', 'aaaaaaaaaaaa'], 'newest first, each once');
    all.pop();
    assert.deepEqual((await myRecaps(d)).map((r) => r.id), ['aaaaaaaaaaaa'], 'one the server no longer has is not listed');
    assert.deepEqual(await myRecaps(stranger), []);
  } finally {
    globalThis.fetch = real;
  }
  assert.match(recapRows(all), /href="\/recap\/aaaaaaaaaaaa".*&lt;Ada&gt;, Bram.*Bram wins, /);
});

test("a new device's seat: the typed name's, else the only one left; never one that's taken, nor over an open seat", () => {
  const names = ['Ada', 'Bram', 'Rowan Q'];
  assert.equal(likelySeat(names, [0, 1, 2], false, ' rowan  q '), 2);
  assert.equal(likelySeat(names, [0, 1], false, ''), null, 'no name: nothing to go by');
  assert.equal(likelySeat(names, [1], false, ''), 1);
  assert.equal(likelySeat(names, [1], true, 'Zed'), null, 'Zed may want the open seat');
  assert.equal(likelySeat(names, [1], false, 'Ada'), null, "Ada's seat is taken: Bram's isn't Ada's");
});
