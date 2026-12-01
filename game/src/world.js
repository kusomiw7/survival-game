// The world of Emberwild: seeded terrain, resource nodes, the day-night clock,
// and the one step function that advances everything a fixed tick at a time.
import { ASHSTORM, BEACON, BOSS_NIGHT, CRAFT, FISHING, GATHER, HAZARDS, INJURY, MORALE, NIGHT_END, NIGHT_START, PLAYER, REPAIR, SHELTER, STEP, THIRST, WARMTH, WORLD_HEIGHT, WORLD_SEED_DEFAULT, WORLD_WIDTH } from './config.js';
import { C } from './palette.js';
import { deriveStream, makeSeededRandom, randomInt, shuffleList } from './random.js';
import { spawnCycleForNight, spawnWolfPack, stepProjectiles, stepWolf } from './enemies.js';
import { buildCampfireAt, buildShelter, buildWallAt, buildWorkbenchAt, isFireLit, isFireSheltered, lightTorchAt, refuelCampfire, reinforceWall, wallBetween } from './build.js';
import { interactBeacon, repairBeacon, signalComplete, stepBeacon } from './beacon.js';
import { cookFishMeal, cookMeal, eatMeal } from './cooking.js';
import { craftFishingRod, startFishing, stepFishing } from './fishing.js';
import { startDodge, startSwing, stepAttack, stepDodge } from './combat.js';
import { scatterZoneNodes, inCold, inHazard, inPoisonFog } from './zones.js';
import { spawnBoss, stepBoss } from './boss.js';
import { buildTrap, buildWatchtower, farmAction, stepFarms, stepTraps } from './base.js';
import { craftArmor, craftAxe, hideDropFor, upgradeWorkbench } from './equipment.js';
import { stepExertion } from './exertion.js';
import { addResource, bandageAction, buildWarehouse, catchSickness, depositAll, medicineAction, onAshfangSlain, startDrinking, startSleep, stepSurvival, wakeSleep, withdrawAll } from './survival.js';
import { stepTutorial, createTutorial } from './tutorial.js';
import { emitNoise, NOISE, stepNoise } from './noise.js';

export const EVENT_GAME_OVER = 1;
export const EVENT_DAY_PASSED = 2;
export const EVENT_WOLF_SLAIN = 4;

// What killed the player, for the defeat screen. damagePlayer records
// the category; starvation, poison, bleeding, freezing and thirst mark
// themselves at their damage sites.
export const DEATH_CAUSES = {
  wolf: 'Slain by wolves',
  ashfang: 'Slain by Ashfang',
  elite: 'Slain by an elite wolf',
  spitter: 'Slain by a spitter',
  burrower: 'Slain by a burrower',
  boss: 'Slain by Ashlord',
  starve: 'Starved',
  poison: 'Poisoned in the Mire',
  bleed: 'Bled out',
  freeze: 'Froze in the cold',
  thirst: 'Died of thirst',
  unknown: 'The wild took you',
};

export function deathCauseText(cause) {
  return DEATH_CAUSES[cause] || DEATH_CAUSES.unknown;
}

