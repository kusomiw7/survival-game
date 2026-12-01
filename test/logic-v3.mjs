// Emberwild v3 logic tests: the six GPT fixes, run in plain node (no DOM).
// Usage: node test/logic-v3.mjs  (exit 0 = all pass)
import { STEP, PLAYER, DAY_LENGTH_SECONDS } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, isNight, swingAxe } from '../game/src/world.js';
import { buildCampfireAt, buildWallAt, isFireLit, isTorchLit, refuelCampfire, lightTorchAt } from '../game/src/build.js';
import { cookMeal, playerNearCampfire } from '../game/src/cooking.js';
import { playerNearFire } from '../game/src/player.js';
import { pollWorldInput, consumeOneShots } from '../game/src/input.js';
import { zoneAt, ZONE_EMBERWOOD } from '../game/src/zones.js';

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

function runSteps(world, seconds, inputFn) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    stepWorld(world, STEP, inputFn ? inputFn(world) : idleInput(world), DAY_LENGTH_SECONDS);
    if (world.gameOver) break;
  }
}

// Like runSteps, but pins the clock to mid-day so no wolves spawn: for tests
// about fuel/torches, where night spawns would kill the player mid-test.
function runStepsDay(world, seconds) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    world.clock = 0.1;
    if (world.gameOver) break;
  }
}

function freshWorld() {
  const world = createWorld(7);
  resetWorld(world);
  return world;
}

function placeWolf(world, x, y, state = 'hunt', stateTime = 99) {
  const wolf = {
    x, y, health: 55, maxHealth: 55, state, stateTime, attackCooldown: 0,
    flash: 0, facing: 1, seed: 0,
  };
  world.wolves.push(wolf);
  return wolf;
}

