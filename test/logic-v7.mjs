// Emberwild v7 logic tests: The Living Siege + determinism.
// - Beacon Siege Pressure: when the beacon burns, at most 2 ordinary wolves
//   are assigned to the siege; they respect walls and firelight, chew the
//   beacon for 6 HP per 1.2s, and return to normal when the flame dies.
// - Beacon repair (H): 2 wood -> +18 HP, 3s cooldown, 78px range.
// - Determinism: three independent seeded streams (terrain / gameplay /
//   visual); identical seed + inputs -> identical gameplay hashes, and
//   particle counts never change the gameplay hash.
// Usage: node test/logic-v7.mjs  (exit 0 = all pass)
import { STEP, PLAYER, ASHFANG, WOLF, REINFORCE, BEACON, SIEGE, REPAIR, DAY_LENGTH_SECONDS, NIGHT_START } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, isNight, stormActive, gameplayHash, assignSiegeWolves } from '../game/src/world.js';
import { buildWallAt, reinforceWallAt, buildWorkbenchAt, buildCampfireAt } from '../game/src/build.js';
import { buildBeacon, activateBeacon, refuelBeacon, repairBeacon, isBeaconLit, signalComplete, beaconUnderAttack, chewBeaconBy } from '../game/src/beacon.js';
import { spawnWolfPack, siegeCount } from '../game/src/enemies.js';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`  PASS ${name}`); }
  else { failed += 1; failures.push(name); console.log(`  FAIL ${name} ${detail}`); }
}

function idleInput(world) {
  const p = world.player;
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, aimX: p.x, aimY: p.y };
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

// --- 1. Beacon inactive -> v6 enemy behaviour unchanged ---
console.log('1. Beacon inactive: ordinary wolves still circle a lit fire');
{
  const world = worldWithBeacon();
  const p = world.player;
  startNight(world); // beacon built but NOT lit
  const fire = world.fires[0];
  p.x = fire.x + 40; p.y = fire.y + 40; // player shelters by the lit starter fire
  const wolf = placeWolf(world, p.x + 300, p.y, 'hunt', 99, 'wolf');
  const startDist = dist(wolf, p);
  runSeconds(world, 6);
  check('no siege assigned while the beacon is unlit', siegeCount(world) === 0 && wolf.siege !== true, `siege=${siegeCount(world)}`);
  check('ordinary wolf does not close on a fire-sheltered player', dist(wolf, p) > 150, `d=${dist(wolf, p).toFixed(0)} (started ${startDist.toFixed(0)})`);
  check('player unharmed while sheltering by the fire', p.health === 10000, `hp=${p.health}`);
}
{
  // Ashfang unchanged when the beacon is unlit: walls first, then the player.
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.wood = 20;
  world.fires = [];
  world.clock = 0.7;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  placeWolf(world, wall.x - 45, wall.y, 'hunt', 99, 'ashfang');
  runSeconds(world, 5);
  check('Ashfang still chews a wall first with the beacon unlit', wall.health < 60, `wall hp=${wall.health}`);
}

