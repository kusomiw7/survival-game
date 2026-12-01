// Emberwild v4 logic tests: the Ashfang siege wolf and reinforced walls.
// Usage: node test/logic-v4.mjs  (exit 0 = all pass)
import { STEP, PLAYER, ASHFANG, REINFORCE, DAY_LENGTH_SECONDS } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, isNight } from '../game/src/world.js';
import { buildWallAt, reinforceWall, reinforceWallAt } from '../game/src/build.js';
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
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, aimX: p.x, aimY: p.y };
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

// --- 1. Ashfang spawns with the specified body ---
console.log('1. Ashfang spawn stats');
{
  const world = freshWorld();
  spawnWolfPack(world, 1, 'ashfang');
  const ash = world.wolves[0];
  check('variant is ashfang', ash.variant === 'ashfang');
  check('Ashfang HP 90', ash.health === 90 && ash.maxHealth === 90, `hp=${ash.health}`);
  check('config: night speed 110', ASHFANG.nightSpeed === 110);
  check('config: bite 12, chew 18, cooldown 1.2', ASHFANG.damage === 12 && ASHFANG.wallDamage === 18 && ASHFANG.attackCooldown === 1.2);
}

// --- 2. Ashfang moves at night speed 110 ---
console.log('2. Ashfang night speed');
{
  const world = freshWorld();
  const p = world.player;
  world.fires = [];
  world.clock = 0.7;
  const ash = placeWolf(world, p.x - 400, p.y, 'hunt', 99, 'ashfang');
  const startX = ash.x;
  for (let i = 0; i < Math.floor(1 / STEP); i += 1) stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
  const moved = ash.x - startX;
  check('covers ~110px in one night second', moved > 100 && moved < 120, `moved=${moved.toFixed(1)}`);
}

// --- 3. Ashfang bite deals 12 ---
console.log('3. Ashfang bite damage');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 100;
  world.fires = [];
  world.clock = 0.7;
  // v9: the old 'lunge' state is now 'strike' — the wolf is already
  // lunging along its committed direction (east, at the player), so the
  // bite lands on the first tick, exactly as before.
  const ash = placeWolf(world, p.x - 30, p.y, 'strike', 99, 'ashfang');
  ash.attackCooldown = 0;
  ash.attackDir = 0;
  ash.attackHitDone = false;
  stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
  check('one bite takes 12 HP', p.health === 88, `hp=${p.health}`);
}

// --- 4. Ashfang chews a 60 HP wall in 4 hits ---
console.log('4. Ashfang vs plain wall: 4 hits');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.wood = 20;
  world.fires = [];
  world.clock = 0.7;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  const ash = placeWolf(world, wall.x - 45, wall.y, 'hunt', 99, 'ashfang');
  let chews = 0;
  let lastHealth = wall.health;
  let brokeAt = -1;
  for (let i = 0; i < Math.floor(12 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (wall.health < lastHealth) { chews += 1; lastHealth = wall.health; }
    if (world.walls.length === 0) { brokeAt = i; break; }
  }
  check('plain 60 HP wall breaks in exactly 4 chews', chews === 4 && brokeAt >= 0, `chews=${chews} brokeAt=${brokeAt}`);
}

// --- 5. Ashfang chews a 120 HP reinforced wall in 7 hits ---
console.log('5. Ashfang vs reinforced wall: 7 hits');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.wood = 20; p.stone = 10;
  world.fires = [];
  world.clock = 0.7;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  check('reinforce call succeeds', reinforceWallAt(world, wall));
  check('reinforced wall is 120/120', wall.health === 120 && wall.maxHealth === 120, `hp=${wall.health}/${wall.maxHealth}`);
  const ash = placeWolf(world, wall.x - 45, wall.y, 'hunt', 99, 'ashfang');
  let chews = 0;
  let lastHealth = wall.health;
  let brokeAt = -1;
  for (let i = 0; i < Math.floor(16 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (wall.health < lastHealth) { chews += 1; lastHealth = wall.health; }
    if (world.walls.length === 0) { brokeAt = i; break; }
  }
  check('reinforced 120 HP wall breaks in exactly 7 chews', chews === 7 && brokeAt >= 0, `chews=${chews} brokeAt=${brokeAt}`);
}

// --- 6. Reinforcing costs exactly 3 stone, once per wall ---
console.log('6. reinforce cost and one-upgrade rule');
{
  const world = freshWorld();
  const p = world.player;
  p.wood = 20; p.stone = 10;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  const stoneBefore = p.stone;
  const ok = reinforceWall(world); // player is 100px away: too far, must fail
  check('too far to reinforce', !ok && p.stone === stoneBefore, `ok=${ok} stone=${p.stone}`);
  p.x = wall.x + 50; p.y = wall.y; // stand by the wall
  const ok2 = reinforceWall(world);
  check('reinforce succeeds in range', ok2, `ok2=${ok2}`);
  check('exactly 3 stone spent', p.stone === stoneBefore - 3, `stone=${p.stone} before=${stoneBefore}`);
  check('wall is 120/120 and flagged', wall.health === 120 && wall.maxHealth === 120 && wall.reinforced === true);
  const stoneBefore2 = p.stone;
  const ok3 = reinforceWall(world);
  check('second reinforce refused', !ok3, `ok3=${ok3}`);
  check('no free HP, no extra stone', p.stone === stoneBefore2 && wall.health === 120 && wall.maxHealth === 120, `stone=${p.stone} hp=${wall.health}`);
}

