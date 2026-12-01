// Emberwild v8 logic tests: Wildwater Expedition + the two pilot-adjacent pins.
// - Fishing rod (J): 4 wood + 2 stone at a workbench, Day 1, one rod only.
// - Fishing (Q): 3s still cast within 48px of the pond's ELLIPTICAL
//   shoreline; movement, damage, attacking, or leaving the shore cancels
//   with no fish; a repeated Q never restarts the timer or starts a
//   parallel cast; stock decreases only on a completed catch.
// - Pond stock: 2 fish, restocked to 2 at each dawn, exhausted after 2.
// - Fish meal (K): 1 fish + 1 wood at a LIT campfire -> 1 EXISTING cooked
//   meal (+70 hunger / +30 HP); refused at an extinguished fire.
// - Determinism: fishing timers advance only through simulation ticks;
//   ripples draw from the visual stream, so particle detail never changes
//   the gameplay hash.
// - Pins carried from v7: 25s beacon signal, Ashfang 4/7 chews.
// Usage: node test/logic-v8.mjs  (exit 0 = all pass)
import { STEP, PLAYER, ASHFANG, WOLF, FISHING, COOK, BEACON, DAY_LENGTH_SECONDS, NIGHT_START } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, gameplayHash } from '../game/src/world.js';
import { buildWallAt, reinforceWallAt, buildWorkbenchAt } from '../game/src/build.js';
import { buildBeacon, activateBeacon, signalComplete } from '../game/src/beacon.js';
import { craftFishingRod, startFishing, stepFishing } from '../game/src/fishing.js';
import { isNearShore, distanceToShore } from '../game/src/zones.js';
import { cookFishMeal, eatMeal } from '../game/src/cooking.js';
import { fitFontSize } from '../game/src/render.js';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`  PASS ${name}`); }
  else { failed += 1; failures.push(name); console.log(`  FAIL ${name} ${detail}`); }
}

function idleInput(world) {
  const p = world.player;
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, craftRod: false, fish: false, cookFish: false, aimX: p.x, aimY: p.y };
}

function freshWorld(seed = 7) {
  const world = createWorld(seed);
  resetWorld(world);
  return world;
}

function placeWolf(world, x, y, state = 'hunt', stateTime = 99, variant = 'wolf') {
  const stats = variant === 'ashfang' ? ASHFANG : WOLF;
  const wolf = {
    x, y, health: stats.maxHealth, maxHealth: stats.maxHealth,
    state, stateTime, attackCooldown: 0, flash: 0, facing: 1, seed: 0, variant, siege: false,
  };
  world.wolves.push(wolf);
  return wolf;
}

function runSeconds(world, seconds, inputFn) {
  for (let i = 0; i < Math.floor(seconds / STEP); i += 1) {
    stepWorld(world, STEP, inputFn ? inputFn(world) : idleInput(world), DAY_LENGTH_SECONDS);
  }
}

// Build a workbench at an exact offset from the player, paying the real cost.
function buildBenchNear(world, dx, dy) {
  const p = world.player;
  const ox = p.x; const oy = p.y; const of = p.facing;
  p.x = p.x + dx - 46; p.y = p.y + dy - 30; p.facing = 1;
  const ok = buildWorkbenchAt(world, p.x + 46, p.y + 30);
  p.x = ox; p.y = oy; p.facing = of;
  return ok;
}

function standByBench(world) {
  const p = world.player;
  const bench = world.workbenches[0];
  p.x = bench.x - 60; p.y = bench.y; p.facing = 1;
}

// The pond's south shore, 30px outside it: the pilot's fishing spot.
function standByPond(world) {
  const p = world.player;
  p.x = world.pond.x; p.y = world.pond.y + world.pond.ry + 30;
  p.facing = 1;
}

function giveRod(world) {
  const p = world.player;
  p.wood = 20; p.stone = 20;
  buildBenchNear(world, 150, 80);
  standByBench(world);
  const ok = craftFishingRod(world);
  if (!ok) throw new Error('test setup: craftFishingRod failed');
}

// Day 3, daylight, one workbench, a beacon built by the real V path.
function worldWithBeacon() {
  const world = freshWorld();
  const p = world.player;
  world.day = 3;
  world.clock = 0.3;
  p.wood = 40; p.stone = 20;
  buildBenchNear(world, 150, 80);
  standByBench(world);
  const ok = buildBeacon(world);
  if (!ok) throw new Error('test setup: buildBeacon failed');
  return world;
}

