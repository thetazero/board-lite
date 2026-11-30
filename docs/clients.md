# Playing on a TV and phones

The board runs in a browser on the TV; each player joins from their phone's browser. One machine runs the server; the TV and phones only need a browser on the same network. Phones, the TV, the command line, Claude players and bots can all sit at one table. To play against Claude, see [`play-vs-claude.md`](play-vs-claude.md).

## Run it

Needs Node 22.18 or newer.

```
npm install
npm run serve                  # or: npm run serve -- --port 8080
```

It prints the addresses to use:

```
board-lite is running on port 8080.
  TV:     http://localhost:8080/tv   (or http://192.168.1.20:8080/tv)
  Phones: http://192.168.1.20:8080/
  Phones over Tailscale: http://100.101.102.103:8080/
```

1. **TV:** open the TV address (or the bare address on the TV or a desktop, and press **Host on this screen**; on a phone, **Host on a TV** says what to open on the TV) and press **Full screen** in the top corner (or F11). The button is always there in the lobby; in a game it shows while the mouse moves. It shows the room's QR code, address and 4-letter code. While people join, it plays a minute's explanation of the game, over and over. The server's terminal prints the commands that seat a CLI or Claude player in each new room.
2. **Phones:** scan the QR code (or type the address), type a name, tap **Join**. The name is remembered.
3. **Start:** with 2 to 6 players, press **Start game** on the TV or the phone of the first to join (if they leave, or are away for a minute, of the next player who is here). **Add a bot** fills a seat with the test bot; the same two remove anyone with **×**. A second TV opened on the room's address shows the room but has no buttons, unless no other TV is watching: then it becomes the TV.

**Phones can't connect?** They must be on the same Wi-Fi as the server, or the same tailnet using its Tailscale address, and the firewall must allow the port (ufw: `sudo ufw allow 8080/tcp`, or `sudo ufw allow in on tailscale0`). Some guest Wi-Fi blocks devices from reaching each other.

**Reconnecting:** a TV that reloads while the server fails keeps trying until its game is back; a TV address with a wrong code says so and offers a new room. A phone that reloads, sleeps or drops off the Wi-Fi gets its seat back when the page is open again. A page whose connection goes quiet (no word from the server for 40 seconds, though it pings every 15) connects again by itself, so it never sits on an old moment of the game until someone reloads it. On another phone, open the room's address, or type its code on the home page, and tap your name.

**Scenes the TV missed:** a TV that was offline or reloaded shows the board as it is now: it doesn't play the scenes it missed (`web/tvscenes.ts`), and if the phones wait for one it isn't playing, it has the server let them go on. Saving the game ends the scene on the TV and the phones' wait for it. (A TV reloaded in the opening round plays its production again, with no one waiting.)

**Titles:** when a title changes hands, the TV says so at the top for a few seconds: who takes it and who loses it, with the points each way (`web/titles.ts`). It holds nothing up and never shows over a scene: a title that changes in one is told after it. One that changes as the game ends shows on the board before the recap starts.

**Nobody stalls the table:**

