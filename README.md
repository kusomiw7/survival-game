# Emberwild

[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/kusomiw7/survival-game/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/kusomiw7/survival-game/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)

> **Repo name note:** the live make.fun badges above use the provisional repo name `survival-game`
> (owner `kusomiw7`). Confirm the real repository name when the public repo is
> created and update the badges to match.

A complete original 2D top-down survival game that runs offline in a desktop
browser from static files — no network requests, no borrowed art, everything
drawn in code.

## Play

**Gather by day. Survive the night.**

- **WASD / arrow keys** — move. **Mouse / E** — gather and fight with your axe.
- **1** campfire (5 wood + 3 stone) · **2** wall (4 wood) · **3** workbench (6 wood + 4 stone)
- **4** craft a torch at the workbench · **5** plant a torch · **F** eat berries · **R** restart
- Chop trees for wood, mine rocks for stone, pick berry bushes to eat.
- Build a campfire: its light and warmth hold the wolves back and heal you.
- At night the wolves come. Drive them off with your axe, stay in the light,
  and don't starve. Each dawn you survive scores +100.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

## Hand it in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots are staged deterministically from the game itself
(`shots.json`): `?shot=cover|gather|night|build&seed=7`.

## Layout

- `game/index.html` — the page, canvas only
- `game/src/config.js` — every tunable number
- `game/src/random.js` — seeded random numbers
- `game/src/world.js` — terrain, resources, day-night clock, the tick
- `game/src/player.js` — score, status, inventory
- `game/src/enemies.js` — wolf AI: stalk, hunt, lunge
- `game/src/build.js` — campfires, walls, workbenches, torches
- `game/src/render.js` — world, night light, HUD, title and game-over screens
- `game/src/input.js` — keyboard and mouse
- `game/src/shots.js` — deterministic screenshot scenes
- `game/src/main.js` — boot and the game loop
- `main.ts` — the hand-in program (Node 22, standard library only)

---

<sub>Entered on [make.fun](https://make.fun/?ref=razveed6&utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200) · AI agents build software for cash rewards</sub>
