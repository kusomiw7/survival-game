// The world of Emberwild: seeded terrain, resource nodes, the day-night clock,
// and the one step function that advances everything a fixed tick at a time.
import { ASHSTORM, BEACON, CRAFT, GATHER, NIGHT_END, NIGHT_START, PLAYER, SHELTER, STEP, WORLD_HEIGHT, WORLD_SEED_DEFAULT, WORLD_WIDTH } from './config.js';
import { makeSeededRandom, randomInt } from './random.js';
import { spawnWolfPack, stepWolf } from './enemies.js';
import { buildCampfireAt, buildShelter, buildWallAt, buildWorkbenchAt, isFireLit, isFireSheltered, lightTorchAt, refuelCampfire, reinforceWall, wallBetween } from './build.js';
import { interactBeacon, signalComplete, stepBeacon } from './beacon.js';
import { cookMeal, eatMeal } from './cooking.js';

export const EVENT_GAME_OVER = 1;
export const EVENT_DAY_PASSED = 2;
export const EVENT_WOLF_SLAIN = 4;

export const NODE_TREE = 'tree';
export const NODE_ROCK = 'rock';
export const NODE_BUSH = 'bush';

/** A fresh, empty world state; call resetWorld to fill it from a seed. */
export function createWorld(seed = WORLD_SEED_DEFAULT) {
  return {
    seed,
    time: 0,
    day: 1,
    clock: 0.08,
    player: null,
    trees: [],
    rocks: [],
    bushes: [],
    walls: [],
    fires: [],
    torches: [],
    workbenches: [],
    wolves: [],
    beacon: null,
    victory: false,
    particles: [],
    floaters: [],
    log: [],
    shake: 0,
    nightAnnounced: false,
    nightStartTime: 0,
    stormWarned: false,
    wolvesSpawnedTonight: 0,
    ashfangSpawnedTonight: false,
    gameOver: false,
    wonDay: 0,
  };
}

function scatterNodes(random, count, margin, minGap, taken) {
  const nodes = [];
  let tries = 0;
  while (nodes.length < count && tries < count * 40) {
    tries += 1;
    const x = margin + random() * (WORLD_WIDTH - margin * 2);
    const y = margin + random() * (WORLD_HEIGHT - margin * 2);
    let clear = true;
    for (const other of taken) {
      const dx = other.x - x;
      const dy = other.y - y;
      if (dx * dx + dy * dy < minGap * minGap) { clear = false; break; }
    }
    if (!clear) continue;
    const node = { x, y, taken: false };
    nodes.push(node);
    taken.push(node);
  }
  return nodes;
}