function startNight(world) {
  world.clock = NIGHT_START;
  world.nightStartTime = world.time;
  world.lastSpawn = 1e9; // no spawns: these are logic tests, not sieges
  world.player.health = 10000;
  world.player.hunger = 100;
}

// --- 1. Rod craft: refusal rules and the one-rod rule ---
console.log('1. Rod craft (J): 4 wood + 2 stone at a bench, one rod only');
{
  // No materials: refused, nothing spent. (The bench is built first with
  // enough wood and stone; the rod's own materials are then set low.)
  const world = freshWorld();
  const p = world.player;
  p.wood = 20; p.stone = 20;
  buildBenchNear(world, 150, 80);
  standByBench(world);
  p.wood = 3; p.stone = 1;
  const ok = craftFishingRod(world);
  check('rod refused without materials (3 wood + 1 stone)', !ok && !p.hasRod, `ok=${ok}`);
  check('no wood or stone spent on the refusal', p.wood === 3 && p.stone === 1, `wood=${p.wood} stone=${p.stone}`);
}
{
  // No bench: refused, nothing spent.
  const world = freshWorld();
  const p = world.player;
  p.wood = 10; p.stone = 10;
  const ok = craftFishingRod(world);
  check('rod refused with no workbench nearby', !ok && !p.hasRod, `ok=${ok}`);
  check('no wood or stone spent without a bench', p.wood === 10 && p.stone === 10, `wood=${p.wood} stone=${p.stone}`);
}
{
  // Success: exactly 4 wood + 2 stone, rod in hand.
  const world = freshWorld();
  const p = world.player;
  p.wood = 20; p.stone = 20;
  buildBenchNear(world, 150, 80);
  standByBench(world);
  const woodBefore = p.wood; const stoneBefore = p.stone;
  const ok = craftFishingRod(world);
  check('rod crafts at a bench with 4 wood + 2 stone', ok && p.hasRod, `ok=${ok} hasRod=${p.hasRod}`);
  check('craft spends exactly 4 wood + 2 stone', p.wood === woodBefore - 4 && p.stone === stoneBefore - 2, `wood=${p.wood} (was ${woodBefore}) stone=${p.stone} (was ${stoneBefore})`);
}
{
  // Second rod: refused, nothing spent (the one-rod rule).
  const world = freshWorld();
  const p = world.player;
  giveRod(world);
  p.wood = 10; p.stone = 10;
  const ok = craftFishingRod(world);
  check('second rod refused', !ok && p.hasRod, `ok=${ok}`);
  check('no wood or stone spent on the second-rod refusal', p.wood === 10 && p.stone === 10, `wood=${p.wood} stone=${p.stone}`);
}
check('config: rod 4 wood + 2 stone, bench 130px, cast 3s, shore 48px, stock 2, fish meal 1 wood',
  FISHING.rodWoodCost === 4 && FISHING.rodStoneCost === 2 && FISHING.benchRange === 130
  && FISHING.castSeconds === 3 && FISHING.shoreRange === 48 && FISHING.stockMax === 2
  && FISHING.fishWoodCost === 1, JSON.stringify(FISHING));

