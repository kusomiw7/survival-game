// Emberwild v5 adversarial suite: paired Night 3 Ashstorm tests.
// Same initial conditions, only the preparation differs: no shelter vs one
// shelter on the main fire. A failure is data, not a secret: fix the game,
// re-run, and the retest result is the story.
// Usage: node test/adversarial-v5.mjs  (exit 0 = all scenarios pass)
import { STEP, PLAYER, DAY_LENGTH_SECONDS } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld } from '../game/src/world.js';
import { buildWallAt, buildShelter, isFireLit } from '../game/src/build.js';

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
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, aimX: p.x, aimY: p.y };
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

// One Night 3, from nightfall to dawn. `setup` prepares the camp; `mode`
// 'survival' fights, eats and refuels like a real player; 'measure' fights
// but never eats or refuels, so fuel and hunger at dawn are pure drain.
function runNight3(setup, mode) {
  const world = freshWorld();
  const p = world.player;
  world.day = 3;
  world.clock = 0.58;
  setup(world);
  const fire = world.fires[0];
  const fuelStart = fire.fuel;
  const woodStart = p.wood;
  const berriesStart = p.berries;
  const mealsStart = p.meals;
  const hungerStart = p.hunger;
  const startTime = world.time;
  let bites = 0;
  let lastHp = p.health;
  // Count refuels directly: deriving them from the wood delta is wrong — a
  // swing at a wolf through a wall harvests a tree instead, so wood can go UP
  // during the night. (That is the v4 wall-block working as designed, not a bug.)
  let refuelCount = 0;
  const pilot = (w) => {
    const pl = w.player;
    if (pl.health < lastHp) { bites += 1; lastHp = pl.health; }
    let best = null; let bd = Infinity;
    for (const wolf of w.wolves) { const d = dist(wolf, pl); if (d < bd) { bd = d; best = wolf; } }
    const f = w.fires[0];
    const shelter = f && isFireLit(f) ? f : null;
    const eat = mode === 'survival' && pl.hunger < 50;
    const eatMeal = mode === 'survival' && pl.meals > 0 && pl.hunger < 40;
    const refuel = mode === 'survival' && shelter && shelter.fuel < 25 && pl.wood >= 2;
    if (refuel) refuelCount += 1;
    if (best && bd < 130) {
      const dx = best.x - pl.x; const dy = best.y - pl.y;
      const len = Math.hypot(dx, dy) || 1;
      return { mx: dx / len, my: dy / len, gather: false, attack: bd < 110, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, aimX: best.x, aimY: best.y };
    }
    if (shelter) {
      const dx = shelter.x - pl.x; const dy = shelter.y - pl.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 60) return { mx: dx / d, my: dy / d, gather: false, attack: false, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, aimX: pl.x, aimY: pl.y };
      return { mx: 0, my: 0, gather: false, attack: false, build: null, eat, cook: false, eatMeal, refuel, reinforce: false, shelter: false, aimX: pl.x, aimY: pl.y };
    }
    if (best) {
      const dx = best.x - pl.x; const dy = best.y - pl.y;
      const len = Math.hypot(dx, dy) || 1;
      return { mx: dx / len, my: dy / len, gather: false, attack: bd < 110, build: null, eat, cook: false, eatMeal, refuel: false, reinforce: false, shelter: false, aimX: best.x, aimY: best.y };
    }
    return idleInput(w);
  };
  let threw = null;
  try {
    for (let i = 0; i < Math.floor(42 / STEP); i += 1) {
      stepWorld(world, STEP, pilot(world), DAY_LENGTH_SECONDS);
      if (world.gameOver) break;
    }
  } catch (e) { threw = e; }
  const woodChange = p.wood - woodStart; // can be positive: wall-blocked swings harvest
  const refuels = refuelCount;
  const fuelBurned = fuelStart + 30 * refuels - fire.fuel;
  return {
    survived: !world.gameOver && !threw,
    hp: p.health, hunger: p.hunger, day: world.day, slain: p.wolvesSlain, bites,
    wallsLeft: world.walls.length, fuelEnd: fire.fuel, fuelBurned,
    woodChange, refuels,
    foodEaten: (berriesStart - p.berries) + (mealsStart - p.meals),
    hungerLost: hungerStart - p.hunger,
    threw,
  };
}

function summarize(runs) {
  const surv = runs.filter((r) => r.survived).length;
  const alive = runs.filter((r) => r.survived);
  const mean = (f) => (alive.length ? alive.reduce((a, r) => a + f(r), 0) / alive.length : 0);
  return {
    surv,
    meanHp: mean((r) => r.hp),
    meanHunger: mean((r) => r.hunger),
    meanHungerLost: mean((r) => r.hungerLost),
    meanFuelEnd: mean((r) => r.fuelEnd),
    meanFuelBurned: mean((r) => r.fuelBurned),
    meanWoodChange: mean((r) => r.woodChange),
    meanRefuels: mean((r) => r.refuels),
    meanFoodEaten: mean((r) => r.foodEaten),
    meanWalls: mean((r) => r.wallsLeft),
  };
}

