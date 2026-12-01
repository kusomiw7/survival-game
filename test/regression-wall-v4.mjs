// Emberwild v4 wall regression suite (GPT: the most important test before Ashfang).
// A standing wall must be a real barrier: it blocks wolf bites, axe swings,
// gathering, and the player's own movement. Run this FIRST, before any
// Ashfang work: if it fails, fix the wall, re-run, and only then build on it.
// Usage: node test/regression-wall-v4.mjs  (exit 0 = all pass)
import { STEP, PLAYER, DAY_LENGTH_SECONDS } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, swingAxe } from '../game/src/world.js';
import { buildWallAt } from '../game/src/build.js';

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

function placeWolf(world, x, y, state = 'hunt', stateTime = 99) {
  const wolf = {
    x, y, health: 55, maxHealth: 55, state, stateTime, attackCooldown: 0,
    flash: 0, facing: 1, seed: 0, variant: 'wolf',
  };
  world.wolves.push(wolf);
  return wolf;
}

// --- 1. A wolf cannot bite the player through a standing wall ---
console.log('1. wolf bite blocked by a standing wall');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 100;
  world.fires = []; // no fire: no sheltering, the wolf hunts for real
  world.clock = 0.7;
  p.wood = 20;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  // The player stands ON the wall's centre (the old code lets the player stand
  // there): wolf-to-player distance is 39px, inside lunge bite range, with
  // only wood between. Without a wall check this bite always lands.
  p.x = wall.x; p.y = wall.y;
  const wolf = placeWolf(world, wall.x - 39, wall.y, 'hunt', 99);
  wolf.attackCooldown = 0;
  for (let i = 0; i < Math.floor(3 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (world.walls.length === 0) break;
  }
  check('player takes no bite through the wall', p.health === 100, `hp=${p.health}`);
  check('wall still stands (wolf chewed it, not the player)', world.walls.length === 1, `walls=${world.walls.length}`);
}

// --- 2. The axe cannot hit a wolf through a standing wall ---
console.log('2. axe cannot hit a wolf through a standing wall');
{
  const world = freshWorld();
  const p = world.player;
  world.fires = [];
  world.clock = 0.7;
  p.wood = 20;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  p.x = wall.x + 60; p.y = wall.y; // 60px behind the wall
  const wolf = placeWolf(world, wall.x - 39, wall.y, 'hunt', 99); // chewing the wall, 99px away
  p.attackCooldown = 0;
  swingAxe(world, { aimX: wolf.x, aimY: wolf.y });
  check('wolf unharmed by a swing through the wall', wolf.health === 55, `wolf hp=${wolf.health}`);
  // Same swing with no wall between must still land (the fix must not break the axe).
  world.walls = [];
  p.attackCooldown = 0;
  swingAxe(world, { aimX: wolf.x, aimY: wolf.y });
  // v9: a combat swing winds up for 0.10s before it lands — run the
  // simulation so the windup resolves, then check.
  for (let i = 0; i < Math.floor(0.2 / STEP); i += 1) stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
  check('same swing lands once the wall is gone', wolf.health < 55, `wolf hp=${wolf.health}`);
}

// --- 3. The axe cannot gather a node through a standing wall ---
console.log('3. axe cannot gather through a standing wall');
{
  const world = freshWorld();
  const p = world.player;
  world.clock = 0.1; // day: no wolves
  p.wood = 20;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  p.x = wall.x + 60; p.y = wall.y;
  const tree = world.trees[0];
  tree.x = wall.x - 10; tree.y = wall.y; // 70px from the player, wall between
  tree.hitsLeft = 3;
  const woodBefore = p.wood;
  p.attackCooldown = 0;
  swingAxe(world, { aimX: tree.x, aimY: tree.y });
  check('no wood harvested through the wall', p.wood === woodBefore && tree.hitsLeft === 3, `wood=${p.wood} hitsLeft=${tree.hitsLeft}`);
  world.walls = [];
  p.attackCooldown = 0;
  swingAxe(world, { aimX: tree.x, aimY: tree.y });
  check('same tree harvests once the wall is gone', p.wood > woodBefore, `wood=${p.wood}`);
}

// --- 4. The player cannot walk through a standing wall ---
console.log('4. player movement blocked by a standing wall');
{
  const world = freshWorld();
  const p = world.player;
  world.clock = 0.1;
  p.wood = 20;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  p.x = wall.x - 160; p.y = wall.y; // 160px west of the wall
  for (let i = 0; i < Math.floor(2 / STEP); i += 1) {
    stepWorld(world, STEP, { mx: 1, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, aimX: p.x, aimY: p.y }, DAY_LENGTH_SECONDS);
  }
  // Player radius 16 + wall block radius 24 = 40px: the player must stop at
  // the wall face, never cross to the other side.
  const d = Math.hypot(p.x - wall.x, p.y - wall.y);
  check('player stops at the wall face', d >= 39.5 && p.x < wall.x, `player.x=${p.x.toFixed(1)} wall.x=${wall.x} dist=${d.toFixed(1)}`);
}

// --- 5. After the wall breaks, the barrier is gone ---
console.log('5. destroyed wall no longer blocks');
{
  const world = freshWorld();
  const p = world.player;
  world.clock = 0.1;
  p.wood = 20;
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  p.x = wall.x - 160; p.y = wall.y;
  // Smash the wall directly, then walk: the gap must be passable.
  wall.health = 0;
  stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
  check('broken wall removed', world.walls.length === 0, `walls=${world.walls.length}`);
  for (let i = 0; i < Math.floor(2 / STEP); i += 1) {
    stepWorld(world, STEP, { mx: 1, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, aimX: p.x, aimY: p.y }, DAY_LENGTH_SECONDS);
  }
  check('player walks through the gap', p.x > wall.x + 40, `player.x=${p.x.toFixed(1)} wall.x=${wall.x}`);
}

console.log(`\nregression-wall-v4: ${passed} passed, ${failed} failed`);
if (failures.length) console.log(`  failed: ${failures.join(', ')}`);
process.exit(failed ? 1 : 0);