// --- 2. Siege assignment: at most 2 ordinary wolves, cap respected ---
console.log('2. Siege assignment caps at 2 and never spawns');
{
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  const beacon = world.beacon;
  // Four ordinary wolves inside the 560px detection range.
  placeWolf(world, beacon.x + 200, beacon.y, 'hunt', 99, 'wolf');
  placeWolf(world, beacon.x - 250, beacon.y + 100, 'hunt', 99, 'wolf');
  placeWolf(world, beacon.x + 100, beacon.y - 300, 'hunt', 99, 'wolf');
  placeWolf(world, beacon.x - 400, beacon.y - 200, 'hunt', 99, 'wolf');
  const before = world.wolves.length;
  assignSiegeWolves(world);
  check('at most 2 ordinary wolves assigned to the siege', siegeCount(world) === 2, `siege=${siegeCount(world)}`);
  check('assignment spawns nothing', world.wolves.length === before, `wolves=${world.wolves.length}`);
  runSeconds(world, 8);
  check('siege stays capped at 2 over time', siegeCount(world) <= 2, `siege=${siegeCount(world)}`);
  check('population never exceeds the night cap (want=5 on Night 3)', world.wolves.length <= 5, `wolves=${world.wolves.length}`);
}
{
  // Beacon extinguished -> siege wolves return to normal targeting.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  const beacon = world.beacon;
  placeWolf(world, beacon.x + 200, beacon.y, 'hunt', 99, 'wolf');
  placeWolf(world, beacon.x - 250, beacon.y + 100, 'hunt', 99, 'wolf');
  assignSiegeWolves(world);
  check('siege assigned while lit (setup)', siegeCount(world) === 2, `siege=${siegeCount(world)}`);
  beacon.fuel = 0.01;
  runSeconds(world, 1);
  check('beacon burned out (setup)', !isBeaconLit(beacon), `lit=${isBeaconLit(beacon)}`);
  check('siege flags clear when the beacon goes out', siegeCount(world) === 0, `siege=${siegeCount(world)}`);
}

// --- 3. Siege wolf damage: 6 HP per 1.2s on the beacon ---
console.log('3. Siege wolf chews the beacon at 6 HP / 1.2s');
{
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  world.fires = []; // no fire between the wolf and the beacon
  startNight(world);
  activateBeacon(world);
  const beacon = world.beacon;
  // The player stands well clear, so the siege wolf has only the beacon.
  p.x = beacon.x + 500; p.y = beacon.y + 300;
  const wolf = placeWolf(world, beacon.x - 47, beacon.y, 'hunt', 99, 'wolf');
  wolf.siege = true;
  runSeconds(world, 5);
  // 5s at 1.2s cooldown: chews at ~0s, 1.2s, 2.4s, 3.6s, 4.8s = 5 chews x 6 = 30 damage.
  check('siege wolf chews the beacon (not the player)', beacon.health <= 96 && beacon.health >= 84, `beacon hp=${beacon.health}`);
  check('siege wolf does 6 HP per chew (5 chews = 30 damage)', beacon.health === 90, `beacon hp=${beacon.health}`);
  check('player untouched by the siege wolf', p.health === 10000, `hp=${p.health}`);
}

// --- 4. Ashfang 4/7 chews unchanged (v4 mechanics) ---
console.log('4. Ashfang 4/7 chews unchanged');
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

// --- 5. Fire repulsion still stops a siege wolf ---
console.log('5. A lit fire between siege wolf and beacon still repels');
{
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  const beacon = world.beacon;
  const fire = world.fires[0];
  // Line up: wolf — fire — beacon, 130px apart each. The fire is lit.
  fire.x = beacon.x - 260; fire.y = beacon.y;
  const wolf = placeWolf(world, fire.x - 130, fire.y, 'hunt', 99, 'wolf');
  wolf.siege = true;
  runSeconds(world, 6);
  check('siege wolf never reached the beacon through the fire', beacon.health === 120, `beacon hp=${beacon.health}`);
  // The wolf settles at the repulsion equilibrium (~55px from the fire) and
  // never crosses it: the fire holds the siege back.
  check('siege wolf is still held far from the beacon', dist(wolf, beacon) > 200, `d=${dist(wolf, beacon).toFixed(0)}`);
}

// --- 6. A wall between siege wolf and beacon gets chewed, not bypassed ---
console.log('6. Beacon behind an intact wall: no attack through the wall');
{
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  world.fires = [];
  startNight(world);
  activateBeacon(world);
  const beacon = world.beacon;
  // A wall exactly between the wolf and the beacon.
  const ox = p.x; const oy = p.y; const of = p.facing;
  p.x = beacon.x - 150 - 46; p.y = beacon.y - 30; p.facing = 1;
  buildWallAt(world, p.x + 46, p.y + 30);
  p.x = ox; p.y = oy; p.facing = of;
  const wall = world.walls[0];
  const wolf = placeWolf(world, wall.x - 120, wall.y, 'hunt', 99, 'wolf');
  wolf.siege = true;
  runSeconds(world, 5);
  check('siege wolf chewed the obstructing wall', wall.health < 60, `wall hp=${wall.health}`);
  check('beacon untouched behind the intact wall', beacon.health === 120, `beacon hp=${beacon.health}`);
}

