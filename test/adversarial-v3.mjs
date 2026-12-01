// Emberwild v3 adversarial suite: try to break the defense system.
// Each scenario reports PASS/FAIL plus the numbers behind it. A failure is
// data, not a secret: fix the game, re-run, and the retest result is the story.
// Usage: node test/adversarial-v3.mjs  (exit 0 = all scenarios pass)
import { STEP, PLAYER, DAY_LENGTH_SECONDS } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld } from '../game/src/world.js';
import { buildWallAt, buildCampfireAt, isFireLit, lightTorchAt } from '../game/src/build.js';
import { pollWorldInput, consumeOneShots } from '../game/src/input.js';

let passed = 0;
let failed = 0;
const results = [];

function scenario(name, fn) {
  console.log(`\n=== ${name} ===`);
  const r = fn();
  results.push({ name, ...r });
  if (r.pass) { passed += 1; console.log(`  RESULT: PASS — ${r.note}`); }
  else { failed += 1; console.log(`  RESULT: FAIL — ${r.note}`); }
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
  const wolf = { x, y, health: 55, maxHealth: 55, state, stateTime, attackCooldown: 0, flash: 0, facing: 1, seed: 0 };
  world.wolves.push(wolf);
  return wolf;
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function scanClean(world) {
  // No NaN, no negatives anywhere that matters.
  const p = world.player;
  for (const v of [p.x, p.y, p.health, p.hunger, p.wood, p.stone, p.berries, p.meals, p.torches]) {
    if (!Number.isFinite(v)) return `NaN in player (${v})`;
    if (v < 0) return `negative player value (${v})`;
  }
  for (const w of world.wolves) {
    if (!Number.isFinite(w.x) || !Number.isFinite(w.y) || !Number.isFinite(w.health)) return 'NaN in wolf';
    if (w.health < 0) return 'negative wolf health';
  }
  for (const f of world.fires) if (!Number.isFinite(f.fuel) || f.fuel < 0) return 'bad fire fuel';
  for (const t of world.torches) if (!Number.isFinite(t.life) || t.life < 0) return 'bad torch life';
  for (const w of world.walls) if (!Number.isFinite(w.health) || w.health < 0) return 'bad wall health';
  return null;
}

// --- 1. Pack surrounds the camp: 6 wolves, 4 walls, 30s of night ---
scenario('1. pack surrounds the camp', () => {
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.wood = 40;
  world.fires = []; // no fire: the pack hunts the player, straight at the walls
  world.clock = 0.7;
  buildWallAt(world, p.x, p.y - 100);
  buildWallAt(world, p.x + 100, p.y);
  buildWallAt(world, p.x, p.y + 100);
  buildWallAt(world, p.x - 100, p.y);
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    placeWolf(world, p.x + Math.cos(a) * 320, p.y + Math.sin(a) * 320, 'hunt', 99);
  }
  let clips = 0;
  let clipDetail = '';
  let worst = null;
  const steps = Math.floor(30 / STEP);
  for (let i = 0; i < steps; i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    for (const wolf of world.wolves) {
      for (const wall of world.walls) {
        if (dist(wolf, wall) < 38.5) {
          clips += 1;
          if (!clipDetail) clipDetail = `wolf at (${wolf.x.toFixed(0)},${wolf.y.toFixed(0)}) inside wall at (${wall.x.toFixed(0)},${wall.y.toFixed(0)}) d=${dist(wolf, wall).toFixed(1)}`;
        }
      }
    }
    if (world.gameOver) break;
  }
  const healths = world.walls.map((w) => w.health);
  const wallsDestroyed = 4 - world.walls.length;
  const clean = scanClean(world);
  console.log(`  clips through standing walls: ${clips} ${clipDetail}`);
  console.log(`  walls destroyed: ${wallsDestroyed}, remaining healths: [${healths.join(', ')}] (started 60 each)`);
  console.log(`  wolves left: ${world.wolves.length}, player hp: ${p.health}`);
  const engaged = wallsDestroyed > 0 || healths.some((h) => h < 60);
  const pass = clips === 0 && !clean && engaged;
  return { pass, note: pass ? `no clipping, ${wallsDestroyed} walls destroyed, remaining at [${healths.join(', ')}]` : (clean || `clipping x${clips}: ${clipDetail}`) };
});

