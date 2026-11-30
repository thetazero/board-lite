// The games this device is in, which is what the home page and a TV's new room
// list as saved games, and the finished ones it was in, whose recaps the home
// page lists: a server lists a game only to a device that holds one of
// its seats, or was its TV (its token, which never leaves this browser but to
// ask). No DOM here, so the tests can read it.

import type { RecapRow, SavedGame } from '../src/state.ts';
import { esc, savedWhen } from './common.ts';

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
interface Held { code: string; token: string }
/** A game to list, and whether this device is its TV rather than one of its players. */
export type MyGame = SavedGame & { tv: boolean };

const ASK = 100; // games asked about at once (rust/src/server.rs, MAX_ASKED)

const parse = (text: string | null): unknown => {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
};

/** The seat this phone was last in: `/` opens it, unless its game is saved. */
export function lastSeat(store: Store): Held | null {
  const s = parse(store.getItem('seat')) as Held | null;
  return s?.code && s?.token ? { code: s.code, token: s.token } : null;
}

// A phone from before the list remembers only its last seat.
function seats(store: Store): Map<string, string> {
  const all = parse(store.getItem('games'));
  const held = new Map<string, string>(Object.entries(all && typeof all === 'object' ? (all as Record<string, string>) : {}));
  const last = lastSeat(store);
  if (last) held.set(last.code, last.token);
  return held;
}
const put = (store: Store, held: Map<string, string>) => store.setItem('games', JSON.stringify(Object.fromEntries(held)));

/** This device's seat in a room. */
export const seatIn = (store: Store, code: string): string | null => seats(store).get(code) ?? null;

export function keepSeat(store: Store, code: string, token: string) {
  const held = seats(store);
  held.set(code, token);
  put(store, held);
  store.setItem('seat', JSON.stringify({ code, token }));
}

/** The seat isn't this device's any more, or its player took the game off the list. */
export function forgetSeat(store: Store, code: string) {
  const held = seats(store);
  held.delete(code);
  put(store, held);
  if (lastSeat(store)?.code === code) store.removeItem('seat');
}

const TV = 'tv:'; // tv:ABCD is the token of the TV of room ABCD (tv.ts)
function tvs(store: Store): Held[] {
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i) ?? '').filter((k) => /^tv:[A-Z]{4}$/.test(k));
  return keys.map((k) => ({ code: k.slice(TV.length), token: store.getItem(k) ?? '' })).filter((h) => h.token);
}

/** Which of a started game's seats looks like this device's player's, of those that can be taken: the one
 * with the name they typed or it remembers, or the only one left (with no open seat to take instead). A default, never forced. */
export function likelySeat(names: string[], free: number[], open: boolean, name: string): number | null {
  const same = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const own = names.findIndex((n) => same(n) === same(name));
  if (own >= 0) return free.includes(own) ? own : null;
  return free.length === 1 && !open ? free[0] : null;
}

export function forgetGame(store: Store, g: { code: string; tv: boolean }) {
  if (g.tv) store.removeItem(TV + g.code);
  else forgetSeat(store, g.code);
}

/** This device's games to continue, the newest first; only the ones it's the TV of with `tvOnly`. */
export async function myGames(store: Store, tvOnly = false): Promise<MyGame[]> {
  const mine: (Held & { tv: boolean })[] = tvOnly ? [] : [...seats(store)].map(([code, token]) => ({ code, token, tv: false }));
  const seated = new Set(mine.map((h) => h.code)); // a game this device also plays in opens on its seat
  for (const h of tvs(store)) if (!seated.has(h.code)) mine.push({ ...h, tv: true });
  const found: MyGame[] = [];
  for (let i = 0; i < mine.length; i += ASK) {
    const some = mine.slice(i, i + ASK);
    const r = await fetch('/api/saved', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ games: some.map(({ code, token }) => ({ code, token })) }), signal: AbortSignal.timeout(5000) }).catch(() => null);
    const said = r?.ok ? ((await r.json().catch(() => null)) as { games: SavedGame[]; gone: string[]; over?: Record<string, string> } | null) : null;
    if (!said) continue;
    for (const g of said.games) found.push({ ...g, tv: some.find((h) => h.code === g.code)!.tv });
    // A game that ended with this device away leaves its recap.
    for (const h of some) if (said.over?.[h.code]) keepRecap(store, said.over[h.code]);
    // Over, or no longer this device's: never asked about again.
    for (const h of some) if (said.gone.includes(h.code) && (h.tv || seatIn(store, h.code) === h.token)) forgetGame(store, h);
  }
  return found.sort((a, b) => (b.savedAt ?? Infinity) - (a.savedAt ?? Infinity) || 0);
}

