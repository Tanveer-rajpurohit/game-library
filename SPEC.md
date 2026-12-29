# Game collection, and the kite game that opens it (working titles)

Status: **approved with changes, 2026-12-29**. Nothing is pushed until Tanveer says so.

## Decisions, 2026-12-29 (these win over anything below that disagrees)

- Build every game, one at a time, each fully tested before the next:
  **1. downhill longboard, 2. pirate ship, 3. rooftop chase, 4. kites, then the other ideas.**
- One website lists them all, with a made-for-it interface.
- **No multiplayer for now.** Bots play every other part. Game rules stay free of graphics so a
  server can run them later. So B3, B4 and B12 wait.
- Kites use **full simulation** controls, not one button.
- The chase is fiction and has no violence: being caught means tagged. Running, climbing and the city
  should feel as real as possible.
- Second round of answers, 2026-12-29: pirates are realistic; the chase has three cities, each with its own look
  (Old Delhi as a sketch, a neon night city that is realistic, a hillside town in flat colour); kites fly at
  three festivals (Jaipur, Weifang, Bali). Done means pirates, chase, kites and the main page.
- The code is pushed to its own repository at Tanveer's request. The site itself is not published yet.

## The recommendation

**One website, many games. Build one new game at a time, and make the kite game first.**

| Idea                          | Fun with 2 players online    | Uniqueness                                           | Work                               | Verdict                                                     |
| ----------------------------- | ---------------------------- | ---------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------- |
| **Kite fighting**             | Yes, and bots are believable | High: the browser kite games found are single-player | Medium                             | **First.** Makar Sankranti is 14 January 2027, 16 days away |
| **Rooftop chase, Old Delhi**  | Weak alone, wild with 8      | High                                                 | Large: people, climbing, animation | **Second.** It reuses the kite game's rooftop city          |
| **Pirate crew, 8 to a ship**  | Weak: needs full crews       | Medium: several exist                                | Largest: sea, crews, boarding      | **Third**, once players exist                               |
| Downhill longboard (the reel) | Yes                          | Low: the reel just did it                            | Medium                             | Skip, or make it an Indian ghat road later                  |

More ideas in the same spirit, for later: an auto-rickshaw fare race through Mumbai rain; a Holi
colour fight where the map itself gets painted; gully cricket with house rules; a Diwali rocket duel
across rooftops.

## What the research changed

| Finding                                                                                                                                                                         | Decision                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The reel's top comment, with 118 likes, calls it "AI slop". Its look is generic anime.                                                                                          | Our edge is place. Real Indian rooftops, light, festivals and sounds, not a borrowed style.                   |
| _Patang Baaz_ (November 2026) has real kite moves but one player and about eight keys. _Kite Flying Sim_ has 7,130 votes, so people do want this.                               | Real moves on **one control**: hold to pull, let go to give line. Online from the first second.               |
| Online games die when the lobby is empty.                                                                                                                                       | You never wait. Bots fly at once, and each real player who joins replaces one.                                |
| Vercel can hold live connections now, but cuts them at 300 seconds on the free plan and does not promise the same machine after.                                                | Vercel serves the pages. A separate small game server runs the rooms.                                         |
| Cloudflare rooms: the free plan covers roughly 37 player-hours a day at 8 players and 15 updates a second each. The paid plan is far larger. PartyKit is reported to be ending. | Cloudflare rooms, sending less often than 15 a second. Works fully on this computer with no account.          |
| Glass-coated line injures birds and people, and nylon line is banned in many places.                                                                                            | The game shows cotton line, and birds are never hurt. One line on the menu says to fly cotton.                |
| A chase built on real protests would tie the game to a live political fight and to police violence.                                                                             | When we build it: a playful city-wide game of tag, runners against cops, all fiction, no protest, no weapons. |

## Part A: the collection

One address. Each game is a small hand-made model on a turning table: a jet over a painted island,
a rally car in snow, a kite over rooftops. Turn the table, and the light and sound change to that
game's world. Press play and the camera drops into it. No grid of cards.

- [ ] **A1** All three games are listed and open from one address; back returns to the same model.
      Check: e2e.
- [ ] **A2** Each model shows its world, and the page's light and sound follow. Check: screenshots.
- [ ] **A3** Works with keys, touch, gamepad and screen readers; a plain list for old devices.
      Check: e2e at desktop and phone width.