// --- 2. A wall chewed to nothing: what does the wolf do after the breach? ---
scenario('2. breach behaviour', () => {
  const world = freshWorld();
  const p = world.player;
  p.health = 10000; p.wood = 20;
  world.fires = [];
  world.clock = 0.7;
  buildWallAt(world, p.x - 100, p.y);
  const wolf = placeWolf(world, p.x - 300, p.y, 'hunt', 99);
  let brokeAt = -1;
  let maxStepMove = 0;
  let lastX = wolf.x; let lastY = wolf.y;
  let stuckSamples = 0;
  const steps = Math.floor(40 / STEP);
  for (let i = 0; i < steps; i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    const move = Math.hypot(wolf.x - lastX, wolf.y - lastY);
    maxStepMove = Math.max(maxStepMove, move);
    lastX = wolf.x; lastY = wolf.y;
    if (world.walls.length === 0) { brokeAt = i; break; } // stop at the breach: the rest of the run must stay at night
    if (world.gameOver) break;
  }
  console.log(`  wall broke at step ${brokeAt} (${(brokeAt / 60).toFixed(1)}s), max single-step move: ${maxStepMove.toFixed(1)}px`);
  // After the breach: 5 more seconds. The wolf must keep moving toward the
  // player, not freeze, not teleport, and must reach attack range.
  const distAtBreak = dist(wolf, p);
  let minDistAfter = distAtBreak;
  let moved = 0;
  lastX = wolf.x; lastY = wolf.y;
  for (let i = 0; i < Math.floor(5 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    minDistAfter = Math.min(minDistAfter, dist(wolf, p));
    moved += Math.hypot(wolf.x - lastX, wolf.y - lastY);
    lastX = wolf.x; lastY = wolf.y;
    if (Math.hypot(wolf.x - lastX, wolf.y - lastY) === 0) stuckSamples += 1;
  }
  const clean = scanClean(world);
  console.log(`  dist to player at breach: ${distAtBreak.toFixed(0)}, closest after: ${minDistAfter.toFixed(0)}, total moved: ${moved.toFixed(0)}px`);
  const pass = brokeAt >= 0 && maxStepMove < 15 && minDistAfter < 60 && moved > 100 && !clean;
  return { pass, note: pass ? `breach at ${(brokeAt / 60).toFixed(1)}s, wolf charged through to ${minDistAfter.toFixed(0)}px` : (clean || `brokeAt=${brokeAt} maxMove=${maxStepMove.toFixed(1)} minDist=${minDistAfter.toFixed(0)} moved=${moved.toFixed(0)}`) };
});

// --- 3. Fuel dies mid-night, no wood to refuel: can the player live to dawn? ---
scenario('3. fuel out mid-night, no wood', () => {
  const world = freshWorld();
  const p = world.player;
  p.wood = 0; p.berries = 6; p.meals = 1; p.health = 100; p.hunger = 100;
  world.clock = 0.6;
  const fire = world.fires[0];
  fire.fuel = 10; // dies ~10s into the night
  buildWallAt(world, p.x - 100, p.y);
  p.wood = 0; // the wall ate the last wood; nothing left to stoke with
  let bites = 0;
  let lastHp = p.health;
  // Fight pilot: walk at the nearest wolf and swing; eat when hungry.
  // v11: use the starter bandage the moment it bleeds — a real player
  // would, and the unbandaged bleed (~20 HP over the night) is what
  // kills this scenario in v11 (it passed in v10, where there was no
  // bleeding). The bandage is the scenario's own starting gear.
  const pilot = (w) => {
    const pl = w.player;
    let best = null; let bd = Infinity;
    for (const wolf of w.wolves) { const d = dist(wolf, pl); if (d < bd) { bd = d; best = wolf; } }
    if (pl.health < lastHp) { bites += 1; lastHp = pl.health; }
    const useBandage = pl.bleeding && (pl.bandages || 0) > 0;
    if (!best) return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: pl.hunger < 50, cook: false, eatMeal: pl.meals > 0 && pl.hunger < 40, refuel: false, aimX: pl.x, aimY: pl.y, bandage: useBandage };
    const dx = best.x - pl.x; const dy = best.y - pl.y;
    const len = Math.hypot(dx, dy) || 1;
    return { mx: dx / len, my: dy / len, gather: false, attack: bd < 110, build: null, eat: pl.hunger < 50, cook: false, eatMeal: pl.meals > 0 && pl.hunger < 40, refuel: false, aimX: best.x, aimY: best.y, bandage: useBandage };
  };
  let threw = null;
  try {
    for (let i = 0; i < Math.floor(45 / STEP); i += 1) {
      stepWorld(world, STEP, pilot(world), DAY_LENGTH_SECONDS);
      if (world.gameOver) break;
    }
  } catch (e) { threw = e; }
  const clean = scanClean(world);
  console.log(`  alive at dawn: ${!world.gameOver}, hp: ${p.health.toFixed(0)}, hunger: ${p.hunger.toFixed(0)}, day: ${world.day}, wolves slain: ${p.wolvesSlain}, bites taken: ${bites}, fire lit: ${isFireLit(fire)}`);
  const pass = !world.gameOver && !threw && !clean;
  return { pass, note: pass ? `survived with ${p.health.toFixed(0)} HP, ${p.wolvesSlain} wolves slain` : (threw ? `threw ${threw}` : (clean || `died on night 1 with 0 wood (hp ${p.health.toFixed(0)}, day ${world.day})`)) };
});