/** Record what just hurt the player (category only, no text). */
export function markDamage(world, cause) {
  if (world) world.lastDamageCause = cause || 'unknown';
}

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
    ores: [],
    herbs: [],
    walls: [],
    fires: [],
    torches: [],
    workbenches: [],
    wolves: [],
    boss: null,
    projectiles: [],
    projectileSeq: 0,
    watchtowers: [],
    traps: [],
    farms: [],
    beacon: null,
    // v11: warehouses (local storage) and the drink channel.
    warehouses: [],
    drinking: { active: false, elapsed: 0, healthAtStart: 0 },
    moraleBeaconNight: 0,
    lastCapLogAt: -99,
    // v12: the sound engine (null headless — every hook is a no-op
    // without it), the defeat cause, the day-transition banner, and the
    // tutorial state. None of it enters the gameplay hash.
    sound: null,
    deathCause: null,
    lastDamageCause: null,
    dayBanner: null,
    tutorial: createTutorial(),
    victory: false,
    fullVictory: false,
    // v13: the run type ('classic' or 'siege') — it enters the gameplay
    // hash only when it is not classic (see gameplayHash), so a classic
    // hash stays byte-identical to v11/v12. The counter flash is
    // presentation only (0.6s of sim time after a counterattack lands):
    // it drives the COUNTER! text, the hitstop and the heavy sound, and
    // never enters the hash. showAllControls is the Tab-folded key list
    // (input.js mirrors it here once a frame); also presentation only.
    mode: 'classic',
    counterFx: null,
    showAllControls: false,
    // Two victory milestones, independent flags: the beacon (survival
    // ending) and Ashlord's defeat (full campaign completion).
    progress: { beaconCompleted: false, ashlordDefeated: false },
    particles: [],
    floaters: [],
    log: [],
    shake: 0,
    nightAnnounced: false,
    nightStartTime: 0,
    stormWarned: false,
    wolvesSpawnedTonight: 0,
    ashfangSpawnedTonight: false,
    bossSpawnedTonight: false,
    bossRetreated: false,
    bossSpawnedAt: 0,
    bossSlainAt: 0,
    // The nightly spawn queue: the variant mix for this night (v10), built
    // at nightfall from the gameplay stream.
    spawnQueue: [],
    spawnQueueIndex: 0,
    spawnQueueNight: 0,
    gameOver: false,
    wonDay: 0,
    // Three independent seeded streams: terrain (map generation), gameplay
    // (spawns, behaviour transitions) and visual (particles, cosmetics).
    // A cosmetic change can never steer the simulation.
    rngTerrain: deriveStream(seed, 1),
    rngGame: deriveStream(seed, 2),
    rngVisual: deriveStream(seed, 3),
    visualDetail: 1,
    // v15: noise / threat-memory perception — the sequence counter is
    // gameplay (it enters the hash); the rings are presentation only.
    noiseSeq: 0,
    noiseRings: [],
    // Beacon siege state: warning window after ignition, and the last time
    // the beacon took damage (drives the off-screen attack indicator).
    siegeWarnUntil: 0,
    beaconAttackedAt: -99,
    // Fishing state (v8): one active cast at a time, its elapsed time, and
    // the player's health when the cast started (damage cancels the cast).
    fishing: { active: false, elapsed: 0, healthAtStart: 0 },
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
  // Fresh streams from the seed: a reset world replays identically.
  world.rngTerrain = deriveStream(world.seed, 1);
  world.rngGame = deriveStream(world.seed, 2);
  world.rngVisual = deriveStream(world.seed, 3);
  if (world.visualDetail === undefined) world.visualDetail = 1;
  world.siegeWarnUntil = 0;
  world.beaconAttackedAt = -99;
  // v15: a fresh run forgets every noise it ever made.
  world.noiseSeq = 0;
  world.noiseRings = [];
  // v15: a fresh run carries no pending hit-stop request (feel.js —
  // the request is presentation only, never hashed, but a stale one
  // would freeze the first frame of the new run).
  world.hitstopRequest = 0;
  const random = world.rngTerrain;
  world.time = 0;
  world.day = 1;
  world.clock = 0.08;
  world.trees = [];
  world.rocks = [];
  world.bushes = [];
  world.ores = [];
  world.herbs = [];
  world.walls = [];
  world.fires = [];
  world.torches = [];
  world.workbenches = [];
  world.wolves = [];
  world.boss = null;
  world.projectiles = [];
  world.projectileSeq = 0;
  world.watchtowers = [];
  world.traps = [];
  world.farms = [];
  world.beacon = null;
  // v11: fresh warehouses, a fresh drink channel, a fresh beacon-light
  // morale night.
  world.warehouses = [];
  world.drinking = { active: false, elapsed: 0, healthAtStart: 0 };
  world.moraleBeaconNight = 0;
  world.lastCapLogAt = -99;
  // v12: a fresh run forgets the last death and the tutorial, but keeps
  // the sound engine (it is attached once at boot, not per run).
  // v13: a fresh run is a classic run (stageQuickSiege sets 'siege'
  // after this), with no counter flash and the key list folded.
  world.deathCause = null;
  world.lastDamageCause = null;
  world.dayBanner = null;
  world.tutorial = createTutorial();
  world.victory = false;
  world.fullVictory = false;
  world.mode = 'classic';
  world.counterFx = null;
  world.showAllControls = false;
  world.progress = { beaconCompleted: false, ashlordDefeated: false };
  world.particles = [];
  world.floaters = [];
  world.log = [];
  world.shake = 0;
  world.nightAnnounced = false;
  world.nightStartTime = 0;
  world.stormWarned = false;
  world.wolvesSpawnedTonight = 0;
  world.ashfangSpawnedTonight = false;
  world.bossSpawnedTonight = false;
  world.bossRetreated = false;
  world.bossSpawnedAt = 0;
  world.bossSlainAt = 0;
  world.spawnQueue = [];
  world.spawnQueueIndex = 0;
  world.spawnQueueNight = 0;
  world.gameOver = false;
  world.wonDay = 0;
  const taken = [{ x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 }];
  // The pond is an ellipse (rx 150, ry 93), not a circle — the shoreline
  // test in fishing.js uses this exact geometry. It holds 2 fish, restocked
  // to 2 at every dawn.
  world.pond = { x: WORLD_WIDTH * 0.78, y: WORLD_HEIGHT * 0.24, radius: 150, ry: 150 * 0.62, fishStock: FISHING.stockMax };
  world.fishing = { active: false, elapsed: 0, healthAtStart: 0 };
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
  // v10 zone nodes (ore in Frost Ridge, herbs in the Mire): drawn from
  // their own per-zone streams, so the tree/rock/bush positions above
  // never move for the same seed.
  scatterZoneNodes(world);
  world.player = {
    x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 + 40,
    vx: 0, vy: 0, facing: 1, moving: false,
    health: PLAYER.maxHealth, hunger: PLAYER.maxHunger,
    wood: 0, stone: 0, berries: 0, torches: 1, meals: 0, mealsCooked: 0,
    hasRod: false, fish: 0,
    // v10 equipment and resources: the axe and armor tiers, ore, hides,
    // herbs, and cumulative exertion.
    axeTier: 'stone', armorTier: 'none', ore: 0, hides: 0, herbs: 0,
    oreGathered: 0, herbsGathered: 0,
    exertion: 0, lastStrenuousAt: -99,
    trapsTriggered: 0, farmHarvests: 0,
    // v11 survival systems: thirst (integer tick counters), warmth,
    // bleeding + first aid, sickness, fatigue + sleep, morale, skills,
    // storage. All of it is simulation state, so it all enters the
    // gameplay hash below.
    thirst: THIRST.max, thirstTicks: 0, thirstZeroTicks: 0,
    warmth: WARMTH.max,
    bleeding: false, bleedTicks: 0, bandages: INJURY.starterBandages, medicine: 0,
    sick: false, inFog: false,
    fatigue: 0, sleeping: false, sleepElapsed: 0, sleepStartFatigue: 0, sleepStartHealth: 0,
    morale: MORALE.start, moraleCooldowns: { heavy: -99, beacon: -99, lowHp: -99 },
    skillXp: { woodcutting: 0, fishing: 0, combat: 0 },
    capsHit: 0, drinksTaken: 0, sleepsTaken: 0,
    attackCooldown: 0, swing: 0, hurtFlash: 0, gatherFlash: 0,
    // Tactical combat (v9): the swing phase machine, the dodge, and the
    // counters the decisive experiment measures. All of it is simulation
    // state, so it all enters the gameplay hash below.
    attackPhase: 'idle', attackTimer: 0, attackDir: 0, attackTarget: null,
    attackHitDone: false, attackBuffer: 0,
    dodgeTimer: 0, dodgeCooldown: 0, dodgeDirX: 1, dodgeDirY: 0,
    dodges: 0, counterattacks: 0, bitesTaken: 0, biteDamage: 0, dodgeHungerSpent: 0,
    // v15: i-frames (iframes.js) — the game-time second until which
    // the player is untouchable. 0 means vulnerable. It enters the
    // hash (C segment below): a dodge changes the fight.
    invulnerableUntil: 0,
    wolvesSlain: 0, woodGathered: 0, stoneGathered: 0, berriesGathered: 0,
    builtCount: 0, daysSurvived: 0,
  };
  // The starter camp: one campfire already burning so night one is survivable.
  buildCampfireAt(world, world.player.x + 90, world.player.y - 60, true);
  pushLog(world, 'Day 1 — gather wood, stone and berries before dark.');
  return world;
}

