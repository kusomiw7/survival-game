// Emberwild v9 logic tests: tactical combat.
// - Directional axe: a 120-degree arc in front of the player, one hit per
//   swing, a 0.10s windup + 0.28s recovery, a 0.12s input buffer.
// - Enemy attacks: a readable windup (wolf 0.25s, Ashfang 0.45s) that
//   COMMITS its direction at windup start, a lunge along that line, and a
//   recovery window in which a player strike deals 1.5x damage.
// - Dodge (Space): 95px in 0.20s, 1.2s cooldown, 2 hunger. No i-frames —
//   dodging into a committed trajectory still gets hit — and never through
//   walls, the beacon, or the world edge.
// - Structural combat unchanged: Ashfang still chews a normal wall in
//   exactly 4 and a reinforced wall in exactly 7; beacon chew damage
//   unchanged (Ashfang 18 HP, siege wolf 6 HP).
// - Determinism: combat states, cooldowns and committed directions enter
//   the gameplay hash; particle detail never does.
// Usage: node test/logic-v9.mjs  (exit 0 = all pass)
import { STEP, PLAYER, ASHFANG, WOLF, COMBAT, DODGE, DAY_LENGTH_SECONDS, NIGHT_START, SIEGE } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, gameplayHash } from '../game/src/world.js';
import { buildWallAt, reinforceWallAt, buildWorkbenchAt } from '../game/src/build.js';
import { buildBeacon } from '../game/src/beacon.js';
import { craftFishingRod, startFishing } from '../game/src/fishing.js';
import { startDodge, startSwing } from '../game/src/combat.js';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`  PASS ${name}`); }
  else { failed += 1; failures.push(name); console.log(`  FAIL ${name} ${detail}`); }
}

function idleInput(world) {
  const p = world.player;
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, craftRod: false, fish: false, cookFish: false, dodge: false, dodgeX: 0, dodgeY: 0, aimX: p.x, aimY: p.y };
}

function freshWorld(seed = 7) {
  const world = createWorld(seed);
  resetWorld(world);
  // Night, from the start: wolves flee at daybreak, so a logic test that
  // places a wolf must run at night or the wolf runs away on tick 1.
  // No spawns: these are logic tests, not sieges.
  world.clock = NIGHT_START;
  world.nightStartTime = world.time;
  world.lastSpawn = 1e9;
  return world;
}

// A wolf that stands still (windup/recovery with a long stateTime never
// move), so the geometry under test stays exactly where it was placed.
function placeWolf(world, x, y, state = 'windup', stateTime = 99, variant = 'wolf', attackDir = Math.PI) {
  const stats = variant === 'ashfang' ? ASHFANG : WOLF;
  const wolf = {
    x, y, health: stats.maxHealth, maxHealth: stats.maxHealth,
    state, stateTime, attackCooldown: 0, flash: 0, facing: 1, seed: 0, variant, siege: false,
    attackDir, attackHitDone: false,
  };
  world.wolves.push(wolf);
  return wolf;
}

function runSeconds(world, seconds, inputFn) {
  for (let i = 0; i < Math.floor(seconds / STEP); i += 1) {
    stepWorld(world, STEP, inputFn ? inputFn(world) : idleInput(world), DAY_LENGTH_SECONDS);
  }
}

function runTicks(world, n, inputFn) {
  for (let i = 0; i < n; i += 1) {
    stepWorld(world, STEP, inputFn ? inputFn(world, i) : idleInput(world), DAY_LENGTH_SECONDS);
  }
}

// One attack press on tick 0, then idle: a single swing.
function swingOnce(world) {
  return (w, i) => {
    const input = idleInput(w);
    if (i === 0) { input.attack = true; input.aimX = w.player.x + 100; input.aimY = w.player.y; }
    return input;
  };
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

// Day 3, one workbench, a beacon built by the real V path — in daylight
// (the beacon refuses to build at night), then night falls for the wolf.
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
  world.clock = NIGHT_START;
  world.nightStartTime = world.time;
  world.lastSpawn = 1e9;
  return world;
}