// --- 2. Shoreline geometry: the ellipse, not a circle ---
console.log('2. Shoreline geometry uses the pond ellipse');
{
  const world = freshWorld();
  const pond = world.pond;
  check('pond is an ellipse (rx 150, ry 93)', pond.radius === 150 && pond.ry === 93, `rx=${pond.radius} ry=${pond.ry}`);
  // The pilot's fishing spot: 30px outside the south shore.
  check('south shore +30px is near the shore', isNearShore(world, pond.x, pond.y + pond.ry + 30), `d=${distanceToShore(world, pond.x, pond.y + pond.ry + 30).toFixed(1)}`);
  check('south shore +30px is 30px from the shoreline', Math.abs(distanceToShore(world, pond.x, pond.y + pond.ry + 30) - 30) < 0.5, `d=${distanceToShore(world, pond.x, pond.y + pond.ry + 30).toFixed(2)}`);
  // North shore: +30px accepted, +60px refused.
  check('north shore +30px is near the shore', isNearShore(world, pond.x, pond.y - pond.ry - 30), `d=${distanceToShore(world, pond.x, pond.y - pond.ry - 30).toFixed(1)}`);
  check('north shore +60px is out of range', !isNearShore(world, pond.x, pond.y - pond.ry - 60), `d=${distanceToShore(world, pond.x, pond.y - pond.ry - 60).toFixed(1)}`);
  // On the ellipse itself: distance zero.
  check('a point on the ellipse is 0px from the shoreline', Math.abs(distanceToShore(world, pond.x, pond.y + pond.ry)) < 0.01, `d=${distanceToShore(world, pond.x, pond.y + pond.ry).toFixed(3)}`);
  // The discriminating diagonal: 48px from the circle, 86px from the ellipse.
  const dx = pond.x + 140; const dy = pond.y + 140;
  const circleDist = Math.hypot(dx - pond.x, dy - pond.y) - pond.radius;
  check('diagonal point is 48px from the CIRCLE (a circle test would pass it)', Math.abs(circleDist - 48) < 0.5, `circle d=${circleDist.toFixed(1)}`);
  check('diagonal point is ~86px from the ELLIPSE (the ellipse test refuses it)', Math.abs(distanceToShore(world, dx, dy) - 86.2) < 0.5, `ellipse d=${distanceToShore(world, dx, dy).toFixed(1)}`);
  check('diagonal point is NOT near the shore', !isNearShore(world, dx, dy));
}

// --- 3. Fishing refusals ---
console.log('3. Fishing refusals: no rod, out of range, empty pond');
{
  const world = freshWorld();
  standByPond(world);
  const ok = startFishing(world);
  check('fishing without a rod refused', !ok && !world.fishing.active, `ok=${ok}`);
  check('no fish from a refused cast', world.player.fish === 0 && world.pond.fishStock === 2);
}
{
  const world = freshWorld();
  const p = world.player;
  giveRod(world); // the player stands by the bench, far from the pond
  const ok = startFishing(world);
  check('fishing out of range refused', !ok && !world.fishing.active, `ok=${ok}`);
  check('no fish from an out-of-range cast', p.fish === 0 && world.pond.fishStock === 2);
}
{
  const world = freshWorld();
  giveRod(world);
  standByPond(world);
  world.pond.fishStock = 0;
  const ok = startFishing(world);
  check('fishing an empty pond refused', !ok && !world.fishing.active, `ok=${ok}`);
}

// --- 4. A 3s still cast catches exactly 1 fish ---
console.log('4. A 3s still cast catches exactly 1 fish');
{
  const world = freshWorld();
  const p = world.player;
  giveRod(world);
  standByPond(world);
  const ok = startFishing(world);
  check('cast starts at the shore with a rod', ok && world.fishing.active, `ok=${ok}`);
  runSeconds(world, 3.2);
  check('cast completes after 3s', !world.fishing.active, `active=${world.fishing.active}`);
  check('exactly 1 fish caught', p.fish === 1, `fish=${p.fish}`);
  check('stock decreases by exactly 1, only on the completed catch', world.pond.fishStock === 1, `stock=${world.pond.fishStock}`);
}
{
  // A cast at 2.9s has caught nothing yet: the reward lands at 3s, not before.
  const world = freshWorld();
  const p = world.player;
  giveRod(world);
  standByPond(world);
  startFishing(world);
  runSeconds(world, 2.9);
  check('no fish at 2.9s (the cast is not done)', p.fish === 0 && world.fishing.active, `fish=${p.fish} active=${world.fishing.active}`);
  check('stock untouched at 2.9s', world.pond.fishStock === 2, `stock=${world.pond.fishStock}`);
  runSeconds(world, 0.3);
  check('the same cast completes at 3.2s', p.fish === 1 && world.pond.fishStock === 1, `fish=${p.fish} stock=${world.pond.fishStock}`);
}