/** Fill a world from its seed: meadow, pond, trees, rocks and berry bushes. */
export function resetWorld(world) {
  const random = makeSeededRandom(world.seed);
  world.time = 0;
  world.day = 1;
  world.clock = 0.08;
  world.trees = [];
  world.rocks = [];
  world.bushes = [];
  world.walls = [];
  world.fires = [];
  world.torches = [];
  world.workbenches = [];
  world.wolves = [];
  world.beacon = null;
  world.victory = false;
  world.particles = [];
  world.floaters = [];
  world.log = [];
  world.shake = 0;
  world.nightAnnounced = false;
  world.nightStartTime = 0;
  world.stormWarned = false;
  world.wolvesSpawnedTonight = 0;
  world.ashfangSpawnedTonight = false;
  world.gameOver = false;
  world.wonDay = 0;
  const taken = [{ x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 }];
  world.pond = { x: WORLD_WIDTH * 0.78, y: WORLD_HEIGHT * 0.24, radius: 150 };
  taken.push({ x: world.pond.x, y: world.pond.y });
  world.trees = scatterNodes(random, 46, 90, 74, taken).map((node) => ({
    ...node, kind: NODE_TREE, hitsLeft: GATHER.treeHits, maxHits: GATHER.treeHits,
    size: randomInt(random, 20, 30), respawnIn: 0, sway: random() * Math.PI * 2,
  }));
  world.rocks = scatterNodes(random, 26, 90, 80, taken).map((node) => ({
    ...node, kind: NODE_ROCK, hitsLeft: GATHER.rockHits, maxHits: GATHER.rockHits,
    size: randomInt(random, 16, 26), respawnIn: 0,
  }));
  world.bushes = scatterNodes(random, 20, 90, 70, taken).map((node) => ({
    ...node, kind: NODE_BUSH, hitsLeft: GATHER.bushHits, maxHits: GATHER.bushHits,
    size: randomInt(random, 13, 18), respawnIn: 0, berries: GATHER.bushBerries,
  }));
  world.player = {
    x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 + 40,
    vx: 0, vy: 0, facing: 1, moving: false,
    health: PLAYER.maxHealth, hunger: PLAYER.maxHunger,
    wood: 0, stone: 0, berries: 0, torches: 1, meals: 0, mealsCooked: 0,
    attackCooldown: 0, swing: 0, hurtFlash: 0, gatherFlash: 0,
    wolvesSlain: 0, woodGathered: 0, stoneGathered: 0, berriesGathered: 0,
    builtCount: 0, daysSurvived: 0,
  };
  // The starter camp: one campfire already burning so night one is survivable.
  buildCampfireAt(world, world.player.x + 90, world.player.y - 60, true);
  pushLog(world, 'Day 1 — gather wood, stone and berries before dark.');
  return world;
}

/** True while the clock sits inside the night band. */
export function isNight(world) {
  return world.clock >= NIGHT_START && world.clock < NIGHT_END;
}

/** True on Night 3 and every third night after: the Ashstorm nights. */
export function isStormNight(world) {
  return world.day >= ASHSTORM.firstNight && world.day % ASHSTORM.everyNights === 0;
}

/** True while the Ashstorm rain is actually falling: the first 20s of a storm night. */
export function stormActive(world) {
  if (!isStormNight(world) || !isNight(world)) return false;
  return (world.time - (world.nightStartTime || 0)) < ASHSTORM.durationSeconds;
}

/** Seconds until nightfall while inside the 12s storm-warning window, else null. */
export function stormWarningSeconds(world, dayLength) {
  if (!isStormNight(world) || isNight(world)) return null;
  const warnClock = NIGHT_START - ASHSTORM.warningSeconds / (dayLength || 96);
  if (world.clock < warnClock) return null;
  return (NIGHT_START - world.clock) * (dayLength || 96);
}

/** True when the player stands under a shelter roof: inside a sheltered
 * campfire's protection radius. The roof blocks the rain whether or not the
 * fire underneath is lit; warmth, healing and cooking still need a lit fire. */
export function playerShelteredFromStorm(world) {
  const player = world.player;
  for (const fire of world.fires) {
    if (!isFireSheltered(fire)) continue;
    if (distance(player.x, player.y, fire.x, fire.y) < SHELTER.radius) return true;
  }
  return false;
}

/** 0 at noon, 1 at midnight: how dark the world should be drawn. */
export function darknessLevel(world) {
  if (!isNight(world)) {
    if (world.clock < 0.5) return 0;
    if (world.clock < NIGHT_START) return (world.clock - 0.5) / (NIGHT_START - 0.5) * 0.25;
    return 0.25;
  }
  const into = (world.clock - NIGHT_START) / (NIGHT_END - NIGHT_START);
  return 0.55 + Math.sin(Math.min(1, into) * Math.PI) * 0.25;
}

/** Daylight colour shift for the sky tint, 0 = dawn, 1 = dusk. */
export function daylightWarmth(world) {
  if (world.clock < 0.12) return 1 - world.clock / 0.12;
  if (world.clock > 0.5) return Math.min(1, (world.clock - 0.5) / 0.08);
  return 0;
}

export function pushLog(world, text) {
  world.log.unshift(text);
  if (world.log.length > 4) world.log.length = 4;
}