// --- 0. Config pins: the numbers v9 settled on ---
console.log('0. Combat config pins');
{
  check('attack arc 120 degrees, windup 0.10s, recovery 0.28s, buffer 0.12s, counter 1.5x',
    COMBAT.attackArcDegrees === 120 && COMBAT.windupSeconds === 0.10 && COMBAT.recoverySeconds === 0.28
    && COMBAT.inputBufferSeconds === 0.12 && COMBAT.counterattackMultiplier === 1.5, JSON.stringify(COMBAT));
  check('wolf windup 0.25s / strike 0.35s / recovery 0.45s, Ashfang 0.45s / 0.45s / 0.50s, lunge 2.1x, windup range 140',
    COMBAT.wolfWindupSeconds === 0.25 && COMBAT.wolfStrikeSeconds === 0.35 && COMBAT.wolfRecoverySeconds === 0.45
    && COMBAT.ashfangWindupSeconds === 0.45 && COMBAT.ashfangStrikeSeconds === 0.45 && COMBAT.ashfangRecoverySeconds === 0.50
    && COMBAT.lungeSpeedMultiplier === 2.1 && COMBAT.windupRange === 140, JSON.stringify(COMBAT));
  check('dodge 95px / 0.20s / 1.2s cooldown / 2 hunger',
    DODGE.distance === 95 && DODGE.durationSeconds === 0.20 && DODGE.cooldownSeconds === 1.2 && DODGE.hungerCost === 2, JSON.stringify(DODGE));
  check('axe cadence unchanged: 0.38s, range 84, damage 34',
    PLAYER.attackCooldown === 0.38 && PLAYER.attackRange === 84 && PLAYER.attackDamage === 34,
    `cd=${PLAYER.attackCooldown} range=${PLAYER.attackRange} dmg=${PLAYER.attackDamage}`);
}

// --- 1. Directional arc: in front takes damage, behind takes none ---
console.log('1. Directional attack arc');
{
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  const wolf = placeWolf(world, p.x + 60, p.y, 'windup', 99, 'wolf', Math.PI);
  runTicks(world, 30, swingOnce(world)); // 0.5s: one swing, windup 0.10s, hit lands
  check('wolf in front takes exactly 34 (one hit)', wolf.health === WOLF.maxHealth - 34, `hp=${wolf.health}`);
  runSeconds(world, 0.5);
  check('no second hit without a second swing', wolf.health === WOLF.maxHealth - 34, `hp=${wolf.health}`);
}
{
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  const wolf = placeWolf(world, p.x - 60, p.y, 'windup', 99, 'wolf', 0);
  runTicks(world, 30, swingOnce(world));
  check('wolf 60px behind (180 deg off aim) takes no damage', wolf.health === WOLF.maxHealth, `hp=${wolf.health}`);
}
{
  // 70 degrees off aim: outside the 120-degree arc (60 degrees each side).
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  const angle = (70 * Math.PI) / 180;
  const wolf = placeWolf(world, p.x + Math.cos(angle) * 60, p.y + Math.sin(angle) * 60, 'windup', 99, 'wolf', 0);
  runTicks(world, 30, swingOnce(world));
  check('wolf 70 deg off aim takes no damage', wolf.health === WOLF.maxHealth, `hp=${wolf.health}`);
}
{
  // 50 degrees off aim: inside the arc.
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  const angle = (50 * Math.PI) / 180;
  const wolf = placeWolf(world, p.x + Math.cos(angle) * 60, p.y + Math.sin(angle) * 60, 'windup', 99, 'wolf', 0);
  runTicks(world, 30, swingOnce(world));
  check('wolf 50 deg off aim takes 34', wolf.health === WOLF.maxHealth - 34, `hp=${wolf.health}`);
}

// --- 2. A wall between attacker and target blocks the swing ---
console.log('2. Wall blocks a combat swing');
{
  const world = freshWorld();
  const p = world.player;
  p.facing = 1; p.wood = 20;
  buildWallAt(world, p.x + 30, p.y);
  const wall = world.walls[0];
  const wolf = placeWolf(world, p.x + 60, p.y, 'windup', 99, 'wolf', Math.PI);
  runTicks(world, 30, swingOnce(world));
  check('wolf behind an intact wall takes no damage', wolf.health === WOLF.maxHealth, `hp=${wolf.health}`);
  check('the wall itself is undamaged by the whiffed swing', wall.health === 60, `wall=${wall.health}`);
}