- [ ] **A4** First view under 1 MB, and no game loads until it is picked. Check: measured.
- [ ] **A5** Low Sun and Opposite Lock keep their own repos and addresses, unchanged.

## Part B: the kite game

You stand on a roof at Uttarayan. The sky is full of kites. Cross lines, cut theirs, keep yours.

**One control, real skill.** The kite flies where its nose points. Hold: it pulls and shoots that way.
Let go: it floats, turns and gives line. Two lines that touch start a _pench_. Speed and angle decide
who gets cut, so a hard pull at the right moment wins, and a pull too early loses.

- [ ] **B1 Instant play.** From opening the page to flying in under 10 seconds. No sign-up. Check: e2e.
- [ ] **B2 The kite feels real.** Wind, line weight, slack, tension, stall and spin. Same at 30 and
      144 fps. Check: unit tests, plus Tanveer's hands.
- [ ] **B3 The pench is fair and readable.** Both players see the same cut, and you can see and hear
      who is winning it. Check: unit tests and two browsers playing each other.
- [ ] **B4 Online rooms of 8.** Join by link or at random. Bots fill empty roofs and leave as people
      come. Dropped players can return. Check: e2e with several browsers, plus a 100-player test.
- [ ] **B5 Bots worth beating.** Three levels, each with its own habits. Check: simulated matches.
- [ ] **B6 Three cities, three hours.** Ahmedabad's old lanes by day, Jaipur under the fort at sunset,
      Old Delhi at night with lit paper lanterns on the lines. Different roofs, wind and light.
      Check: screenshots, e2e.
- [ ] **B7 The look.** Sun through thin paper, real cloth and brick, hundreds of far kites, crowds on
      roofs, haze and smoke. Same standard as Opposite Lock. Check: screenshots reviewed.
- [ ] **B8 Loot the sky.** A cut kite drifts down. Hook it with your line before anyone else.
- [ ] **B9 Your kite.** Classic patang shapes and patterns, colours, and line type. Looks only.
- [ ] **B10 Ways to play.** Sky war (3 minutes, 8 players), duel, and easy flying with no enemies.
- [ ] **B11 Sound.** Roof speakers, crowd shouts, wind, line hum. All original.
- [ ] **B12 Safe and steady.** The server decides cuts and scores; names are filtered; joining is
      limited per person. Check: unit tests and a security review.
- [ ] **B13 Runs well.** 60 fps at 1080p on the RTX 2050, playable on a mid phone. Check: measured.
- [ ] **B14 Finished.** Pause, settings, reduced motion, lost connection, phone layout, clean console.
- [ ] **B15** Independent review, then Tanveer decides when to publish. Before 12 January 2027.

## Game 1: No Brakes (downhill longboard)

Race a longboard down four hills. Each hill is a different country and a different art style.
Tanveer's rules, 2026-12-29: white cards only, lettering with character, natural hands, not only India,
no "Horn OK Please".

| Road       | Style                                                         |
| ---------- | ------------------------------------------------------------- |
| Cliff Road | Black ink, flat orange and yellow, marker strokes, blue sea   |
| Tokyo Hill | Purple ink, flat colour, shops, signs, wires                  |
| Night Shift| Grainy film, orange sand, deep blue sky, towers of light      |
| Himalaya   | Realistic: bare rock, stone wall, flags                       |

- [x] **D1 A whole race.** Countdown, four rivals, finish, time card, saved best, next road. Check: e2e D1.
- [x] **D2 Riding.** Lean, tuck, slide, jump, tricks, falls. Check: e2e D2, unit tests. A real gamepad
      is not tested yet; shuvit and grab are only checked by unit tests of the ride.
- [x] **D3 Free ride.** The score shown is the score kept. Check: e2e D3, unit test.
- [x] **D4 Your rider.** Six people, five helmets, nine colours, shown on the model. Check: e2e D4.
- [x] **D5 Four roads.** Quick changes end on the last choice. Check: e2e D5, screenshots.
- [x] **D6 Pause and get back.** Check: e2e D6, D9.
- [x] **D7 Settings and damaged saves.** Check: e2e D7.
- [x] **D8 Phones.** Lean, slide, jump, pause. Check: e2e D8 on an emulated Pixel 7.
- [ ] **D9 Rivals worth beating.** Unit tests pass on all roads; needs Tanveer's hands.
- [x] **D10 Runs well.** 60 fps at 1080p on the RTX 2050. Measured with the new styles on High: 8.1 ms a
      frame at worst, against 16.7 ms.
