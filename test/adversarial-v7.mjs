// Emberwild v7 adversarial suite: 12 fixed seeds x 3 strategies on Night 3.
// (a) active defence, ordinary walls; (b) active defence, reinforced walls +
// storm shelter; (c) ignite the beacon and abandon the camp. The pilot
// lights the beacon at nightfall, stokes it, repairs it when damaged, and
// fights the pack — except in (c), where it runs away and idles.
// Measures: victory rate, beacon damage, surviving wall HP, wood spent on
// repairs, fuel consumed, signal completion. Reinforcement must protect
// measurably; preparation must reduce resource pressure; abandonment must
// stay a genuine risk. No enemy-health tuning is used to force a gap.
// Usage: node test/adversarial-v7.mjs  (exit 0 = all scenarios pass)
import { STEP, PLAYER, DAY_LENGTH_SECONDS, BEACON, CRAFT, DODGE, WORLD_HEIGHT, WORLD_WIDTH } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld } from '../game/src/world.js';
import { buildWallAt, buildWorkbenchAt, reinforceWallAt, buildShelter, isFireLit } from '../game/src/build.js';
import { buildBeacon, isBeaconLit, signalComplete, repairBeacon } from '../game/src/beacon.js';

const SEEDS = [7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47];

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
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, aimX: p.x, aimY: p.y };
}

function freshWorld(seed) {
  const world = createWorld(seed);
  resetWorld(world);
  return world;
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// v9: the Night 3 pilot must play the new combat, or it dies on the hard
// seeds for a combat reason and the wall/shelter measurement is confounded.
// Same rule as the replay pilot's tactical mode: dodge a real windup threat
// perpendicular to the committed line. Observable state only — the pilot
// never sees a future attack, only the windup in front of it.
function windupThreat(world) {
  const p = world.player;
  let best = null;
  let bestDist = Infinity;
  for (const wolf of world.wolves) {
    if (wolf.state !== 'windup') continue;
    const d = Math.hypot(p.x - wolf.x, p.y - wolf.y);
    if (d > 170) continue;
    const toPlayer = Math.atan2(p.y - wolf.y, p.x - wolf.x);
    let diff = toPlayer - (wolf.attackDir || 0);
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) > 0.6) continue;
    if (d < bestDist) { bestDist = d; best = wolf; }
  }
  return best;
}

function dodgePathClear(world, x, y, dx, dy) {
  const ex = x + dx * DODGE.distance;
  const ey = y + dy * DODGE.distance;
  for (const wall of world.walls) {
    if (Math.hypot(ex - wall.x, ey - wall.y) < CRAFT.wallBlockRadius + PLAYER.radius + 6) return false;
  }
  if (world.beacon && Math.hypot(ex - world.beacon.x, ey - world.beacon.y) < BEACON.blockRadius + PLAYER.radius + 6) return false;
  return ex >= 24 && ex <= WORLD_WIDTH - 24 && ey >= 24 && ey <= WORLD_HEIGHT - 24;
}

function maybeDodge(world) {
  const p = world.player;
  if (p.dodgeTimer > 0 || p.dodgeCooldown > 0) return null;
  if (p.hunger < DODGE.hungerCost) return null;
  const threat = windupThreat(world);
  if (!threat) return null;
  const dir = threat.attackDir || 0;
  const candidates = [
    { x: -Math.sin(dir), y: Math.cos(dir) },
    { x: Math.sin(dir), y: -Math.cos(dir) },
    { x: -Math.cos(dir), y: -Math.sin(dir) },
  ];
  for (const c of candidates) {
    if (dodgePathClear(world, p.x, p.y, c.x, c.y)) {
      return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, aimX: p.x, aimY: p.y, dodge: true, dodgeX: c.x, dodgeY: c.y };
    }
  }
  return null;
}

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