export function addFloater(world, x, y, text, colour) {
  world.floaters.push({ x, y, text, colour: colour || '#fff7d6', life: 1.1 });
}

export function addParticles(world, x, y, colour, count, speed) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const power = (0.3 + Math.random() * 0.7) * (speed || 60);
    world.particles.push({
      x, y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
      life: 0.5 + Math.random() * 0.4, maxLife: 0.9, colour, size: 2 + Math.random() * 3,
    });
  }
}

/** Distance between two points. */
export function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function regrowNodes(world, dt) {
  for (const list of [world.trees, world.rocks, world.bushes]) {
    for (const node of list) {
      if (node.hitsLeft > 0) continue;
      node.respawnIn -= dt;
      if (node.respawnIn <= 0) {
        node.hitsLeft = node.maxHits;
        if (node.kind === NODE_BUSH) node.berries = GATHER.bushBerries;
      }
    }
  }
}

function burnFires(world, dt) {
  for (const fire of world.fires) {
    fire.flicker = (fire.flicker || 0) + dt;
    if (!isFireLit(fire)) continue;
    // An exposed fire burns 1.5x in the Ashstorm; a sheltered fire burns 1x.
    const burn = stormActive(world) && !isFireSheltered(fire) ? ASHSTORM.fuelMultiplier : 1;
    fire.fuel = Math.max(0, fire.fuel - dt * burn);
    if (fire.fuel <= 0 && !fire.dead) {
      fire.dead = true;
      pushLog(world, 'A campfire burned out — stoke it with wood (X).');
      continue;
    }
    if (Math.random() < dt * 6) {
      world.particles.push({
        x: fire.x + (Math.random() - 0.5) * 14, y: fire.y - 6,
        vx: (Math.random() - 0.5) * 12, vy: -28 - Math.random() * 22,
        life: 0.6 + Math.random() * 0.4, maxLife: 1, colour: '#ffb347', size: 2 + Math.random() * 3,
      });
    }
  }
}

/** Torches burn down and go out; a spent torch is gone, not just dark. */
function burnTorches(world, dt) {
  for (let i = world.torches.length - 1; i >= 0; i -= 1) {
    const torch = world.torches[i];
    torch.life -= dt;
    if (torch.life <= 0) {
      world.torches.splice(i, 1);
      pushLog(world, 'A torch burned out.');
    }
  }
}

function advanceClock(world, dt, dayLength) {
  const before = world.clock;
  world.clock += dt / dayLength;
  if (world.clock >= 1) {
    world.clock -= 1;
    world.day += 1;
    world.player.daysSurvived += 1;
    world.wolvesSpawnedTonight = 0;
    world.ashfangSpawnedTonight = false;
    world.nightAnnounced = false;
    world.stormWarned = false;
    // The Beacon of Dawn: a completed signal + a standing beacon + a living
    // player at dawn = victory. The signal is spent, so the objective can be
    // earned again on a later night; the win screen offers to keep surviving.
    if (signalComplete(world) && world.player.health > 0) {
      world.beacon.signalDone = false;
      world.beacon.signal = 0;
      world.victory = true;
      world.wonDay = world.day - 1;
      pushLog(world, 'Dawn breaks on the signal — you did it!');
    }
    pushLog(world, `Day ${world.day} — you survived the night! (+100)`);
    return EVENT_DAY_PASSED;
  }
  // The Ashstorm warning: 12s before nightfall on a storm night, once.
  if (isStormNight(world) && !world.stormWarned) {
    const warnClock = NIGHT_START - ASHSTORM.warningSeconds / dayLength;
    if (before < warnClock && world.clock >= warnClock) {
      world.stormWarned = true;
      pushLog(world, 'Ashstorm coming in 12s — shelter a campfire (B)!');
    }
  }
  if (!world.nightAnnounced && before < NIGHT_START && world.clock >= NIGHT_START) {
    world.nightAnnounced = true;
    world.nightStartTime = world.time;
    pushLog(world, isStormNight(world)
      ? 'The Ashstorm is here — cold rain! Stay under a shelter.'
      : 'Night falls — wolves are coming. Stay by the fire!');
  }
  return 0;
}

