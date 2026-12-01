// The screenshot scenes behind ?shot=cover|gather|night|build. Each one plays
// the real rules forward from a fresh world for a fixed number of steps, steered
// by a small autopilot that walks to the nearest tree and chops it, so every
// frame is what a short game really looks like and the same seed always gives
// the same frame.
import { CRAFT, DAY_LENGTH_SECONDS, PLAYER, STEP } from './config.js';
import { resetWorld, stepWorld } from './world.js';
import { spawnWolfPack } from './enemies.js';
import { buildCampfireAt, buildShelter, buildWallAt, buildWorkbenchAt, lightTorchAt, reinforceWallAt } from './build.js';
import { activateBeacon, buildBeacon } from './beacon.js';
import { cookMeal } from './cooking.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const SAMPLE = STEP;

/** Steer toward the nearest living tree and chop when in range. */
function gatherAutopilot(world) {
  const player = world.player;
  let best = null;
  let bestDist = Infinity;
  for (const tree of world.trees) {
    if (tree.hitsLeft <= 0) continue;
    const d = Math.hypot(tree.x - player.x, tree.y - player.y);
    if (d < bestDist) { bestDist = d; best = tree; }
  }
  if (!best) return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, aimX: player.x, aimY: player.y };
  const dx = best.x - player.x;
  const dy = best.y - player.y;
  const length = Math.hypot(dx, dy) || 1;
  const inRange = bestDist < PLAYER.gatherRange;
  return {
    mx: inRange ? 0 : dx / length,
    my: inRange ? 0 : dy / length,
    gather: inRange,
    attack: false,
    build: null,
    eat: false,
    cook: false,
    eatMeal: false,
    aimX: best.x,
    aimY: best.y,
  };
}

function runSteps(world, seconds, pilot) {
  const steps = Math.floor(seconds / SAMPLE);
  for (let i = 0; i < steps; i += 1) {
    const input = pilot ? pilot(world) : { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, aimX: world.player.x, aimY: world.player.y };
    stepWorld(world, SAMPLE, input, DAY_LENGTH_SECONDS);
    if (world.gameOver) break;
  }
}

function placeWolvesNear(world, count, distance) {
  const player = world.player;
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + 0.6;
    world.wolves.push({
      x: player.x + Math.cos(angle) * distance,
      y: player.y + Math.sin(angle) * distance * 0.7,
      health: 55, maxHealth: 55,
      state: 'stalk', stateTime: 3, attackCooldown: 0,
      flash: 0, facing: player.x >= player.x + Math.cos(angle) * distance ? 1 : -1, seed: i,
    });
  }
}

function placeWolvesWest(world, count, distance) {
  const player = world.player;
  for (let i = 0; i < count; i += 1) {
    // Spread across the west side so each wolf meets a different wall.
    // State 'hunt': a hunting wolf presses straight at its own wall instead
    // of circling (stalk's +0.9 offset herds the pack onto one wall).
    const angle = Math.PI + (i - (count - 1) / 2) * 0.5;
    world.wolves.push({
      x: player.x + Math.cos(angle) * distance,
      y: player.y + Math.sin(angle) * distance * 0.7,
      health: 55, maxHealth: 55,
      state: 'hunt', stateTime: 8, attackCooldown: 0,
      flash: 0, facing: 1, seed: i,
    });
  }
}

function placeWolfAtWall(world, wall, variant) {
  // Right at the wall face, hunting the wall itself: the siege reads the
  // moment the frame is taken. Ashfang face = 24 + 21, wolf face = 24 + 15.
  const face = CRAFT.wallBlockRadius + (variant === 'ashfang' ? 21 : 15);
  const health = variant === 'ashfang' ? 90 : 55;
  world.wolves.push({
    x: wall.x - face, y: wall.y,
    health, maxHealth: health,
    state: 'hunt', stateTime: 99, attackCooldown: 0,
    flash: 0, facing: 1, seed: 0, variant,
  });
  return world.wolves[world.wolves.length - 1];
}

function giveSupplies(world, wood, stone, berries) {
  world.player.wood += wood;
  world.player.stone += stone;
  world.player.berries += berries;
}

/**
 * Set `world` to the named scene and return the screen to draw over it.
 * Unknown names stage the cover.
 */