// --- 5. Movement, damage and attacking cancel the cast ---
console.log('5. Movement, damage and attacking cancel the cast');
{
  // Move at 2.9s: cancelled, no fish, stock untouched.
  const world = freshWorld();
  const p = world.player;
  giveRod(world);
  standByPond(world);
  startFishing(world);
  runSeconds(world, 2.9);
  const input = idleInput(world);
  input.mx = 1; // one step east at 2.9s
  stepWorld(world, STEP, input, DAY_LENGTH_SECONDS);
  check('moving at 2.9s cancels the cast', !world.fishing.active, `active=${world.fishing.active}`);
  check('no fish from the cancelled cast', p.fish === 0, `fish=${p.fish}`);
  check('stock untouched after a move-cancel', world.pond.fishStock === 2, `stock=${world.pond.fishStock}`);
}
{
  // Damage cancels: the bite path, pinned directly (health drops mid-cast).
  const world = freshWorld();
  const p = world.player;
  giveRod(world);
  standByPond(world);
  startFishing(world);
  runSeconds(world, 1);
  p.health -= 10; // a hit lands mid-cast
  stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
  check('taking damage mid-cast cancels it', !world.fishing.active, `active=${world.fishing.active}`);
  check('no fish from a damage-cancelled cast', p.fish === 0 && world.pond.fishStock === 2, `fish=${p.fish} stock=${world.pond.fishStock}`);
}
{
  // A real Ashfang bite cancels the cast before it can complete. Night,
  // so the wolf hunts instead of fleeing the daylight.
  const world = freshWorld();
  const p = world.player;
  p.health = 10000;
  world.clock = 0.7;
  world.lastSpawn = 1e9; // no spawns: one Ashfang, placed by hand
  giveRod(world);
  standByPond(world);
  startFishing(world);
  placeWolf(world, p.x + 30, p.y, 'hunt', 99, 'ashfang');
  runSeconds(world, 5);
  check('Ashfang bit the casting player', p.health < 10000, `hp=${p.health}`);
  check('the Ashfang bite cancelled the cast', !world.fishing.active, `active=${world.fishing.active}`);
  check('no fish from the Ashfang-cancelled cast', p.fish === 0 && world.pond.fishStock === 2, `fish=${p.fish} stock=${world.pond.fishStock}`);
}
{
  // Attacking (swinging the axe) cancels the cast.
  const world = freshWorld();
  const p = world.player;
  giveRod(world);
  standByPond(world);
  startFishing(world);
  runSeconds(world, 1);
  const input = idleInput(world);
  input.attack = true;
  stepWorld(world, STEP, input, DAY_LENGTH_SECONDS);
  check('attacking mid-cast cancels it', !world.fishing.active, `active=${world.fishing.active}`);
  check('no fish from an attack-cancelled cast', p.fish === 0 && world.pond.fishStock === 2, `fish=${p.fish} stock=${world.pond.fishStock}`);
}

// --- 6. Repeated Q never duplicates or restarts the cast ---
console.log('6. Repeated Q: no parallel casts, no timer reset');
{
  const world = freshWorld();
  const p = world.player;
  giveRod(world);
  standByPond(world);
  const first = startFishing(world);
  runSeconds(world, 2);
  const second = startFishing(world); // a second Q mid-cast
  check('a second Q while casting is ignored', first && !second, `first=${first} second=${second}`);
  runSeconds(world, 1.2); // 3.2s from the FIRST cast — not 3s from the second Q
  check('the cast still completes on the first timer (3.2s total)', p.fish === 1, `fish=${p.fish}`);
  check('exactly 1 fish from the repeated-Q cast', p.fish === 1 && world.pond.fishStock === 1, `fish=${p.fish} stock=${world.pond.fishStock}`);
}
{
  // The one-shot path: Q pressed every tick for 3s still yields one fish.
  const world = freshWorld();
  const p = world.player;
  giveRod(world);
  standByPond(world);
  for (let i = 0; i < Math.floor(3.2 / STEP); i += 1) {
    const input = idleInput(world);
    input.fish = true; // Q held down the whole cast
    stepWorld(world, STEP, input, DAY_LENGTH_SECONDS);
  }
  check('Q every tick for 3.2s yields exactly 1 fish', p.fish === 1 && world.pond.fishStock === 1, `fish=${p.fish} stock=${world.pond.fishStock}`);
}

// --- 7. Stock: 2 catches exhaust the pond, dawn restocks it ---
console.log('7. Pond stock: 2 catches exhaust it, dawn restocks to 2');
{
  const world = freshWorld();
  const p = world.player;
  giveRod(world);
  standByPond(world);
  startFishing(world);
  runSeconds(world, 3.2);
  startFishing(world);
  runSeconds(world, 3.2);
  check('two completed casts catch exactly 2 fish', p.fish === 2, `fish=${p.fish}`);
  check('pond exhausted after 2 catches', world.pond.fishStock === 0, `stock=${world.pond.fishStock}`);
  const ok = startFishing(world);
  check('a third cast on an empty pond is refused', !ok && !world.fishing.active, `ok=${ok}`);
  // Dawn: roll the clock over the day boundary.
  world.clock = 0.99;
  world.lastSpawn = 1e9;
  runSeconds(world, 2);
  check('a new day dawned (setup)', world.day === 2, `day=${world.day}`);
  check('dawn restocks the pond to 2', world.pond.fishStock === 2, `stock=${world.pond.fishStock}`);
  const ok2 = startFishing(world);
  check('fishing works again after the dawn restock', ok2 && world.fishing.active, `ok=${ok2}`);
}