- **Element wheel:** the ring of colored dots by your points on the phone opens the rulebook at **Elements**: which element beats which.
- **Rules:** **Rules** (on the home page, when joining, in the lobby, and at the top of the phone in a game) opens a small rulebook over whatever screen you are on. It starts with **How to play**: the goal, the round and the points. Then every hex, border, building, beast, dragon, element, kingdom and action card, each building, beast and dragon drawn as the TV draws it. **Close** goes back to where you were. The TV carries no labels for these; the rulebook is where you look them up.
- **Save:** to stop partway through and pick the game up another day, **⋯** next to your name → **Save game**, or **Save game** in the TV's top corner (it shows while the mouse moves). The game stops for everyone; see [Saving a game](#saving-a-game).
- **Quit:** **⋯** next to your name → **Quit game**. A bot plays your seat; tap your name at the room's address to come back. When everyone quits, the game ends, and the TV says so; 10 minutes later the server forgets the room, and the TV opens a new one.
- **Away:** a minute after a player's phone is gone, their seat is open: someone new can join it at the room's address. When the table waits on it, the first player (the first in seat order who is here, as in the lobby) can tap **Let a bot play**, or leave it open. If they don't for 3 minutes, anyone can. The phone's page answers the server's pings, so one that loses its Wi-Fi counts as gone a minute after it last answered; after a server restart, everyone has a minute to reconnect. The seat goes back to them when their phone returns, unless someone joined it. A seat a bot plays is kept for its player.
- **Not at their phone:** when the game has waited 3 minutes on someone whose phone is still connected, the first player (the next one here, if it's their own seat) can tap **Open seat**: it's then open, as above. Only that player's own move, or **Take your seat back** on their phone, closes it again.

The stand-in bot (`standInMove` in `src/bot.ts`) only makes the moves needed for the game to go on.

**Restarts:** the server saves each game to `~/.cache/board-lite/rooms/<code>.json` after every change, with the ids of the taps already done, so one retried after a restart happens once. After a restart, `npm run serve` hosts every room from the last 6 hours again, every saved game however old, and games left idle (see [Saving a game](#saving-a-game)), and everyone reconnects to their own seat. `npm run serve -- --game <file>` hosts one game file. A game file with no seats file has every seat open: the TV and phones show the lobby, and the game goes on once every seat is taken by a player or a bot.

## Saving a game

**Save game** (on any phone's **⋯** menu, or the TV's top corner) stops the game where it is, for everyone: no one can move, bots and Claude players included. The TV and the phones show **Game saved**, with who sits where and the room's code. **Home** goes to the home page, where a new game starts, and keeps your seat; Claude players stop too.

To pick it up later, open the home page: **Saved games** lists the games this phone is in and the ones this screen was the TV of, the newest first, with any that someone else has continued. Tapping one opens it on your own seat, or on the TV; a TV's new room lists its games along the bottom too. A device that was never in the game opens the site and types the room's code, which **Game saved** shows. On a phone, **Join** then offers the seats no one is at: the one with the name typed (or the only one left) comes first, as **Take Ada's seat**, and the others are a tap away. On a big screen, **Open** beside the code, under **Host on this screen**, makes it the TV. The room's address leads to the same seats. Then anyone presses **Continue**, on the TV or a phone. The game goes on where it was, and the Claude players come back to their own seats by themselves, remembering the game so far (the server starts their runner again with `--resume`; see [`play-vs-claude.md`](play-vs-claude.md#saving-and-continuing)).

The list is each device's own (`web/games.ts`): the server lists a game only to a device that holds the token of one of its seats or of its TV, so strangers see nothing. **×** takes a game off this device's list only; its address still opens it. Opening the site goes straight back to a game in progress, and to the home page if the game is saved. A finished game isn't listed.

**Left idle:** a game under way that nothing happens in for 6 hours saves itself, as if someone had pressed **Save game** when it stopped: it's under **Saved games**, and anyone at the table continues it. One that went idle while no server ran is saved when the server next starts, for up to 30 days. A game that is over, or that every player quit, isn't saved, nor is one hosted with `--game`, which stays open.

A saved game is kept until it's continued, however long that is: the server never forgets it, and hosts it again after a restart. It's saved as its room's files, `~/.cache/board-lite/rooms/<code>.json` and `<code>.seats.json`.

## The game log

For development only: players never see it. Every room also writes `~/.cache/board-lite/rooms/<code>.log.jsonl`, one JSON object per line and only ever appended to, so games can be analyzed in a time-aware way later. Each line has its time (`t`, ISO; `ms`, ms epoch), who sent it (`by`: `phone`, `cli`, `claude`, `player` for a client that didn't say, `bot`, `standIn`, `tv` or `game`, with `seat` and `name` for a seat) and its `type`:

- `event`: an entry of the game's log, with its index `i` there, its round, text and typed `ev`, and the `command` behind it: JSON, as in [`cli.md`](cli.md#decision-commands) (text in logs from before typed commands). Dice, new rounds, fights and titles are the game's, with `cause` saying whose command set them off.
- `refused`: a command the engine turned down, and why.
- `join`, `bot`, `leave`, `handover` (a seat taken back or claimed mid-game), `quit`, `open` (the first player opens a seat whose phone is here), `standIn` (a bot starts playing for someone), `back`, `connect` and `disconnect` (phones' and TVs' live streams), `start`, `save`, `continue`, and `load` (a game file hosted again, with how long its log was then). A TV's `connect` and `disconnect` carry its page's id, `tv`, new each time the page loads.
- `hold` and `release`: the server holds the phones for `scenes` (each its `kind`, the index `i` of its `event`, and its length `ms`), until `until`, and lets them go. A hold that comes during another adds to it, and one `release` names all their scenes. A save, or a TV that reloads, releases them early. The game's end holds the phones too, for `summary` (its `i` the `final` event): `until` is then the most it can be, and it has its own `release`, when the TV shows the final scores or is gone. A `hold` with no `release` before the next `load` was cut off by the server stopping. With no one watching, or no scene to play, nothing is held.
- `sceneStart` and `sceneEnd`: a TV (`tv`, its page's id) starts and ends the scene of event `i`. `cut` on the end: it stopped early, because the table went back to the lobby (the game was saved, say), the TV came back online to newer ones, or someone skipped the summary. `summary` starts again if someone watches it again. A start with no end: that TV closed or reloaded, or couldn't reach the server; its `disconnect` says when it left. A game with no TV has `hold` and `release` only: a phone's table view reports nothing. The times are when the server heard.

Games saved before the log existed still load and play; their old entries just have no time; logs from before scenes were logged just have no such lines. A `load` line says from which entry on the log covers the game. `jq -c 'select(.type=="event") | [.t, .by.kind, .by.name, .text]' <code>.log.jsonl` prints the game as it went. The format is documented in `rust/src/gamelog.rs`.

## After the game

When the game ends in front of the TV, it plays a short summary (about half a minute): the points race drawn a round at a time, with its turning points (titles taken, great beasts slain, kingdoms that score points and the strongest kingdom yet to fall), then everyone's dragon power and production over the game, then where everyone's points came from. **Skip** jumps to the final scores. They come with a QR code to the game's **recap page** (`/recap/<id>`), the same story to keep or share on a phone; **Watch again** plays the summary again. The phones say to watch the TV, and don't show the winner or the standings, until the TV shows the final scores. If the TV reloads it goes straight to them; if it closes, the phones go on 20 seconds later; and however the TV fares, they wait 75 seconds at most.

To find a recap later, open the home page: **Finished games**, under **Saved games**, lists the games this phone was in and the ones this screen was the TV of, the newest first; tapping one opens its recap. A device away when the game ended still lists it: it asks with its seat's or the TV's token, which the server knows while the room's files last. The list is in that browser alone, so another device opens the recap's link instead. A TV's new room lists only saved games.

The recap is one file, `~/.cache/board-lite/recaps/<id>.json` (built by `src/recap.ts` when the game ends), so its link still opens after the table starts a new game and the old room is gone. The page (`web/recap.html`) draws everything from that file: to put recaps on a website later, host the page and the files, and point the TV's QR code there.

## Playing with no TV

On the home page (the server's bare address), type your name and tap **Play with no TV**. Your phone makes the room and shows its QR code for the others, and the address to open on a TV if one turns up later. One phone and a few bots is a whole game.

Each phone has a **You / Table** switch by the talk bar: Table shows what the TV would, as a flat map. Scenes (production rolls, dragons healing and growing, fights) cut to the table on their own and back when they end; while one plays, You is off, since there is nothing to do there yet. Whatever was showing, a decision that opens for you (a vote, your turn, a card to keep) always shows on You.

Only the server says when a scene plays (`web/view.ts`): the phone shows the table while the server holds the game for a scene, and goes back once the server says it's over or the scene's time is up on the phone's own clock, whichever comes first. The table in its frame has no say. So a phone that was asleep or offline doesn't catch up on the scenes it missed, and a scene can't keep a phone on the table after the game has moved on. The opening round's production is held for too, as soon as a phone is in the room.

The switch is on the phone in a game with a TV too, so a player away from the TV can still see the table. There the table loads the first time you tap **Table**, scenes cut to it only from then on, and You stays on.

**Switching between a TV and no TV:** whether the table has a TV isn't fixed when the room is made. Open the TV on the room (`/tv?room=<code>`) at any time, in the lobby or mid-game, and it's the table's TV from then on: the phones say to watch it, and scenes play there. If no other TV is watching, it also gets the TV's buttons (**Start game**, **Add a bot**). Close it, and 20 seconds later (time for a TV to reload) the table goes on with no TV: each phone shows the table itself, as above. No one changes seats, and the game goes on where it was.

When the game ends, the table plays the same summary as the TV, as a scene the phone cuts to, and ends on the final scores with **Watch again** and **Open the recap** (the recap page) in place of the QR code. Every phone's own end screen has **Open the recap** too, with a TV or without.

## Playing from the command line

```
node src/cli.ts join http://192.168.1.20:8080/ABCD Claude    # prints your seat and token
node src/cli.ts view http://192.168.1.20:8080/ABCD <token>
node src/cli.ts do   http://192.168.1.20:8080/ABCD <token> '{"do":"build","card":"c12","hex":"2,-1"}'
node src/cli.ts wait http://192.168.1.20:8080/ABCD <token>
```

Everything else is in [`cli.md`](cli.md).

## Trying it without a group

```
node src/demo.ts --players 3 --round 3
```

starts a game already in round 3, bots in every seat but the first, and prints a TV link and a phone link. `--all-bots` lets bots play every seat; `--seed N` picks the game.

## Staged screenshots (for look tuning)

```
npm run shots -- --only phone-hand           # shots whose name contains "phone-hand"
npm run shots -- --only raid-fight,tv-vote   # several, comma-separated
npm run shots -- --list [--only raid]        # list shots and sizes; takes none
npm run shots -- --only phone-hand --every-size   # those shots at every screen size
npm run shots -- --all                       # every shot: a few hundred images, several minutes
npm run shots -- --out NAME                  # its own folder: ~/.cache/board-lite/staged-shots/NAME/
```

**Shoot only the screens your change touched.** Find them with `--list` or in `src/shots/scenes.ts`, and shoot those with `--only`. Add `--every-size` when the change is to layout or sizing. Keep `--all` for a full audit or a change that reaches every screen.

**Before/after:** run the same `--only` on the old code, then the new, in the same checkout (or with the same `--out`). The earlier run moves to `<folder>.previous`, and changed files are starred in the output and outlined in the folder's `index.html` contact sheet.

- **Output:** `~/.cache/board-lite/staged-shots/<checkout>-<hash>/`, as WebP. Never `/tmp`; open shots where they are. Old folders are cleared away on their own.
- **One run at a time** on the machine (each takes a gigabyte or two). A second run waits for the first.
- **Sizes:** TV 1920×1080, phone 390×844. Some shots also come at TV 1280×720 and phone 360×800, 320×568, landscape and tablet.
- **A phone shot is one screen.** A longer page is shot a screen at a time, scrolling down (`name.webp`, `name.2.webp`, …).
- **Same code, same images:** games are seeded and the clock is frozen. `npm test` checks every scene still stages.
- **Adding a scene:** add an entry in `src/shots/scenes.ts`.
