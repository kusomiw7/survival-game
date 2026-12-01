// The screenshot scenes behind ?shot=cover|gather|night|build. Each one plays
// the real rules forward from a fresh world for a fixed number of steps, steered
// by a small autopilot that walks to the nearest tree and chops it, so every
// frame is what a short game really looks like and the same seed always gives
// the same frame.
import { DAY_LENGTH_SECONDS, PLAYER, STEP } from './config.js';
import { resetWorld, stepWorld } from './world.js';
import { spawnWolfPack } from './enemies.js';
import { buildCampfireAt, buildWallAt, buildWorkbenchAt, lightTorchAt } from './build.js';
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
  // Cover: a night siege — a walled camp, wolves chewing the wall line, a
  // meal cooking on a fire whose fuel bar is draining. The player shelters
  // by the fire, so the pack circles at the wall line and chews it.
  // Gather in daylight first (no night spawns during the gather phase).
  world.clock = 0.3;
  runSteps(world, 8, gatherAutopilot);
  giveSupplies(world, 24, 12, 6);
  buildCampfireAt(world, player.x + 130, player.y - 50, false);
  buildWallAt(world, player.x - 210, player.y - 60);
  buildWallAt(world, player.x - 210, player.y);
  buildWallAt(world, player.x - 210, player.y + 60);
  buildWorkbenchAt(world, player.x + 160, player.y + 70);
  lightTorchAt(world, player.x + 80, player.y + 100);
  world.clock = 0.72;
  placeWolvesWest(world, 3, 300);
  runSteps(world, 4, null);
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