// --- 7. Repair rules ---
console.log('7. Beacon repair (H): 2 wood -> +18 HP, 3s cooldown, 78px');
{
  // Full HP: refused, no wood spent.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  p.x = world.beacon.x + 40; p.y = world.beacon.y; // within 78px
  const woodBefore = p.wood;
  const ok = repairBeacon(world);
  check('repair at full HP refused', !ok, `ok=${ok}`);
  check('no wood spent on the full-HP refusal', p.wood === woodBefore, `wood=${p.wood}`);
}
{
  // Damaged: 80 -> 98 HP, exactly 2 wood.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  world.beacon.health = 80;
  p.x = world.beacon.x + 40; p.y = world.beacon.y;
  const ok = repairBeacon(world);
  check('repair at 80 HP works', ok && world.beacon.health === 98, `hp=${world.beacon.health}`);
  check('repair costs exactly 2 wood (20 - 4 activate - 2 repair)', p.wood === 14, `wood=${p.wood}`);
}
{
  // Repair spam: the 3s cooldown blocks a second repair.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  world.beacon.health = 80;
  p.x = world.beacon.x + 40; p.y = world.beacon.y;
  repairBeacon(world);
  const woodAfterFirst = p.wood;
  const ok2 = repairBeacon(world);
  check('second repair inside the 3s cooldown refused', !ok2, `ok2=${ok2}`);
  check('no wood spent on the cooldown refusal', p.wood === woodAfterFirst, `wood=${p.wood}`);
  runSeconds(world, 3.1);
  world.beacon.health = 80; // damage it again so the repair is legal
  const ok3 = repairBeacon(world);
  check('repair works again after the 3s cooldown', ok3 && world.beacon.health === 98, `hp=${world.beacon.health}`);
}
{
  // Out of range: refused, no wood spent.
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  world.beacon.health = 80;
  p.x = world.beacon.x + 400; p.y = world.beacon.y; // far away
  const woodBefore = p.wood;
  const ok = repairBeacon(world);
  check('repair out of range refused', !ok, `ok=${ok}`);
  check('no wood spent on the out-of-range refusal', p.wood === woodBefore, `wood=${p.wood}`);
}
{
  // Repair caps at max HP (no overheal).
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  world.beacon.health = 110;
  p.x = world.beacon.x + 40; p.y = world.beacon.y;
  const ok = repairBeacon(world);
  check('repair caps at 120 HP', ok && world.beacon.health === 120, `hp=${world.beacon.health}`);
  check('config: 2 wood, +18 HP, 3s cooldown, 78px range',
    REPAIR.woodCost === 2 && REPAIR.heal === 18 && REPAIR.cooldown === 3 && REPAIR.range === 78,
    JSON.stringify(REPAIR));
}