/** Quick Siege (v13): a FIXED staged run at Day 3 dusk — the teacher's
 * "climax front-loading". No new enemy logic, no balance numbers: the
 * camp is the classic pilot's camp layout (bench 1540,960; beacon
 * 1466,990; starter fire 1390,880), the beacon is pre-built but UNLIT
 * (the player lights it at night, V, with the existing machinery), and
 * night falls in ~10s of sim time, when the existing Night 3 spawn
 * queue (Ashfang first, then the pack) and the existing siege
 * assignment (up to 2 ordinary wolves on a lit beacon) take over. The
 * staging is fully deterministic: fixed coordinates, fixed resources,
 * no RNG draws — the same seed stages the same world, and the mode +
 * the staged state enter the gameplay hash. A siege run never touches
 * the classic save (see save.js + main.js). */
export function stageQuickSiege(world) {
  resetWorld(world);
  world.mode = 'siege';
  world.day = 3;
  // Night in exactly ~10s: (0.58 - 0.4758) * 96 = 10.0s. The 12s
  // Ashstorm warning window (clock 0.455) already passed before the run
  // started, so the log warning is marked done; the banner still shows
  // while the clock sits inside the window.
  world.clock = 0.4758;
  world.stormWarned = true;
  world.lastSpawn = 0;
  const player = world.player;
  player.facing = 1;
  // Starter state — deliberately TIGHT (tuned by the adversarial
  // distribution, staging only, never the balance numbers). The fiction
  // is arriving at the camp bloodied at dusk: the player starts hurt
  // (20 HP — maxHealth, bite damage and healing rates are untouched),
  // with 8 wood (light the beacon for 4, then two stokes or repairs
  // in total), no food at all, and no bandages or meals. Stone axe
  // is the default tier; torches stay at 1.
  player.health = 20;
  player.wood = 8;
  player.stone = 12;
  player.berries = 0;
  player.meals = 0;
  player.bandages = 0;
  // The starter fire is lit but nearly dead (30s of fuel — it burns
  // 1.5x in the Ashstorm, so it dies ~20s into the night unless the
  // pilot feeds it from the same scarce wood as the beacon; 30s, not
  // 20s, so the fire is still burning at the first counter — the
  // siege shot needs a live fire for its embers).
  if (world.fires[0]) world.fires[0].fuel = 30;
  // The workbench (tier 1) and the pre-built, unlit beacon, at the
  // classic pilot's camp coordinates. The beacon starts HALF-DAMAGED
  // (60/120 HP): it has weathered the wild, and keeping it alive
  // through the siege is the fight — the pilot must repair it with the
  // same scarce wood it stokes with.
  world.workbenches.push({ x: 1540, y: 960, tier: 1 });
  world.beacon = {
    x: 1466, y: 990, health: 60, maxHealth: BEACON.maxHealth,
    lit: false, fuel: 0, maxFuel: BEACON.maxFuel,
    signal: 0, signalDone: false, flash: 0, repairCooldown: 0,
  };
  pushLog(world, 'Quick Siege — Day 3 dusk. Light the beacon (V) and hold the signal 25s!');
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
  world.floaters.push({ x, y, text, colour: colour || C.CREAM, life: 1.1 });
}

export function addParticles(world, x, y, colour, count, speed) {
  // Particle count scales with the visual detail level; the visual stream
  // supplies every random draw, so detail never touches gameplay.
  const detail = world.visualDetail === undefined ? 1 : world.visualDetail;
  const n = Math.round(count * detail);
  const random = world.rngVisual || Math.random;
  for (let i = 0; i < n; i += 1) {
    const angle = random() * Math.PI * 2;
    const power = (0.3 + random() * 0.7) * (speed || 60);
    world.particles.push({
      x, y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
      life: 0.5 + random() * 0.4, maxLife: 0.9, colour, size: 2 + random() * 3,
    });
  }
}

/** Distance between two points. */
export function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** A canonical hash of the gameplay state only: positions, health, resources,
 * structure state, wolves, the beacon, day and clock. Particles, floaters,
 * log lines and camera shake are cosmetic and never enter the hash, so a
 * different particle count must produce the same hash. Numbers are rounded
 * to 4 decimals so the hash is a stable string, not a float parade.
 *
 * v10 expands the hash: equipment (axe/armor tier, ore, hides, herbs),
 * zone nodes, crop timers, trap state, projectiles, the boss, the two
 * victory flags, exertion, and the terrain + gameplay RNG states. The
 * VISUAL stream's state is deliberately NOT hashed — a different particle
 * count must never change the gameplay hash. */