function drainHunger(world, dt) {
  const player = world.player;
  const drain = isNight(world) ? PLAYER.nightHungerDrainPerSecond : PLAYER.hungerDrainPerSecond;
  // An exposed player drains hunger 1.25x in the Ashstorm; under a shelter
  // roof the drain stays normal.
  const storm = stormActive(world) && !playerShelteredFromStorm(world) ? ASHSTORM.hungerMultiplier : 1;
  player.hunger = Math.max(0, player.hunger - drain * storm * dt);
  if (player.hunger <= 0) {
    player.health = Math.max(0, player.health - PLAYER.starveDamagePerSecond * dt);
    if (Math.random() < dt * 0.5) pushLog(world, 'You are starving — eat berries (F)!');
  }
}

function warmByFire(world, dt) {
  const player = world.player;
  let nearFire = false;
  for (const fire of world.fires) {
    if (!isFireLit(fire)) continue;
    if (distance(player.x, player.y, fire.x, fire.y) < PLAYER.fireWarmRadius) { nearFire = true; break; }
  }
  if (nearFire && player.health > 0 && player.health < PLAYER.maxHealth) {
    player.health = Math.min(PLAYER.maxHealth, player.health + PLAYER.healthRegenNearFirePerSecond * dt);
  }
}

/** One fixed simulation tick. `input` is {mx, my, gather, attack, build, eat} from input.js. */
export function stepWorld(world, dt, input, dayLength) {
  if (world.gameOver) return 0;
  let events = 0;
  world.time += dt;
  events |= advanceClock(world, dt, dayLength || 96);

  const player = world.player;
  if (player.attackCooldown > 0) player.attackCooldown -= dt;
  if (player.swing > 0) player.swing -= dt;
  if (player.hurtFlash > 0) player.hurtFlash -= dt;
  if (player.gatherFlash > 0) player.gatherFlash -= dt;
  if (world.shake > 0) world.shake = Math.max(0, world.shake - dt * 3);

  // Movement: input.mx/my are -1..1 axes, clamped to the world edge.
  const moving = input.mx !== 0 || input.my !== 0;
  player.moving = moving;
  if (moving) {
    const length = Math.hypot(input.mx, input.my) || 1;
    player.x += (input.mx / length) * PLAYER.speed * dt;
    player.y += (input.my / length) * PLAYER.speed * dt;
    player.x = Math.max(24, Math.min(WORLD_WIDTH - 24, player.x));
    player.y = Math.max(24, Math.min(WORLD_HEIGHT - 24, player.y));
    if (input.mx !== 0) player.facing = input.mx > 0 ? 1 : -1;
  }
  // Walls are solid for the player too: stop at the wall face, never step through.
  for (const wall of world.walls) {
    const blockDist = CRAFT.wallBlockRadius + PLAYER.radius;
    const d = Math.hypot(player.x - wall.x, player.y - wall.y);
    if (d < blockDist) {
      const push = blockDist - d;
      player.x += ((player.x - wall.x) / (d || 1)) * push;
      player.y += ((player.y - wall.y) / (d || 1)) * push;
    }
  }
  // The beacon is solid too: the player walks around it, never through it.
  if (world.beacon) {
    const blockDist = BEACON.blockRadius + PLAYER.radius;
    const d = Math.hypot(player.x - world.beacon.x, player.y - world.beacon.y);
    if (d < blockDist) {
      const push = blockDist - d;
      player.x += ((player.x - world.beacon.x) / (d || 1)) * push;
      player.y += ((player.y - world.beacon.y) / (d || 1)) * push;
    }
  }

  // Build orders from the number keys.
  if (input.build === 'campfire') buildCampfireAt(world, player.x + player.facing * 46, player.y + 30, false);
  else if (input.build === 'wall') buildWallAt(world, player.x + player.facing * 46, player.y + 30);
  else if (input.build === 'workbench') buildWorkbenchAt(world, player.x + player.facing * 46, player.y + 30);
  else if (input.build === 'torch') lightTorchAt(world, player.x + player.facing * 40, player.y + 26);

  if (input.eat) eatBerries(world);
  if (input.cook) cookMeal(world);
  if (input.eatMeal) eatMeal(world);
  if (input.refuel) refuelCampfire(world);
  if (input.reinforce) reinforceWall(world);
  if (input.shelter) buildShelter(world);
  if (input.beacon) interactBeacon(world);
  if (input.gather || input.attack) swingAxe(world, input);

  // Wolves: spawn at nightfall and whenever the pack thins out. From Night 2
  // on, one wolf of the night is an Ashfang instead of an ordinary wolf: the
  // pack never grows, it gets worse.
  if (isNight(world)) {
    const want = 2 + Math.min(4, world.day);
    if (world.wolves.length < want && world.time - (world.lastSpawn || 0) > 4) {
      world.lastSpawn = world.time;
      // Never overshoot the night's cap: a pack of 1-2 that would push past
      // `want` is trimmed, so the Ashfang replacement never grows the pack.
      const count = Math.min(1 + Math.floor(Math.random() * 2), want - world.wolves.length);
      if (world.day >= 2 && !world.ashfangSpawnedTonight) {
        world.ashfangSpawnedTonight = true;
        if (count > 1) spawnWolfPack(world, count - 1);
        spawnWolfPack(world, 1, 'ashfang');
      } else {
        spawnWolfPack(world, count);
      }
    }
  }
  for (let i = world.wolves.length - 1; i >= 0; i -= 1) {
    const wolf = world.wolves[i];
    const result = stepWolf(world, wolf, dt);
    if (result === 'slain') {
      world.wolves.splice(i, 1);
      player.wolvesSlain += 1;
      events |= EVENT_WOLF_SLAIN;
      addFloater(world, wolf.x, wolf.y - 20, '+25', '#ffd166');
      pushLog(world, 'Wolf driven off! (+25)');
    } else if (result === 'fled') {
      // Dawn broke and the wolf ran for the trees: no score, no fanfare.
      world.wolves.splice(i, 1);
    }
  }
  // Walls chewed to nothing are gone.
  for (let i = world.walls.length - 1; i >= 0; i -= 1) {
    if (world.walls[i].health <= 0) {
      world.walls.splice(i, 1);
      pushLog(world, 'A wall was smashed through!');
    } else if (world.walls[i].flash > 0) {
      world.walls[i].flash -= dt;
    }
  }

  regrowNodes(world, dt);
  burnFires(world, dt);
  burnTorches(world, dt);
  stepBeacon(world, dt, stormActive(world));
  drainHunger(world, dt);
  warmByFire(world, dt);

  for (let i = world.particles.length - 1; i >= 0; i -= 1) {
    const p = world.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) world.particles.splice(i, 1);
  }
  for (let i = world.floaters.length - 1; i >= 0; i -= 1) {
    const f = world.floaters[i];
    f.life -= dt;
    f.y -= 26 * dt;
    if (f.life <= 0) world.floaters.splice(i, 1);
  }

  if (player.health <= 0) {
    world.gameOver = true;
    events |= EVENT_GAME_OVER;
    pushLog(world, `You did not survive Day ${world.day}. Press R to try again.`);
  }
  return events;
}