// --- 8. Destroyed beacon: no repair, no victory ---
console.log('8. Destroyed beacon cannot be repaired or win');
{
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  runSeconds(world, 25);
  check('signal done (setup)', signalComplete(world));
  world.beacon.health = 6;
  // v9: the player must stand clear — an Ashfang within 140px of a player
  // with no wall between attacks the player instead of the structure, so a
  // player standing by the beacon would draw the attack off it.
  p.x = world.beacon.x + 400; p.y = world.beacon.y;
  const ash = placeWolf(world, world.beacon.x - 47, world.beacon.y, 'hunt', 99, 'ashfang');
  let destroyed = false;
  for (let i = 0; i < Math.floor(5 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (world.beacon === null) { destroyed = true; break; }
  }
  check('Ashfang destroyed the beacon before dawn', destroyed, `beacon=${world.beacon}`);
  const ok = repairBeacon(world);
  check('repair on a destroyed beacon refused', !ok, `ok=${ok}`);
  runSeconds(world, 18);
  check('no victory when the beacon is destroyed before dawn', world.victory !== true, `victory=${world.victory}`);
}

// --- 9. Ashstorm 1.5x beacon fuel drain preserved ---
console.log('9. Storm still burns beacon fuel 1.5x');
{
  const world = worldWithBeacon();
  const p = world.player;
  startNight(world); // Night 3: the storm runs the first 20s
  check('storm is active at Night 3 nightfall', stormActive(world));
  activateBeacon(world);
  world.beacon.fuel = 40;
  runSeconds(world, 20);
  check('20s of storm burns 30s of beacon fuel', world.beacon.fuel >= 9.5 && world.beacon.fuel <= 10.5, `fuel=${world.beacon.fuel.toFixed(1)}`);
}

// --- 10. Abandoned beacon: warning appears, objective can still be destroyed ---
console.log('10. Abandoned beacon: under-attack warning, still destructible');
{
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  activateBeacon(world);
  const beacon = world.beacon;
  // The player abandons the camp: 900px away.
  p.x = beacon.x + 900; p.y = beacon.y + 500;
  const ash = placeWolf(world, beacon.x - 47, beacon.y, 'hunt', 99, 'ashfang');
  runSeconds(world, 2);
  check('beacon took damage while abandoned', beacon.health < 120, `hp=${beacon.health}`);
  check('under-attack warning is live within one step of the damage', beaconUnderAttack(world), `attackedAt=${world.beaconAttackedAt} time=${world.time.toFixed(1)}`);
  runSeconds(world, 20);
  check('abandoned beacon can still be destroyed', world.beacon === null || world.beacon.health < 60, `beacon=${world.beacon ? world.beacon.health : 'gone'}`);
}

// --- 11. Siege warning on ignition ---
console.log('11. Three-second siege warning on ignition');
{
  const world = worldWithBeacon();
  const p = world.player;
  p.wood = 20;
  startNight(world);
  const t0 = world.time;
  activateBeacon(world);
  check('ignition sets a 3s siege warning', world.siegeWarnUntil > t0 + 2.9 && world.siegeWarnUntil <= t0 + 3.1, `warnUntil=${world.siegeWarnUntil.toFixed(2)} t0=${t0.toFixed(2)}`);
  runSeconds(world, 3.1);
  check('warning expires after 3s', world.time >= world.siegeWarnUntil, `time=${world.time.toFixed(1)} warnUntil=${world.siegeWarnUntil.toFixed(1)}`);
}

// --- 12. Determinism: same seed + inputs -> same hashes ---
console.log('12. Determinism: identical seed + input sequence -> identical hashes');
{
  // A scripted pilot: gather the nearest tree, then fight whatever comes.
  // It only reads world state, so the same seed must replay identically.
  function scriptedPilot(world) {
    const p = world.player;
    let best = null; let bestDist = Infinity;
    for (const tree of world.trees) {
      if (tree.hitsLeft <= 0) continue;
      const d = Math.hypot(tree.x - p.x, tree.y - p.y);
      if (d < bestDist) { bestDist = d; best = tree; }
    }
    let target = null; let targetDist = Infinity;
    for (const wolf of world.wolves) {
      const d = Math.hypot(wolf.x - p.x, wolf.y - p.y);
      if (d < targetDist) { targetDist = d; target = wolf; }
    }
    if (target && targetDist < 200) {
      const dx = target.x - p.x; const dy = target.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      return { mx: dx / len, my: dy / len, gather: false, attack: targetDist < 110, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, aimX: target.x, aimY: target.y };
    }
    if (best && bestDist < PLAYER.gatherRange) {
      return { mx: 0, my: 0, gather: true, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, aimX: best.x, aimY: best.y };
    }
    if (best) {
      const dx = best.x - p.x; const dy = best.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      return { mx: dx / len, my: dy / len, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, aimX: best.x, aimY: best.y };
    }
    return idleInput(world);
  }
  function run(seed, visualDetail) {
    const world = freshWorld(seed);
    world.visualDetail = visualDetail;
    const hashes = [];
    let maxParticles = 0;
    for (let i = 0; i < Math.floor(150 / STEP); i += 1) {
      stepWorld(world, STEP, scriptedPilot(world), DAY_LENGTH_SECONDS);
      if (world.particles.length > maxParticles) maxParticles = world.particles.length;
      if (i % 300 === 0) hashes.push(gameplayHash(world));
      if (world.gameOver) break;
    }
    hashes.push(gameplayHash(world));
    return { hashes, maxParticles, gameOver: world.gameOver };
  }
  const a = run(7, 1);
  const b = run(7, 1);
  check('same seed + same inputs -> identical gameplay hashes', JSON.stringify(a.hashes) === JSON.stringify(b.hashes), `a=${a.hashes.join('|')} b=${b.hashes.join('|')}`);
  const c = run(11, 1);
  check('a different seed diverges', JSON.stringify(a.hashes) !== JSON.stringify(c.hashes), 'seed 11 matched seed 7');
}
{
  // Different particle counts must not change the gameplay hash.
  function scriptedPilot(world) {
    const p = world.player;
    let target = null; let targetDist = Infinity;
    for (const wolf of world.wolves) {
      const d = Math.hypot(wolf.x - p.x, wolf.y - p.y);
      if (d < targetDist) { targetDist = d; target = wolf; }
    }
    if (target && targetDist < 200) {
      const dx = target.x - p.x; const dy = target.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      return { mx: dx / len, my: dy / len, gather: false, attack: targetDist < 110, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, aimX: target.x, aimY: target.y };
    }
    return idleInput(world);
  }
  function run(seed, visualDetail) {
    const world = freshWorld(seed);
    world.visualDetail = visualDetail;
    // Force some particle-heavy events: a wolf chewing a wall.
    world.clock = 0.7;
    world.fires = [];
    world.player.wood = 20;
    buildWallAt(world, world.player.x - 100, world.player.y);
    placeWolf(world, world.walls[0].x - 45, world.walls[0].y, 'hunt', 99, 'ashfang');
    const hashes = [];
    let maxParticles = 0;
    for (let i = 0; i < Math.floor(30 / STEP); i += 1) {
      stepWorld(world, STEP, scriptedPilot(world), DAY_LENGTH_SECONDS);
      if (world.particles.length > maxParticles) maxParticles = world.particles.length;
      if (i % 300 === 0) hashes.push(gameplayHash(world));
      if (world.gameOver) break;
    }
    hashes.push(gameplayHash(world));
    return { hashes, maxParticles };
  }
  const low = run(7, 0);
  const mid = run(7, 1);
  const high = run(7, 3);
  check('particle detail 0 vs 1 vs 3 -> identical gameplay hashes',
    JSON.stringify(low.hashes) === JSON.stringify(mid.hashes) && JSON.stringify(mid.hashes) === JSON.stringify(high.hashes),
    `low=${low.hashes.join('|')} mid=${mid.hashes.join('|')} high=${high.hashes.join('|')}`);
  check('particle counts really did differ across detail levels',
    low.maxParticles < mid.maxParticles && mid.maxParticles < high.maxParticles,
    `maxParticles low=${low.maxParticles} mid=${mid.maxParticles} high=${high.maxParticles}`);
}

// --- 13. Config sanity: siege numbers ---
console.log('13. Siege config');
check('config: at most 2 ordinary siege wolves, 560px, 6 HP, 1.2s cooldown',
  SIEGE.maxOrdinary === 2 && SIEGE.detectionRange === 560 && SIEGE.beaconDamage === 6 && SIEGE.attackCooldown === 1.2,
  JSON.stringify(SIEGE));

console.log(`\nlogic-v7: ${passed} passed, ${failed} failed`);
if (failures.length) console.log(`  failed: ${failures.join(', ')}`);
process.exit(failed ? 1 : 0);
