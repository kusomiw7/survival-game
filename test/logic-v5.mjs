// Emberwild v5 logic tests: the Ashstorm (Night 3, every third night) and the
// Storm Shelter, plus the Ashfang hunt fix (no more fire-circling).
// Usage: node test/logic-v5.mjs  (exit 0 = all pass)
import { STEP, PLAYER, ASHFANG, REINFORCE, SHELTER, ASHSTORM, DAY_LENGTH_SECONDS, NIGHT_START } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, isNight, isStormNight, stormActive, stormWarningSeconds, playerShelteredFromStorm } from '../game/src/world.js';
import { buildWallAt, reinforceWallAt, buildShelter, shelterFireAt, isFireLit } from '../game/src/build.js';
import { spawnWolfPack } from '../game/src/enemies.js';
import { cookMeal } from '../game/src/cooking.js';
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
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, aimX: p.x, aimY: p.y };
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

// --- 1. Storm schedule: Night 3, then every third night ---
console.log('1. Storm schedule');
{
  const world = freshWorld();
  world.day = 1;
  check('Night 1 is not a storm night', !isStormNight(world));
  world.day = 2;
  check('Night 2 is not a storm night', !isStormNight(world));
  world.day = 3;
  check('Night 3 IS a storm night', isStormNight(world));
  world.day = 4;
  check('Night 4 is not a storm night', !isStormNight(world));
  world.day = 6;
  check('Night 6 IS a storm night', isStormNight(world));
  world.day = 9;
  check('Night 9 IS a storm night', isStormNight(world));
  check('config: warning 12s, duration 20s, fuel 1.5x, hunger 1.25x',
    ASHSTORM.warningSeconds === 12 && ASHSTORM.durationSeconds === 20
    && ASHSTORM.fuelMultiplier === 1.5 && ASHSTORM.hungerMultiplier === 1.25,
    JSON.stringify(ASHSTORM));
}

// --- 2. The warning fires 12s before nightfall, only on storm nights ---
console.log('2. Storm warning timing');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000;
  world.day = 3;
  world.clock = 0.44;
  let warnedAt = null;
  for (let i = 0; i < Math.floor(20 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (world.stormWarned && warnedAt === null) warnedAt = (NIGHT_START - world.clock) * DAY_LENGTH_SECONDS;
    if (world.clock >= NIGHT_START) break;
  }
  check('warning fired before nightfall on Night 3', warnedAt !== null, `warnedAt=${warnedAt}`);
  check('warning is ~12s before nightfall', warnedAt !== null && warnedAt >= 11 && warnedAt <= 12,
    `warnedAt=${warnedAt === null ? 'null' : warnedAt.toFixed(2)}s`);
  check('warning countdown reads ~12s at the threshold', (() => {
    const w2 = freshWorld();
    w2.day = 3; w2.clock = 0.455;
    const s = stormWarningSeconds(w2);
    return s !== null && s >= 11 && s <= 12;
  })(), `stormWarningSeconds=${stormWarningSeconds(freshWorld())}`);
}
{
  const world = freshWorld();
  world.day = 2;
  world.clock = 0.44;
  for (let i = 0; i < Math.floor(20 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (world.clock >= NIGHT_START) break;
  }
  check('no warning on Night 2', !world.stormWarned, `stormWarned=${world.stormWarned}`);
}

// --- 3. Controlled 20s storm: exposed fire dies, sheltered fire keeps ~5s ---
console.log('3. Storm burn: exposed 25s fuel -> 0, sheltered 25s fuel -> ~5s');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.hunger = 100;
  world.day = 3;
  world.clock = 0.57;
  const exposed = world.fires[0];
  exposed.fuel = 25; exposed.maxFuel = 65; exposed.dead = false; exposed.shelter = false;
  const sheltered = { x: p.x - 150, y: p.y, flicker: 0, radius: 260, fuel: 25, maxFuel: 65, dead: false, shelter: true };
  world.fires.push(sheltered);
  // Step to nightfall, then reset both fires to exactly 25s and run 20s of storm.
  while (!stormActive(world)) stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
  exposed.fuel = 25; exposed.dead = false;
  sheltered.fuel = 25; sheltered.dead = false;
  runSeconds(world, 20);
  check('storm is over after 20s', !stormActive(world));
  check('exposed fire burned out (0s fuel)', exposed.fuel === 0 && exposed.dead === true, `fuel=${exposed.fuel} dead=${exposed.dead}`);
  check('sheltered fire kept ~5s fuel', sheltered.fuel >= 4.5 && sheltered.fuel <= 5.5, `fuel=${sheltered.fuel.toFixed(2)}`);
}