// --- 4. Torch dies as wolves close in: does the AI notice the light is gone? ---
scenario('4. torch dies as wolves approach', () => {
  const world = freshWorld();
  world.fires = [];
  world.clock = 0.7;
  const p = world.player;
  p.torches = 1;
  lightTorchAt(world, p.x + 40, p.y);
  const w1 = placeWolf(world, p.x - 320, p.y, 'hunt', 99);
  const w2 = placeWolf(world, p.x + 320, p.y + 40, 'hunt', 99);
  for (let i = 0; i < Math.floor(2 / STEP); i += 1) stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
  const dLit = Math.min(dist(w1, p), dist(w2, p));
  world.torches[0].life = 0.05;
  // Step one tick at a time and catch the exact moment the torch goes out.
  let dAtDeath = null;
  for (let i = 0; i < Math.floor(2 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (world.torches.length === 0) { dAtDeath = Math.min(dist(w1, p), dist(w2, p)); break; }
  }
  const torchGone = world.torches.length === 0;
  for (let i = 0; i < Math.floor(4 / STEP); i += 1) stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
  const dAfter = Math.min(dist(w1, p), dist(w2, p));
  const clean = scanClean(world);
  console.log(`  closest wolf while lit: ${dLit.toFixed(0)}px, at torch death: ${dAtDeath.toFixed(0)}px, 4s after: ${dAfter.toFixed(0)}px, torch removed: ${torchGone}`);
  const pass = torchGone && dLit > 180 && dAfter < dAtDeath - 80 && !clean;
  return { pass, note: pass ? `wolves circled at ${dLit.toFixed(0)}px, charged to ${dAfter.toFixed(0)}px after the light died` : (clean || `lit=${dLit.toFixed(0)} death=${dAtDeath.toFixed(0)} after=${dAfter.toFixed(0)} torchGone=${torchGone}`) };
});


// --- 5. Worst start: zero wood, nothing built before dark ---
scenario('5. worst start: zero wood at dusk', () => {
  const world = freshWorld();
  const p = world.player;
  p.wood = 0;
  // Burn the day away: 40s of daylight idling, starter fire down to ~25s.
  for (let i = 0; i < Math.floor(40 / STEP); i += 1) {
    stepWorld(world, STEP, idleInput(world), DAY_LENGTH_SECONDS);
    if (world.gameOver) break;
  }
  const clockAtDusk = world.clock;
  const fuelAtDusk = world.fires[0]?.fuel ?? 0;
  // Dusk pilot: chop the nearest tree, then fight at night, refuel once able.
  const pilot = (w) => {
    const pl = w.player;
    const fire = w.fires[0];
    if (w.clock >= 0.58 && w.clock < 0.96) {
      let best = null; let bd = Infinity;
      for (const wolf of w.wolves) { const d = dist(wolf, pl); if (d < bd) { bd = d; best = wolf; } }
      if (best) {
        const dx = best.x - pl.x; const dy = best.y - pl.y;
        const len = Math.hypot(dx, dy) || 1;
        return { mx: dx / len, my: dy / len, gather: false, attack: bd < 110, build: null, eat: pl.hunger < 50, cook: false, eatMeal: pl.meals > 0 && pl.hunger < 40, refuel: fire && isFireLit(fire) && fire.fuel < 25 && pl.wood >= 2, aimX: best.x, aimY: best.y };
      }
      return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: pl.hunger < 50, cook: false, eatMeal: false, refuel: fire && isFireLit(fire) && fire.fuel < 25 && pl.wood >= 2, aimX: pl.x, aimY: pl.y };
    }
    let best = null; let bd = Infinity;
    for (const t of [...w.trees, ...w.rocks, ...w.bushes]) {
      if (t.hitsLeft <= 0) continue;
      const d = dist(t, pl);
      if (d < bd) { bd = d; best = t; }
    }
    if (!best) return idleInput(w);
    const dx = best.x - pl.x; const dy = best.y - pl.y;
    const len = Math.hypot(dx, dy) || 1;
    return { mx: bd < PLAYER.gatherRange ? 0 : dx / len, my: bd < PLAYER.gatherRange ? 0 : dy / len, gather: bd < PLAYER.gatherRange, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, aimX: best.x, aimY: best.y };
  };
  let threw = null;
  try {
    for (let i = 0; i < Math.floor(60 / STEP); i += 1) {
      stepWorld(world, STEP, pilot(world), DAY_LENGTH_SECONDS);
      if (world.gameOver) break;
    }
  } catch (e) { threw = e; }
  const clean = scanClean(world);
  console.log(`  clock at dusk: ${clockAtDusk.toFixed(2)}, fire fuel at dusk: ${fuelAtDusk.toFixed(0)}s, alive at dawn: ${!world.gameOver}, hp: ${p.health.toFixed(0)}, wood: ${p.wood}, day: ${world.day}, wolves slain: ${p.wolvesSlain}`);
  const pass = !world.gameOver && !threw && !clean;
  return { pass, note: pass ? `survived the wasted day with ${p.health.toFixed(0)} HP` : (threw ? `threw ${threw}` : (clean || `died (hp ${p.health.toFixed(0)}, day ${world.day})`)) };
});

