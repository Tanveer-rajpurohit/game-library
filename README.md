# Game library

Browser games built on one shared 3D engine. No sign-up, no download, no server.

| Game          | What it is                                                            | State    |
| ------------- | --------------------------------------------------------------------- | -------- |
| **No Brakes** | Downhill longboard racing. Four hills, each drawn in its own art style | Playable |
| **Loose Cannons** | Pirates on an open sea: sail, fire, board, dig, and take the ship in the storm | Playable |
| **Skrrt** | A rooftop chase through three towns, each drawn in its own style. Six stickers, four officers, one party | Playable |
| **High Strung** | One kite on a real line at three festivals: cut, draw, or hold a giant | Playable |

Two earlier games live in their own repositories: [Opposite Lock](https://github.com/Tanveer-rajpurohit/opposite-lock)
(rally) and [Low Sun](https://github.com/Tanveer-rajpurohit/low-sun) (jets).

## No Brakes

- **Cliff Road**: black ink, orange rock, blue sea
- **Tokyo Hill**: purple ink, flat colour, shops and wires
- **Night Shift**: grainy film, orange sand, towers of light
- **Himalaya**: realistic rock and thin air

Race four computer riders or ride alone for points. Six riders, five silly helmets, nine colours.

| Do this            | Keys                     | Gamepad       | Phone                     |
| ------------------ | ------------------------ | ------------- | ------------------------- |
| Lean               | A D or left and right    | Left stick    | Drag                      |
| Tuck to go faster  | W or up                  | Right trigger | Automatic                 |
| Slide to slow down | S, down or space         | Left trigger  | Slide button              |
| Jump               | Hold shift, let go       | A             | Hold Jump, let go         |
| Tricks in the air  | E, Q, F                  | X, Y, B       | Tap Jump again in the air |
| Camera, reset      | C, R                     | RB, Back      | Pause menu                |

## Loose Cannons

A realistic sea with eight islands, two ports, traders, raiders, the navy, and a storm that never leaves.

| At sea                | Keys         | On foot | Keys                      |
| --------------------- | ------------ | ------- | ------------------------- |
| Steer                 | A D          | Walk    | W A S D                   |
| More or less sail     | W S          | Cut     | J or left click           |
| Fire left, right      | Q E          | Smash   | E                         |
| Round or chain shot   | F            | Guard   | K or right click          |
| Board, land           | Space        | Dodge   | Shift                     |
| Chart                 | M            | Dig     | Hold space                |

## Skrrt

- **Old Delhi**: pencil on paper, with a wash of colour, kites overhead
- **Neon Quarter**: a wet night, as real as it gets
- **Cerro Alegría**: flat paint and sun on a hill above the sea

Put up six stickers and get to the party before three tags. Or stay free as long as you can, or run alone.

| Do this                          | Keys       | Gamepad     | Phone        |
| -------------------------------- | ---------- | ----------- | ------------ |
| Run                              | W A S D    | Left stick  | Drag left    |
| Look round                       | Mouse      | Right stick | Drag right   |
| Jump, climb, grab cable or pipe  | Space      | A           | Jump         |
| Run along a wall, push off edges | Hold space | Hold A      | Hold Jump    |
| Slide, roll when landing         | Shift      | B           | Slide        |
| Start over                       | R          | Back        | Pause menu   |

## High Strung

A loose line lets the kite spin. A tight line sends it where its nose points. Everything else follows from that.

- **Jaipur**, 14 January, late sun: cross lines with five neighbours and cut them loose
- **Weifang**, ink on wet paper: draw figures from lantern to lantern with a swallow or a dragon
- **Bali**, thick oil paint: hold a giant in a moving ring before the crew runs out of breath

| Do this              | Keys             | Gamepad       | Phone         |
| -------------------- | ---------------- | ------------- | ------------- |
| Pull line in         | W or left click  | Right trigger | Pull          |
| Let line run         | S or right click | Left trigger  | Let run       |
| Turn on a loose line | A D              | Left stick    | Drag sideways |
| Short tug            | Space            | A             |               |
| Look closely         | Hold Shift       | X             | Look          |

## Run it

```bash
pnpm install
pnpm dev        # http://localhost:5230/
pnpm test       # rules of the game, without graphics
pnpm build
pnpm e2e        # builds, then plays the game in Chrome
```

## How it is put together

- `engine/` is shared by every game: land and roads, sky, plants, people, shadows, ink and film looks.
- `games/<name>/sim/` holds the rules and knows nothing about graphics. Tests run whole races in
  milliseconds, and a server could run the same code later.
- `games/<name>/view/` draws what the rules say. `ui/` is the page around it.
- `blender/` holds the scripts that made the vehicles and converted the people.

Notes worth knowing:

- Everything is drawn or generated in code except the people and animals.
- An art style is a few numbers in `games/downhill/looks.ts`. Adding `ink` turns a place into a drawing.
- Outlines come from depth. Flat faces are straight lines in the depth buffer, so only edges leave a mark.
- `SPEC.md` lists the goals and the check behind each one, including what is not proven yet.

## Credits

People and animals: Microsoft Rocketbox (MIT). Typefaces: Bricolage Grotesque, Shrikhand, Dela Gothic One,
Bungee, Monoton, Grenze Gotisch, Bagel Fat One, Tilt Neon, Rubik Doodle Shadow,
Modak, Ma Shan Zheng and Chicle (SIL Open Font License). Full texts in [public/credits.txt](public/credits.txt).