// --- 8. Fish meal: 1 fish + 1 wood = 1 existing cooked meal ---
console.log('8. Fish meal (K): 1 fish + 1 wood at a lit campfire');
{
  // The starter fire is lit: the player stands by it.
  const world = freshWorld();
  const p = world.player;
  const fire = world.fires[0];
  p.fish = 2; p.wood = 5;
  p.x = fire.x + 40; p.y = fire.y;
  const ok = cookFishMeal(world);
  check('fish meal cooks at a lit campfire', ok && p.meals === 1, `ok=${ok} meals=${p.meals}`);
  check('exactly 1 fish + 1 wood spent', p.fish === 1 && p.wood === 4, `fish=${p.fish} wood=${p.wood}`);
  const ok2 = cookFishMeal(world);
  check('a second fish meal cooks from the second fish', ok2 && p.meals === 2, `ok=${ok2} meals=${p.meals}`);
  check('the second meal spends the last fish + 1 more wood', p.fish === 0 && p.wood === 3, `fish=${p.fish} wood=${p.wood}`);
}
{
  // Extinguished fire: refused, nothing spent.
  const world = freshWorld();
  const p = world.player;
  const fire = world.fires[0];
  fire.fuel = 0; // burned out
  p.fish = 1; p.wood = 5;
  p.x = fire.x + 40; p.y = fire.y;
  const ok = cookFishMeal(world);
  check('cooking at an extinguished fire refused', !ok && p.meals === 0, `ok=${ok}`);
  check('no fish or wood spent on the extinguished-fire refusal', p.fish === 1 && p.wood === 5, `fish=${p.fish} wood=${p.wood}`);
}
{
  // No fish / no wood: refused, nothing spent.
  const world = freshWorld();
  const p = world.player;
  const fire = world.fires[0];
  p.fish = 0; p.wood = 5;
  p.x = fire.x + 40; p.y = fire.y;
  check('cooking with no fish refused', !cookFishMeal(world) && p.wood === 5, `wood=${p.wood}`);
  p.fish = 1; p.wood = 0;
  check('cooking with no wood refused', !cookFishMeal(world) && p.fish === 1, `fish=${p.fish}`);
}
{
  // The fish meal IS the existing cooked meal: same G key, same +70/+30.
  const world = freshWorld();
  const p = world.player;
  const fire = world.fires[0];
  p.fish = 1; p.wood = 5;
  p.x = fire.x + 40; p.y = fire.y;
  cookFishMeal(world);
  p.hunger = 20; p.health = 50;
  const ok = eatMeal(world);
  check('a fish meal is eaten with the same G key', ok && p.meals === 0, `ok=${ok} meals=${p.meals}`);
  check('eating it restores +70 hunger / +30 HP', p.hunger === 90 && p.health === 80, `hunger=${p.hunger} hp=${p.health}`);
}
check('config: a cooked meal is +70 hunger / +30 HP, cooked within 170px of a fire',
  COOK.mealHunger === 70 && COOK.mealHealth === 30 && COOK.cookRange === 170,
  JSON.stringify(COOK));