// --- 6. Extreme input: ten hammered frames, one-shots must fire exactly once ---
scenario('6. extreme input: hammered one-shots', () => {
  const raw = {
    keys: new Set(), mouseX: 0, mouseY: 0, mouseDown: false, clicked: true,
    buildRequest: 'wall', eatRequest: true, cookRequest: true, eatMealRequest: false,
    refuelRequest: true, restartRequest: false, startRequest: false, craftRequest: false,
  };
  const camera = { x: 0, y: 0 };
  const world = freshWorld();
  const p = world.player;
  p.wood = 30; p.berries = 6;
  const fire = world.fires[0];
  fire.fuel = 20;
  // Frame A: 0 steps — the press must survive.
  let frame = pollWorldInput(raw, camera, world);
  frame = pollWorldInput(raw, camera, world);
  const survivedZeroSteps = frame.build === 'wall' && frame.cook && frame.refuel;
  // Frame B: 3 steps — exactly one of each.
  frame = pollWorldInput(raw, camera, world);
  let consumed = false;
  for (let s = 0; s < 3; s += 1) {
    stepWorld(world, STEP, frame, DAY_LENGTH_SECONDS);
    if (!consumed) {
      frame.build = null; frame.eat = false; frame.cook = false; frame.eatMeal = false; frame.refuel = false; frame.craft = false;
      consumeOneShots(raw);
      consumed = true;
    }
  }
  const wallsBuilt = world.walls.length;
  const mealsCooked = p.meals;
  const fuelAfter = fire.fuel;
  const after = pollWorldInput(raw, camera, world);
  const clean = scanClean(world);
  console.log(`  press survives 0-step frame: ${survivedZeroSteps}, walls built: ${wallsBuilt} (expect 1), meals: ${mealsCooked} (expect 1), fuel 20 -> ${fuelAfter.toFixed(1)} (expect ~50), requests left: build=${after.build} cook=${after.cook} refuel=${after.refuel}`);
  const pass = survivedZeroSteps && wallsBuilt === 1 && mealsCooked === 1 && fuelAfter > 45 && fuelAfter < 55 && after.build === null && !after.cook && !after.refuel && !clean;
  return { pass, note: pass ? 'one press = one wall, one meal, one refuel, nothing repeated or lost' : (clean || `walls=${wallsBuilt} meals=${mealsCooked} fuel=${fuelAfter.toFixed(1)} survived=${survivedZeroSteps}`) };
});

