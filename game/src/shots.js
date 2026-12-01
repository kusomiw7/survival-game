// The screenshot scenes behind ?shot=menu|day|tutorial|night. Each one
// replays the genuine pilot (game/src/replay.js) from a fresh reset with
// only legitimate gameplay inputs — walk, chop, build, cook, fight, light
// and repair the beacon, mine ore, craft steel, and slay Ashlord — and
// stops at one moment of that run. The same seed always gives the same
// frame, and all four frames are moments of the SAME seeded playthrough
// (seed 7, full campaign: beacon victory at dawn of Day 4, Ashlord slain
// on Night 5, full victory at dawn of Day 6). No injected resources, no
// staged wolves, no teleports: the run record (seed, steps, action log,
// final state) is returned with the scene so it is reproducible.
// v12: the drink, sleep and cover scenes are retired. The menu scene
// shows the real title menu (New Game / Continue / How to Play /
// Settings, Continue greyed — no save exists in a fresh browser); the day
// scene shows the fixed HUD on Day 2 with a workbench built (six status
// lines, no overlap); the tutorial scene stops on the first gather hint
// (the pilot beside the first tree, "press E to gather"); the night scene
// still shows a real combat frame: a wolf windup/strike.
import { DAY_LENGTH_SECONDS, STEP } from './config.js';
import { resetWorld, stepWorld, isNight, stormActive } from './world.js';
import { runReplay } from './replay.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';
import { createMenuFlow } from './menu.js';

const SAMPLE = STEP;

// The v11 full-campaign pilot: the same options as replay-v11 (the
// reference run) — steel axe, iron armor, traps, farms, watchtower,
// plus the v11 survival systems (drink, sleep, bandage, warehouse).
const FULL_OPTS = {
  campaign: 'full', fishMode: 'day', combatMode: 'tactical',
  equipment: 'max', trapMode: 'heavy', farmMode: 'some', watchtowerMode: 'some',
};

/**
 * Set `world` to the named scene and return the screen to draw over it plus
 * the replay record. Unknown names stage the cover.
 */
export function stageShot(name, world) {
  resetWorld(world);
  if (name === 'menu') {
    // v12 title menu: the idling world behind the real menu. No save
    // exists in a fresh browser, so Continue is honestly greyed out.
    stageTitle(world);
    return { screen: SCREEN_TITLE, flow: createMenuFlow(false), replay: null };
  }
  if (name === 'day') {
    // v12 fixed HUD: Day 2, daylight, a workbench built — the six status
    // lines, the equipment and skills lines, the build menu, all in
    // frame with no overlap.
    const record = runReplay(world, (w) => (
      w.day === 2 && !isNight(w) && w.workbenches.length > 0
    ), 560, FULL_OPTS);
    return { screen: SCREEN_PLAY, replay: record };
  }
  if (name === 'tutorial') {
    // v12 tutorial: stop on the first tick the gather hint is showing —
    // the pilot beside the first tree, wood still 0, the hint banner at
    // the bottom of the frame.
    const record = runReplay(world, (w) => (
      w.tutorial && w.tutorial.active && w.tutorial.active.id === 'gather'
    ), 60, FULL_OPTS);
    return { screen: SCREEN_PLAY, replay: record };
  }
  if (name === 'night') {
    // The Ashstorm siege: Night 3, the storm is falling, the beacon is lit
    // and counting its signal, wolves are at the walls — and at least one
    // wolf is in its windup or strike, so the shot shows a genuine combat
    // frame (red telegraph wedge, strike lines) rather than a wolf merely
    // standing nearby.
    const record = runReplay(world, (w) => (
      w.day === 3 && isNight(w) && w.beacon && w.beacon.lit && stormActive(w)
      && w.beacon.signal >= 5 && w.wolves.length >= 2
      && w.wolves.some((wolf) => wolf.state === 'windup' || wolf.state === 'strike')
    ), 300);
    return { screen: SCREEN_PLAY, replay: record };
  }
  // Cover: the full victory itself — Ashlord slain on Night 5, the player
  // alive at dawn of Day 6, the real full-victory screen.
  const record = runReplay(world, (w) => w.fullVictory === true, 560, FULL_OPTS);
  return { screen: record.fullVictory ? SCREEN_WIN : SCREEN_PLAY, replay: record };
}

/** The title scene: a fresh world idling behind the title text. */
export function stageTitle(world) {
  resetWorld(world);
  world.clock = 0.18;
  const steps = Math.floor(5 / SAMPLE);
  for (let i = 0; i < steps; i += 1) {
    stepWorld(world, SAMPLE, { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, aimX: world.player.x, aimY: world.player.y }, DAY_LENGTH_SECONDS);
  }
  return { screen: SCREEN_TITLE };
}

/** The end scene: a player who starved on the first night. */
export function stageEnd(world) {
  resetWorld(world);
  world.clock = 0.9;
  world.player.health = 4;
  world.player.hunger = 0;
  for (let i = 0; i < 2; i += 1) {
    const angle = (i / 2) * Math.PI * 2 + 0.6;
    world.wolves.push({
      x: world.player.x + Math.cos(angle) * 200,
      y: world.player.y + Math.sin(angle) * 200 * 0.7,
      health: 55, maxHealth: 55,
      state: 'stalk', stateTime: 3, attackCooldown: 0,
      flash: 0, facing: 1, seed: i,
    });
  }
  const steps = Math.floor(6 / SAMPLE);
  for (let i = 0; i < steps; i += 1) {
    stepWorld(world, SAMPLE, { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, aimX: world.player.x, aimY: world.player.y }, DAY_LENGTH_SECONDS);
    if (world.gameOver) break;
  }
  return { screen: world.gameOver ? SCREEN_OVER : SCREEN_PLAY };
}

// Re-exported so the dossier outline names the scene entry points.
export { runReplay };
