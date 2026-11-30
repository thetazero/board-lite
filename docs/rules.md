# board-lite rules (as the engine plays them)

You are a wizard who raises dragons. Build out from your tower, hatch and feed dragons, raid neutral kingdoms for gold, and be first to **50 points**. All numbers live in `src/data.ts` and are first guesses awaiting playtests.

**Hidden** (your phone): your hand, and your resources other than gold. **Public** (the TV): the map, buildings, dragons, titles, everyone's gold, hand sizes, trade offers.

**Setup.** The land is ringed by ocean, with one natural harbor on each coast. Its terrain is shuffled, but every map for a player count has the same mix: as many mountain, forest, crystal field and meadow hexes as each other, and desert hexes for the rest. Wild **fauna** holds some hexes at least 2 steps from any tower: Wolves, Cave Bears and Basilisks, each rolled at random (45%, 35% and 20%), and placed so each player has about as much of it near their tower. Two **great beasts**: the Thunderbird on the mountain peak at the center, and the Leviathan in the ocean beside one harbor. Each player has a tower (fixed spot by player count), 6 stone, timber, crystal and livestock, and a Fire Dragon egg. A random player goes first in round 1, and the first player moves 1 seat left each round after that.

## A round: four phases

1. **Production** (in turn order). Your tower makes 1 stone, timber, crystal and livestock. Each basic production building rolls its own die (a quarry makes 1d4 stone; its first Workshop adds 2, each more Workshop on it 1). Building cards make what their text says, without dice. Then each of your dragons eats 1 livestock, oldest first, while you have any. Eggs don't eat, and grow however little livestock you have. Then each beast that isn't a great beast has a 1 in 3 chance to move to a random adjacent land hex with no tower or beast; one beside no other beast is twice as likely. A beast adjacent to another that isn't a great beast always moves, if it can. The Leviathan moves to a random other ocean hex, each as likely as it is far, so it usually swims well away; it never holds a hex adjacent to a tower. A hurt dragon heals 7 health; any other grows 1 step (plus 1 per hatchery you own). A dragon that goes hungry doesn't heal or grow. A hurt dragon still fights, with the health it has left; a **knocked-out** dragon (0 health) can't fight until it heals. A dragon moves up a life stage (egg → hatchling → young → adult) when its steps reach its card's growth time.
2. **Cards** (all at once). Draw 1 action card and 2 building cards; keep 1 of the building cards and discard the other. Players draw in turn order, then everyone keeps at once. Building cards hold buildings and upgrades; action cards hold actions and dragon eggs. A card you build, play or discard goes to its deck's discard pile; when a deck runs out, its discard pile is shuffled into a new deck.
3. **Actions** (one player at a time). On your turn, in any order and as often as you can pay:
   - **Build** on an empty land hex (no building, no beast) adjacent to one of your buildings: a basic building, no card needed (a quarry on a mountain hex, a lumber camp on a forest hex, a crystal mine on a crystal field hex, a pasture on a meadow hex, or a roost anywhere), or a building card from your hand (a port goes on a harbor hex; a monument card goes adjacent to what its card names). Or add a **tower floor** on your tower, no card needed.
   - **Upgrade**: put an upgrade card on one of your buildings of its class. A building may take any number of upgrades.
   - **Play** an action card, or hatch a dragon card as an egg (needs a free roost space).
   - **Clear** a hex: send any of your raid-ready dragons against what holds it, its beast and every rival dragon perched there, together. It's a raid's combat (below), fought to the end. If the beast falls, it's gone and its loot is yours (a beast a card placed has none), even if you lose to a dragon perched beside it; if not, it stays, at full health. A perched dragon keeps its hits, and one knocked out goes home. Clearing doesn't use your dragons up: those not knocked out may clear another hex this turn, and still raid. A great beast is fought the same way. **Auto clear** does this for you on your own buildings: one hex at a time, the weakest (least combat power) first, each time with all your raid-ready dragons, until none of your buildings is held or a fight is lost. It skips great beasts.
   - **Perch**: send any of your raid-ready dragons to perch on a rival's building (not a tower). They stay until you **recall** them on your turn or they're knocked out, and don't raid or clear while there.
   - **Special project** (no card): hatch a base egg of any element for double the card's cost, or add a Workshop to one of your buildings for triple the card's cost.
   - **Merchants**: trade 4 of one resource for 1 of another (2:1 for the resource your port names: a Stone, Timber, Crystal or Livestock Port). The merchants don't trade gold.
   - **Trade** with other players: resources and cards. Anyone may offer to the acting player, and the acting player may offer to one player or to anyone: the first to accept an offer to anyone trades. An offer gives or gets something, and you only offer what you have; you can't ask for more gold than the other player has. You may offer cards from your hand, and everyone sees which, but you can't ask for cards. You may accept an offer only if you both still have what it trades. Accepted trades are binding. The acting player answers every offer made to them before ending their turn; their own open offers expire when it ends.