// --- 1. Walls block wolves, get chewed, break, then the wolf comes through ---
console.log('1. wall blocks, chews, breaks');
{
  const world = freshWorld();
  const p = world.player;
  p.wood = 20;
  p.health = 10000; // extra night wolves may bite; the test is about the wall
  world.fires = []; // no fire: wolves hunt the player directly, no sheltering
  world.clock = 0.7; // night, so the wolf hunts instead of fleeing at dawn
  buildWallAt(world, p.x - 100, p.y);
  const wall = world.walls[0];
  const wolf = placeWolf(world, p.x - 300, p.y, 'hunt', 99);
  let maxFlash = 0;
  let maxWolfX = -Infinity;
  for (let i = 0; i < Math.floor(3 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    maxFlash = Math.max(maxFlash, wall.flash);
    maxWolfX = Math.max(maxWolfX, wolf.x);
  }
  // The wolf must reach the wall face (39px = wall radius 24 + wolf radius 15)
  // and never get closer than that while the wall stands.
  check('wolf stops at the wall face', maxWolfX > wall.x - 50 && maxWolfX < wall.x - 38 + 1, `maxWolfX=${maxWolfX.toFixed(1)} wall.x=${wall.x}`);
  check('wall takes damage', wall.health < 60, `health=${wall.health}`);
  check('wall flashes when chewed', maxFlash > 0, `maxFlash=${maxFlash}`);
  // Keep chewing until the wall breaks, then the wolf must come through.
  let brokeAt = -1;
  for (let i = 0; i < Math.floor(20 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (world.walls.length === 0) { brokeAt = i; break; }
  }
  check('wall breaks after sustained chewing', brokeAt >= 0, `brokeAt=${brokeAt}`);
  const wolfXAfterBreak = wolf.x;
  runSteps(world, 3, null);
  check('wolf advances past the breach', wolf.x > wolfXAfterBreak + 20, `before=${wolfXAfterBreak.toFixed(1)} after=${wolf.x.toFixed(1)}`);
}

// --- 2. Campfire fuel: burns out, stops healing, blocks cooking, refuels ---
console.log('2. campfire fuel');
{
  const world = freshWorld();
  const fire = world.fires[0];
  check('new fire has 65s fuel', fire.fuel === 65 && fire.maxFuel === 65, `fuel=${fire.fuel}`);
  runStepsDay(world, 70);
  check('fire burns out after 65s', fire.fuel === 0 && fire.dead === true, `fuel=${fire.fuel} dead=${fire.dead}`);
  check('dead fire is not lit', !isFireLit(fire));
  const p = world.player;
  p.health = 50;
  p.x = fire.x + 50; p.y = fire.y;
  runStepsDay(world, 5);
  check('dead fire does not heal', p.health === 50, `health=${p.health}`);
  check('playerNearFire false at dead fire', !playerNearFire(world));
  check('playerNearCampfire false at dead fire', !playerNearCampfire(world));
  p.berries = 4;
  const mealsBefore = p.meals;
  cookMeal(world);
  check('cooking at a dead fire fails', p.meals === mealsBefore, `meals=${p.meals}`);
  p.wood = 5;
  const ok = refuelCampfire(world);
  check('refuel works', ok && fire.fuel === 30 && p.wood === 3, `fuel=${fire.fuel} wood=${p.wood}`);
  check('refuel relights', isFireLit(fire) && fire.dead === false);
  p.health = 50;
  runStepsDay(world, 5);
  check('relit fire heals again', p.health > 50, `health=${p.health.toFixed(1)}`);
}

// --- 3. Torches burn down and vanish ---
console.log('3. torch burnout');
{
  const world = freshWorld();
  const p = world.player;
  p.torches = 1;
  lightTorchAt(world, p.x + 60, p.y + 60);
  check('torch starts with 120s life', world.torches[0].life === 120, `life=${world.torches[0].life}`);
  runStepsDay(world, 60);
  check('torch life decreases', world.torches.length === 1 && world.torches[0].life < 65 && world.torches[0].life > 55, `life=${world.torches[0]?.life}`);
  check('torch still lit at 60s', isTorchLit(world.torches[0]));
  runStepsDay(world, 70);
  check('torch is removed when spent', world.torches.length === 0);
}

// --- 4. Torch as shelter: wolves circle a lit torch, charge when it dies ---
console.log('4. torch shelter');
{
  const world = freshWorld();
  world.fires = [];
  world.clock = 0.7; // night, so the wolf hunts instead of fleeing at dawn
  const p = world.player;
  p.torches = 1;
  lightTorchAt(world, p.x + 40, p.y);
  const wolf = placeWolf(world, p.x - 320, p.y, 'hunt', 99);
  runSteps(world, 2, null);
  const distWhileLit = Math.hypot(wolf.x - p.x, wolf.y - p.y);
  check('wolf circles a lit torch, does not charge', distWhileLit > 200, `dist=${distWhileLit.toFixed(1)}`);
  world.torches[0].life = 0.05;
  runSteps(world, 1, null);
  check('torch burns out', world.torches.length === 0);
  const hpAtDeath = world.player.health;
  let minDistAfter = Infinity;
  for (let i = 0; i < Math.floor(3 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    minDistAfter = Math.min(minDistAfter, Math.hypot(wolf.x - p.x, wolf.y - p.y));
  }
  // After the light dies the wolf must close in and land a bite (it then
  // withdraws to orbit — the fix for the stalk spiral — so the proof is the
  // closest approach and the damage, not that it stays glued to the player).
  check('wolf charges once the light is gone', minDistAfter < 60 && world.player.health < hpAtDeath, `minDist=${minDistAfter.toFixed(1)} hp ${hpAtDeath} -> ${world.player.health.toFixed(0)}`);
}

// --- 5. Gathering needs the player in range, not just the mouse ---
console.log('5. gather range');
{
  const world = freshWorld();
  const p = world.player;
  // Controlled setup: exactly one tree, far away; nothing else in reach.
  world.trees = [{ x: p.x + 300, y: p.y, kind: 'tree', hitsLeft: 3, maxHits: 3, size: 25, respawnIn: 0, sway: 0 }];
  world.rocks = [];
  world.bushes = [];
  const tree = world.trees[0];
  const woodBefore = p.wood;
  swingAxe(world, { mx: 0, my: 0, gather: true, attack: false, aimX: tree.x, aimY: tree.y });
  check('far node is not harvested by mouse aim', p.wood === woodBefore && tree.hitsLeft === 3, `wood=${p.wood} hits=${tree.hitsLeft}`);
  p.x = tree.x + 40; p.y = tree.y;
  p.attackCooldown = 0;
  swingAxe(world, { mx: 0, my: 0, gather: true, attack: false, aimX: tree.x, aimY: tree.y });
  check('near node is harvested', p.wood === woodBefore + 3 && tree.hitsLeft === 2, `wood=${p.wood} hits=${tree.hitsLeft}`);
  // Keyboard gather (no aim): nearest reachable node is picked.
  const p2 = world.player;
  p2.attackCooldown = 0;
  const woodBefore2 = p2.wood;
  swingAxe(world, { mx: 0, my: 0, gather: true, attack: false });
  check('keyboard gather takes the nearest reachable node', p2.wood === woodBefore2 + 3, `wood=${p2.wood}`);
}

// --- 6. One-shot input: queued until a step consumes it, exactly once ---
console.log('6. one-shot input queue');
{
  const raw = {
    keys: new Set(), mouseX: 0, mouseY: 0, mouseDown: false, clicked: false,
    buildRequest: 'wall', eatRequest: true, cookRequest: true, eatMealRequest: false,
    refuelRequest: true, restartRequest: false, startRequest: false, craftRequest: true,
  };
  const camera = { x: 0, y: 0 };
  const world = freshWorld();
  const first = pollWorldInput(raw, camera, world);
  check('poll returns the queued requests', first.build === 'wall' && first.eat && first.cook && first.refuel && first.craft);
  const second = pollWorldInput(raw, camera, world);
  check('requests survive a second poll (no step ran)', second.build === 'wall' && second.eat, `build=${second.build}`);
  // Simulate a frame that runs 3 steps: only the first may act.
  const w2 = freshWorld();
  w2.player.wood = 20; w2.player.berries = 4;
  const frame = pollWorldInput(raw, camera, w2);
  stepWorld(w2, STEP, frame, DAY_LENGTH_SECONDS);
  frame.build = null; frame.eat = false; frame.cook = false; frame.eatMeal = false; frame.refuel = false; frame.craft = false;
  consumeOneShots(raw);
  const wallsAfterFirst = w2.walls.length;
  const mealsAfterFirst = w2.player.meals;
  stepWorld(w2, STEP, frame, DAY_LENGTH_SECONDS);
  stepWorld(w2, STEP, frame, DAY_LENGTH_SECONDS);
  check('multi-step frame builds exactly one wall', w2.walls.length === wallsAfterFirst && wallsAfterFirst === 1, `walls=${w2.walls.length}`);
  check('multi-step frame cooks exactly one meal', w2.player.meals === mealsAfterFirst && mealsAfterFirst === 1, `meals=${w2.player.meals}`);
  const third = pollWorldInput(raw, camera, w2);
  check('requests are gone after consumption', third.build === null && !third.eat && !third.cook && !third.refuel && !third.craft);
}

// --- 7. Wolves retreat at dawn ---
console.log('7. dawn retreat');
{
  const world = freshWorld();
  world.clock = 0.7;
  placeWolf(world, world.player.x - 200, world.player.y, 'hunt', 99);
  placeWolf(world, world.player.x + 200, world.player.y, 'hunt', 99);
  placeWolf(world, world.player.x, world.player.y - 200, 'hunt', 99);
  const hpBefore = world.player.health;
  world.clock = 0.97;
  runSteps(world, 12, null);
  check('all wolves flee by day', world.wolves.length === 0, `wolves=${world.wolves.length}`);
  check('player unharmed during the retreat', world.player.health === hpBefore, `hp=${world.player.health}`);
}

// --- 8. Full day/night survival sim: no errors, no NaN, no negatives ---
console.log('8. full day/night sim');
{
  const world = freshWorld();
  let nanFound = false;
  let negativeFound = false;
  const pilot = (w) => {
    const p = w.player;
    if (isNight(w)) {
      // Night: stand by the fire if there is one, and FIGHT BACK — a wolf
      // that winds up within axe range gets hit. A passive pilot standing
      // in the open is shredded (the lunge carries through the fire's
      // push); the v3-era survival rule is that the player fights, the
      // fire and walls only slow the pack down. This mirrors the
      // adversarial-v3 pilot, which survives three nights this way.
      let best = null; let bd = Infinity;
      for (const wolf of w.wolves) {
        const d = Math.hypot(wolf.x - p.x, wolf.y - p.y);
        if (d < bd) { bd = d; best = wolf; }
      }
      const fire = w.fires.find((f) => isFireLit(f));
      if (fire) {
        const dx = fire.x - p.x; const dy = fire.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > 60) return { mx: dx / d, my: dy / d, gather: false, attack: bd < 110, build: null, eat: false, cook: false, eatMeal: false, refuel: false, aimX: best ? best.x : p.x, aimY: best ? best.y : p.y };
        return { mx: 0, my: 0, gather: false, attack: bd < 110, build: null, eat: p.hunger < 40, cook: p.berries >= 4, eatMeal: p.meals > 0 && p.hunger < 50, refuel: fire.fuel < 25 && p.wood >= 2, aimX: best ? best.x : p.x, aimY: best ? best.y : p.y };
      }
      return { mx: 0, my: 0, gather: false, attack: bd < 110, build: null, eat: p.hunger < 40, cook: false, eatMeal: p.meals > 0 && p.hunger < 50, refuel: false, aimX: best ? best.x : p.x, aimY: best ? best.y : p.y };
    }
    // Day: gather the nearest node in the Emberwood. The v10 world has
    // hazards — the deep Mire poisons, the Ridge freezes — so a gatherer
    // that chases the nearest node anywhere on the map walks into the fog
    // and dies. A real player reads the warning and stays in the forest;
    // this pilot does the same. If no Emberwood node is up, it waits for
    // regrow instead of roaming into a hazard.
    let best = null; let bestDist = Infinity;
    for (const t of [...w.trees, ...w.rocks, ...w.bushes]) {
      if (t.hitsLeft <= 0) continue;
      if (zoneAt(t.x, t.y) !== ZONE_EMBERWOOD) continue;
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d < bestDist) { bestDist = d; best = t; }
    }
    if (!best) return idleInput(w);
    const dx = best.x - p.x; const dy = best.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const inRange = bestDist < PLAYER.gatherRange;
    // Build order: a campfire first (its light holds the wolves back at
    // night — the night branch below stands by it), then walls. Without
    // the fire the pilot stands in the open and the pack shreds it; that
    // is the v3-era survival rule, not a v10 regression.
    const build = w.fires.length === 0 && p.wood >= 5 && p.stone >= 3 ? 'campfire'
      : p.wood >= 9 && w.walls.length < 2 ? 'wall' : null;
    return {
      mx: inRange ? 0 : dx / len, my: inRange ? 0 : dy / len,
      gather: inRange, attack: false,
      build,
      eat: false, cook: false, eatMeal: false, refuel: false,
      aimX: best.x, aimY: best.y,
    };
  };
  let threw = null;
  try {
    for (let i = 0; i < Math.floor(200 / STEP); i += 1) {
      stepWorld(world, STEP, pilot(world), DAY_LENGTH_SECONDS);
      const p = world.player;
      for (const v of [p.x, p.y, p.health, p.hunger, p.wood, p.stone, p.berries, p.meals, p.torches]) {
        if (!Number.isFinite(v)) nanFound = true;
        if (v < 0) negativeFound = true;
      }
      for (const w2 of world.wolves) if (!Number.isFinite(w2.x) || !Number.isFinite(w2.y) || !Number.isFinite(w2.health)) nanFound = true;
      if (world.gameOver) break;
    }
  } catch (e) { threw = e; }
  check('sim runs without throwing', threw === null, threw ? String(threw) : '');
  check('no NaN in world state', !nanFound);
  check('no negative resources', !negativeFound);
  check('player survives past night one', world.day >= 2 || !world.gameOver, `day=${world.day} gameOver=${world.gameOver}`);
}

console.log(`\nlogic-v3: ${passed} passed, ${failed} failed${failed ? ` (${failures.join(', ')})` : ''}`);
process.exit(failed ? 1 : 0);