// --- 3. Attack spam: no duplicate hits, no cooldown bypass ---
console.log('3. Attack spam gives no duplicate hits and no cooldown bypass');
{
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  const ash = placeWolf(world, p.x + 60, p.y, 'windup', 99, 'ashfang', Math.PI);
  const spam = (w) => {
    const input = idleInput(w);
    input.attack = true; input.aimX = w.player.x + 100; input.aimY = w.player.y;
    return input;
  };
  runTicks(world, 12, spam); // 0.20s: first swing landed at ~0.12s (tick 7)
  check('spam: exactly one hit (34) after 0.20s', ash.health === ASHFANG.maxHealth - 34, `hp=${ash.health}`);
  // The windup (0.10s) and recovery (0.28s) each take one extra tick to
  // cross zero in floating point, so the second hit lands at tick 31, not
  // 29 — the cadence is 24 ticks (0.40s) per swing, not 22.8.
  runTicks(world, 24, spam); // 0.60s total: second swing landed at tick 31
  check('spam: exactly two hits (68) after 0.60s', ash.health === ASHFANG.maxHealth - 68, `hp=${ash.health}`);
  runTicks(world, 24, spam); // 1.00s total: third swing landed at tick 55, Ashfang dead
  check('spam: three hits kill the 90 HP Ashfang in 1.00s (no faster)', world.wolves.length === 0 && p.wolvesSlain === 1, `wolves=${world.wolves.length} slain=${p.wolvesSlain}`);
}

// --- 4. Dodge during windup escapes the committed trajectory ---
console.log('4. Dodge escapes a committed attack; dodging into it still hurts');
{
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  placeWolf(world, p.x + 100, p.y, 'hunt', 99, 'wolf', Math.PI);
  // The wolf winds up on tick 1 (100px < 140px windup range). Dodge
  // sideways at t=0.10s, while the windup (0.25s) is still running.
  const dodgeSideways = (w, i) => {
    const input = idleInput(w);
    if (i === 6) { input.dodge = true; input.dodgeX = 0; input.dodgeY = 1; }
    return input;
  };
  runTicks(world, 72, dodgeSideways); // 1.2s: windup, strike, recovery all done
  check('dodge sideways during windup: no bite (health 100)', p.health === 100, `hp=${p.health} bites=${p.bitesTaken}`);
  check('the dodge happened exactly once', p.dodges === 1, `dodges=${p.dodges}`);
}
{
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  const wolf = placeWolf(world, p.x + 100, p.y, 'hunt', 99, 'wolf', Math.PI);
  // Same windup, but dodge TOWARD the wolf — straight into the line.
  const dodgeInto = (w, i) => {
    const input = idleInput(w);
    if (i === 6) { input.dodge = true; input.dodgeX = 1; input.dodgeY = 0; }
    return input;
  };
  runTicks(world, 72, dodgeInto);
  // v15: a dodge now grants i-frames (iframes.js, 0.3s), so dodging
  // into the committed line is protected — the bite lands inside the
  // frames and is refused. The wolf still spent its attack
  // (attackHitDone), so the old "bitten once (-9 HP)" expectation no
  // longer holds: the dodge is a defensive tool now, not just a
  // reposition. The line is still dangerous once the frames expire
  // (see the post-hit i-frame tests in logic-v15, section L).
  check('v15: dodge into the committed line: the bite is blocked by i-frames (no damage)', p.bitesTaken === 0 && p.biteDamage === 0 && p.health === 100, `hp=${p.health} bites=${p.bitesTaken} dmg=${p.biteDamage}`);
  check('v15: the wolf still spent its lunge on the frames', wolf.attackHitDone === true, `hitDone=${wolf.attackHitDone}`);
}