export function gameplayHash(world) {
  const r = (n) => Math.round(n * 10000) / 10000;
  const rngState = (stream) => (stream && stream.state !== undefined ? stream.state : 'x');
  const parts = [
    `t${r(world.time)}d${world.day}c${r(world.clock)}`,
    `v${world.victory ? 1 : 0}o${world.gameOver ? 1 : 0}`,
    `G${world.progress.beaconCompleted ? 1 : 0},${world.progress.ashlordDefeated ? 1 : 0},${world.fullVictory ? 1 : 0}`,
    `R${rngState(world.rngTerrain)},${rngState(world.rngGame)}`,
  ];
  // v13: the run type enters the hash — but only when it is not classic,
  // so a classic hash stays byte-identical to v11/v12 (the v12 replay
  // records reproduce exactly). A siege hash can never equal a classic
  // hash: the extra part is present. The staged start state itself
  // (day, clock, beacon, workbench, resources) is already hashed below.
  if (world.mode && world.mode !== 'classic') parts.push(`M${world.mode}`);
  const p = world.player;
  if (p) {
    parts.push(`p${r(p.x)},${r(p.y)},${r(p.health)},${r(p.hunger)},${p.wood},${p.stone},${p.berries},${p.meals},${p.torches},${p.wolvesSlain},${p.woodGathered},${p.stoneGathered},${p.berriesGathered},${p.builtCount},${r(p.attackCooldown)},${p.hasRod ? 1 : 0},${p.fish}`);
    // Combat state is gameplay: a dodge, a windup or a counterattack
    // changes the hash, while particles and shake never do.
    // v15: invulnerableUntil joins it — a dodge changes the fight.
    parts.push(`C${p.attackPhase},${r(p.attackTimer)},${r(p.attackDir)},${r(p.dodgeCooldown)},${r(p.dodgeTimer)},${r(p.dodgeDirX)},${r(p.dodgeDirY)},${p.dodges},${p.counterattacks},${p.bitesTaken},${r(p.biteDamage)},${p.dodgeHungerSpent},${r(p.invulnerableUntil || 0)}`);
    // v10 equipment + exertion: the axe and armor tiers, ore, hides,
    // herbs, and the cumulative exertion value.
    parts.push(`E${p.axeTier || 'stone'},${p.armorTier || 'none'},${p.ore},${p.hides},${p.herbs},${p.oreGathered},${p.herbsGathered},${r(p.exertion || 0)},${r(p.lastStrenuousAt || 0)},${p.trapsTriggered || 0},${p.farmHarvests || 0}`);
    // v11 survival systems: thirst (with its integer tick counters),
    // warmth, bleeding + bleed ticks, sickness + fog state, fatigue,
    // morale + its per-source cooldowns, skill XP, bandages/medicine,
    // sleep progress, cap hits, drinks/sleeps taken. The RNG state
    // itself is hashed above (R...), not just the seed.
    parts.push(`V${p.thirst ?? 100},${p.thirstTicks || 0},${p.thirstZeroTicks || 0},${r(p.warmth ?? 100)},${p.bleeding ? 1 : 0},${p.bleedTicks || 0},${p.sick ? 1 : 0},${p.inFog ? 1 : 0},${r(p.fatigue || 0)},${r(p.morale ?? 70)},${r(p.moraleCooldowns?.heavy ?? -99)},${r(p.moraleCooldowns?.beacon ?? -99)},${r(p.moraleCooldowns?.lowHp ?? -99)},${p.skillXp?.woodcutting || 0},${p.skillXp?.fishing || 0},${p.skillXp?.combat || 0},${p.bandages || 0},${p.medicine || 0},${p.sleeping ? 1 : 0},${r(p.sleepElapsed || 0)},${r(p.sleepStartFatigue || 0)},${p.capsHit || 0},${p.drinksTaken || 0},${p.sleepsTaken || 0},${r(p.walkNoiseAcc || 0)}`);
  }
  // The drink channel and the warehouse inventories are gameplay: a drink
  // in progress or a stored log changes the hash.
  if (world.drinking) parts.push(`D${world.drinking.active ? 1 : 0},${r(world.drinking.elapsed)}`);
  for (const wh of world.warehouses || []) {
    parts.push(`H${r(wh.x)},${r(wh.y)},${wh.wood},${wh.stone},${wh.berries},${wh.ore},${wh.hides}`);
  }
  // The pond stock and the cast state are gameplay: a fish caught or a cast
  // in progress changes the hash, while ripples and splashes never do.
  if (world.pond) parts.push(`P${world.pond.fishStock}`);
  // v15: the noise history is gameplay state — the event count is
  // hashed (the rings themselves are presentation only, like particles,
  // and never enter the hash).
  if (world.fishing) parts.push(`F${world.fishing.active ? 1 : 0},${r(world.fishing.elapsed)}`);
  parts.push(`N${world.noiseSeq || 0}`);
  for (const w of world.wolves) {
    parts.push(`w${r(w.x)},${r(w.y)},${r(w.health)},${w.state},${r(w.stateTime)},${w.variant},${w.siege ? 1 : 0},${r(w.attackCooldown)},${r(w.attackDir || 0)},${w.attackHitDone ? 1 : 0},${r(w.projectileCooldown || 0)},${r(w.emergeX || 0)},${r(w.emergeY || 0)},${r(w.investigateX || 0)},${r(w.investigateY || 0)},${w.prevState || '-'},${r(w.prevStateTime || 0)}`);
  }
  // Ashlord: position, health, attack state, pattern and count — the boss
  // is a separate entity, so it hashes separately from the pack.
  if (world.boss) {
    const b = world.boss;
    parts.push(`K${r(b.x)},${r(b.y)},${r(b.health)},${b.state},${r(b.stateTime)},${r(b.attackDir || 0)},${b.attackPattern || '-'},${b.attackCount},${b.attackHitDone ? 1 : 0},${r(b.attackCooldown)}`);
  }
  // Spitter projectiles: fixed-tick flight, so every coordinate matters.
  for (const pr of world.projectiles || []) {
    parts.push(`J${r(pr.x)},${r(pr.y)},${r(pr.vx)},${r(pr.vy)},${pr.damage},${pr.id}`);
  }
  for (const wall of world.walls) parts.push(`W${r(wall.x)},${r(wall.y)},${r(wall.health)},${wall.reinforced ? 1 : 0}`);
  for (const f of world.fires) parts.push(`f${r(f.x)},${r(f.y)},${r(f.fuel)},${f.dead ? 1 : 0},${f.shelter ? 1 : 0}`);
  for (const t of world.torches) parts.push(`T${r(t.x)},${r(t.y)},${r(t.life)}`);
  for (const b of world.workbenches) parts.push(`b${r(b.x)},${r(b.y)},${b.tier || 1}`);
  for (const t of world.watchtowers || []) parts.push(`A${r(t.x)},${r(t.y)}`);
  for (const t of world.traps || []) parts.push(`t${r(t.x)},${r(t.y)},${t.armed ? 1 : 0},${t.id}`);
  for (const f of world.farms || []) parts.push(`H${r(f.x)},${r(f.y)},${f.planted ? 1 : 0},${r(f.growUntil || 0)},${f.ready ? 1 : 0}`);
  const beacon = world.beacon;
  if (beacon) parts.push(`B${r(beacon.x)},${r(beacon.y)},${r(beacon.health)},${r(beacon.fuel)},${r(beacon.signal)},${beacon.lit ? 1 : 0},${beacon.signalDone ? 1 : 0}`);
  for (const list of [world.trees, world.rocks, world.bushes, world.ores || [], world.herbs || []]) {
    for (const node of list) parts.push(`n${node.kind[0]}${node.hitsLeft}`);
  }
  const s = parts.join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

/** Build tonight's spawn queue: the variant mix for the night, Ashfang
 * first, the rest shuffled from the gameplay stream. Called at nightfall,
 * so the queue exists before the first spawn of the night. The night it
 * was built for is recorded, so a missed nightfall edge (the clock already
 * at NIGHT_START when the world was made) cannot leave the night without
 * its Ashfang — see nextSpawnVariant. */
export function buildSpawnQueue(world) {
  const cycle = spawnCycleForNight(world.day);
  const rest = shuffleList(world.rngGame, cycle.slice(1));
  world.spawnQueue = [cycle[0], ...rest];
  world.spawnQueueIndex = 0;
  world.spawnQueueNight = world.day;
}

/** The next variant to spawn: the queue in order, refilled (without the
 * Ashfang — exactly one hunts each night) when it empties. If the queue
 * was never built for THIS night (a missed nightfall edge), build the full
 * queue first — the Ashfang must not be silently lost. */
export function nextSpawnVariant(world) {
  if (world.spawnQueueNight !== world.day) {
    buildSpawnQueue(world);
  } else if (!world.spawnQueue || world.spawnQueueIndex >= world.spawnQueue.length) {
    const cycle = spawnCycleForNight(world.day).filter((v) => v !== 'ashfang');
    world.spawnQueue = shuffleList(world.rngGame, cycle);
    world.spawnQueueIndex = 0;
  }
  const variant = world.spawnQueue[world.spawnQueueIndex];
  world.spawnQueueIndex += 1;
  return variant;
}

/** The Beacon Siege assignment: while the beacon burns, the nearest ordinary
 * wolves inside 560px are assigned to the siege, at most 2. Assignment never
 * spawns anything — it only re-targets wolves that already exist. When the
 * beacon goes out or is destroyed, every siege flag clears. */
export function assignSiegeWolves(world) {
  const beacon = world.beacon;
  const lit = !!beacon && beacon.lit === true && beacon.fuel > 0;
  if (!lit) {
    for (const wolf of world.wolves) wolf.siege = false;
    return;
  }
  let assigned = 0;
  for (const wolf of world.wolves) {
    if (wolf.variant === 'wolf' && wolf.siege) assigned += 1;
  }
  while (assigned < 2) {
    let best = null;
    let bestDist = 560;
    for (const wolf of world.wolves) {
      if (wolf.variant !== 'wolf' || wolf.siege) continue;
      const d = Math.hypot(wolf.x - beacon.x, wolf.y - beacon.y);
      if (d < bestDist) { bestDist = d; best = wolf; }
    }
    if (!best) break;
    best.siege = true;
    assigned += 1;
  }
}

function regrowNodes(world, dt) {
  for (const list of [world.trees, world.rocks, world.bushes, world.ores || [], world.herbs || []]) {
    for (const node of list) {
      // v13: the gather hit flash (white, 2 frames of peak + a scale
      // pop in the renderer) decays here, next to the other per-node
      // timers. It is presentation only — the hash reads hitsLeft alone.
      if (node.flash > 0) node.flash -= dt;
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
    if (world.rngVisual() < dt * 6) {
      world.particles.push({
        x: fire.x + (world.rngVisual() - 0.5) * 14, y: fire.y - 6,
        vx: (world.rngVisual() - 0.5) * 12, vy: -28 - world.rngVisual() * 22,
        life: 0.6 + world.rngVisual() * 0.4, maxLife: 1, colour: C.GOLD, size: 2 + world.rngVisual() * 3,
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
    world.bossSpawnedTonight = false;
    world.nightAnnounced = false;
    world.stormWarned = false;
    // v12: the day-transition banner — a big "DAY N" that fades over 3s.
    // Visual only, never in the hash.
    world.dayBanner = { day: world.day, until: world.time + 3 };
    // Dawn restocks the pond to 2 fish, once per new day.
    world.pond.fishStock = FISHING.stockMax;
    // Two victory milestones, independent flags:
    // - Ashlord defeated + alive at dawn = the full campaign is won.
    // - A completed signal + a standing beacon + a living player at dawn
    //   = the beacon (survival) ending. The signal is spent, so the
    //   objective can be earned again on a later night; the win screen
    //   offers to keep surviving — and to prepare for Night 5.
    // The boss flag takes precedence when both are true on the same dawn.
    if (world.player.health > 0) {
      const wasVictory = world.victory;
      if (world.progress.ashlordDefeated) {
        world.victory = true;
        world.fullVictory = true;
        world.wonDay = world.day - 1;
        pushLog(world, 'Dawn breaks on a world without Ashlord — the campaign is won!');
      } else if (signalComplete(world)) {
        world.beacon.signalDone = false;
        world.beacon.signal = 0;
        world.victory = true;
        world.wonDay = world.day - 1;
        world.progress.beaconCompleted = true;
        pushLog(world, 'Dawn breaks on the signal — you did it!');
      }
      // v12: the victory fanfare, once per win (not once per dawn in
      // endless mode — the flag flips back to false when the player
      // chooses to keep surviving).
      if (!wasVictory && world.victory && world.sound) world.sound.play('victory', world.time);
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
    // Nightfall: build tonight's spawn queue (the variant mix).
    buildSpawnQueue(world);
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
  // Frost Ridge cold: hunger drains 1.5x in the mountains — UNLESS warmth
  // is 0, in which case the cold penalty is REPLACED (never multiplied):
  // the hunger drain stays normal and freezing costs HP instead (see
  // stepSurvival). Multiplicative stacking (1.5x cold x freezing) is forbidden.
  const cold = inCold(player.x, player.y)
    ? ((player.warmth ?? 100) <= 0 ? 1 : HAZARDS.coldHungerMultiplier) : 1;
  player.hunger = Math.max(0, player.hunger - drain * storm * cold * dt);
  if (player.hunger <= 0) {
    player.health = Math.max(0, player.health - PLAYER.starveDamagePerSecond * dt);
    markDamage(world, 'starve');
    if (world.rngVisual() < dt * 0.5) pushLog(world, 'You are starving — eat berries (F)!');
  }
}

/** Zone hazards, one tick: deep-Mire poison fog drains 1 HP/s. Cold has
 * no direct HP cost — it drains hunger (see drainHunger). Neither is
 * reduced by armor: they are environmental, not combat. */
function stepHazards(world, dt) {
  const player = world.player;
  if (player.health <= 0) return;
  if (inPoisonFog(player.x, player.y)) {
    player.health = Math.max(0, player.health - HAZARDS.poisonDamagePerSecond * dt);
    markDamage(world, 'poison');
    if (world.rngVisual() < dt * 0.5) pushLog(world, 'Poison fog burns your lungs — get out of the deep Mire!');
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
  if (player.dodgeCooldown > 0) player.dodgeCooldown -= dt;
  if (player.swing > 0) player.swing -= dt;
  if (player.hurtFlash > 0) player.hurtFlash -= dt;
  if (player.gatherFlash > 0) player.gatherFlash -= dt;
  if (world.shake > 0) world.shake = Math.max(0, world.shake - dt * 3);

  // Combat phase machine: the windup resolves into a hit, the recovery
  // runs out, and a buffered press fires the moment the swing is ready
  // again. It runs before the frame's swing input, so a swing started
  // this tick runs its full windup.
  stepAttack(world, dt, input);
  // Dodge (Space one-shot): it replaces this tick's movement, and it
  // cancels a fishing cast and any attack windup in progress.
  if (input.dodge) startDodge(world, input);

  // Movement: input.mx/my are -1..1 axes, clamped to the world edge.
  // A dodge in progress owns the movement instead of the keys.
  // Sleeping (v11): any movement / attack / gather / dodge input wakes
  // the sleeper; while asleep the keys do nothing.
  if (player.sleeping && (input.mx !== 0 || input.my !== 0 || input.gather || input.attack || input.dodge)) {
    wakeSleep(world, 'You wake up.');
  }
  const sleeping = player.sleeping === true;
  const dodging = player.dodgeTimer > 0;
  const moving = !dodging && !sleeping && (input.mx !== 0 || input.my !== 0);
  player.moving = moving || dodging;
  if (dodging) {
    stepDodge(world, dt);
  } else if (moving) {
    const length = Math.hypot(input.mx, input.my) || 1;
    player.x += (input.mx / length) * PLAYER.speed * dt;
    player.y += (input.my / length) * PLAYER.speed * dt;
    player.x = Math.max(24, Math.min(WORLD_WIDTH - 24, player.x));
    player.y = Math.max(24, Math.min(WORLD_HEIGHT - 24, player.y));
    if (input.mx !== 0) player.facing = input.mx > 0 ? 1 : -1;
    // v15: walking is audible — a footstep every 60px travelled,
    // carrying 20px. The counter is hashed, so the footstep schedule
    // is deterministic.
    player.walkNoiseAcc = (player.walkNoiseAcc || 0) + PLAYER.speed * dt;
    if (player.walkNoiseAcc >= NOISE.walkStepPx) {
      player.walkNoiseAcc -= NOISE.walkStepPx;
      emitNoise(world, player.x, player.y, NOISE.walk, 'walk');
    }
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

  // Build orders from the number keys. Every successful construction
  // plays the build knock (v12); a failed one (too poor, too close)
  // plays nothing — the note in the log is the feedback.
  let built = false;
  if (input.build === 'campfire') built = buildCampfireAt(world, player.x + player.facing * 46, player.y + 30, false) === true;
  else if (input.build === 'wall') built = buildWallAt(world, player.x + player.facing * 46, player.y + 30) === true;
  else if (input.build === 'workbench') built = buildWorkbenchAt(world, player.x + player.facing * 46, player.y + 30) === true;
  else if (input.build === 'torch') built = lightTorchAt(world, player.x + player.facing * 40, player.y + 26) === true;
  else if (input.build === 'warehouse') built = buildWarehouse(world) === true;
  if (built && world.sound) world.sound.play('build', world.time);

  if (input.eat && eatBerries(world) && world.sound) world.sound.play('eat', world.time);
  if (input.cook && cookMeal(world) && world.sound) world.sound.play('cook', world.time);
  if (input.eatMeal && eatMeal(world) && world.sound) world.sound.play('eat', world.time);
  if (input.refuel && refuelCampfire(world) && world.sound) world.sound.play('stoke', world.time);
  if (input.reinforce && reinforceWall(world) && world.sound) world.sound.play('repair', world.time);
  if (input.shelter && buildShelter(world) && world.sound) world.sound.play('build', world.time);
  if (input.beacon) {
    // The V key is context-sensitive: build, light or stoke — the sound
    // names which one just happened.
    const hadBeacon = !!world.beacon;
    const wasLit = !!(world.beacon && world.beacon.lit);
    if (interactBeacon(world) && world.sound) {
      world.sound.play(!hadBeacon ? 'build' : !wasLit ? 'beacon' : 'stoke', world.time);
    }
  }
  if (input.repair && repairBeacon(world) && world.sound) world.sound.play('repair', world.time);
  if (input.craftRod && craftFishingRod(world) && world.sound) world.sound.play('build', world.time);
  if (input.fish) startFishing(world);
  if (input.cookFish && cookFishMeal(world) && world.sound) world.sound.play('cook', world.time);
  if (input.upgradeBench && upgradeWorkbench(world) && world.sound) world.sound.play('build', world.time);
  if (input.craftAxe && craftAxe(world) && world.sound) world.sound.play('build', world.time);
  if (input.craftArmor && craftArmor(world) && world.sound) world.sound.play('build', world.time);
  if (input.buildWatchtower && buildWatchtower(world) && world.sound) world.sound.play('build', world.time);
  if (input.buildTrap && buildTrap(world) && world.sound) world.sound.play('build', world.time);
  if (input.farm && farmAction(world) && world.sound) world.sound.play('build', world.time);
  // v11 one-shots: drink (T), sleep (N), bandage (I), medicine (M),
  // warehouse deposit (Y) / withdraw (P). The drink/sleep completion
  // sounds fire in survival.js; bandage/medicine play 'heal' here.
  if (input.drink) startDrinking(world);
  if (input.sleep) startSleep(world);
  if (input.bandage && bandageAction(world) && world.sound) world.sound.play('heal', world.time);
  if (input.medicine && medicineAction(world) && world.sound) world.sound.play('heal', world.time);
  if (input.deposit && depositAll(world) && world.sound) world.sound.play('pickup', world.time);
  if (input.withdraw && withdrawAll(world) && world.sound) world.sound.play('pickup', world.time);
  if (input.gather || input.attack) startSwing(world, input);

  // Cumulative exertion (v10): recovery only runs while the player is
  // stationary and inactive; attacking, gathering, dodging, fishing, and
  // walking through a hazard all block it. The call sits after the
  // input handling, so this tick's actions are visible to it.
  {
    const active = player.attackPhase !== 'idle' || player.dodgeTimer > 0
      || (world.fishing && world.fishing.active) || input.gather || input.attack || input.dodge;
    stepExertion(world, dt, { moving: player.moving, active, inHazard: inHazard(player.x, player.y) });
  }

  // Wolves: spawn at nightfall and whenever the pack thins out. The pack
  // never grows — the nightly spawn QUEUE decides the mix, and the new
  // enemies replace ordinary wolves inside it: an elite from Night 3, a
  // spitter from Night 4, a burrower from Night 5, one Ashfang per night
  // from Night 2 on.
  if (isNight(world)) {
    // Ashlord (Night 5+): one active at most, and a retreated encounter
    // retries on a later night — the boss is not part of the pack cap.
    if (world.day >= BOSS_NIGHT && !world.boss && !world.progress.ashlordDefeated && !world.bossSpawnedTonight) {
      spawnBoss(world);
    }
    const want = 2 + Math.min(4, world.day);
    if (world.wolves.length < want && world.time - (world.lastSpawn || 0) > 4) {
      world.lastSpawn = world.time;
      // Never overshoot the night's cap: a pack of 1-2 that would push past
      // `want` is trimmed, so the new variants never grow the pack.
      const count = Math.min(1 + Math.floor(world.rngGame() * 2), want - world.wolves.length);
      for (let i = 0; i < count; i += 1) {
        const variant = nextSpawnVariant(world);
        if (variant === 'ashfang') world.ashfangSpawnedTonight = true;
        spawnWolfPack(world, 1, variant);
      }
    }
  }
  // The Beacon Siege: while the beacon burns, up to 2 ordinary wolves are
  // assigned to it; assignment happens before the wolves step, so a newly
  // assigned wolf acts as a siege wolf on the same tick.
  assignSiegeWolves(world);
  for (let i = world.wolves.length - 1; i >= 0; i -= 1) {
    const wolf = world.wolves[i];
    const result = stepWolf(world, wolf, dt);
    if (result === 'slain') {
      world.wolves.splice(i, 1);
      player.wolvesSlain += 1;
      // Deterministic hide drops (v10): every slain wolf leaves a hide,
      // no roll — an Ashfang leaves two. v11: hides pass through the
      // personal cap (50), and slaying an Ashfang raises morale (+10).
      addResource(world, 'hides', hideDropFor(wolf.variant));
      if (wolf.variant === 'ashfang') onAshfangSlain(world);
      events |= EVENT_WOLF_SLAIN;
      addFloater(world, wolf.x, wolf.y - 20, '+25', C.GOLD);
      pushLog(world, 'Wolf driven off! (+25)');
    } else if (result === 'fled') {
      // Dawn broke and the wolf ran for the trees: no score, no fanfare.
      world.wolves.splice(i, 1);
    }
  }
  // Ashlord (v10): the boss steps on its own machine. A slain boss sets
  // the defeat flag; a retreated boss retries on a later night. The boss
  // is stepped AFTER the pack, so a killing blow from the player (which
  // resolves earlier in the tick) is processed first — see boss.js.
  if (world.boss) {
    const bossResult = stepBoss(world, dt);
    if (bossResult === 'slain') {
      events |= EVENT_WOLF_SLAIN;
      addFloater(world, player.x, player.y - 40, 'ASHLORD SLAIN!', C.EMBER);
    }
  }
  // Spitter projectiles: fixed-tick flight, wall collision, player hits.
  stepProjectiles(world, dt);
  // Traps: atomic activation, in stable order.
  stepTraps(world);
  // Farm plots: a planted plot whose deadline passed is ready to harvest.
  stepFarms(world);
  // Walls chewed to nothing are gone.
  for (let i = world.walls.length - 1; i >= 0; i -= 1) {
    if (world.walls[i].health <= 0) {
      world.walls.splice(i, 1);
      pushLog(world, 'A wall was smashed through!');
    } else if (world.walls[i].flash > 0) {
      world.walls[i].flash -= dt;
    }
  }
  // Fishing runs after the wolves step, so a bite that lands this tick
  // cancels the cast on the same tick instead of one tick late.
  stepFishing(world, dt, input);

  regrowNodes(world, dt);
  burnFires(world, dt);
  burnTorches(world, dt);
  stepBeacon(world, dt, stormActive(world));
  stepHazards(world, dt);
  drainHunger(world, dt);
  warmByFire(world, dt);
  // v11 survival systems (thirst, warmth, sleep, bleeding, sickness):
  // runs last so every HP change this tick is already visible to the
  // sleep interrupt and the drink cancel.
  stepSurvival(world, dt, input);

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
  // v15: the noise rings fade (visual only — rings never enter the hash).
  stepNoise(world, dt);

  // v12: the tutorial watches for firsts (pure reads — no RNG, no hash
  // impact) and the defeat screen records its cause exactly once, on
  // the tick health reaches zero. stepWorld returns early once
  // gameOver is set, so the fanfare cannot fire twice.
  stepTutorial(world);

  if (player.health <= 0) {
    world.gameOver = true;
    world.deathCause = world.lastDamageCause || 'unknown';
    if (world.sound) world.sound.play('defeat', world.time);
    events |= EVENT_GAME_OVER;
    pushLog(world, `You did not survive Day ${world.day}. Press R to try again.`);
  }
  return events;
}

/** Eat one berry — or, with no berries, one herb from the Mire: restores
 * hunger and a little health. Herbs are the weaker food (+12 hunger,
 * +8 HP); a berry is always eaten first. */
export function eatBerries(world) {
  const player = world.player;
  if (player.berries > 0) {
    if (player.hunger >= PLAYER.maxHunger && player.health >= PLAYER.maxHealth) return false;
    player.berries -= 1;
    player.hunger = Math.min(PLAYER.maxHunger, player.hunger + 34);
    player.health = Math.min(PLAYER.maxHealth, player.health + 6);
    addFloater(world, player.x, player.y - 28, '+34 hunger', C.OLIVE);
    addParticles(world, player.x, player.y, C.OLIVE, 8, 40);
    return true;
  }
  if (player.herbs > 0) {
    if (player.hunger >= PLAYER.maxHunger && player.health >= PLAYER.maxHealth) return false;
    player.herbs -= 1;
    player.hunger = Math.min(PLAYER.maxHunger, player.hunger + 12);
    player.health = Math.min(PLAYER.maxHealth, player.health + 8);
    addFloater(world, player.x, player.y - 28, '+12 hunger', C.OLIVE);
    addParticles(world, player.x, player.y, C.OLIVE, 8, 40);
    return true;
  }
  // Raw fish, the last resort: +20 hunger, but uncooked fish is
  // contaminated — eating it always makes the player sick (v11: sickness
  // is event-based, and this is one of its two events). Cook it (K) instead.
  if (player.fish > 0) {
    if (player.hunger >= PLAYER.maxHunger && player.health >= PLAYER.maxHealth) return false;
    player.fish -= 1;
    player.hunger = Math.min(PLAYER.maxHunger, player.hunger + 20);
    addFloater(world, player.x, player.y - 28, '+20 hunger', C.STEEL_BLUE);
    addParticles(world, player.x, player.y, C.STEEL_BLUE, 8, 40);
    catchSickness(world, 'fish');
    return true;
  }
  pushLog(world, 'No berries — gather them from berry bushes.');
  return false;
}

/** The axe swing: combat or gather, decided in combat.js (v9). Kept
 * exported for the old tests, which call it directly. */
export function swingAxe(world, input) {
  startSwing(world, input);
}