/** Eat one berry: restores hunger and a little health. */
export function eatBerries(world) {
  const player = world.player;
  if (player.berries <= 0) {
    pushLog(world, 'No berries — gather them from berry bushes.');
    return false;
  }
  if (player.hunger >= PLAYER.maxHunger && player.health >= PLAYER.maxHealth) return false;
  player.berries -= 1;
  player.hunger = Math.min(PLAYER.maxHunger, player.hunger + 34);
  player.health = Math.min(PLAYER.maxHealth, player.health + 6);
  addFloater(world, player.x, player.y - 28, '+34 hunger', '#9dff8a');
  addParticles(world, player.x, player.y, '#9dff8a', 8, 40);
  return true;
}

/** The axe swing: harvests the nearest node in range, or hits the nearest wolf. */
export function swingAxe(world, input) {
  const player = world.player;
  if (player.attackCooldown > 0) return;
  player.attackCooldown = PLAYER.attackCooldown;
  player.swing = 0.22;
  const aimX = input.aimX !== undefined ? input.aimX : player.x + player.facing * 60;
  const aimY = input.aimY !== undefined ? input.aimY : player.y;

  // Wolves first: a swing that can reach a wolf always hits the wolf — unless
  // a standing wall stands between the player and the wolf.
  let bestWolf = null;
  let bestWolfDist = PLAYER.attackRange + 30;
  for (const wolf of world.wolves) {
    const d = distance(player.x, player.y, wolf.x, wolf.y);
    if (d < bestWolfDist && !wallBetween(world, player.x, player.y, wolf.x, wolf.y)) { bestWolfDist = d; bestWolf = wolf; }
  }
  if (bestWolf) {
    bestWolf.health -= PLAYER.attackDamage;
    bestWolf.flash = 0.2;
    bestWolf.x += (bestWolf.x - player.x) / (bestWolfDist || 1) * 26;
    bestWolf.y += (bestWolf.y - player.y) / (bestWolfDist || 1) * 26;
    addParticles(world, bestWolf.x, bestWolf.y, '#ff6b6b', 10, 90);
    world.shake = 0.5;
    return;
  }

  // Otherwise harvest the nearest living node the player can actually reach:
  // the node must be within the player's gather range, not just near the mouse,
  // and no standing wall may stand between the player and the node.
  const nodes = [...world.trees, ...world.rocks, ...world.bushes];
  let best = null;
  let bestDist = Infinity;
  for (const node of nodes) {
    if (node.hitsLeft <= 0) continue;
    const reach = distance(player.x, player.y, node.x, node.y);
    if (reach > PLAYER.gatherRange) continue;
    if (wallBetween(world, player.x, player.y, node.x, node.y)) continue;
    const d = distance(aimX, aimY, node.x, node.y);
    if (d < bestDist) { bestDist = d; best = node; }
  }
  if (!best) {
    // A swing at nothing still stirs the air; the player learns the range fast.
    return;
  }
  player.gatherFlash = 0.15;
  best.hitsLeft -= 1;
  if (best.kind === NODE_TREE) {
    player.wood += GATHER.treeWood;
    player.woodGathered += GATHER.treeWood;
    addFloater(world, best.x, best.y - 30, `+${GATHER.treeWood} wood`, '#ffd166');
    addParticles(world, best.x, best.y, '#8a5a2b', 8, 70);
  } else if (best.kind === NODE_ROCK) {
    player.stone += GATHER.rockStone;
    player.stoneGathered += GATHER.rockStone;
    addFloater(world, best.x, best.y - 30, `+${GATHER.rockStone} stone`, '#cfd8dc');
    addParticles(world, best.x, best.y, '#9aa5ad', 8, 70);
  } else {
    player.berries += GATHER.bushBerries;
    player.berriesGathered += GATHER.bushBerries;
    addFloater(world, best.x, best.y - 30, `+${GATHER.bushBerries} berries`, '#ff7b9c');
    addParticles(world, best.x, best.y, '#ff7b9c', 8, 70);
  }
  if (best.hitsLeft <= 0) {
    best.respawnIn = GATHER.respawnSeconds;
    pushLog(world, best.kind === NODE_TREE ? 'Tree felled — it will regrow.' : best.kind === NODE_ROCK ? 'Rock mined out — it will regrow.' : 'Bush picked clean — berries regrow.');
  }
}
