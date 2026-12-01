// Emberwild v6 logic tests: The Beacon of Dawn.
// Objective: survive to Night 3, build a signal beacon near a workbench, keep
// it lit at night for a continuous 25s to complete the signal, survive until
// dawn = victory. Victory screen offers Continue Surviving (endless mode).
// Usage: node test/logic-v6.mjs  (exit 0 = all pass)
import { STEP, PLAYER, ASHFANG, REINFORCE, BEACON, ASHSTORM, DAY_LENGTH_SECONDS, NIGHT_START } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, isNight, stormActive } from '../game/src/world.js';
import { buildWallAt, reinforceWallAt, buildWorkbenchAt } from '../game/src/build.js';
import { buildBeacon, activateBeacon, refuelBeacon, interactBeacon, isBeaconLit, signalComplete } from '../game/src/beacon.js';
import { spawnWolfPack } from '../game/src/enemies.js';
import { pollWorldInput, consumeOneShots } from '../game/src/input.js';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`  PASS ${name}`); }
  else { failed += 1; failures.push(name); console.log(`  FAIL ${name} ${detail}`); }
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

function placeWolf(world, x, y, state = 'hunt', stateTime = 99, variant = 'wolf') {
  const stats = variant === 'ashfang' ? ASHFANG : { maxHealth: 55 };
  const wolf = {
    x, y, health: stats.maxHealth, maxHealth: stats.maxHealth,
    state, stateTime, attackCooldown: 0, flash: 0, facing: 1, seed: 0, variant,
  };
  world.wolves.push(wolf);
  return wolf;
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function runSeconds(world, seconds) {
  for (let i = 0; i < Math.floor(seconds / STEP); i += 1) stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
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

// Stand the player next to a bench, facing it, so a V-build lands within range.
function standByBench(world) {
  const p = world.player;
  const bench = world.workbenches[0];
  p.x = bench.x - 60; p.y = bench.y; p.facing = 1;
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

// --- 1. Construction rules ---
console.log('1. Construction rules');
{
  // Before Day 3: refused, no resources consumed.
  const world = freshWorld();
  const p = world.player;
  p.wood = 40; p.stone = 20;
  buildBenchNear(world, 150, 80);
  standByBench(world);
  const woodBefore = p.wood; const stoneBefore = p.stone; // after the bench
  const ok = buildBeacon(world);
  check('construct before Day 3 refused', !ok && world.beacon === null, `ok=${ok}`);
  check('no resources spent on the Day 1 refusal', p.wood === woodBefore && p.stone === stoneBefore, `wood=${p.wood} stone=${p.stone}`);
}
{
  // Insufficient materials: refused, nothing spent.
  const world = freshWorld();
  const p = world.player;
  world.day = 3; world.clock = 0.3;
  p.wood = 40; p.stone = 20;
  buildBenchNear(world, 150, 80);
  standByBench(world);
  p.wood = 5; // too little for the beacon (needs 12)
  const ok = buildBeacon(world);
  check('insufficient wood refused', !ok && world.beacon === null, `ok=${ok}`);
  check('no resources spent on the materials refusal', p.wood === 5 && p.stone === 16, `wood=${p.wood} stone=${p.stone}`);
}
{
  // Daylight only: refused at night.
  const world = freshWorld();
  const p = world.player;
  world.day = 3; world.clock = 0.7;
  p.wood = 40; p.stone = 20;
  buildBenchNear(world, 150, 80);
  standByBench(world);
  const ok = buildBeacon(world);
  check('construct at night refused', !ok && world.beacon === null, `ok=${ok}`);
}
{
  // Must be within 130px of a workbench.
  const world = freshWorld();
  const p = world.player;
  world.day = 3; world.clock = 0.3;
  p.wood = 40; p.stone = 20;
  buildBenchNear(world, 150, 80);
  const woodBefore = p.wood; const stoneBefore = p.stone; // after the bench
  p.x = world.workbenches[0].x + 400; p.y = world.workbenches[0].y; p.facing = 1; // far away
  const ok = buildBeacon(world);
  check('too far from any workbench refused', !ok && world.beacon === null, `ok=${ok}`);
  check('no resources spent out of bench range', p.wood === woodBefore && p.stone === stoneBefore, `wood=${p.wood} stone=${p.stone}`);
}
{
  // Exact cost, one beacon, placed by the bench.
  const world = freshWorld();
  const p = world.player;
  world.day = 3; world.clock = 0.3;
  p.wood = 40; p.stone = 20;
  buildBenchNear(world, 150, 80);
  standByBench(world);
  const ok = buildBeacon(world);
  check('beacon builds on Day 3 in daylight by a bench', ok && world.beacon !== null, `ok=${ok}`);
  check('exactly 12 wood + 9 stone spent (after the 6+4 bench)', p.wood === 22 && p.stone === 7, `wood=${p.wood} stone=${p.stone}`);
  check('beacon has 120 HP', world.beacon.health === 120 && world.beacon.maxHealth === 120, `hp=${world.beacon.health}`);
  check('beacon stands within 130px of the bench', dist(world.beacon, world.workbenches[0]) <= 130, `d=${dist(world.beacon, world.workbenches[0]).toFixed(0)}`);
  const woodBefore = p.wood; const stoneBefore = p.stone;
  const ok2 = buildBeacon(world);
  check('second beacon refused (max 1)', !ok2, `ok2=${ok2}`);
  check('no resources spent on the second-beacon refusal', p.wood === woodBefore && p.stone === stoneBefore);
  check('config: unlock Day 3, 12 wood, 9 stone, 130px, 120 HP, 25s signal',
    BEACON.unlockDay === 3 && BEACON.woodCost === 12 && BEACON.stoneCost === 9
    && BEACON.benchRange === 130 && BEACON.maxHealth === 120 && BEACON.signalSeconds === 25,
    JSON.stringify(BEACON));
}

// --- 2. Activation rules ---
console.log('2. Activation rules');
{
  // Activate only at night.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  const ok = activateBeacon(world); // still daylight (clock 0.3)
  check('activate in daylight refused', !ok && !isBeaconLit(world.beacon), `ok=${ok}`);
  check('no wood spent on the daylight refusal', p.wood === 20, `wood=${p.wood}`);
}
{
  // Activate at night: 4 wood, 45s fuel, lit.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  const ok = activateBeacon(world);
  check('activate at night works', ok && isBeaconLit(world.beacon), `ok=${ok}`);
  check('exactly 4 wood spent on activation', p.wood === 16, `wood=${p.wood}`);
  check('initial burn is 45s', world.beacon.fuel === 45 && world.beacon.maxFuel === 45, `fuel=${world.beacon.fuel}`);
  // Activate twice rapidly: refused, no duplicate deduction.
  const woodBefore = p.wood;
  const ok2 = activateBeacon(world);
  check('second activation refused (already lit)', !ok2, `ok2=${ok2}`);
  check('no wood spent on the double activation', p.wood === woodBefore, `wood=${p.wood}`);
}
{
  // V is a one-shot: one press activates exactly once.
  const raw = {
    keys: new Set(), mouseX: 0, mouseY: 0, mouseDown: false, clicked: false,
    buildRequest: null, eatRequest: false, cookRequest: false, eatMealRequest: false,
    refuelRequest: false, reinforceRequest: false, shelterRequest: false, beaconRequest: true,
    restartRequest: false, startRequest: false, craftRequest: false,
  };
  const camera = { x: 0, y: 0 };
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  let frame = pollWorldInput(raw, camera, world);
  const queued = frame.beacon === true;
  let consumed = false;
  for (let s = 0; s < 3; s += 1) {
    stepWorld(world, STEP, frame, DAY_LENGTH_SECONDS);
    if (!consumed) {
      frame.build = null; frame.eat = false; frame.cook = false; frame.eatMeal = false; frame.refuel = false; frame.reinforce = false; frame.shelter = false; frame.beacon = false; frame.craft = false;
      consumeOneShots(raw);
      consumed = true;
    }
  }
  const after = pollWorldInput(raw, camera, world);
  check('V press queued', queued);
  check('one activation from one V press (4 wood, lit)', isBeaconLit(world.beacon) && p.wood === 16, `lit=${isBeaconLit(world.beacon)} wood=${p.wood}`);
  check('request cleared after one frame', after.beacon === false, `beacon=${after.beacon}`);
}

// --- 3. The signal: 25s continuous burn completes it; burnout resets it ---
console.log('3. Signal completion and reset');
{
  // Uninterrupted 25s burn on Night 3 (through the storm) completes the signal.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  runSeconds(world, 25);
  check('25s burn completes the signal (Night 3, through the storm)', signalComplete(world), `signal=${world.beacon.signal.toFixed(1)} done=${world.beacon.signalDone}`);
  check('fuel left after the stormy 25s is ~10s', world.beacon.fuel >= 8 && world.beacon.fuel <= 12, `fuel=${world.beacon.fuel.toFixed(1)}`);
}
{
  // Extinguished at 24s: progress resets to zero.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  world.day = 4; // Night 4: no storm, clean timing
  startNight(world);
  activateBeacon(world);
  world.beacon.fuel = 24; // burns out after exactly 24s
  runSeconds(world, 25);
  check('beacon burned out at 24s', !isBeaconLit(world.beacon), `lit=${isBeaconLit(world.beacon)}`);
  check('signal progress reset on extinguish', world.beacon.signal === 0 && !world.beacon.signalDone, `signal=${world.beacon.signal} done=${world.beacon.signalDone}`);
  // Re-light and it starts from zero again.
  const woodBefore = p.wood;
  const ok = activateBeacon(world);
  check('re-activation after burnout works', ok && isBeaconLit(world.beacon), `ok=${ok}`);
  check('re-activation costs 4 wood again', p.wood === woodBefore - 4, `wood=${p.wood}`);
  runSeconds(world, 5);
  check('signal restarts from zero (5s, not done)', world.beacon.signal >= 4.5 && world.beacon.signal <= 5.5 && !world.beacon.signalDone, `signal=${world.beacon.signal.toFixed(1)}`);
}
{
  // Refuel: 2 wood = +15s, capped at 45s; refused at full fuel.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  world.beacon.fuel = 20;
  const ok = refuelBeacon(world);
  check('refuel adds 15s', ok && world.beacon.fuel === 35, `fuel=${world.beacon.fuel}`);
  check('refuel costs exactly 2 wood', p.wood === 14, `wood=${p.wood}`);
  world.beacon.fuel = 40;
  refuelBeacon(world);
  check('refuel caps at 45s max fuel', world.beacon.fuel === 45, `fuel=${world.beacon.fuel}`);
  const woodBefore = p.wood;
  const ok2 = refuelBeacon(world);
  check('refuel at full fuel refused', !ok2, `ok2=${ok2}`);
  check('no wood spent on the full-fuel refusal', p.wood === woodBefore, `wood=${p.wood}`);
}

// --- 4. Ashstorm burns beacon fuel 1.5x ---
console.log('4. Storm burn: 20s of storm consumes 30s of beacon fuel');
{
  // Normal weather: 40s fuel, 20s burn -> 20s left.
  const world = worldWithBeacon();
  const p = world.player;
  world.day = 4;
  startNight(world);
  activateBeacon(world);
  world.beacon.fuel = 40;
  runSeconds(world, 20);
  check('20s in normal weather burns 20s of fuel', world.beacon.fuel >= 19.5 && world.beacon.fuel <= 20.5, `fuel=${world.beacon.fuel.toFixed(1)}`);
}
{
  // Storm: 40s fuel, 20s burn -> 10s left.
  const world = worldWithBeacon();
  const p = world.player;
  startNight(world); // Night 3: the storm runs the first 20s
  check('storm is active at Night 3 nightfall', stormActive(world));
  activateBeacon(world);
  world.beacon.fuel = 40;
  runSeconds(world, 20);
  check('storm is over after 20s', !stormActive(world));
  check('20s of storm burns 30s of beacon fuel', world.beacon.fuel >= 9.5 && world.beacon.fuel <= 10.5, `fuel=${world.beacon.fuel.toFixed(1)}`);
}

// --- 5. Ashfang targeting: walls first, then the lit beacon ---
console.log('5. Ashfang hits a wall before the beacon');
{
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 40; p.stone = 20;
  world.clock = 0.3;
  // A reinforced wall between the Ashfang and the beacon.
  const beacon = world.beacon;
  const wallX = beacon.x - 150; const wallY = beacon.y;
  const ox = p.x; const oy = p.y; const of = p.facing;
  p.x = wallX - 46; p.y = wallY - 30; p.facing = 1;
  buildWallAt(world, p.x + 46, p.y + 30);
  p.x = ox; p.y = oy; p.facing = of;
  const wall = world.walls[0];
  reinforceWallAt(world, wall);
  startNight(world);
  activateBeacon(world);
  // Ashfang 100px from the wall, beacon 200px away (both inside 340px).
  const ash = placeWolf(world, wall.x - 100, wall.y, 'hunt', 99, 'ashfang');
  runSeconds(world, 5);
  check('Ashfang chewed the wall (not the beacon)', wall.health < 120, `wall hp=${wall.health}`);
  check('beacon untouched while a wall stands in range', beacon.health === 120, `beacon hp=${beacon.health}`);
}
{
  // No wall in range: the Ashfang goes for the lit beacon.
  const world = worldWithBeacon();
  const p = world.player;
  startNight(world);
  activateBeacon(world);
  const beacon = world.beacon;
  const ash = placeWolf(world, beacon.x - 120, beacon.y, 'hunt', 99, 'ashfang');
  runSeconds(world, 5);
  check('Ashfang chews the lit beacon when no wall is in range', beacon.health < 120, `beacon hp=${beacon.health}`);
}

// --- 6. Ordinary vs reinforced wall still exactly 4/7 chews (v4 mechanics) ---
console.log('6. Ashfang 4/7 chews unchanged');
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

// --- 7. Victory: signal + survive to dawn; the failure modes ---
console.log('7. Victory and its failure modes');
{
  // Signal complete, beacon standing, player alive at dawn = victory.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  runSeconds(world, 25); // signal completes
  check('signal done before dawn', signalComplete(world));
  runSeconds(world, 18); // to dawn (40.3s total from nightfall)
  check('victory at dawn', world.victory === true, `victory=${world.victory} day=${world.day}`);
  check('wonDay records the signal night', world.wonDay === 3, `wonDay=${world.wonDay}`);
  check('game is not over (victory, not death)', !world.gameOver);
}
{
  // Beacon destroyed after the signal completes but before dawn = no victory.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  runSeconds(world, 25);
  check('signal done (setup)', signalComplete(world));
  // One chew left on the beacon; an Ashfang at its face finishes it.
  // v9: the player must stand clear — an Ashfang within 140px of a player
  // with no wall between attacks the player instead of the structure, so a
  // player standing by the beacon would draw the attack off it.
  world.beacon.health = 18;
  p.x = world.beacon.x + 400; p.y = world.beacon.y;
  const ash = placeWolf(world, world.beacon.x - 47, world.beacon.y, 'hunt', 99, 'ashfang');
  let destroyed = false;
  for (let i = 0; i < Math.floor(5 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (world.beacon === null) { destroyed = true; break; }
  }
  check('Ashfang destroyed the beacon before dawn', destroyed, `beacon=${world.beacon}`);
  runSeconds(world, 18);
  check('no victory when the beacon is destroyed before dawn', world.victory !== true, `victory=${world.victory}`);
}
{
  // Player dies before dawn = no victory.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  runSeconds(world, 25);
  check('signal done (setup)', signalComplete(world));
  p.health = 5;
  placeWolf(world, p.x + 20, p.y, 'hunt', 99, 'wolf');
  for (let i = 0; i < Math.floor(5 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (world.gameOver) break;
  }
  check('player died before dawn', world.gameOver === true, `gameOver=${world.gameOver}`);
  check('no victory when the player dies before dawn', world.victory !== true, `victory=${world.victory}`);
}
{
  // Victory followed by Continue: endless survival continues normally, no
  // instant re-victory, and the beacon can be lit for a second signal.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  runSeconds(world, 43); // past dawn: victory
  check('victory triggered (setup)', world.victory === true, `victory=${world.victory}`);
  // Continue Surviving: the win flag clears, the world keeps stepping.
  world.victory = false; // what the Continue button does
  const dayAfter = world.day;
  const clockBefore = world.clock;
  runSeconds(world, 5);
  check('world keeps running after Continue', world.clock > clockBefore && !world.gameOver, `clock ${clockBefore.toFixed(2)} -> ${world.clock.toFixed(2)}`);
  check('no instant re-victory the next day', world.victory !== true, `victory=${world.victory}`);
  check('signal was spent (can be earned again)', world.beacon.signalDone === false && world.beacon.signal === 0, `signal=${world.beacon.signal} done=${world.beacon.signalDone}`);
  // The beacon can be re-lit on a later night for a second signal.
  world.day = 6; world.clock = NIGHT_START; world.nightStartTime = world.time;
  p.wood = 20;
  const ok = activateBeacon(world);
  check('beacon re-lights on a later night', ok && isBeaconLit(world.beacon), `ok=${ok}`);
  runSeconds(world, 25);
  check('second signal completes', signalComplete(world), `signal=${world.beacon.signal.toFixed(1)}`);
}

console.log(`\nlogic-v6: ${passed} passed, ${failed} failed`);
if (failures.length) console.log(`  failed: ${failures.join(', ')}`);
process.exit(failed ? 1 : 0);
