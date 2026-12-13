//! The hex map in axial coordinates.
use crate::data::*;
use crate::rng::Rng;
use indexmap::IndexMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer, de::Error};
use std::cmp::Ordering;
use std::fmt;
use std::hash::{BuildHasherDefault, Hash, Hasher};

/// A hex's key: "q,r" to everything outside, and it sorts as that text does.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct K(pub i32, pub i32);

#[derive(Default)]
pub struct KHash(u64);
impl Hasher for KHash {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, b: &[u8]) {
        for x in b {
            self.write_u64(*x as u64);
        }
    }
    fn write_u64(&mut self, n: u64) {
        self.0 = (self.0 ^ n).wrapping_mul(0x9E37_79B9_7F4A_7C15);
        self.0 ^= self.0 >> 29;
    }
}
pub type Hexes<T> = IndexMap<K, T, BuildHasherDefault<KHash>>;

impl Hash for K {
    fn hash<H: Hasher>(&self, h: &mut H) {
        h.write_u64(((self.0 as u32 as u64) << 32) | self.1 as u32 as u64)
    }
}
impl fmt::Display for K {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "{},{}", self.0, self.1)
    }
}
impl Ord for K {
    fn cmp(&self, o: &K) -> Ordering {
        self.to_string().cmp(&o.to_string())
    }
}
impl PartialOrd for K {
    fn partial_cmp(&self, o: &K) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Serialize for K {
    fn serialize<Z: Serializer>(&self, s: Z) -> Result<Z::Ok, Z::Error> {
        s.collect_str(self)
    }
}
impl<'de> Deserialize<'de> for K {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<K, D::Error> {
        K::parse(&String::deserialize(d)?).ok_or_else(|| D::Error::custom("not a hex"))
    }
}
impl K {
    pub fn parse(s: &str) -> Option<K> {
        let (q, r) = s.trim().split_once(',')?;
        let num = |x: &str| {
            let d = x.strip_prefix('-').unwrap_or(x);
            if d.is_empty() || !d.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            // Off any map, however far.
            let n: i32 = d.parse().unwrap_or(1_000_000_000).min(1_000_000_000);
            Some(if x.starts_with('-') { -n } else { n })
        };
        Some(K(num(q)?, num(r)?))
    }
    pub fn neighbors(self) -> [K; 6] {
        DIRECTIONS.map(|(q, r)| K(self.0 + q, self.1 + r))
    }
    pub fn adjacent(self, o: K) -> bool {
        distance(self.0 - o.0, self.1 - o.1) == 1
    }
}

pub const PEAK: K = K(0, 0);
pub const DIRECTIONS: [(i32, i32); 6] = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)];