// --- 5. Dodge cooldown and hunger ---
console.log('5. Dodge cooldown + hunger cost');
{
  const world = freshWorld();
  const p = world.player;
  const dodgeAt = (ticks) => (w, i) => {
    const input = idleInput(w);
    if (ticks.includes(i)) { input.dodge = true; input.dodgeX = 1; input.dodgeY = 0; }
    return input;
  };
  // Press at t=0 (lands), t=0.30 and t=0.50 (cooldown), t=1.50 (free again).
  runTicks(world, 96, dodgeAt([0, 18, 30, 90]));
  check('two dodges in 1.6s despite four presses', p.dodges === 2, `dodges=${p.dodges}`);
  check('hunger spent dodging is exactly 2 x 2', p.dodgeHungerSpent === 4, `spent=${p.dodgeHungerSpent}`);
}
{
  const world = freshWorld();
  const p = world.player;
  p.hunger = 1;
  const tryDodge = (w, i) => {
    const input = idleInput(w);
    if (i === 0) { input.dodge = true; input.dodgeX = 1; input.dodgeY = 0; }
    return input;
  };
  runTicks(world, 6, tryDodge);
  check('1 hunger refuses the dodge', p.dodges === 0, `dodges=${p.dodges}`);
  check('refused dodge spends nothing', p.dodgeHungerSpent === 0 && p.hunger >= 0.9, `spent=${p.dodgeHungerSpent} hunger=${p.hunger}`);
}

// --- 6. Counterattack during recovery: 1.5x ---
console.log('6. Counterattack during recovery');
{
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  const wolf = placeWolf(world, p.x + 60, p.y, 'recovery', 0.45, 'wolf', Math.PI);
  runTicks(world, 30, swingOnce(world));
  check('strike during recovery deals 51 (34 x 1.5)', wolf.health === WOLF.maxHealth - 51, `hp=${wolf.health}`);
  check('counterattack counted', p.counterattacks === 1, `counters=${p.counterattacks}`);
}
{
  // The same wolf, but the swing lands after the recovery window closed.
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  const wolf = placeWolf(world, p.x + 60, p.y, 'recovery', 0.05, 'wolf', Math.PI);
  runTicks(world, 30, swingOnce(world)); // hit lands at 0.10s, window closed at 0.05s
  check('strike after the window closed deals normal 34', wolf.health === WOLF.maxHealth - 34, `hp=${wolf.health}`);
  check('no counter counted', p.counterattacks === 0, `counters=${p.counterattacks}`);
}

// --- 7. Dodge into a reinforced wall does not tunnel ---
console.log('7. Dodge cannot pass a reinforced wall');
{
  const world = freshWorld();
  const p = world.player;
  p.facing = 1; p.wood = 20; p.stone = 10;
  const startX = p.x;
  buildWallAt(world, p.x + 60, p.y);
  const wall = world.walls[0];
  reinforceWallAt(world, wall);
  const dodgeEast = (w, i) => {
    const input = idleInput(w);
    if (i === 0) { input.dodge = true; input.dodgeX = 1; input.dodgeY = 0; }
    return input;
  };
  runTicks(world, 18, dodgeEast); // 0.30s: the full 0.20s dodge
  check('dodge stops at the wall face (not the full 95px)', p.x < startX + 50, `x=${p.x} start=${startX}`);
  check('player never crosses the wall centre', p.x < wall.x, `x=${p.x} wall=${wall.x}`);
  check('reinforced wall undamaged by the dodge', wall.health === 120, `wall=${wall.health}`);
  check('the blocked dodge still counts as a dodge', p.dodges === 1, `dodges=${p.dodges}`);
}

// --- 8. Dodge cancels fishing, no fish ---
console.log('8. Dodge cancels a fishing cast');
{
  const world = freshWorld();
  giveRod(world);
  standByPond(world);
  const started = startFishing(world);
  check('cast starts at the pond shore', started === true && world.fishing && world.fishing.active, `started=${started}`);
  runSeconds(world, 1.0); // mid-cast (3s total)
  check('cast is still running at 1.0s', world.fishing && world.fishing.active, `fishing=${JSON.stringify(world.fishing)}`);
  const dodgeOnce = (w, i) => {
    const input = idleInput(w);
    if (i === 0) { input.dodge = true; input.dodgeX = 1; input.dodgeY = 0; }
    return input;
  };
  runTicks(world, 1, dodgeOnce);
  check('dodge cancels the cast (active false)', world.fishing && !world.fishing.active, `fishing=${JSON.stringify(world.fishing)}`);
  check('the dodge itself happened', world.player.dodges === 1, `dodges=${world.player.dodges}`);
  runSeconds(world, 3.0);
  check('no fish from a cancelled cast', world.player.fish === 0, `fish=${world.player.fish}`);
}