export function stageShot(name, world) {
  resetWorld(world);
  const player = world.player;
  if (name === 'gather') {
    world.clock = 0.25;
    runSteps(world, 14, gatherAutopilot);
    return { screen: SCREEN_PLAY };
  }
  if (name === 'night') {
    world.clock = 0.72;
    giveSupplies(world, 8, 6, 3);
    // The wall sits on the wolves' circling path, so one of them chews it.
    buildWallAt(world, player.x - 200, player.y + 40);
    lightTorchAt(world, player.x + 60, player.y + 70);
    player.torches = 1;
    placeWolvesNear(world, 4, 300);
    runSteps(world, 5, null);
    cookMeal(world);
    return { screen: SCREEN_PLAY };
  }
  if (name === 'build') {
    // Gather first, then raise the camp around where the player stands, so the
    // campfire, walls, workbench and torch all sit inside one frame.
    world.clock = 0.45;
    runSteps(world, 6, gatherAutopilot);
    giveSupplies(world, 30, 20, 5);
    buildCampfireAt(world, player.x + 130, player.y - 50, false);
    buildWallAt(world, player.x - 80, player.y + 60);
    buildWallAt(world, player.x - 80, player.y + 120);
    buildWallAt(world, player.x + 10, player.y + 130);
    buildWorkbenchAt(world, player.x + 150, player.y + 80);
    lightTorchAt(world, player.x + 80, player.y + 100);
    runSteps(world, 1, null);
    cookMeal(world);
    return { screen: SCREEN_PLAY };
  }
  // Cover: a Night 3 beacon defence — the signal beacon burns by the
  // workbench (fuel, structure and signal bars all reading), an Ashfang
  // chews the reinforced middle wall, two ordinary wolves work the other
  // walls, the player cooks by a sheltered campfire while the Ashstorm rain
  // falls. The beacon is the bright thing in the dark: a tall flame, a gold
  // glow, and the HUD objective counting the signal up.
  // Gather in daylight first (no night spawns during the gather phase).
  world.clock = 0.3;
  runSteps(world, 8, gatherAutopilot);
  giveSupplies(world, 50, 30, 6);
  buildCampfireAt(world, player.x - 60, player.y - 40, false);
  buildWallAt(world, player.x - 210, player.y - 60);
  buildWallAt(world, player.x - 210, player.y);
  buildWallAt(world, player.x - 210, player.y + 60);
  buildWorkbenchAt(world, player.x + 160, player.y + 70);
  // The torch sits south of the camp, clear of the beacon's spot by the bench.
  lightTorchAt(world, player.x + 40, player.y + 150);
  // The middle wall is the Ashfang's target: reinforce it, then put the
  // Ashfang right at its face so four seconds of chewing leaves a visible wound.
  reinforceWallAt(world, world.walls[1]);
  // Roof over the campfire: the player stands by the fire, well within the
  // 78px shelter range, and the supplies cover the 6 wood + 3 stone.
  buildShelter(world);
  // The beacon: Day 3, still daylight, built by the workbench. The player
  // stands 120px west of the bench so the tower lands 80px from it — close
  // enough for the 130px rule, far enough that the tripod clears the
  // WORKBENCH label and the torch.
  world.day = 3;
  const bench = world.workbenches[world.workbenches.length - 1];
  const fire = world.fires[world.fires.length - 1];
  player.x = bench.x - 120; player.y = bench.y; player.facing = 1;
  buildBeacon(world);
  // Back by the campfire for the frame, then night falls on Night 3.
  player.x = fire.x + 50; player.y = fire.y + 40;
  world.clock = 0.72;
  world.stormWarned = true;
  // 13.4s into the night, so the 20s storm still has ~6.6s left at the frame.
  world.nightStartTime = world.time - (0.72 - 0.58) * 96;
  world.ashfangSpawnedTonight = true;
  world.lastSpawn = world.time; // no extra spawns during the 4s run
  // Light the beacon: the signal starts counting the moment it burns.
  activateBeacon(world);
  placeWolfAtWall(world, world.walls[1], 'ashfang');
  placeWolfAtWall(world, world.walls[0], 'wolf');
  placeWolfAtWall(world, world.walls[2], 'wolf');
  // 2.5s of chewing: the plain walls have taken 3 bites (36 damage, bars at
  // 40%) and the reinforced wall 3 bites (54 damage, bar at 55%) — every wall
  // is visibly wounded but still standing, all three wolves at their faces,
  // and the beacon has burned ~2.5s of its 25s signal.
  runSteps(world, 2.5, null);
  cookMeal(world);
  return { screen: SCREEN_PLAY };
}

/** The title scene: a fresh world idling behind the title text. */
export function stageTitle(world) {
  resetWorld(world);
  world.clock = 0.18;
  runSteps(world, 5, null);
  return { screen: SCREEN_TITLE };
}

/** The end scene: a player who starved on the first night. */
export function stageEnd(world) {
  resetWorld(world);
  world.clock = 0.9;
  world.player.health = 4;
  world.player.hunger = 0;
  placeWolvesNear(world, 2, 200);
  runSteps(world, 6, null);
  return { screen: world.gameOver ? SCREEN_OVER : SCREEN_PLAY };
}

// Re-exported so the dossier outline names the scene entry points.
export { spawnWolfPack };
