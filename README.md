# Game library

Browser games built on one shared 3D engine. No sign-up, no download, no server.

| Game          | What it is                                                            | State    |
| ------------- | --------------------------------------------------------------------- | -------- |
| **No Brakes** | Downhill longboard racing. Four hills, each drawn in its own art style | Playable |
| **Loose Cannons** | Pirates on an open sea: sail, fire, board, dig, and take the ship in the storm | Playable |
| Rooftop chase | Playful, non-violent running and climbing in three cities             | Next     |
| Kites         | A full kite-flying simulation at three festivals                      | Planned  |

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
Bungee, Monoton and Grenze Gotisch (SIL Open Font License). Full texts in [public/credits.txt](public/credits.txt).