4. **Raid** (all at once). Repeat once per War Horn played this round. If no one has a raid-ready dragon, there is no raid.
   - **Combat power** is a rough guide printed on every dragon and kingdom: √(health × average damage a combat round), a kingdom's being its defenders' added up. Raiders whose powers add up past a kingdom's usually win, but it ignores elements and targeting, so it can mislead.
   - **Vote**: everyone with a raid-ready dragon votes for one of the kingdoms, in the open: everyone sees each vote as it's cast. Your vote is worth your raid-ready dragons' combat power, added up, and the kingdom with the most power voting for it is raided. If you have no raid-ready dragon, you don't vote. Ties are a coin flip. Easy kingdoms give almost nothing; hard ones a lot.
   - **Fight or hold back**: once the target is chosen, everyone with a raid-ready dragon (hatched, not knocked out, not perched) is in the raid with all of them: the dragons their vote counted. Each player in it secretly chooses which of them fight, all, some or none. Dragons held back stay out of the combat and take no hits, but are still in the raid: they share the loot if the kingdom falls. Once the fight starts, no one can pull out, and the hits a dragon takes stay on it while it heals. The more dragons fight, the faster the defenders fall and the fewer hits each takes. If everyone holds back, the raid is off.
   - **Combat**, in rounds. As the fight starts, a coin flip decides which side strikes first each round: the dragons or the defenders. Everything that fights, on either side, hits up to as many different enemies as its targets number, rolling its dice against each: never the same one twice in a round. Dragons, perched ones too, pick them by their card's targeting rule; kingdoms' defenders and beasts pick at random. The side that won the flip strikes, then the other side strikes with what it has left standing. Every hit, either way, follows the **element wheel**: a hit from an element that beats what it hits deals double damage. A dragon at 0 health is knocked out and goes home. Rounds repeat until every defender or every dragon has fallen.
   - **Loot**: if every defender falls, the players in the raid split the loot by the combat power each has in it not knocked out, fought or held back, rounded down. A dragon knocked out in the fight counts for nothing. What's left over is handed out 1 at a time, the most power first (equal powers in this round's turn order), carrying on from one resource to the next: 3 equal players splitting 2 livestock and 2 gold get 1 livestock, 1 livestock, then 1 gold, and the first player gets the last gold. A kingdom that falls goes back to its printed loot. After the round's last raid, each kingdom that didn't fall that round adds 1 gold to its loot, even if there was no raid.
   - **Points**: the two strongest kingdoms, Cinderkeep and Titan's Throne, are also worth points (1 and 2) each time they fall. The player with the most of that power (in the raid, not knocked out) scores them (a dragon counts its stage's power, hurt or not; equal powers in this round's turn order).

**End of round.** Anyone holding more than 7 cards discards down to 7, choosing which; you can't discard at any other time. If anyone has 50 or more points, the highest total wins (ties: most gold, then earliest in this round's turn order).

**Table talk.** Anyone may talk at any time, to everyone or privately to one player. Promises bind no one; only accepted trades do.

**Fauna.** Nothing is built on a hex with a beast, and a building under a beast is suppressed until the beast is cleared. Anyone may clear any beast. New beasts come only from cards (Rouse the Bear places a Cave Bear, Wake the Basilisk a Basilisk) on any land hex with no tower or beast: next to someone, or on their building. A beast a card placed gives no loot.