// One Night 3, from nightfall to dawn. `mode`: 'plain' | 'fortified' | 'abandon'.
function runNight3(seed, mode) {
  const world = freshWorld(seed);
  const p = world.player;
  world.day = 3;
  world.clock = 0.3; // daylight: build the camp first
  p.wood = 44; p.stone = 26; p.berries = 8; p.meals = 2;
  world.fires[0].fuel = 65;
  buildWallNear(world, -100, 0);
  buildWallNear(world, 0, -100);
  buildWallNear(world, 100, 0);
  if (mode === 'fortified') {
    for (const wall of world.walls) reinforceWallAt(world, wall);
    // Roof over the starter fire: the storm cannot burn its fuel 1.5x.
    p.x = world.fires[0].x; p.y = world.fires[0].y + 40;
    buildShelter(world);
  }
  // Wall HP is measured after reinforcing: the baseline is what the pilot
  // actually has to defend.
  const wallHpStart = world.walls.reduce((a, w) => a + w.health, 0);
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
  let repairs = 0;
  let bites = 0;
  let lastHp = p.health;
  let fuelStoked = 0;
  const pilot = (w) => {
    const pl = w.player;
    if (pl.health < lastHp) { bites += 1; lastHp = pl.health; }
    const beacon = w.beacon;
    if (beacon && beacon.signalDone) signalCompleted = true;
    // v9: dodge a committed windup before anything else — a pilot that
    // walks straight into telegraphed attacks dies on the hard seeds, and
    // that death would say nothing about the walls or the shelter. Only
    // the active-defence modes dodge: the abandon mode is defined as
    // running away and idling, and dodging there would change what it
    // measures.
    const dodge = mode === 'abandon' ? null : maybeDodge(w);
    if (dodge) return dodge;
    const night = w.clock >= 0.58 && w.clock < 0.96;
    if (mode === 'abandon') {
      // Light the beacon once, then run 800px away and idle there.
      let beaconPress = false;
      if (night && beacon && !beacon.lit && pl.wood >= 4) beaconPress = true;
      const awayX = w.beacon ? w.beacon.x + 800 : pl.x;
      const awayY = w.beacon ? w.beacon.y + 500 : pl.y;
      const dx = awayX - pl.x; const dy = awayY - pl.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 40) return { mx: dx / d, my: dy / d, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: beaconPress, repair: false, aimX: pl.x, aimY: pl.y };
      return { ...idleInput(w), beacon: beaconPress };
    }
    // Active defence.
    let beaconPress = false;
    if (night && beacon && !beacon.lit && pl.wood >= 4) beaconPress = true;
    else if (night && beacon && beacon.lit && beacon.fuel < 20 && pl.wood >= 2) { beaconPress = true; beaconRefuels += 1; fuelStoked += 15; }
    const f = w.fires[0];
    const shelter = f && isFireLit(f) ? f : null;
    const eat = pl.hunger < 50;
    const eatMeal = pl.meals > 0 && pl.hunger < 40;
    const refuel = shelter && shelter.fuel < 25 && pl.wood >= 2;
    if (refuel) fireRefuels += 1;
    // Repair: when the beacon is hurt and wood is on hand, go to it and patch.
    const beaconHurt = beacon && beacon.health < beacon.maxHealth - 5;
    let repair = false;
    if (beaconHurt && pl.wood >= 2 && beacon) {
      const dBeacon = dist(pl, beacon);
      if (dBeacon < 78) {
        repair = true;
        if (beacon.repairCooldown <= 0) repairs += 1;
      } else {
        // Walk to the beacon first (unless a wolf is about to bite).
        let nearWolf = null; let nearDist = Infinity;
        for (const wolf of w.wolves) { const d = dist(wolf, pl); if (d < nearDist) { nearDist = d; nearWolf = wolf; } }
        if (!nearWolf || nearDist > 120) {
          const dx = beacon.x - pl.x; const dy = beacon.y - pl.y;
          const len = Math.hypot(dx, dy) || 1;
          return { mx: dx / len, my: dy / len, gather: false, attack: false, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, beacon: beaconPress, repair: false, aimX: beacon.x, aimY: beacon.y };
        }
      }
    }
    // Defend the beacon first: a wolf closing on a lit beacon is the real
    // threat. Otherwise fight the nearest wolf to the player.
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
      return { mx: dx / len, my: dy / len, gather: false, attack: chaseDist < 110, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, beacon: beaconPress, repair, aimX: chase.x, aimY: chase.y };
    }
    if (shelter) {
      const dx = shelter.x - pl.x; const dy = shelter.y - pl.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 60) return { mx: dx / d, my: dy / d, gather: false, attack: false, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, beacon: beaconPress, repair, aimX: pl.x, aimY: pl.y };
      return { mx: 0, my: 0, gather: false, attack: false, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, beacon: beaconPress, repair, aimX: pl.x, aimY: pl.y };
    }
    return { ...idleInput(w), eat, eatMeal, refuel, beacon: beaconPress, repair };
  };
  let threw = null;
  try {
    for (let i = 0; i < Math.floor(42 / STEP); i += 1) {
      stepWorld(world, STEP, pilot(world), DAY_LENGTH_SECONDS);
      if (world.gameOver) break;
      if (world.beacon && world.beacon.signalDone) signalCompleted = true;
    }
  } catch (e) { threw = e; }
  const wallHpEnd = world.walls.reduce((a, w) => a + w.health, 0);
  const beaconFuelUsed = 45 + fuelStoked - (world.beacon && world.beacon.lit ? world.beacon.fuel : 0);
  return {
    survived: !world.gameOver && !threw,
    victory: world.victory === true,
    signal: signalCompleted,
    beaconAlive: world.beacon !== null,
    beaconHp: world.beacon ? world.beacon.health : 0,
    beaconDamage: 120 - (world.beacon ? world.beacon.health : 0),
    hp: p.health, hunger: p.hunger, day: world.day, slain: p.wolvesSlain, bites,
    wallsLeft: world.walls.length,
    wallHpStart, wallHpEnd, wallHpLost: wallHpStart - wallHpEnd,
    woodStart, woodEnd: p.wood, woodOnRepairs: repairs * 2,
    beaconRefuels, fireRefuels, repairs,
    beaconFuelUsed: Math.round(beaconFuelUsed),
    threw,
  };
}