fn is_false(b: &bool) -> bool {
    !*b
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Hex {
    pub q: i32,
    pub r: i32,
    pub terrain: Key,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fauna: Option<Key>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub sent: bool,
}
impl Hex {
    pub fn ocean(&self) -> bool {
        self.terrain.0 == "ocean"
    }
    pub fn beast(&self) -> bool {
        self.fauna.is_some_and(|f| is_beast(f.0))
    }
}

pub fn distance(q: i32, r: i32) -> i32 {
    q.abs().max(r.abs()).max((q + r).abs())
}
fn map_radius(players: usize) -> i32 {
    match players {
        ..=3 => 4,
        4 => 5,
        _ => 6,
    }
}
/// Is (q, r) land on the map for this many players? A hexagon, but with 2 players
/// the two opposite sides away from the towers are each trimmed by a row.
fn is_land(players: usize, q: i32, r: i32) -> bool {
    let radius = map_radius(players);
    distance(q, r) <= radius && !(players == 2 && r.abs() == radius)
}
fn land_hexes(players: usize) -> usize {
    let radius = map_radius(players);
    (-radius..=radius).map(|q| (-radius..=radius).filter(|r| is_land(players, q, *r)).count()).sum()
}
/// The hexes of each of the six coasts, between its corners.
fn coasts(players: usize) -> [Vec<(i32, i32)>; 6] {
    let mut at = (map_radius(players), 0);
    std::array::from_fn(|side| {
        let step = DIRECTIONS[(side + 2) % 6];
        let mut walked = vec![];
        while is_land(players, at.0 + step.0, at.1 + step.1) {
            at = (at.0 + step.0, at.1 + step.1);
            walked.push(at);
        }
        walked.pop();
        walked
    })
}
pub fn tower_spots(players: usize) -> Vec<K> {
    if players == 5 {
        return vec![K(4, -1), K(3, -4), K(-2, -2), K(-4, 2), K(-1, 4)];
    }
    let d = map_radius(players) - 1;
    let corners: &[usize] = match players {
        2 => &[0, 3],
        3 => &[0, 2, 4],
        4 => &[0, 1, 3, 4],
        _ => &[0, 1, 2, 3, 4, 5],
    };
    corners.iter().map(|i| K(DIRECTIONS[*i].0 * d, DIRECTIONS[*i].1 * d)).collect()
}
fn ring(d: i32) -> Vec<(i32, i32)> {
    let mut out = vec![];
    for i in 0..6 {
        let (c, s) = (DIRECTIONS[i], DIRECTIONS[(i + 2) % 6]);
        for j in 0..d {
            out.push((c.0 * d + s.0 * j, c.1 * d + s.1 * j));
        }
    }
    out
}
fn terrain_deck(players: usize) -> Vec<Key> {
    let open = land_hexes(players) as i64 - tower_spots(players).len() as i64 - 1 - 6;
    let total: i64 = DATA.terrain_weights.values().sum();
    let mut deck = vec![];
    for (t, w) in &DATA.terrain_weights {
        if *t != "desert" {
            deck.extend(vec![Key::of(t); (open * w / total) as usize]);
        }
    }
    let desert = open as usize - deck.len();
    deck.extend(vec![Key::of("desert"); desert]);
    deck
}

// Enough that the land practically always comes out fair: with 6 players about
// 1 roll in 2,500 is, with fewer 1 in 700 or better (#648).
const LAND_ROLLS: usize = 50_000;
const FAUNA_ROLLS: usize = 2000;

// Rejection sampling: the first roll whose spread is within the tolerance, or
// the fairest of max_rolls.
fn fairest<T>(max_rolls: usize, tolerance: f64, mut roll: impl FnMut() -> (f64, T)) -> T {
    let mut best: Option<(f64, T)> = None;
    for _ in 0..max_rolls {
        let (spread, rolled) = roll();
        if spread <= tolerance {
            return rolled;
        }
        if best.as_ref().is_none_or(|b| spread < b.0) {
            best = Some((spread, rolled));
        }
    }
    best.unwrap().1
}

// The land first, then the fauna on it: each is rolled until it's fair.
pub fn generate_map(rng: &mut Rng, players: usize) -> Hexes<Hex> {
    let blank = blank(players);
    let land = fairest(LAND_ROLLS, tuning().fair_start.tolerance[players - 2], || {
        let land = roll_land(rng, &blank);
        (start_spread(&land, &blank), land)
    });
    let mut hexes = blank.hexes;
    for (h, t) in hexes.values_mut().zip(land.terrain) {
        h.terrain = t;
    }
    place_beasts(land.beasts, &mut hexes, players);
    let towers = tower_spots(players);
    let land: Vec<K> = hexes.iter().filter(|(_, h)| !h.ocean()).map(|(k, _)| *k).collect();
    let spots: Vec<K> = land.iter().copied().filter(|k| towers.iter().all(|t| distance(k.0 - t.0, k.1 - t.1) >= 2) && !near_beast(&hexes, *k)).collect();
    let n = (land.len() as f64 / tuning().land_hexes_per_fauna + 0.5).floor() as usize;
    let fauna = fairest(FAUNA_ROLLS, tuning().fair_fauna.tolerance, || {
        let fauna = roll_fauna(rng, spots.clone(), n);
        (spread(&towers.iter().map(|t| fauna_penalty(&fauna, *t)).collect::<Vec<_>>()), fauna)
    });
    for (k, f) in fauna {
        hexes[&k].fauna = Some(f);
    }
    hexes
}

fn roll_fauna(rng: &mut Rng, mut spots: Vec<K>, n: usize) -> Vec<(K, Key)> {
    rng.shuffle(&mut spots);
    spots.into_iter().take(n).map(|k| (k, fauna_kind(rng))).collect()
}

fn fauna_kind(rng: &mut Rng) -> Key {
    let weights = &DATA.fauna_weights;
    let mut left = rng.roll(weights.values().sum());
    for (f, w) in weights {
        left -= w;
        if left <= 0 {
            return Key::of(f);
        }
    }
    unreachable!("a roll is within the weights' sum")
}

// How hard the starting fauna hits the start at tower t: src/data.ts, fairFauna.
fn fauna_penalty(fauna: &[(K, Key)], t: K) -> f64 {
    let weights = &tuning().fair_fauna.weights;
    let weight = |k: K| usize::try_from(distance(k.0 - t.0, k.1 - t.1) - 2).ok().and_then(|i| weights.get(i)).copied().unwrap_or(0);
    fauna.iter().map(|(k, f)| weight(*k) * DATA.fauna[f.0].attack().power()).sum::<i64>() as f64
}

// The furthest any start is from the average, as a share of it.
fn spread(starts: &[f64]) -> f64 {
    let avg = starts.iter().fold(0.0, |a, x| a + x) / starts.len() as f64;
    if avg == 0.0 {
        return 0.0;
    }
    starts.iter().fold(0.0, |worst: f64, x| worst.max((x - avg).abs() / avg))
}

/// What every roll of the land shares: the map before its terrain is rolled,
/// and the indices in it of the hexes a roll fills or the starts are judged by.
struct Blank {
    hexes: Hexes<Hex>,
    coasts: Vec<Vec<usize>>,
    open: Vec<usize>,
    deck: Vec<Key>,
    // Per tower, per ring.
    rings: Vec<Vec<Vec<usize>>>,
    green: Vec<&'static str>,
}

/// One roll of the land: each hex's terrain, and where the great beasts' dice fell.
struct Land {
    terrain: Vec<Key>,
    beasts: [f64; 2],
}

fn blank(players: usize) -> Blank {
    let radius = map_radius(players);
    let (ocean, desert) = (Key::of("ocean"), Key::of("desert"));
    let mut hexes: Hexes<Hex> = Hexes::default();
    for q in -radius - 1..=radius + 1 {
        for r in (-radius - 1).max(-q - radius - 1)..=(radius + 1).min(-q + radius + 1) {
            let land = is_land(players, q, r);
            if land || K(q, r).neighbors().iter().any(|n| is_land(players, n.0, n.1)) {
                hexes.insert(K(q, r), Hex { q, r, terrain: if land { desert } else { ocean }, fauna: None, sent: false });
            }
        }
    }
    hexes[&PEAK].terrain = Key::of("mountain");
    let towers = tower_spots(players);
    let at = |(q, r): (i32, i32)| hexes.get_index_of(&K(q, r));
    let coasts = coasts(players).into_iter().map(|between| {
        let open: Vec<(i32, i32)> = between.iter().copied().filter(|(q, r)| !K(*q, *r).neighbors().iter().any(|n| towers.contains(n))).collect();
        (if open.is_empty() { between } else { open }).into_iter().filter_map(at).collect()
    });
    let rings = towers.iter().map(|t| (1..=tuning().fair_start.rings).map(|d| ring(d).into_iter().filter_map(|(q, r)| at((t.0 + q, t.1 + r))).collect()).collect());
    Blank {
        coasts: coasts.collect(),
        open: hexes.iter().enumerate().filter(|(_, (k, h))| h.terrain == desert && !towers.contains(k)).map(|(i, _)| i).collect(),
        deck: terrain_deck(players),
        rings: rings.collect(),
        green: DATA.basic_buildings.iter().filter_map(|b| DATA.buildings[b].terrain).collect(),
        hexes,
    }
}

fn roll_land(rng: &mut Rng, blank: &Blank) -> Land {
    let harbor = Key::of("harbor");
    let mut terrain: Vec<Key> = blank.hexes.values().map(|h| h.terrain).collect();
    for spots in &blank.coasts {
        terrain[rng.pick(spots)] = harbor;
    }
    let mut deck = blank.deck.clone();
    rng.shuffle(&mut deck);
    let open = blank.open.iter().filter(|i| terrain[**i] != harbor).copied().collect::<Vec<_>>();
    for (t, i) in deck.into_iter().zip(open) {
        terrain[i] = t;
    }
    Land { terrain, beasts: [rng.next(), rng.next()] }
}

fn start_spread(land: &Land, blank: &Blank) -> f64 {
    let worth: Vec<f64> = land
        .terrain
        .iter()
        .map(|t| if t.0 == "ocean" { 1.0 - tuning().fair_start.ocean_cost } else if blank.green.contains(&t.0) { 1.0 } else { 0.0 })
        .collect();
    let mut totals = vec![0.0; blank.rings.len()];
    let mut worst: f64 = 0.0;
    for d in 0..tuning().fair_start.rings as usize {
        let starts: Vec<f64> = blank.rings.iter().map(|rings| rings[d].iter().fold(0.0, |a, i| a + worth[*i])).collect();
        worst = worst.max(spread(&starts));
        totals.iter_mut().zip(starts).for_each(|(t, x)| *t += x);
    }
    worst.max(spread(&totals))
}

/// Is hex k held by a great beast: on it, or next to it?
pub fn near_beast(hexes: &Hexes<Hex>, k: K) -> bool {
    hexes.get(&k).is_some_and(|h| h.beast()) || k.neighbors().iter().any(|n| hexes.get(n).is_some_and(|h| h.beast()))
}

fn place_beasts(dice: [f64; 2], hexes: &mut Hexes<Hex>, players: usize) {
    let pick = |die: f64, of: &[K]| of[(die * of.len() as f64) as usize];
    hexes[&PEAK].fauna = Some(Key::of("thunderbird"));
    let mut harbors: Vec<K> = hexes.iter().filter(|(_, h)| h.terrain.0 == "harbor").map(|(k, _)| *k).collect();
    harbors.sort();
    let harbor = pick(dice[0], &harbors);
    let waters = leviathan_waters(hexes, players);
    let sea: Vec<K> = harbor.neighbors().into_iter().filter(|n| hexes.get(n).is_some_and(|h| h.ocean())).collect();
    let clear: Vec<K> = sea.iter().copied().filter(|n| waters.contains(n)).collect();
    let k = pick(dice[1], if clear.is_empty() { &sea } else { &clear });
    hexes[&k].fauna = Some(Key::of("leviathan"));
}

pub fn leviathan_waters(hexes: &Hexes<Hex>, players: usize) -> Vec<K> {
    let towers = tower_spots(players);
    let near = |k: K| towers.iter().any(|t| distance(t.0 - k.0, t.1 - k.1) <= 1);
    let mut sea: Vec<K> = hexes.iter().filter(|(_, h)| h.ocean()).map(|(k, _)| *k).collect();
    sea.sort();
    let clear: Vec<K> = sea.iter().copied().filter(|s| !s.neighbors().iter().any(|n| hexes.contains_key(n) && near(*n))).collect();
    if clear.is_empty() { sea } else { clear }
}