**Elements.** Every dragon, defender, beast and great beast has an element: fire, ice, lightning, air, water or neutral. On the element wheel each element beats exactly one other:

water → fire → ice → air → lightning → water

(Water beats fire, fire beats ice, ice beats air, air beats lightning, lightning beats water.) A hit from an element that beats what it hits deals double damage, whoever strikes: dragons against defenders and beasts, defenders and beasts against dragons, and dragons against dragons. That's the only element effect. Neutral beats nothing, and nothing beats it.

| Element | Beats | Weak to |
|---|---|---|
| water | fire | lightning |
| fire | ice | water |
| ice | air | fire |
| air | lightning | ice |
| lightning | water | air |
| neutral | nothing | nothing |

**Perched dragons.** A building with a dragon perched on it is suppressed, as under a beast. Several dragons may perch on one building, whoever owns them, and they fight together when someone clears it. Perched dragons eat, heal and grow as at home, and a hurt one keeps perching. Nothing stops a tower: no beast or dragon goes on one.

**Suppressed buildings.** A suppressed building counts as if it weren't there: it makes nothing, is worth no points, houses no dragons, and nothing counts it as adjacent. Only its hex stays taken: nothing is built there. With more dragons than room, you keep them all but can't hatch more until there's room.

**Great beasts.** Each holds its hex and every hex adjacent to it: nothing is built there while it lives, and a building there is suppressed, as under a beast. When the Leviathan moves on, a building it held works again. Whoever slays one scores **4 points** for good, and it never comes back: a race. The Thunderbird is air; the Leviathan is water. Once the Thunderbird is slain, each production building on or adjacent to its peak makes 2 more each round.

**Adjacent hexes.** Every building has a class (stone building, timber building, crystal building, livestock building, gold building, dragon building, monument or trade building; each basic building that makes a resource is in that resource's class, with the building cards that make the same, and the Market is the gold building). Stone, timber, crystal, livestock and gold buildings are the **production buildings**; the tower is a monument and a dragon building. Many building cards count their 6 adjacent hexes, either hexes of a terrain, built on or not ("each adjacent meadow hex"), or buildings of a class, whoever owns them ("each adjacent livestock building"). The count is always the current one: an adjacent building built later counts too.

## Points

Dragons are worth no points; they count toward Strongest Dragon Army.

- Production buildings: 1 each, every stone, timber, crystal, livestock and gold building, basic or card.
- Workshops: 1 each, on top of the building's.
- Monument cards (Monument, Standing Stones, Lighthouse, Guildhall): 2 each. Each goes adjacent to at least one of what its card names: a monument (a tower is one), a crystal field hex, an ocean hex or a trade building. No other building is worth points: not the tower, not its floors.
- Secret Hoard cards: 2 each while in hand (hidden until the end).
- Great beasts: 4 each to whoever slays it, for good.
- Kingdoms: Cinderkeep 1 and Titan's Throne 2, each time one falls, to the player with the most combat power in the raid not knocked out.
- Titles, 7 each: Strongest Dragon Army (most combat power across your dragons, at least 55; eggs count 0), Tallest Tower (most floors, at least 4) and Largest Hoard (most gold, at least 20). Tower floors (6 stone and 4 gold, no card) are worth no points but count toward Tallest Tower, and each houses 1 more dragon. The holder keeps a title on a tie.

## Cards

Basic buildings (no card): quarry, lumber camp, crystal mine, pasture, roost, tower floor. Building cards and upgrades are listed with their text and cost in a player's view, in `src/data.ts`, and with what they're worth in `docs/datasheet.md`: 21 buildings across the 8 classes, most of which count what's adjacent, and 2 upgrades (Workshop, Nesting Grounds). Action cards: Windfall, Buried Treasure, Growth Elixir, Healing Potion, War Horn, Secret Hoard, Rouse the Bear, Wake the Basilisk, and 15 dragons (a base dragon named for its element, like the Fire Dragon, and 2 special dragons per element).

## Tips

Mistakes players often make, and how to avoid them.

- Empty hexes run out by the end of the game. Build out early, so your rivals don't box you in.
- A lone dragon perched on a rival's building is easy prey: its owner can clear it with all their dragons at once.