// --- 4. Multipliers return to 1x after the storm ---
console.log('4. Post-storm rates are back to 1x');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.hunger = 100;
  world.day = 3;
  // 25s into Night 3: the 20s storm is over, 11.5s of night remain.
  world.clock = NIGHT_START + 25 / DAY_LENGTH_SECONDS;
  world.nightStartTime = world.time - 25;
  world.stormWarned = true;
  check('storm is not active 25s into Night 3', !stormActive(world));
  const fire = world.fires[0];
  fire.fuel = 30; fire.dead = false; fire.shelter = false;
  const hungerBefore = p.hunger;
  runSeconds(world, 5);
  const fuelDrop = 30 - fire.fuel;
  const hungerDrop = hungerBefore - p.hunger;
  check('fire burns 1x after the storm (5s in 5s)', fuelDrop >= 4.5 && fuelDrop <= 5.5, `drop=${fuelDrop.toFixed(2)}`);
  check('hunger drains at the normal night rate after the storm', hungerDrop >= 3.8 && hungerDrop <= 4.7, `drop=${hungerDrop.toFixed(2)}`);
}

// --- 5. Nights 1 and 2 are unchanged: 1x burn, normal night hunger ---
console.log('5. Nights 1 and 2 unchanged');
for (const day of [1, 2]) {
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.hunger = 100;
  world.day = day;
  world.clock = 0.7;
  world.nightStartTime = world.time;
  check(`Night ${day}: storm not active`, !stormActive(world));
  const fire = world.fires[0];
  fire.fuel = 30; fire.dead = false;
  const hungerBefore = p.hunger;
  runSeconds(world, 5);
  check(`Night ${day}: fire burns 1x (5s in 5s)`, 30 - fire.fuel >= 4.5 && 30 - fire.fuel <= 5.5, `drop=${(30 - fire.fuel).toFixed(2)}`);
  check(`Night ${day}: hunger drains at the normal night rate`, hungerBefore - p.hunger >= 3.8 && hungerBefore - p.hunger <= 4.7, `drop=${(hungerBefore - p.hunger).toFixed(2)}`);
}

// --- 6. Shelter costs exactly 6 wood + 3 stone, once per campfire, in range ---
console.log('6. Shelter cost, one-per-fire, range');
{
  const world = freshWorld();
  const p = world.player;
  p.wood = 20; p.stone = 10;
  const fire = world.fires[0];
  p.x = fire.x - 50; p.y = fire.y; // stand by the fire
  const ok = buildShelter(world);
  check('shelter builds in range', ok, `ok=${ok}`);
  check('exactly 6 wood + 3 stone spent', p.wood === 14 && p.stone === 7, `wood=${p.wood} stone=${p.stone}`);
  check('fire is flagged sheltered', fire.shelter === true);
  const woodBefore = p.wood; const stoneBefore = p.stone;
  const ok2 = buildShelter(world);
  check('second shelter on the same fire refused', !ok2, `ok2=${ok2}`);
  check('no resources spent on the refusal', p.wood === woodBefore && p.stone === stoneBefore, `wood=${p.wood} stone=${p.stone}`);
  p.x = fire.x + 300; p.y = fire.y; // walk away
  const ok3 = buildShelter(world);
  check('too far to shelter', !ok3, `ok3=${ok3}`);
  check('no resources spent out of range', p.wood === woodBefore && p.stone === stoneBefore);
  check('config: 6 wood, 3 stone, 78px range, 120px radius',
    SHELTER.woodCost === 6 && SHELTER.stoneCost === 3 && SHELTER.range === 78 && SHELTER.radius === 120,
    JSON.stringify(SHELTER));
}

// --- 7. B is a one-shot: one press builds exactly one shelter ---
console.log('7. B one-shot through the input queue');
{
  const raw = {
    keys: new Set(), mouseX: 0, mouseY: 0, mouseDown: false, clicked: false,
    buildRequest: null, eatRequest: false, cookRequest: false, eatMealRequest: false,
    refuelRequest: false, reinforceRequest: false, shelterRequest: true, restartRequest: false, startRequest: false, craftRequest: false,
  };
  const camera = { x: 0, y: 0 };
  const world = freshWorld();
  const p = world.player;
  p.wood = 20; p.stone = 10;
  const fire = world.fires[0];
  p.x = fire.x - 50; p.y = fire.y;
  let frame = pollWorldInput(raw, camera, world);
  const queued = frame.shelter === true;
  let consumed = false;
  for (let s = 0; s < 3; s += 1) {
    stepWorld(world, STEP, frame, DAY_LENGTH_SECONDS);
    if (!consumed) {
      frame.build = null; frame.eat = false; frame.cook = false; frame.eatMeal = false; frame.refuel = false; frame.reinforce = false; frame.shelter = false; frame.craft = false;
      consumeOneShots(raw);
      consumed = true;
    }
  }
  const after = pollWorldInput(raw, camera, world);
  check('B press queued', queued);
  check('one shelter built, 6 wood + 3 stone spent', fire.shelter === true && p.wood === 14 && p.stone === 7, `shelter=${fire.shelter} wood=${p.wood} stone=${p.stone}`);
  check('request cleared after one frame', after.shelter === false, `shelter=${after.shelter}`);
}