// The finished games' recaps, by id. The list is never asked to forget one: a
// recap the server no longer has isn't listed.
function recapIds(store: Store): string[] {
  const ids = parse(store.getItem('recaps'));
  return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
}

/** A game this device was in is over: its recap goes on the list. */
export function keepRecap(store: Store, id: string) {
  const ids = recapIds(store);
  if (!ids.includes(id)) store.setItem('recaps', JSON.stringify([...ids, id]));
}

/** This device's finished games, the newest first. */
export async function myRecaps(store: Store): Promise<RecapRow[]> {
  const ids = recapIds(store);
  const found: RecapRow[] = [];
  for (let i = 0; i < ids.length; i += ASK) {
    const r = await fetch('/api/saved', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recaps: ids.slice(i, i + ASK) }), signal: AbortSignal.timeout(5000) }).catch(() => null);
    const said = r?.ok ? ((await r.json().catch(() => null)) as { recaps?: RecapRow[] } | null) : null;
    found.push(...(said?.recaps ?? []));
  }
  return found.sort((a, b) => Date.parse(b.ended) - Date.parse(a.ended));
}

const FEW = 3; // finished games listed before Show all

/** The finished games' rows. */
export const recapRows = (recaps: RecapRow[]): string => recaps.map((r) =>
  `<li><a class="button" href="/recap/${esc(r.id)}"><b>${esc(r.names.join(', '))}</b><small>${esc(`${r.names[r.winner]} wins, ${new Date(r.ended).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`)}</small></a></li>`).join('');

/** Where a game opens: on this device's seat, or as its TV. */
export const gameLink = (g: { code: string; tv: boolean }): string => (g.tv ? `/tv?room=${g.code}` : `/${g.code}`);

const when = (g: MyGame): string => `Round ${g.round}, ${g.savedAt === null ? 'in progress' : `saved ${savedWhen(g.savedAt)}`}`;

/** The list's rows; `removing` is the code of the one being taken off it, `host` the address the site is shown at. */
export function gameRows(games: MyGame[], removing: string | null, host: string): string {
  return games.map((g) => g.code === removing
    ? `<li class="removing"><span class="who">To continue it later, open <b class="url">${esc(host + gameLink(g))}</b></span><button data-forget="${esc(g.code)}">Remove</button><button class="ghost" data-keep>Cancel</button></li>`
    : `<li><a class="button" href="${esc(gameLink(g))}"><b>${esc(g.names.join(', '))}</b><small>${esc(when(g))}</small></a><button class="x" data-remove-game="${esc(g.code)}" aria-label="Remove ${esc(g.names.join(', '))}" title="Remove">×</button></li>`).join('');
}

/** The saved games in `box`, drawn again as they're removed, then the finished ones; nothing if there are none. */
export class GameList {
  games: MyGame[] = [];
  recaps: RecapRow[] = [];
  private all = false;
  private removing: string | null = null;
  private store: Store;
  private host: () => string;
  constructor(store: Store, host: () => string) {
    this.store = store;
    this.host = host;
  }
  async load(tvOnly = false) {
    this.games = await myGames(this.store, tvOnly);
    // After the games: asking about those finds the ones that ended. A TV's lobby lists only games to continue.
    this.recaps = tvOnly ? [] : await myRecaps(this.store);
    this.all = false;
    this.removing = null;
  }
  draw(box: HTMLElement | null) {
    if (!box) return;
    const top = box.querySelector('ul')?.scrollTop ?? 0;
    box.innerHTML = (this.games.length ? `<h3>Saved games</h3><ul>${gameRows(this.games, this.removing, this.host())}</ul>` : '')
      + (this.recaps.length ? `<h3>Finished games</h3><ul>${recapRows(this.all ? this.recaps : this.recaps.slice(0, FEW))}</ul>${this.all || this.recaps.length <= FEW ? '' : '<button class="ghost" data-all>Show all</button>'}` : '');
    const ul = box.querySelector('ul');
    if (ul) ul.scrollTop = top;
    const ask = (code: string | null) => {
      this.removing = code;
      this.draw(box);
    };
    box.querySelectorAll<HTMLElement>('[data-remove-game]').forEach((b) => (b.onclick = () => ask(b.dataset.removeGame!)));
    box.querySelectorAll<HTMLElement>('[data-all]').forEach((b) => (b.onclick = () => {
      this.all = true;
      this.draw(box);
    }));
    box.querySelectorAll<HTMLElement>('[data-keep]').forEach((b) => (b.onclick = () => ask(null)));
    box.querySelectorAll<HTMLElement>('[data-forget]').forEach((b) => (b.onclick = () => {
      const g = this.games.find((x) => x.code === b.dataset.forget);
      if (g) forgetGame(this.store, g);
      this.games = this.games.filter((x) => x !== g);
      ask(null);
    }));
  }
}