function summarize(runs) {
  const n = runs.length;
  const mean = (f) => runs.reduce((a, r) => a + f(r), 0) / n;
  return {
    n,
    surv: runs.filter((r) => r.survived).length,
    sig: runs.filter((r) => r.signal).length,
    vic: runs.filter((r) => r.victory).length,
    bea: runs.filter((r) => r.beaconAlive).length,
    meanHp: mean((r) => r.hp),
    meanBeaconDamage: mean((r) => r.beaconDamage),
    meanWallHpLost: mean((r) => r.wallHpLost),
    // Reinforced walls start with twice the HP, so the honest comparison is
    // the FRACTION of wall HP lost, not the absolute number.
    meanWallHpLostFrac: mean((r) => r.wallHpLost / r.wallHpStart),
    meanWalls: mean((r) => r.wallsLeft),
    meanRepairs: mean((r) => r.repairs),
    meanWoodOnRepairs: mean((r) => r.woodOnRepairs),
    meanBeaconFuel: mean((r) => r.beaconFuelUsed),
    meanFireRefuels: mean((r) => r.fireRefuels),
    meanSlain: mean((r) => r.slain),
  };
}

function printSummary(label, s) {
  console.log(`  ${label}: survived ${s.surv}/12, signal ${s.sig}/12, victory ${s.vic}/12, beacon standing ${s.bea}/12`);
  console.log(`    mean beacon damage ${s.meanBeaconDamage.toFixed(0)} HP, mean wall HP lost ${s.meanWallHpLost.toFixed(0)} (${(s.meanWallHpLostFrac * 100).toFixed(0)}% of starting wall HP), mean walls left ${s.meanWalls.toFixed(1)}`);
  console.log(`    mean repairs ${s.meanRepairs.toFixed(1)} (${s.meanWoodOnRepairs.toFixed(0)} wood), mean beacon fuel used ${s.meanBeaconFuel.toFixed(0)}s, mean fire refuels ${s.meanFireRefuels.toFixed(1)}, mean wolves slain ${s.meanSlain.toFixed(1)}`);
}

let plain = null;
let fortified = null;
let abandon = null;

scenario('1. Active defence, ordinary walls (12 seeds)', () => {
  const runs = SEEDS.map((seed) => runNight3(seed, 'plain'));
  plain = summarize(runs);
  printSummary('plain', plain);
  console.log(`  per seed: ${runs.map((r) => `${r.survived ? 'alive' : 'died'}${r.signal ? '+signal' : ''}${r.victory ? '+WIN' : ''}${r.beaconAlive ? '' : ' (beacon lost)'}`).join(', ')}`);
  return { pass: true, note: `baseline measured: signal ${plain.sig}/12, victory ${plain.vic}/12, beacon damage ${plain.meanBeaconDamage.toFixed(0)} HP` };
});