// --- 9. Structural combat unchanged: Ashfang 4/7 chews ---
console.log('9. Ashfang 4/7 chews unchanged');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.wood = 20;
  world.fires = [];
  world.clock = 0.7;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  placeWolf(world, wall.x - 45, wall.y, 'hunt', 99, 'ashfang', 0);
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
  placeWolf(world, wall.x - 45, wall.y, 'hunt', 99, 'ashfang', 0);
  let chews = 0;
  let lastHealth = wall.health;
  for (let i = 0; i < Math.floor(16 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (wall.health < lastHealth) { chews += 1; lastHealth = wall.health; }
    if (world.walls.length === 0) break;
  }
  check('reinforced 120 HP wall breaks in exactly 7 chews', chews === 7 && world.walls.length === 0, `chews=${chews}`);
}

// --- 10. Beacon siege damage preserved ---
console.log('10. Beacon chew damage preserved');
{
  const world = worldWithBeacon();
  const p = world.player;
  const beacon = world.beacon;
  // The Ashfang walks at the player from the far side of the beacon and
  // chews the beacon face like a wall. The player is 400px away, far
  // outside the 140px windup range, so no player attack interferes.
  p.x = beacon.x + 400; p.y = beacon.y;
  p.health = 10000;
  placeWolf(world, beacon.x - 50, beacon.y, 'hunt', 99, 'ashfang', 0);
  let chews = 0;
  let lastHealth = beacon.health;
  let allEighteen = true;
  for (let i = 0; i < Math.floor(4.5 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (beacon.health < lastHealth) {
      if (lastHealth - beacon.health !== 18) allEighteen = false;
      chews += 1; lastHealth = beacon.health;
    }
  }
  check('Ashfang chews the beacon for exactly 18 HP each', allEighteen && chews >= 3, `chews=${chews} hp=${beacon.health}`);
  check('beacon still standing after 4.5s of chewing', beacon.health > 0, `hp=${beacon.health}`);
}

// --- 11. Windup triggers beyond axe range; direction locks at windup ---
console.log('11. Windup range and direction lock');
{
  const world = freshWorld();
  const p = world.player;
  // 120px: beyond the 84px axe range, inside the 140px windup range.
  const wolf = placeWolf(world, p.x + 120, p.y, 'hunt', 99, 'wolf', 0);
  wolf.attackCooldown = 0;
  runTicks(world, 1);
  check('windup triggers at 120px (beyond axe range 84)', wolf.state === 'windup', `state=${wolf.state}`);
  check('attack direction points at the player (west)', Math.cos(wolf.attackDir) < -0.9, `dir=${wolf.attackDir.toFixed(2)}`);
}
{
  // The player walks sideways after the windup starts: the strike still
  // goes where the player WAS, and the player takes no bite.
  const world = freshWorld();
  const p = world.player;
  const wolf = placeWolf(world, p.x + 100, p.y, 'hunt', 99, 'wolf', 0);
  wolf.attackCooldown = 0;
  const walkNorth = (w) => {
    const input = idleInput(w);
    input.my = -1;
    return input;
  };
  runTicks(world, 72, walkNorth); // 1.2s: windup 0.25s, strike 0.35s, recovery
  check('walking off the committed line avoids the bite', p.health === 100 && p.bitesTaken === 0, `hp=${p.health} bites=${p.bitesTaken}`);
  check('the wolf did strike (it is in recovery or later)', wolf.state === 'recovery' || wolf.state === 'stalk', `state=${wolf.state}`);
}

// --- 12. A bite mid-windup does not cancel the player's swing ---
console.log('12. Taking a hit does not interrupt the swing windup');
{
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  // A wolf already striking at the player from 60px, committed west.
  const wolf = placeWolf(world, p.x + 60, p.y, 'strike', 0.25, 'wolf', Math.PI);
  wolf.attackCooldown = 0;
  runTicks(world, 30, swingOnce(world));
  check('the swing still lands for 34 despite the bite', wolf.health === WOLF.maxHealth - 34, `hp=${wolf.health}`);
  // Health regenerates (~2.25 HP/s), so the exact HP is not 91 — the
  // counters pin the bite: one bite, 9 damage.
  check('the bite landed once (-9 HP)', p.bitesTaken === 1 && p.biteDamage === 9, `hp=${p.health} bites=${p.bitesTaken} dmg=${p.biteDamage}`);
}

// --- 13. Input buffer: 0.12s window ---
console.log('13. Attack input buffer (0.12s)');
{
  // Press 0.03s before the swing is ready: buffered, fires at 0.38s.
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  placeWolf(world, p.x + 60, p.y, 'windup', 99, 'wolf', Math.PI);
  const pressAt21 = (w, i) => {
    const input = idleInput(w);
    if (i === 0 || i === 21) { input.attack = true; input.aimX = w.player.x + 100; input.aimY = w.player.y; }
    return input;
  };
  runTicks(world, 36, pressAt21); // 0.60s: second swing landed at 0.48s
  check('press 0.03s before ready fires the second swing', world.wolves.length === 0 && p.wolvesSlain === 1, `wolves=${world.wolves.length} slain=${p.wolvesSlain}`);
}
{
  // Press 0.18s before the swing is ready: outside the buffer, dropped.
  const world = freshWorld();
  const p = world.player;
  p.facing = 1;
  const wolf = placeWolf(world, p.x + 60, p.y, 'windup', 99, 'wolf', Math.PI);
  const pressAt12 = (w, i) => {
    const input = idleInput(w);
    if (i === 0 || i === 12) { input.attack = true; input.aimX = w.player.x + 100; input.aimY = w.player.y; }
    return input;
  };
  runTicks(world, 36, pressAt12);
  check('press 0.18s before ready is dropped (one hit only)', wolf.health === WOLF.maxHealth - 34, `hp=${wolf.health}`);
}

// --- 14. Determinism: same seed + inputs -> identical hash ---
console.log('14. Determinism');
{
  // A scripted sequence that exercises combat: attacks, a dodge, movement.
  const script = (w, i) => {
    const input = idleInput(w);
    if (i < 60) { input.mx = 1; }
    if (i % 24 === 0) { input.attack = true; input.aimX = w.player.x + 100; input.aimY = w.player.y; }
    if (i === 60) { input.dodge = true; input.dodgeX = 0; input.dodgeY = 1; }
    if (i >= 60 && i < 120) { input.my = -1; }
    if (i % 24 === 12) { input.attack = true; input.aimX = w.player.x; input.aimY = w.player.y - 100; }
    return input;
  };
  function runScript(seed) {
    const world = freshWorld(seed);
    const p = world.player;
    placeWolf(world, p.x + 100, p.y, 'hunt', 99, 'wolf', Math.PI).attackCooldown = 0;
    const hashes = [];
    for (let i = 0; i < 180; i += 1) {
      stepWorld(world, STEP, script(world, i), DAY_LENGTH_SECONDS);
      if (i % 30 === 29) hashes.push(gameplayHash(world));
    }
    return hashes;
  }
  const a = runScript(7);
  const b = runScript(7);
  check('same seed + same inputs -> identical hash at every checkpoint', a.every((h, i) => h === b[i]), `a=${a.join(',')} b=${b.join(',')}`);
  const c = runScript(11);
  check('a different seed gives a different hash', a.some((h, i) => h !== c[i]), `seed7=${a[0]} seed11=${c[0]}`);
}
{
  // Particle detail never changes the gameplay hash.
  const script = (w, i) => {
    const input = idleInput(w);
    if (i % 24 === 0) { input.attack = true; input.aimX = w.player.x + 100; input.aimY = w.player.y; }
    if (i === 60) { input.dodge = true; input.dodgeX = 1; input.dodgeY = 0; }
    return input;
  };
  function runDetail(detail) {
    const world = freshWorld(7);
    world.visualDetail = detail;
    const p = world.player;
    placeWolf(world, p.x + 60, p.y, 'windup', 99, 'wolf', Math.PI);
    for (let i = 0; i < 120; i += 1) stepWorld(world, STEP, script(world, i), DAY_LENGTH_SECONDS);
    return gameplayHash(world);
  }
  const h0 = runDetail(0);
  const h1 = runDetail(1);
  const h2 = runDetail(2);
  check('visualDetail 0 / 1 / 2 give the identical hash', h0 === h1 && h1 === h2, `0=${h0} 1=${h1} 2=${h2}`);
}

console.log(`\nlogic-v9: ${passed} passed, ${failed} failed${failed ? ` — FAILED: ${failures.join(', ')}` : ''}`);
process.exit(failed ? 1 : 0);