// --- 9. Determinism: fishing timers and ripples ---
console.log('9. Determinism: a cast replays identically, particles do not steer it');
{
  function run(seed, visualDetail) {
    const world = freshWorld(seed);
    world.visualDetail = visualDetail;
    const p = world.player;
    p.hasRod = true;
    standByPond(world);
    const hashes = [];
    let maxParticles = 0;
    let caught = false;
    for (let i = 0; i < Math.floor(5 / STEP); i += 1) {
      const input = idleInput(world);
      if (i === 0) input.fish = true; // Q once, through the one-shot path
      stepWorld(world, STEP, input, DAY_LENGTH_SECONDS);
      if (world.particles.length > maxParticles) maxParticles = world.particles.length;
      if (world.player.fish > 0) caught = true;
      if (i % 150 === 0) hashes.push(gameplayHash(world));
    }
    hashes.push(gameplayHash(world));
    return { hashes, maxParticles, caught, fish: world.player.fish, stock: world.pond.fishStock };
  }
  const a = run(7, 1);
  const b = run(7, 1);
  check('the cast really caught a fish (setup)', a.caught && a.fish === 1 && a.stock === 1, `fish=${a.fish} stock=${a.stock}`);
  check('same seed + same inputs -> identical gameplay hashes', JSON.stringify(a.hashes) === JSON.stringify(b.hashes), `a=${a.hashes.join('|')} b=${b.hashes.join('|')}`);
  const low = run(7, 0);
  const high = run(7, 3);
  check('particle detail 0 vs 1 vs 3 -> identical gameplay hashes',
    JSON.stringify(low.hashes) === JSON.stringify(a.hashes) && JSON.stringify(a.hashes) === JSON.stringify(high.hashes),
    `low=${low.hashes.join('|')} mid=${a.hashes.join('|')} high=${high.hashes.join('|')}`);
  check('ripple particle counts really did differ across detail levels',
    low.maxParticles < a.maxParticles && a.maxParticles < high.maxParticles,
    `maxParticles low=${low.maxParticles} mid=${a.maxParticles} high=${high.maxParticles}`);
}

// --- 10. Beacon signal unchanged (25s) ---
console.log('10. Beacon signal still takes 25s');
{
  const world = worldWithBeacon();
  startNight(world);
  activateBeacon(world);
  runSeconds(world, 23);
  check('signal not complete at 23s', !signalComplete(world), `signal=${world.beacon.signal.toFixed(1)}`);
  runSeconds(world, 3);
  check('signal complete at 26s', signalComplete(world), `signal=${world.beacon.signal.toFixed(1)}`);
}

// --- 11. Ashfang 4/7 chews preserved (v4 mechanics) ---
console.log('11. Ashfang 4/7 chews unchanged');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.wood = 20;
  world.fires = [];
  world.clock = 0.7;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  placeWolf(world, wall.x - 45, wall.y, 'hunt', 99, 'ashfang');
  let chews = 0;
  let lastHealth = wall.health;
  for (let i = 0; i < Math.floor(12 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (wall.health < lastHealth) { chews += 1; lastHealth = wall.health; }
    if (world.walls.length === 0) break;
  }
  check('plain 60 HP wall breaks in exactly 4 chews', chews === 4 && world.walls.length === 0, `chews=${chews}`);
}
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.wood = 20; p.stone = 10;
  world.fires = [];
  world.clock = 0.7;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  reinforceWallAt(world, wall);
  placeWolf(world, wall.x - 45, wall.y, 'hunt', 99, 'ashfang');
  let chews = 0;
  let lastHealth = wall.health;
  for (let i = 0; i < Math.floor(16 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (wall.health < lastHealth) { chews += 1; lastHealth = wall.health; }
    if (world.walls.length === 0) break;
  }
  check('reinforced 120 HP wall breaks in exactly 7 chews', chews === 7 && world.walls.length === 0, `chews=${chews}`);
}

// --- 12. The victory headline fits the frame ---
console.log('12. Victory headline fits at 1280px');
{
  // A stand-in measure: a character is 0.6x the font size wide, as in a
  // serif headline. The real headline is 33 characters.
  const measure = (text, px) => text.length * px * 0.6;
  const headline = 'DAWN BREAKS — THE SIGNAL WAS SEEN';
  check('the headline is 33 characters (setup)', headline.length === 33, `len=${headline.length}`);
  check('the headline shrinks from 64px to 60px to fit 1200px', fitFontSize(measure, headline, 1200, 64) === 60, `px=${fitFontSize(measure, headline, 1200, 64)}`);
  check('a short headline stays at the starting size', fitFontSize(measure, 'DAWN', 1200, 64) === 64, `px=${fitFontSize(measure, 'DAWN', 1200, 64)}`);
  check('the size never drops below the 28px floor', fitFontSize(measure, headline, 10, 64) === 28, `px=${fitFontSize(measure, headline, 10, 64)}`);
}

console.log(`\nlogic-v8: ${passed} passed, ${failed} failed`);
if (failures.length) console.log(`  failed: ${failures.join(', ')}`);
process.exit(failed ? 1 : 0);