// --- 7. Z is a one-shot: one press reinforces exactly one wall ---
console.log('7. Z one-shot through the input queue');
{
  const raw = {
    keys: new Set(), mouseX: 0, mouseY: 0, mouseDown: false, clicked: false,
    buildRequest: null, eatRequest: false, cookRequest: false, eatMealRequest: false,
    refuelRequest: false, reinforceRequest: true, restartRequest: false, startRequest: false, craftRequest: false,
  };
  const camera = { x: 0, y: 0 };
  const world = freshWorld();
  const p = world.player;
  p.wood = 20; p.stone = 10;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  p.x = wall.x + 50; p.y = wall.y;
  let frame = pollWorldInput(raw, camera, world);
  const queued = frame.reinforce === true;
  let consumed = false;
  for (let s = 0; s < 3; s += 1) {
    stepWorld(world, STEP, frame, DAY_LENGTH_SECONDS);
    if (!consumed) {
      frame.build = null; frame.eat = false; frame.cook = false; frame.eatMeal = false; frame.refuel = false; frame.reinforce = false; frame.craft = false;
      consumeOneShots(raw);
      consumed = true;
    }
  }
  const after = pollWorldInput(raw, camera, world);
  check('Z press queued', queued);
  check('one wall reinforced, 3 stone spent', wall.reinforced === true && p.stone === 7, `reinforced=${wall.reinforced} stone=${p.stone}`);
  check('request cleared after one frame', after.reinforce === false, `reinforce=${after.reinforce}`);
}

// --- 8. Ashfang attacks the wall even while the player shelters by a lit fire ---
console.log('8. Ashfang sieges through fire shelter');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 100; p.wood = 20;
  world.clock = 0.7;
  const fire = world.fires[0];
  fire.fuel = 60; // lit all night
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  const ash = placeWolf(world, wall.x - 200, wall.y, 'hunt', 99, 'ashfang');
  let chewed = false;
  for (let i = 0; i < Math.floor(8 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (wall.health < 60) chewed = true;
    if (world.walls.length === 0) break;
  }
  check('Ashfang chews the wall despite the lit fire', chewed, `wall hp=${wall.health}`);
  check('sheltering player takes no bite', p.health === 100, `hp=${p.health}`);
}

// --- 9. Ashfang dawn retreat does not clip walls ---
console.log('9. Ashfang flee does not clip walls');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.wood = 40;
  world.fires = [];
  world.clock = 0.97; // day: wolves flee
  buildWallAt(world, p.x - 100, p.y);
  buildWallAt(world, p.x - 100, p.y - 100);
  buildWallAt(world, p.x - 100, p.y + 100);
  const ash = placeWolf(world, p.x - 300, p.y, 'flee', 99, 'ashfang');
  let clips = 0;
  for (let i = 0; i < Math.floor(10 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    for (const wall of world.walls) {
      if (dist(ash, wall) < 44.5) clips += 1; // 24 wall + 21 ashfang = 45
    }
    if (world.wolves.length === 0) break;
  }
  check('0 clips while fleeing through the wall line', clips === 0, `clips=${clips}`);
}

// --- 10. Night 1: no Ashfang ever spawns ---
console.log('10. Night 1 has no Ashfang');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000;
  world.clock = 0.58;
  let maxAsh = 0;
  for (let i = 0; i < Math.floor(45 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    maxAsh = Math.max(maxAsh, world.wolves.filter((w) => w.variant === 'ashfang').length);
    if (world.gameOver) break;
  }
  check('zero Ashfang on night 1', maxAsh === 0 && world.day >= 2, `maxAsh=${maxAsh} day=${world.day}`);
}

// --- 11. Night 2: exactly one Ashfang, pack size unchanged ---
console.log('11. Night 2 replaces one wolf with an Ashfang');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000;
  world.day = 2;
  world.clock = 0.58;
  let ashSeen = 0;
  let maxPack = 0;
  for (let i = 0; i < Math.floor(37 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    const ashNow = world.wolves.filter((w) => w.variant === 'ashfang').length;
    ashSeen = Math.max(ashSeen, ashNow);
    maxPack = Math.max(maxPack, world.wolves.length);
    if (world.gameOver) break;
  }
  const want = 2 + Math.min(4, 2);
  check('exactly one Ashfang on night 2', ashSeen === 1, `ashSeen=${ashSeen}`);
  check('pack never exceeds the night-2 cap', maxPack <= want, `maxPack=${maxPack} want=${want}`);
}

console.log(`\nlogic-v4: ${passed} passed, ${failed} failed`);
if (failures.length) console.log(`  failed: ${failures.join(', ')}`);
process.exit(failed ? 1 : 0);
