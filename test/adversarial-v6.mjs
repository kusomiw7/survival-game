// Emberwild v6 adversarial suite: paired Night 3 beacon sieges.
// Same initial conditions, only the walls differ: ordinary vs reinforced.
// The pilot activates the beacon at nightfall, refuels it, fights the pack,
// and defends the beacon when an Ashfang closes on it. A failure is data,
// not a secret: fix the beacon numbers (never the Ashfang or the storm),
// re-run, and the retest result is the story.
// Usage: node test/adversarial-v6.mjs  (exit 0 = all scenarios pass)
import { STEP, PLAYER, DAY_LENGTH_SECONDS } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld } from '../game/src/world.js';
import { buildWallAt, buildWorkbenchAt, reinforceWallAt, isFireLit } from '../game/src/build.js';
import { buildBeacon, isBeaconLit, signalComplete } from '../game/src/beacon.js';

let passed = 0;
let failed = 0;
const results = [];

function scenario(name, fn) {
  console.log(`\n=== ${name} ===`);
  const r = fn();
  results.push({ name, ...r });
  if (r.pass) { passed += 1; console.log(`  RESULT: PASS — ${r.note}`); }
  else { failed += 1; console.log(`  RESULT: FAIL — ${r.note}`); }
}

function idleInput(world) {
  const p = world.player;
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, aimX: p.x, aimY: p.y };
}

function freshWorld() {
  const world = createWorld(7);
  resetWorld(world);
  return world;
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// Build a wall at an exact offset from the player, paying the real cost.
function buildWallNear(world, dx, dy) {
  const p = world.player;
  const ox = p.x; const oy = p.y; const of = p.facing;
  p.x = p.x + dx - 46; p.y = p.y + dy; p.facing = 1;
  const ok = buildWallAt(world, p.x + 46, p.y + 30);
  if (ok) { const w = world.walls[world.walls.length - 1]; w.y -= 30; }
  p.x = ox; p.y = oy; p.facing = of;
  return ok;
}

function buildBenchNear(world, dx, dy) {
  const p = world.player;
  const ox = p.x; const oy = p.y; const of = p.facing;
  p.x = p.x + dx - 46; p.y = p.y + dy - 30; p.facing = 1;
  const ok = buildWorkbenchAt(world, p.x + 46, p.y + 30);
  p.x = ox; p.y = oy; p.facing = of;
  return ok;
}

// One Night 3, from nightfall to dawn. `reinforced` decides the walls only;
// everything else (resources, beacon, fire, food) is identical.
function runNight3(reinforced) {
  const world = freshWorld();
  const p = world.player;
  world.day = 3;
  world.clock = 0.3; // daylight: build the camp first
  p.wood = 44; p.stone = 26; p.berries = 8; p.meals = 2;
  world.fires[0].fuel = 65;
  buildWallNear(world, -100, 0);
  buildWallNear(world, 0, -100);
  buildWallNear(world, 100, 0);
  if (reinforced) {
    for (const wall of world.walls) reinforceWallAt(world, wall);
  }
  buildBenchNear(world, 150, 80);
  const bench = world.workbenches[0];
  p.x = bench.x - 60; p.y = bench.y; p.facing = 1;
  const beaconBuilt = buildBeacon(world);
  if (!beaconBuilt) throw new Error('setup: buildBeacon failed');
  p.x = world.fires[0].x - 60; p.y = world.fires[0].y + 40; // fighting spot by the fire
  // Nightfall.
  world.clock = 0.58;
  world.nightStartTime = world.time;
  const woodStart = p.wood;
  let signalCompleted = false;
  let beaconRefuels = 0;
  let fireRefuels = 0;
  let bites = 0;
  let lastHp = p.health;
  const pilot = (w) => {
    const pl = w.player;
    if (pl.health < lastHp) { bites += 1; lastHp = pl.health; }
    const beacon = w.beacon;
    if (beacon && beacon.signalDone) signalCompleted = true;
    const night = w.clock >= 0.58 && w.clock < 0.96;
    // V: activate at nightfall, refuel while the signal burns.
    let beaconPress = false;
    if (night && beacon && !beacon.lit && pl.wood >= 4) beaconPress = true;
    else if (night && beacon && beacon.lit && beacon.fuel < 20 && pl.wood >= 2) { beaconPress = true; beaconRefuels += 1; }
    const f = w.fires[0];
    const shelter = f && isFireLit(f) ? f : null;
    const eat = pl.hunger < 50;
    const eatMeal = pl.meals > 0 && pl.hunger < 40;
    const refuel = shelter && shelter.fuel < 25 && pl.wood >= 2;
    if (refuel) fireRefuels += 1;
    // Defend the beacon first: an Ashfang closing on a lit beacon is the
    // real threat. Otherwise fight the nearest wolf to the player.
    let target = null;
    let targetDist = Infinity;
    if (beacon && beacon.lit) {
      for (const wolf of w.wolves) {
        const d = dist(wolf, beacon);
        if (d < 250 && d < targetDist) { targetDist = d; target = wolf; }
      }
    }
    let toPlayer = null;
    let toPlayerDist = Infinity;
    for (const wolf of w.wolves) { const d = dist(wolf, pl); if (d < toPlayerDist) { toPlayerDist = d; toPlayer = wolf; } }
    const chase = target || toPlayer;
    const chaseDist = target ? dist(chase, pl) : toPlayerDist;
    if (chase && chaseDist < 260) {
      const dx = chase.x - pl.x; const dy = chase.y - pl.y;
      const len = Math.hypot(dx, dy) || 1;
      return { mx: dx / len, my: dy / len, gather: false, attack: chaseDist < 110, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, beacon: beaconPress, aimX: chase.x, aimY: chase.y };
    }
    if (shelter) {
      const dx = shelter.x - pl.x; const dy = shelter.y - pl.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 60) return { mx: dx / d, my: dy / d, gather: false, attack: false, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, beacon: beaconPress, aimX: pl.x, aimY: pl.y };
      return { mx: 0, my: 0, gather: false, attack: false, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, beacon: beaconPress, aimX: pl.x, aimY: pl.y };
    }
    return { ...idleInput(w), eat, eatMeal, refuel, beacon: beaconPress };
  };
  let threw = null;
  try {
    for (let i = 0; i < Math.floor(42 / STEP); i += 1) {
      stepWorld(world, STEP, pilot(world), DAY_LENGTH_SECONDS);
      if (world.gameOver) break;
      if (world.beacon && world.beacon.signalDone) signalCompleted = true;
    }
  } catch (e) { threw = e; }
  return {
    survived: !world.gameOver && !threw,
    victory: world.victory === true,
    signal: signalCompleted,
    beaconAlive: world.beacon !== null,
    beaconHp: world.beacon ? world.beacon.health : 0,
    hp: p.health, hunger: p.hunger, day: world.day, slain: p.wolvesSlain, bites,
    wallsLeft: world.walls.length, woodEnd: p.wood, woodStart,
    beaconRefuels, fireRefuels,
    threw,
  };
}