function setupCamp(world, sheltered) {
  const p = world.player;
  p.wood = 26; p.stone = 9; p.berries = 6; p.meals = 1;
  world.fires[0].fuel = 65;
  buildWallNear(world, -100, 0);
  buildWallNear(world, 0, -100);
  buildWallNear(world, 100, 0);
  if (sheltered) {
    // Stand by the main fire and raise the shelter (6 wood + 3 stone).
    const fire = world.fires[0];
    p.x = fire.x - 50; p.y = fire.y;
    buildShelter(world);
    p.x = fire.x - 60; p.y = fire.y + 40; // back to the fighting spot by the fire
  }
}

// --- 1. Night 3, no shelter: must be survivable through refuel + food ---
scenario('1. Night 3, unprepared (12 runs)', () => {
  const runs = [];
  for (let i = 0; i < 12; i += 1) runs.push(runNight3((w) => setupCamp(w, false), 'survival'));
  const s = summarize(runs);
  console.log(`  survived ${s.surv}/12, mean HP at dawn: ${s.meanHp.toFixed(0)}, mean hunger: ${s.meanHunger.toFixed(0)}, mean fuel burned: ${s.meanFuelBurned.toFixed(1)}, mean refuels: ${s.meanRefuels.toFixed(1)}, mean food eaten: ${s.meanFoodEaten.toFixed(1)}`);
  console.log(`  per run: ${runs.map((r) => (r.survived ? `alive ${r.hp.toFixed(0)}hp` : 'died')).join(', ')}`);
  const pass = s.surv >= 8;
  return { pass, note: pass ? `${s.surv}/12 survived the storm night with no shelter` : `only ${s.surv}/12 survived unprepared — the storm night may be too harsh` };
});

// --- 2. Night 3, sheltered: same resources, one shelter on the main fire ---
scenario('2. Night 3, prepared: one shelter (12 runs)', () => {
  const runs = [];
  for (let i = 0; i < 12; i += 1) runs.push(runNight3((w) => setupCamp(w, true), 'survival'));
  const s = summarize(runs);
  console.log(`  survived ${s.surv}/12, mean HP at dawn: ${s.meanHp.toFixed(0)}, mean hunger: ${s.meanHunger.toFixed(0)}, mean fuel burned: ${s.meanFuelBurned.toFixed(1)}, mean refuels: ${s.meanRefuels.toFixed(1)}, mean food eaten: ${s.meanFoodEaten.toFixed(1)}`);
  console.log(`  per run: ${runs.map((r) => (r.survived ? `alive ${r.hp.toFixed(0)}hp` : 'died')).join(', ')}`);
  globalThis.__v5prepared = s;
  return { pass: s.surv >= 8, note: `${s.surv}/12 survived prepared, mean HP ${s.meanHp.toFixed(0)}` };
});

// --- 3. The shelter's advantage must be measurable (pure drain, no eat/refuel) ---
scenario('3. shelter saves fuel and hunger (paired, 12 runs each)', () => {
  const plainRuns = [];
  const prepRuns = [];
  for (let i = 0; i < 12; i += 1) plainRuns.push(runNight3((w) => setupCamp(w, false), 'measure'));
  for (let i = 0; i < 12; i += 1) prepRuns.push(runNight3((w) => setupCamp(w, true), 'measure'));
  const plain = summarize(plainRuns);
  const prep = summarize(prepRuns);
  console.log(`  unprepared (survived ${plain.surv}/12): fuel burned ${plain.meanFuelBurned.toFixed(1)}, fuel left ${plain.meanFuelEnd.toFixed(1)}, hunger at dawn ${plain.meanHunger.toFixed(1)}`);
  console.log(`  prepared   (survived ${prep.surv}/12): fuel burned ${prep.meanFuelBurned.toFixed(1)}, fuel left ${prep.meanFuelEnd.toFixed(1)}, hunger at dawn ${prep.meanHunger.toFixed(1)}`);
  const fuelGap = plain.meanFuelBurned - prep.meanFuelBurned;
  const hungerGap = prep.meanHunger - plain.meanHunger;
  const pass = prep.surv >= plain.surv && fuelGap > 5 && hungerGap > 2;
  return {
    pass,
    note: pass
      ? `shelter saves ${fuelGap.toFixed(1)} fuel and ${hungerGap.toFixed(1)} hunger over the storm night`
      : `no measurable advantage: fuel gap ${fuelGap.toFixed(1)}, hunger gap ${hungerGap.toFixed(1)} (surv ${plain.surv} vs ${prep.surv})`,
  };
});

console.log(`\nadversarial-v5: ${passed} passed, ${failed} failed`);
for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'} ${r.name} — ${r.note}`);
process.exit(failed ? 1 : 0);