- [ ] **D11 Independent review.** First review done and its bugs fixed. The new styles are not reviewed yet.

Out of scope for now: playing with others online, music, replays.

## The main page

- [x] **A1** Every game is listed. A turning table shows a small moving scene for each. Check: e2e A1.
- [x] **A2** Games open from it and lead back. Leaving a page frees the graphics card. Check: e2e A2.
- [x] **A3** The list works without 3D and without scripts. Check: e2e A3.

## Game 2: Loose Cannons (pirates)

An open sea with eight islands. Realistic look. Find four pieces of a chart, then take the ship in the storm.

- [x] **P1 Sailing.** Real waves under the hull, wind, three sails, three ships. Check: e2e P1, unit tests.
- [x] **P2 Guns.** Broadsides with round and chain shot, reload, hits where the balls land. Check: e2e P2, unit tests.
- [x] **P3 Boarding.** Sword fights with cuts, heavy blows, guard, parry and dodge. No blood: the beaten go over
      the side. Those beaten stay beaten. Check: e2e P3, unit tests.
- [x] **P4 Islands.** Land, walk, dig, be ambushed, row back. Check: e2e P4.
- [x] **P5 Ports and saving.** Repairs, upgrades, ships, eight crew who each change something. Check: e2e P5, unit tests.
- [x] **P6 Pause, chart, settings, damaged saves.** Check: e2e P6.
- [x] **P7 An ending.** A test sailor plays the whole story from start to finish on two seas. Check: unit test, e2e P7.
- [x] **P8 Phones.** Check: e2e P8 on an emulated Pixel 7.
- [x] **P9 Runs well.** 10.5 ms a frame at worst on High at 1080p on the RTX 2050.
- [ ] **P10 Independent review.**

## Game 3: Skrrt (rooftop chase)

Playful and without violence: officers tag, nobody is hurt, there are no weapons.

- [x] **C1 Three towns, three styles.** Old Delhi in pencil, Neon Quarter realistic, Cerro Alegría in flat colour.
      Check: `chase.spec.ts` opens and runs in each; screenshots.
- [x] **C2 Real free running.** Run, jump, vault, climb, wall run, slide, roll, cable, pipe, springy landings.
      Check: `chase.test.ts` (free running), `chase.spec.ts` C2.
- [x] **C3 A run with a goal.** Six stickers, then the party; best time is kept. Check: `chase.spec.ts` C3, and a
      played run through every town in `chase.test.ts`.
- [x] **C4 Officers who can follow.** They use the same moves and can catch. Three tags end the run.
      Check: `chase.test.ts` (keep up and can catch), `chase.spec.ts` C4.
- [x] **C5 Three ways to play, pause, settings, saves.** A damaged save does no harm. Check: `chase.spec.ts` C3, C5.
- [x] **C6 Gamepad.** Check: `chase.spec.ts` C6 with a simulated pad. A real one is not tested.
- [x] **C7 Phone.** Check: `chase.phone.spec.ts` on an emulated phone. A real one is not tested.
- [x] **C8 Runs well.** At 1080p on High on the RTX 2050, 95 of 100 frames take the graphics card at most 7.6 ms in
      Delhi, 12.2 in Neon and 7.8 in Cerro. Middle values: 6.4, 8.0, 7.1. Check: measured with GPU timers.
- [ ] **C9 Independent review.**

## Technology

| Server option                      | For                                                                     | Against                                              |
| ---------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------- |
| **Cloudflare rooms (recommended)** | One room per match near its players, free to start, nothing to maintain | Needs a Cloudflare account to go live                |
| Go server on a small machine       | Tanveer knows Go; full control                                          | Monthly bill, one region, someone must look after it |
| Players connect to each other      | No server cost                                                          | Easy to cheat, fails on many phone networks          |

| Package                                                                                       | Why                                   |
| --------------------------------------------------------------------------------------------- | ------------------------------------- |
| `three`, `typescript`, `vite`, `vitest`, `@playwright/test`, `@biomejs/biome`, `@types/three` | Same as Opposite Lock                 |
| `wrangler`                                                                                    | Runs and deploys the Cloudflare rooms |
| `@cloudflare/workers-types`                                                                   | Type checking for them                |

## Out of scope for now

Accounts, payments, voice chat, real brands and real people.