// --- 7. Long run: three full day/night cycles ---
scenario('7. three day/night cycles', () => {
  const world = freshWorld();
  const p = world.player;
  const pilot = (w) => {
    const pl = w.player;
    const fire = w.fires.find((f) => isFireLit(f)) || w.fires[0];
    if (w.clock >= 0.58 && w.clock < 0.96) {
      let best = null; let bd = Infinity;
      for (const wolf of w.wolves) { const d = dist(wolf, pl); if (d < bd) { bd = d; best = wolf; } }
      if (fire && best) {
        const dx = fire.x - pl.x; const dy = fire.y - pl.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > 60) return { mx: dx / d, my: dy / d, gather: false, attack: bd < 110, build: null, eat: pl.hunger < 40, cook: false, eatMeal: pl.meals > 0 && pl.hunger < 50, refuel: false, aimX: best.x, aimY: best.y };
        return { mx: 0, my: 0, gather: false, attack: bd < 110, build: null, eat: pl.hunger < 40, cook: pl.berries >= 4, eatMeal: pl.meals > 0 && pl.hunger < 50, refuel: fire.fuel < 25 && pl.wood >= 2, aimX: best.x, aimY: best.y };
      }
      return idleInput(w);
    }
    let best = null; let bd = Infinity;
    for (const t of [...w.trees, ...w.rocks, ...w.bushes]) {
      if (t.hitsLeft <= 0) continue;
      const d = dist(t, pl);
      if (d < bd) { bd = d; best = t; }
    }
    if (!best) return idleInput(w);
    const dx = best.x - pl.x; const dy = best.y - pl.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      mx: bd < PLAYER.gatherRange ? 0 : dx / len, my: bd < PLAYER.gatherRange ? 0 : dy / len,
      gather: bd < PLAYER.gatherRange, attack: false,
      build: pl.wood >= 9 && w.walls.length < 4 ? 'wall' : null,
      eat: false, cook: false, eatMeal: false, refuel: false, aimX: best.x, aimY: best.y,
    };
  };
  let threw = null;
  try {
    for (let i = 0; i < Math.floor(300 / STEP); i += 1) {
      stepWorld(world, STEP, pilot(world), DAY_LENGTH_SECONDS);
      const bad = scanClean(world);
      if (bad) throw new Error(`unclean state at step ${i}: ${bad}`);
      if (world.gameOver) break;
    }
  } catch (e) { threw = e; }
  console.log(`  end: day ${world.day}, hp ${p.health.toFixed(0)}, hunger ${p.hunger.toFixed(0)}, wood ${p.wood}, walls ${world.walls.length}, fires ${world.fires.length}, torches ${world.torches.length}, wolves slain ${p.wolvesSlain}, alive ${!world.gameOver}`);
  const pass = !threw && !world.gameOver && world.day >= 4;
  return { pass, note: pass ? `3 nights survived, day ${world.day}, ${p.wolvesSlain} wolves slain, state clean` : (threw ? `threw ${threw}` : `died on day ${world.day} (hp ${p.health.toFixed(0)})`) };
});

console.log(`\nadversarial-v3: ${passed} passed, ${failed} failed`);
for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'} ${r.name} — ${r.note}`);
process.exit(failed ? 1 : 0);