function summarize(runs) {
  const surv = runs.filter((r) => r.survived).length;
  const sig = runs.filter((r) => r.signal).length;
  const vic = runs.filter((r) => r.victory).length;
  const bea = runs.filter((r) => r.beaconAlive).length;
  const alive = runs.filter((r) => r.survived);
  const mean = (f) => (alive.length ? alive.reduce((a, r) => a + f(r), 0) / alive.length : 0);
  return {
    surv, sig, vic, bea,
    meanHp: mean((r) => r.hp),
    meanSlain: mean((r) => r.slain),
    meanWalls: mean((r) => r.wallsLeft),
    meanBeaconRefuels: mean((r) => r.beaconRefuels),
  };
}

// --- 1. Night 3 beacon siege, ordinary walls ---
scenario('1. Night 3 beacon siege, ordinary walls (12 runs)', () => {
  const runs = [];
  for (let i = 0; i < 12; i += 1) runs.push(runNight3(false));
  const s = summarize(runs);
  console.log(`  survived ${s.surv}/12, signal completed ${s.sig}/12, victory ${s.vic}/12, beacon standing ${s.bea}/12, mean HP ${s.meanHp.toFixed(0)}, mean walls left ${s.meanWalls.toFixed(1)}, mean beacon refuels ${s.meanBeaconRefuels.toFixed(1)}`);
  console.log(`  per run: ${runs.map((r) => `${r.survived ? 'alive' : 'died'}${r.signal ? '+signal' : ''}${r.victory ? '+WIN' : ''}${r.beaconAlive ? '' : ' (beacon lost)'}`).join(', ')}`);
  globalThis.__v6ordinary = s;
  return { pass: true, note: `baseline measured: signal ${s.sig}/12, victory ${s.vic}/12, survived ${s.surv}/12` };
});

// --- 2. Night 3 beacon siege, reinforced walls ---
scenario('2. Night 3 beacon siege, reinforced walls (12 runs)', () => {
  const runs = [];
  for (let i = 0; i < 12; i += 1) runs.push(runNight3(true));
  const s = summarize(runs);
  console.log(`  survived ${s.surv}/12, signal completed ${s.sig}/12, victory ${s.vic}/12, beacon standing ${s.bea}/12, mean HP ${s.meanHp.toFixed(0)}, mean walls left ${s.meanWalls.toFixed(1)}, mean beacon refuels ${s.meanBeaconRefuels.toFixed(1)}`);
  console.log(`  per run: ${runs.map((r) => `${r.survived ? 'alive' : 'died'}${r.signal ? '+signal' : ''}${r.victory ? '+WIN' : ''}${r.beaconAlive ? '' : ' (beacon lost)'}`).join(', ')}`);
  const ordinary = globalThis.__v6ordinary;
  const pass = s.sig >= 6 && s.sig >= ordinary.sig && s.surv >= 8;
  return {
    pass,
    note: pass
      ? `reinforced walls: signal ${s.sig}/12 (ordinary ${ordinary.sig}/12), victory ${s.vic}/12, survived ${s.surv}/12`
      : `signal ${s.sig}/12 (need >=6 and >= ordinary ${ordinary.sig}/12), survived ${s.surv}/12 — the objective may be too hard, adjust beacon numbers first`,
  };
});

console.log(`\nadversarial-v6: ${passed} passed, ${failed} failed`);
for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'} ${r.name} — ${r.note}`);
process.exit(failed ? 1 : 0);