// --- 8. A shelter without a lit fire gives no warmth, healing, or cooking ---
console.log('8. Unlit sheltered fire: no warmth, no healing, no cooking');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 50; p.hunger = 50; p.berries = 4; p.meals = 0;
  const fire = world.fires[0];
  p.x = fire.x - 50; p.y = fire.y;
  p.wood = 20; p.stone = 10;
  buildShelter(world);
  fire.fuel = 0; fire.dead = true; // the fire burned out under its roof
  const healthBefore = p.health;
  runSeconds(world, 5);
  check('no health regen from an unlit sheltered fire', p.health <= healthBefore, `health ${healthBefore} -> ${p.health}`);
  check('cooking fails at an unlit fire', !cookMeal(world) && p.meals === 0, `meals=${p.meals}`);
  check('player is inside the shelter radius (test setup)', playerShelteredFromStorm(world), `sheltered=${playerShelteredFromStorm(world)}`);
}
{
  // Positive control: the same shelter with a lit fire DOES warm and cook.
  const world = freshWorld();
  const p = world.player;
  p.health = 50; p.hunger = 50; p.berries = 4; p.meals = 0;
  const fire = world.fires[0];
  p.x = fire.x - 50; p.y = fire.y;
  p.wood = 20; p.stone = 10;
  buildShelter(world);
  fire.fuel = 30; fire.dead = false;
  const healthBefore = p.health;
  runSeconds(world, 5);
  check('lit sheltered fire DOES warm (health regens)', p.health > healthBefore, `health ${healthBefore} -> ${p.health.toFixed(1)}`);
  check('lit sheltered fire DOES cook', cookMeal(world) && p.meals === 1, `meals=${p.meals}`);
}

// --- 9. Ashfang still chews a plain wall in 4, a reinforced wall in 7 ---
console.log('9. Ashfang 4/7 chews unchanged');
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
  const ash = placeWolf(world, wall.x - 45, wall.y, 'hunt', 99, 'ashfang');
  let chews = 0;
  let lastHealth = wall.health;
  for (let i = 0; i < Math.floor(16 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (wall.health < lastHealth) { chews += 1; lastHealth = wall.health; }
    if (world.walls.length === 0) break;
  }
  check('reinforced 120 HP wall breaks in exactly 7 chews', chews === 7 && world.walls.length === 0, `chews=${chews}`);
}

// --- 10. Ashfang hunt fix: no wall nearby, player sheltering by a lit fire ---
console.log('10. Ashfang hunts the player directly instead of circling the fire');
{
  const world = freshWorld();
  const p = world.player;
  p.health = 10000;
  world.clock = 0.7;
  const fire = world.fires[0];
  fire.fuel = 60; // lit: the player is sheltering by the fire
  const ash = placeWolf(world, p.x + 300, p.y, 'hunt', 99, 'ashfang');
  runSeconds(world, 2);
  const dAsh = dist(ash, p);
  check('Ashfang closes in on the sheltering player (no circling)', dAsh < 150, `dist=${dAsh.toFixed(0)}px`);
}
{
  // Control: an ordinary wolf in the same spot still circles the fire.
  const world = freshWorld();
  const p = world.player;
  p.health = 10000;
  world.clock = 0.7;
  const fire = world.fires[0];
  fire.fuel = 60;
  const wolf = placeWolf(world, p.x + 300, p.y, 'hunt', 99, 'wolf');
  runSeconds(world, 2);
  const dWolf = dist(wolf, p);
  check('ordinary wolf still holds its circling distance', dWolf > 180, `dist=${dWolf.toFixed(0)}px`);
}

console.log(`\nlogic-v5: ${passed} passed, ${failed} failed`);
if (failures.length) console.log(`  failed: ${failures.join(', ')}`);
process.exit(failed ? 1 : 0);