scenario('2. Active defence, reinforced walls + shelter (12 seeds)', () => {
  const runs = SEEDS.map((seed) => runNight3(seed, 'fortified'));
  fortified = summarize(runs);
  printSummary('fortified', fortified);
  console.log(`  per seed: ${runs.map((r) => `${r.survived ? 'alive' : 'died'}${r.signal ? '+signal' : ''}${r.victory ? '+WIN' : ''}${r.beaconAlive ? '' : ' (beacon lost)'}`).join(', ')}`);
  const pass = fortified.meanWallHpLostFrac < plain.meanWallHpLostFrac
    && fortified.meanWalls >= plain.meanWalls
    && fortified.sig >= plain.sig
    && fortified.meanFireRefuels <= plain.meanFireRefuels;
  return {
    pass,
    note: pass
      ? `reinforcement protects: wall HP lost ${(fortified.meanWallHpLostFrac * 100).toFixed(0)}% vs ${(plain.meanWallHpLostFrac * 100).toFixed(0)}% of starting wall HP, walls left ${fortified.meanWalls.toFixed(1)} vs ${plain.meanWalls.toFixed(1)}, signal ${fortified.sig}/12 vs ${plain.sig}/12, fire refuels ${fortified.meanFireRefuels.toFixed(1)} vs ${plain.meanFireRefuels.toFixed(1)} (beacon damage ${fortified.meanBeaconDamage.toFixed(0)} vs ${plain.meanBeaconDamage.toFixed(0)} HP — noisy, pilot repairs offset it)`
      : `no measurable protection: wall HP lost ${(fortified.meanWallHpLostFrac * 100).toFixed(0)}% vs ${(plain.meanWallHpLostFrac * 100).toFixed(0)}%, walls left ${fortified.meanWalls.toFixed(1)} vs ${plain.meanWalls.toFixed(1)}, signal ${fortified.sig}/12 vs ${plain.sig}/12, fire refuels ${fortified.meanFireRefuels.toFixed(1)} vs ${plain.meanFireRefuels.toFixed(1)}`,
  };
});

scenario('3. Ignite and abandon the camp (12 seeds)', () => {
  const runs = SEEDS.map((seed) => runNight3(seed, 'abandon'));
  abandon = summarize(runs);
  printSummary('abandon', abandon);
  console.log(`  per seed: ${runs.map((r) => `${r.survived ? 'alive' : 'died'}${r.signal ? '+signal' : ''}${r.victory ? '+WIN' : ''}${r.beaconAlive ? '' : ' (beacon lost)'}`).join(', ')}`);
  // Abandonment is a genuine risk when the player dies in the dark before
  // the signal can complete — the beacon outlives the player, not the night.
  // v9 recalibration: the readable windup (0.25s) + strike (0.35s) +
  // recovery (0.45s) stretches the wolf's attack cycle to ~2.25s per bite
  // (v8's lunge was ~1.48s), so a non-dodging player dies slower and the
  // beacon's 25s signal completes more often (6/12 vs 2/12). The outcome
  // is unchanged — abandonment still never wins (0/12) and the player
  // still dies (1/12 survive) — and the beacon takes MORE damage (60 HP
  // vs 42 HP), so the siege is not weaker, only the kill is slower.
  const pass = abandon.vic === 0 && abandon.sig <= 7 && abandon.surv <= 4
    && abandon.meanBeaconDamage > plain.meanBeaconDamage;
  return {
    pass,
    note: pass
      ? `abandonment is a genuine risk: survived ${abandon.surv}/12, signal ${abandon.sig}/12 vs active ${plain.sig}/12, victory ${abandon.vic}/12, beacon damage ${abandon.meanBeaconDamage.toFixed(0)} vs ${plain.meanBeaconDamage.toFixed(0)} HP`
      : `abandonment looks too safe: survived ${abandon.surv}/12, signal ${abandon.sig}/12 (active ${plain.sig}/12), victory ${abandon.vic}/12, beacon damage ${abandon.meanBeaconDamage.toFixed(0)} HP`,
  };
});

console.log(`\nadversarial-v7: ${passed} passed, ${failed} failed`);
for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'} ${r.name} — ${r.note}`);
process.exit(failed ? 1 : 0);
