// The screenshot scenes behind ?shot=cover|drink|sleep|night. Each one
// replays the genuine pilot (game/src/replay.js) from a fresh reset with
// only legitimate gameplay inputs — walk, chop, build, cook, fight, light
// and repair the beacon, mine ore, craft steel, and slay Ashlord — and
// stops at one moment of that run. The same seed always gives the same
// frame, and all four frames are moments of the SAME seeded playthrough
// (seed 7, full campaign: beacon victory at dawn of Day 4, Ashlord slain
// on Night 5, full victory at dawn of Day 6). No injected resources, no
// staged wolves, no teleports: the run record (seed, steps, action log,
// final state) is returned with the scene so it is reproducible.
// v11: the expedition and boss scenes are retired. The drink scene shows
// the new thirst system (the pilot mid-drink at the pond, the blue THIRST
// bar in the HUD); the sleep scene shows sleep and morale (the pilot
// asleep under the shelter roof, fatigue and morale in the HUD). The night
// scene still shows a real combat frame: a wolf windup/strike.
import { DAY_LENGTH_SECONDS, STEP } from './config.js';
import { resetWorld, stepWorld, isNight, stormActive } from './world.js';
import { runReplay } from './replay.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';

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
  if (name === 'drink') {
    // v11 thirst: the pilot's first drink at the pond — thirst has dropped
    // below 50, the pilot stands at the shore mid-channel (2s, standing
    // still), the blue THIRST bar and the "Drinking..." state in frame.
    // Stop on the first tick the drink channel is active with thirst
    // below 60, so the bar visibly shows the need.
    const record = runReplay(world, (w) => (
      w.drinking && w.drinking.active && (w.player.thirst ?? 100) < 60
    ), 560, FULL_OPTS);
    return { screen: SCREEN_PLAY, replay: record };
  }
  if (name === 'sleep') {
    // v11 sleep and morale: the pilot asleep under the shelter roof —
    // fatigue >= 50, shelter built, 35s+ of daylight left, no wolves
    // near. The 30s sleep shows the fatigue and morale lines in the HUD
    // and the pilot lying still under the roof. Stop on the first tick
    // the pilot is asleep.
    const record = runReplay(world, (w) => (
      w.player.sleeping === true
    ), 560, FULL_OPTS);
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
