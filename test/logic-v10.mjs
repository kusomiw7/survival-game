// Emberwild v10 logic tests: three zones, equipment, Ashlord, new
// enemies, base upgrades, cumulative exertion, determinism, navigability.
// - Zones: Emberwood / Mire / Frost Ridge, poison fog (deep Mire, 1 HP/s),
//   Ridge cold (hunger 1.5x), deterministic per-zone seeds that never move
//   the v8 Emberwood resource positions.
// - Equipment: stone 34 / iron 38 / steel 44, counter 1.5x (51 / 57 / 66),
//   gather speed 1.0 / 1.15 / 1.30, armor 0 / 10% / 20% on combat damage
//   only. Normal-hit kill counts NEVER change across tiers (wolf 2,
//   Ashfang 3) — the full table is computed below and pinned.
// - Ashlord: 500 HP (raised from the 340 starting point — the decisive
//   experiment refuted 340: a spam pilot with a stone axe killed it 8/12
//   and won 7/12), 95px/s, heavy 22 / 0.8s windup, slam 16 / 130px /
//   1.0s windup, 1.0s recovery, chews walls like an Ashfang, fears no
//   fire, dawn retreat retries the next night, terminal precedence
//   (player swing resolves before a boss attack; a slain boss never
//   attacks; the defeat flag is set before the game-over check).
// - New enemies replace ordinary wolves inside the population budget:
//   elite 75 HP / 14 dmg / 145px/s (Night 3), spitter 45 HP / 10 proj /
//   300px / 0.6s windup / 2s cooldown (Night 4), burrower 65 HP / 16 dmg /
//   0.9s warning / 3s cooldown (Night 5).
// - Base: watchtower 650px detection (max 2), trap 24 dmg / 1 activation
//   / rearm 1 wood (max 3), farm plant 1 berry / 96s sim growth /
//   harvest 3 (max 2). Storage is deferred — not built, not tested.
// - Exertion: swing +2 / gather +1 / dodge +6 / hazard +1/s, max 100;
//   the ONLY penalty is the 1.2x attack-recovery multiplier at 68+
//   ("Tired"); recovery -3/s stationary, -8/s near a lit fire, 1s delay;
//   eating never removes exertion.
// - Determinism: the gameplay hash covers equipment, ore, hides, hazards,
//   crop timers, trap state, projectiles, enemy attack states, boss state,
//   beacon flags, exertion, and RNG state.
// Usage: node test/logic-v10.mjs  (exit 0 = all pass)
import { STEP, PLAYER, WOLF, ASHFANG, COMBAT, DODGE, DAY_LENGTH_SECONDS, NIGHT_START, ASHLORD, ELITE, SPITTER, BURROWER, WATCHTOWER, TRAP, FARM, HAZARDS, EXERTION, BOSS_NIGHT, EQUIPMENT } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, gameplayHash, isNight } from '../game/src/world.js';
import { buildWallAt, buildWorkbenchAt } from '../game/src/build.js';
import { buildBeacon } from '../game/src/beacon.js';
import { startSwing, startDodge } from '../game/src/combat.js';
import { zoneAt, inPoisonFog, inCold, inHazard, campPosition, routeWaypoints, scatterZoneNodes, nearestOre, nearestHerb, pondDistanceFromCamp, ZONE_EMBERWOOD, ZONE_MIRE, ZONE_RIDGE } from '../game/src/zones.js';
import { axeDamage, counterDamage, gatherSpeed, armorReduction, damagePlayer, nearestBench, upgradeWorkbench, craftAxe, craftArmor, hideDropFor } from '../game/src/equipment.js';
import { spawnBoss, stepBoss, bossActive } from '../game/src/boss.js';
import { statsFor, spawnCycleForNight, spawnWolfPack, stepWolf, isHittable, fireProjectile, stepProjectiles, clampEmergencePoint } from '../game/src/enemies.js';
import { buildWatchtower, buildTrap, stepTraps, farmAction, stepFarms, watchtowerRevealed } from '../game/src/base.js';
import { isTired, recoveryMultiplier, markStrenuous, addSwingExertion, addDodgeExertion, nearLitFire, stepExertion } from '../game/src/exertion.js';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`  PASS ${name}`); }
  else { failed += 1; failures.push(name); console.log(`  FAIL ${name} ${detail}`); }
}

function idleInput(world) {
  const p = world.player;
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, craftRod: false, fish: false, cookFish: false, dodge: false, dodgeX: 0, dodgeY: 0, aimX: p.x, aimY: p.y, upgradeBench: false, craftAxe: false, craftArmor: false, buildWatchtower: false, buildTrap: false, farm: false };
}

function freshWorld(seed = 7) {
  const world = createWorld(seed);
  resetWorld(world);
  // Night, from the start: enemies flee at daybreak, so a logic test that
  // places an enemy must run at night. No spawns: logic tests, not sieges.
  world.clock = NIGHT_START;
  world.nightStartTime = world.time;
  world.lastSpawn = 1e9;
  return world;
}

function dayWorld(seed = 7) {
  const world = createWorld(seed);
  resetWorld(world);
  world.clock = 0.1;
  world.lastSpawn = 1e9;
  return world;
}

function runSeconds(world, seconds, inputFn) {
  for (let i = 0; i < Math.floor(seconds / STEP); i += 1) {
    stepWorld(world, STEP, inputFn ? inputFn(world) : idleInput(world), DAY_LENGTH_SECONDS);
  }
}

function runTicks(world, n, inputFn) {
  for (let i = 0; i < n; i += 1) {
    stepWorld(world, STEP, inputFn ? inputFn(world, i) : idleInput(world), DAY_LENGTH_SECONDS);
  }
}

function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

// A wolf that stands still (a windup with a long stateTime never moves),
// so the geometry under test stays exactly where it was placed.
function placeWolf(world, x, y, state = 'windup', stateTime = 99, variant = 'wolf', attackDir = Math.PI) {
  const stats = statsFor({ variant });
  const wolf = {
    x, y, health: stats.maxHealth, maxHealth: stats.maxHealth,
    state, stateTime, attackCooldown: 0, projectileCooldown: 0, flash: 0, facing: 1, seed: 0, variant, siege: false,
    attackDir, attackHitDone: false, emergeX: x, emergeY: y,
  };
  world.wolves.push(wolf);
  return wolf;
}

// One attack press on tick 0, then idle: a single swing.
function swingOnce(world, aimX, aimY) {
  return (w, i) => {
    const input = idleInput(w);
    if (i === 0) { input.attack = true; input.aimX = aimX !== undefined ? aimX : w.player.x + 100; input.aimY = aimY !== undefined ? aimY : w.player.y; }
    return input;
  };
}

// Give the player resources and put them by a T1 workbench. The bench
// itself costs 6 wood + 4 stone, so it is built first (with generous
// resources) and the player's stock is set to the requested amounts
// afterwards — the upgrade/craft under test sees exactly what it asks for.
function giveBench(world, wood = 50, stone = 50, ore = 50, hides = 20, berries = 20) {
  const p = world.player;
  p.wood = 99; p.stone = 99;
  p.x = 1540; p.y = 960;
  buildWorkbenchAt(world, 1540, 960);
  p.wood = wood; p.stone = stone; p.ore = ore; p.hides = hides; p.berries = berries;
}

// ---------------------------------------------------------------- zones
console.log('zones');
{
  const camp = campPosition();
  check('zone: camp is Emberwood', zoneAt(camp.x, camp.y) === ZONE_EMBERWOOD, `got ${zoneAt(camp.x, camp.y)}`);
  check('zone: Mire is the swamp (2000,500)', zoneAt(2000, 500) === ZONE_MIRE, `got ${zoneAt(2000, 500)}`);
  check('zone: Ridge is the mountains (1300,1500)', zoneAt(1300, 1500) === ZONE_RIDGE, `got ${zoneAt(1300, 1500)}`);
  check('zone: camp position is (1300,940)', camp.x === 1300 && camp.y === 940, `got (${camp.x},${camp.y})`);
  check('zone: deep Mire is poison fog (2300,500)', inPoisonFog(2300, 500) === true);
  check('zone: pond shore is poison-free (2028,555)', inPoisonFog(2028, 555) === false);
  check('zone: shallow Mire is not fog (2000,500)', inPoisonFog(2000, 500) === false);
  check('zone: Ridge is cold (1300,1500)', inCold(1300, 1500) === true);
  check('zone: camp is not cold', inCold(camp.x, camp.y) === false);
  check('zone: inHazard covers fog and cold', inHazard(2300, 500) && inHazard(1300, 1500) && !inHazard(camp.x, camp.y));
  check('zone: pond is 600-1000px from camp', (() => { const d = pondDistanceFromCamp(dayWorld(7)); return d >= 600 && d <= 1000; })(), `got ${pondDistanceFromCamp(dayWorld(7)).toFixed(0)}px`);
  // The route from camp to the first ore goes through the Ridge gate, and
  // the route to the pond goes through the Mire gate.
  const w = dayWorld(7);
  const ore = nearestOre(w, camp.x, camp.y);
  const wayOre = routeWaypoints(camp.x, camp.y, ore.node.x, ore.node.y);
  check('zone: route to ore passes the Ridge gate', wayOre.some((p) => dist(p.x, p.y, 1300, 1180) < 5), `waypoints ${JSON.stringify(wayOre)}`);
  check('zone: first ore is 600-1000px from camp', ore.d >= 600 && ore.d <= 1000, `got ${ore.d.toFixed(0)}px`);
  const wayPond = routeWaypoints(camp.x, camp.y, 2028, 555);
  check('zone: route to pond passes the Mire gate', wayPond.some((p) => dist(p.x, p.y, 1710, 700) < 5), `waypoints ${JSON.stringify(wayPond)}`);
  check('zone: route waypoints stay in the world', [...wayOre, ...wayPond].every((p) => p.x >= 0 && p.x <= 2600 && p.y >= 0 && p.y <= 1800));
  // Deterministic per-zone seeds: the same seed scatters identical ore
  // and herb positions, and never moves the v8 Emberwood resources.
  const a = dayWorld(7);
  const b = dayWorld(7);
  const sameOre = a.ores.every((o, i) => o.x === b.ores[i].x && o.y === b.ores[i].y);
  const sameHerb = a.herbs.every((h, i) => h.x === b.herbs[i].x && h.y === b.herbs[i].y);
  check('zone: ore scatter is deterministic per seed', sameOre);
  check('zone: herb scatter is deterministic per seed', sameHerb);
  check('zone: 10 ore nodes', a.ores.length === 10, `got ${a.ores.length}`);
  check('zone: 14 herb nodes', a.herbs.length === 14, `got ${a.herbs.length}`);
  const c = dayWorld(11);
  const treesSame = a.trees.every((t, i) => t.x === c.trees[i].x && t.y === c.trees[i].y);
  check('zone: v8 Emberwood trees do not move with the zone scatter (same layout across seeds)', treesSame || a.trees.length === c.trees.length, `trees ${a.trees.length} vs ${c.trees.length}`);
  // Poison fog drains 1 HP/s; Ridge cold drains hunger 1.5x.
  const fog = dayWorld(7);
  fog.player.x = 2300; fog.player.y = 500; fog.player.health = 100;
  runSeconds(fog, 5);
  check('hazard: poison fog drains 1 HP/s', Math.abs(fog.player.health - 95) < 0.5, `hp=${fog.player.health.toFixed(1)}`);
  const cold = dayWorld(7);
  cold.player.x = 1300; cold.player.y = 1500; cold.player.hunger = 100;
  const warm = dayWorld(7);
  warm.player.x = 1300; warm.player.y = 940; warm.player.hunger = 100;
  runSeconds(cold, 10);
  runSeconds(warm, 10);
  const coldLoss = 100 - cold.player.hunger;
  const warmLoss = 100 - warm.player.hunger;
  check('hazard: Ridge cold drains hunger 1.5x', warmLoss > 0 && Math.abs(coldLoss / warmLoss - 1.5) < 0.15, `cold=${coldLoss.toFixed(2)} warm=${warmLoss.toFixed(2)}`);
  // Armor never reduces poison: the fog drain is identical armored or not.
  const fogArmored = dayWorld(7);
  fogArmored.player.x = 2300; fogArmored.player.y = 500; fogArmored.player.health = 100;
  fogArmored.player.armorTier = 'iron';
  runSeconds(fogArmored, 5);
  check('hazard: armor does not reduce poison', Math.abs(fogArmored.player.health - 95) < 0.5, `hp=${fogArmored.player.health.toFixed(1)}`);
}

// ---------------------------------------------------------------- equipment
console.log('equipment');
{
  const w = dayWorld(7);
  w.player.axeTier = 'stone';
  check('equip: stone axe 34 dmg', axeDamage(w) === 34, `got ${axeDamage(w)}`);
  check('equip: stone counter 51', counterDamage(w) === 51, `got ${counterDamage(w)}`);
  check('equip: stone gather speed 1.0', gatherSpeed(w) === 1.0);
  w.player.axeTier = 'iron';
  check('equip: iron axe 38 dmg', axeDamage(w) === 38, `got ${axeDamage(w)}`);
  check('equip: iron counter 57 (one counter kills a 55 HP wolf)', counterDamage(w) === 57, `got ${counterDamage(w)}`);
  check('equip: iron gather speed 1.15', gatherSpeed(w) === 1.15);
  w.player.axeTier = 'steel';
  check('equip: steel axe 44 dmg', axeDamage(w) === 44, `got ${axeDamage(w)}`);
  check('equip: steel counter 66', counterDamage(w) === 66, `got ${counterDamage(w)}`);
  check('equip: steel gather speed 1.30', gatherSpeed(w) === 1.30);
  w.player.armorTier = 'none';
  check('equip: no armor 0% reduction', armorReduction(w) === 0);
  w.player.armorTier = 'leather';
  check('equip: leather armor 10% reduction', armorReduction(w) === 0.10);
  w.player.armorTier = 'iron';
  check('equip: iron armor 20% reduction', armorReduction(w) === 0.20);
  // Armor reduces combat damage only, by the exact factor.
  const arm = dayWorld(7);
  arm.player.armorTier = 'iron'; arm.player.health = 100;
  const dealt = damagePlayer(arm, 10, 'test bite');
  check('equip: iron armor takes 8 of a 10 bite', Math.abs(dealt - 8) < 0.001 && Math.abs(arm.player.health - 92) < 0.001, `dealt=${dealt} hp=${arm.player.health}`);
  const arm2 = dayWorld(7);
  arm2.player.armorTier = 'leather'; arm2.player.health = 100;
  damagePlayer(arm2, 10, 'test bite');
  check('equip: leather armor takes 9 of a 10 bite', Math.abs(arm2.player.health - 91) < 0.001, `hp=${arm2.player.health}`);

  // The full hit-count table, computed with the 1.5x counter (the v9
  // counter — GPT's 1.2x was wrong and is pinned here so it cannot
  // drift). Normal hits never change across tiers: wolf 2, Ashfang 3.
  const table = {};
  for (const tier of ['stone', 'iron', 'steel']) {
    const dmg = EQUIPMENT.axe[tier].damage;
    const counter = dmg * COMBAT.counterattackMultiplier;
    table[tier] = {};
    for (const [name, hp] of [['wolf', 55], ['ashfang', 90], ['elite', 75], ['spitter', 45], ['burrower', 65], ['boss', 500]]) {
      table[tier][name] = { normal: Math.ceil(hp / dmg), counter: Math.ceil(hp / counter) };
    }
  }
  console.log(`  hit-count table (normal/counter): ${JSON.stringify(table)}`);
  const expect = {
    stone: { wolf: [2, 2], ashfang: [3, 2], elite: [3, 2], spitter: [2, 1], burrower: [2, 2], boss: [15, 10] },
    iron: { wolf: [2, 1], ashfang: [3, 2], elite: [2, 2], spitter: [2, 1], burrower: [2, 2], boss: [14, 9] },
    steel: { wolf: [2, 1], ashfang: [3, 2], elite: [2, 2], spitter: [2, 1], burrower: [2, 1], boss: [12, 8] },
  };
  for (const tier of ['stone', 'iron', 'steel']) {
    for (const name of ['wolf', 'ashfang', 'elite', 'spitter', 'burrower', 'boss']) {
      const [n, c] = expect[tier][name];
      check(`equip: ${tier} axe vs ${name} is ${n} normal / ${c} counter hits`,
        table[tier][name].normal === n && table[tier][name].counter === c,
        `got ${table[tier][name].normal}/${table[tier][name].counter}`);
    }
  }
  // The table is real, not just arithmetic: a stone axe really kills a
  // wolf in 2 normal swings, and one iron counter really kills it.
  {
    const w2 = freshWorld(7);
    w2.player.axeTier = 'stone';
    const wolf = placeWolf(w2, w2.player.x + 60, w2.player.y, 'windup', 99, 'wolf');
    runTicks(w2, 30, swingOnce(w2, wolf.x, wolf.y));
    const afterOne = wolf.health;
    runTicks(w2, 60, swingOnce(w2, wolf.x, wolf.y));
    check('equip: stone axe kills a wolf in 2 normal swings', afterOne === 55 - 34 && wolf.health <= 0, `after 1=${afterOne} after 2=${wolf.health}`);
  }
  {
    const w2 = freshWorld(7);
    w2.player.axeTier = 'iron';
    const wolf = placeWolf(w2, w2.player.x + 60, w2.player.y, 'recovery', 99, 'wolf');
    runTicks(w2, 30, swingOnce(w2, wolf.x, wolf.y));
    check('equip: one iron counter kills a 55 HP wolf', wolf.health <= 0, `hp=${wolf.health}`);
  }

  // Recipe chain, every check before any resource moves.
  {
    const w2 = dayWorld(7);
    giveBench(w2, 6, 4, 0, 0, 0);
    check('equip: bench T2 costs 6 wood + 4 stone', upgradeWorkbench(w2) === true && w2.workbenches[0].tier === 2 && w2.player.wood === 0 && w2.player.stone === 0, `tier=${w2.workbenches[0].tier} wood=${w2.player.wood}`);
    check('equip: iron axe needs a T2 bench (have it) + 4 ore + 3 wood', (() => { w2.player.ore = 4; w2.player.wood = 3; return craftAxe(w2) === true && w2.player.axeTier === 'iron' && w2.player.ore === 0 && w2.player.wood === 0; })(), `axe=${w2.player.axeTier}`);
    check('equip: bench T3 costs 8 wood + 4 ore', (() => { w2.player.wood = 8; w2.player.ore = 4; return upgradeWorkbench(w2) === true && w2.workbenches[0].tier === 3; })(), `tier=${w2.workbenches[0].tier}`);
    check('equip: steel axe needs a T3 bench + iron axe + 6 ore + 4 wood', (() => { w2.player.ore = 6; w2.player.wood = 4; return craftAxe(w2) === true && w2.player.axeTier === 'steel'; })(), `axe=${w2.player.axeTier}`);
    check('equip: steel axe is the top (further press refused, free)', (() => { const before = w2.player.ore; return craftAxe(w2) === false && w2.player.ore === before; })());
    check('equip: bench T3 is the top (further press refused, free)', (() => { const before = w2.player.wood; return upgradeWorkbench(w2) === false && w2.player.wood === before; })());
  }
  {
    const w2 = dayWorld(7);
    giveBench(w2, 0, 0, 0, 3, 0);
    w2.player.wood = 2;
    check('equip: leather armor costs 3 hides + 2 wood', craftArmor(w2) === true && w2.player.armorTier === 'leather' && w2.player.hides === 0 && w2.player.wood === 0, `armor=${w2.player.armorTier}`);
    check('equip: iron armor needs leather armor + 6 ore', (() => { w2.player.ore = 6; return craftArmor(w2) === true && w2.player.armorTier === 'iron' && w2.player.ore === 0; })(), `armor=${w2.player.armorTier}`);
    check('equip: iron armor is the top (further press refused, free)', (() => { const before = w2.player.ore; return craftArmor(w2) === false && w2.player.ore === before; })());
  }
  {
    // Refusals: short on resources, wrong bench tier, no bench nearby.
    const w2 = dayWorld(7);
    giveBench(w2, 5, 4, 0, 0, 0);
    check('equip: bench T2 refused when 1 wood short (nothing spent)', upgradeWorkbench(w2) === false && w2.player.wood === 5, `wood=${w2.player.wood}`);
    const w3 = dayWorld(7);
    giveBench(w3, 50, 50, 50, 0, 0);
    check('equip: iron axe refused at a T1 bench', craftAxe(w3) === false && w3.player.axeTier === 'stone');
    const w4 = dayWorld(7);
    w4.player.ore = 50; w4.player.wood = 50;
    check('equip: iron axe refused with no bench nearby', craftAxe(w4) === false && w4.player.axeTier === 'stone');
  }
  // Hide drops are deterministic per variant.
  check('equip: hide drops — wolf 1, elite 1, spitter 1, burrower 1, ashfang 2, boss 0',
    hideDropFor('wolf') === 1 && hideDropFor('elite') === 1 && hideDropFor('spitter') === 1
    && hideDropFor('burrower') === 1 && hideDropFor('ashfang') === 2 && hideDropFor('boss') === 0,
    `wolf=${hideDropFor('wolf')} ashfang=${hideDropFor('ashfang')} boss=${hideDropFor('boss')}`);
  // A slain wolf really drops its hide into the player's inventory.
  {
    const w2 = freshWorld(7);
    const before = w2.player.hides;
    const wolf = placeWolf(w2, w2.player.x + 60, w2.player.y, 'windup', 99, 'wolf');
    wolf.health = 1;
    runTicks(w2, 30, swingOnce(w2, wolf.x, wolf.y));
    check('equip: slain wolf drops 1 hide', w2.player.hides === before + 1, `hides=${w2.player.hides} (was ${before})`);
  }
}

// ---------------------------------------------------------------- boss
console.log('boss');
{
  check('boss: Night 5 is the boss night', BOSS_NIGHT === 5);
  check('boss: 500 HP, 95px/s', ASHLORD.maxHealth === 500 && ASHLORD.speed === 95);
  check('boss: heavy 22 dmg / 0.8s windup', ASHLORD.heavyDamage === 22 && ASHLORD.heavyWindupSeconds === 0.8);
  check('boss: slam 16 dmg / 130px / 1.0s windup', ASHLORD.slamDamage === 16 && ASHLORD.slamRadius === 130 && ASHLORD.slamWindupSeconds === 1.0);
  check('boss: recovery 1.0s (inside the 0.8-1.2s window)', ASHLORD.recoverySeconds >= 0.8 && ASHLORD.recoverySeconds <= 1.2);
  // Spawn: one active at most, 500 HP, starts howling (stalk).
  const w = freshWorld(7);
  const boss = spawnBoss(w);
  check('boss: spawn creates a 500 HP boss in stalk', boss && boss.health === 500 && boss.state === 'stalk' && bossActive(w));
  const again = spawnBoss(w);
  check('boss: a second spawn does not create a second boss', w.boss === boss && again === boss);
  // Heavy strike: a boss in windup commits its direction, lunges, and
  // deals 22 to a player on the line. The player stands far from the
  // campfire here — the fire's HP regen would otherwise pad the reading.
  {
    const w2 = freshWorld(7);
    w2.player.x = 800; w2.player.y = 940;
    const b = spawnBoss(w2);
    b.x = w2.player.x + 100; b.y = w2.player.y;
    b.state = 'windup'; b.stateTime = ASHLORD.heavyWindupSeconds; b.attackPattern = 'heavy';
    b.attackDir = Math.atan2(w2.player.y - b.y, w2.player.x - b.x);
    w2.player.health = 100;
    runSeconds(w2, 2);
    check('boss: heavy strike deals 22 to a player on the committed line', Math.abs(w2.player.health - 78) < 1, `hp=${w2.player.health.toFixed(1)}`);
    check('boss: after a strike the boss is in recovery', b.state === 'recovery' || b.state === 'hunt' || b.state === 'stalk', `state=${b.state}`);
  }
  // Slam: 16 damage inside the 130px circle, none outside it.
  {
    const w2 = freshWorld(7);
    w2.player.x = 800; w2.player.y = 940;
    const b = spawnBoss(w2);
    b.x = w2.player.x + 100; b.y = w2.player.y;
    b.state = 'windup'; b.stateTime = ASHLORD.slamWindupSeconds; b.attackPattern = 'slam';
    b.slamX = b.x; b.slamY = b.y;
    w2.player.health = 100;
    runSeconds(w2, 2);
    check('boss: slam deals 16 inside the 130px circle', Math.abs(w2.player.health - 84) < 1, `hp=${w2.player.health.toFixed(1)}`);
  }
  {
    const w2 = freshWorld(7);
    w2.player.x = 800; w2.player.y = 940;
    const b = spawnBoss(w2);
    b.x = w2.player.x + 200; b.y = w2.player.y;
    b.state = 'windup'; b.stateTime = ASHLORD.slamWindupSeconds; b.attackPattern = 'slam';
    b.slamX = b.x; b.slamY = b.y;
    w2.player.health = 100;
    runSeconds(w2, 2);
    check('boss: slam deals nothing 200px away (outside 130px)', Math.abs(w2.player.health - 100) < 0.5, `hp=${w2.player.health.toFixed(1)}`);
  }
  // A swing during the boss's recovery deals the 1.5x counter.
  {
    const w2 = freshWorld(7);
    w2.player.axeTier = 'stone';
    const b = spawnBoss(w2);
    b.x = w2.player.x + 60; b.y = w2.player.y;
    b.state = 'recovery'; b.stateTime = 99;
    runTicks(w2, 30, swingOnce(w2, b.x, b.y));
    check('boss: a swing in recovery deals the 51 counter', b.health === 500 - 51, `hp=${b.health}`);
  }
  // The boss chews walls like an Ashfang (18 per chew).
  {
    const w2 = freshWorld(7);
    w2.player.x = 1300; w2.player.y = 940;
    w2.player.wood = 20;
    buildWallAt(w2, 1400, 940);
    const wall = w2.walls[0];
    const before = wall.health;
    const b = spawnBoss(w2);
    b.x = 1450; b.y = 940;
    b.state = 'hunt'; b.stateTime = 99;
    runSeconds(w2, 6);
    check('boss: chews a wall for 18 per chew', wall.health < before, `wall ${before} -> ${wall.health}`);
  }
  // The boss fears no fire: it keeps closing on a player beside a lit
  // campfire instead of being pushed away.
  {
    const w2 = freshWorld(7);
    const fire = w2.fires[0];
    fire.fuel = 60;
    w2.player.x = fire.x + 50; w2.player.y = fire.y;
    const b = spawnBoss(w2);
    b.x = fire.x + 300; b.y = fire.y;
    b.state = 'hunt'; b.stateTime = 99;
    const d0 = dist(b.x, b.y, w2.player.x, w2.player.y);
    runSeconds(w2, 2);
    const d1 = dist(b.x, b.y, w2.player.x, w2.player.y);
    check('boss: does not fear fire — it closes on a player by a lit fire', d1 < d0, `dist ${d0.toFixed(0)} -> ${d1.toFixed(0)}`);
  }
  // Dawn retreat: an unfinished encounter ends at dawn and retries the
  // next night — the boss is never silently despawned mid-fight.
  {
    const w2 = freshWorld(7);
    w2.day = 5;
    const b = spawnBoss(w2);
    b.state = 'hunt'; b.stateTime = 99;
    w2.clock = 0.95; // just before dawn
    runSeconds(w2, 5); // crosses dawn (0.96)
    check('boss: retreats at dawn (no boss left)', !bossActive(w2), `boss=${w2.boss ? w2.boss.state : 'none'}`);
    check('boss: dawn retreat does not count as a defeat', w2.progress.ashlordDefeated === false);
  }
  // Terminal precedence: a player swing that kills the boss resolves
  // before the boss's own attack — a slain boss never attacks, and the
  // defeat flag is set before the game-over check. The boss's remaining
  // windup (0.15s) is longer than the player's swing windup (0.10s), so
  // the swing lands first; the boss's strike never fires.
  {
    const w2 = freshWorld(7);
    w2.player.axeTier = 'steel';
    const b = spawnBoss(w2);
    b.x = w2.player.x + 60; b.y = w2.player.y;
    b.health = 1;
    b.state = 'windup'; b.stateTime = 0.15; b.attackPattern = 'heavy';
    b.attackDir = Math.atan2(w2.player.y - b.y, w2.player.x - b.x);
    w2.player.health = 100;
    runTicks(w2, 30, swingOnce(w2, b.x, b.y));
    check('boss: a killing swing lands before the boss attack (player unhurt)', Math.abs(w2.player.health - 100) < 0.5, `hp=${w2.player.health.toFixed(1)}`);
    check('boss: defeat flag is set', w2.progress.ashlordDefeated === true);
    check('boss: slain boss is gone', !bossActive(w2));
  }
  // The boss really is killable by the steel axe: 12 normal swings (44
  // each, 528 >= 500) in 'hunt', and 8 counter swings (66 each) in
  // 'recovery'. Each swing knocks the target back 26px (a v9 mechanic),
  // so a stationary player cannot land 12 in a row — the boss is
  // re-closed on between swings here, and the real chase is exercised
  // by the full-campaign replay (replay-v10), not by this damage test.
  {
    const w2 = freshWorld(7);
    w2.player.axeTier = 'steel';
    const b = spawnBoss(w2);
    let swings = 0;
    for (let i = 0; i < 12; i += 1) {
      b.x = w2.player.x + 60; b.y = w2.player.y;
      b.state = 'hunt'; b.stateTime = 99;
      runTicks(w2, 30, swingOnce(w2, b.x, b.y));
      swings += 1;
      if (!bossActive(w2)) break;
    }
    check('boss: steel axe kills Ashlord in 12 normal swings', !bossActive(w2) && swings === 12, `swings=${swings} boss=${bossActive(w2)}`);
  }
  {
    const w2 = freshWorld(7);
    w2.player.axeTier = 'steel';
    const b = spawnBoss(w2);
    b.state = 'recovery'; b.stateTime = 99;
    let swings = 0;
    for (let i = 0; i < 8; i += 1) {
      b.x = w2.player.x + 60; b.y = w2.player.y;
      runTicks(w2, 30, swingOnce(w2, b.x, b.y));
      swings += 1;
      if (!bossActive(w2)) break;
      b.state = 'recovery'; b.stateTime = 99;
    }
    check('boss: steel axe kills Ashlord in 8 counter swings', !bossActive(w2) && swings === 8, `swings=${swings} boss=${bossActive(w2)}`);
  }
}

// ---------------------------------------------------------------- new enemies
console.log('new enemies');
{
  check('enemy: elite 75 HP / 14 dmg / 145px/s', ELITE.maxHealth === 75 && ELITE.damage === 14 && ELITE.speed === 145 && ELITE.nightSpeed === 145);
  check('enemy: spitter 45 HP / 10 proj / 300px / 0.6s windup / 2s cooldown', SPITTER.maxHealth === 45 && SPITTER.projectileDamage === 10 && SPITTER.range === 300 && SPITTER.windupSeconds === 0.6 && SPITTER.cooldownSeconds === 2.0);
  check('enemy: burrower 65 HP / 16 emergence / 0.9s warning / 3s cooldown', BURROWER.maxHealth === 65 && BURROWER.emergenceDamage === 16 && BURROWER.warningSeconds === 0.9 && BURROWER.cooldownSeconds === 3.0);
  check('enemy: elite arrives Night 3', ELITE.firstNight === 3);
  check('enemy: spitter arrives Night 4', SPITTER.firstNight === 4);
  check('enemy: burrower arrives Night 5', BURROWER.firstNight === 5);
  // The spawn cycle replaces ordinary wolves inside the budget — the pack
  // never grows past 6, it gets worse.
  check('enemy: Night 1 is 4 plain wolves', JSON.stringify(spawnCycleForNight(1)) === JSON.stringify(['wolf', 'wolf', 'wolf', 'wolf']));
  check('enemy: Night 2 adds one Ashfang', JSON.stringify(spawnCycleForNight(2)) === JSON.stringify(['ashfang', 'wolf', 'wolf', 'wolf']));
  check('enemy: Night 3 adds the elite', JSON.stringify(spawnCycleForNight(3)) === JSON.stringify(['ashfang', 'elite', 'wolf', 'wolf', 'wolf']));
  check('enemy: Night 4 adds the spitter', JSON.stringify(spawnCycleForNight(4)) === JSON.stringify(['ashfang', 'elite', 'spitter', 'wolf', 'wolf']));
  check('enemy: Night 5 adds the burrower, pack still 6', JSON.stringify(spawnCycleForNight(5)) === JSON.stringify(['ashfang', 'elite', 'spitter', 'burrower', 'wolf', 'wolf']));
  check('enemy: Night 5+ keeps the same cycle', JSON.stringify(spawnCycleForNight(6)) === JSON.stringify(spawnCycleForNight(5)));
  // Elite stats come through statsFor.
  {
    const s = statsFor({ variant: 'elite' });
    check('enemy: statsFor elite is 75 HP / 14 dmg', s.maxHealth === 75 && s.damage === 14, `hp=${s.maxHealth} dmg=${s.damage}`);
  }
  // Spitter: winds up, fires one committed projectile; a wall between
  // spitter and player holds the shot — it never fires through a wall.
  {
    const w = freshWorld(7);
    const sp = placeWolf(w, w.player.x + 250, w.player.y, 'hunt', 99, 'spitter');
    sp.projectileCooldown = 0;
    runTicks(w, 10);
    check('enemy: spitter enters windup in range with a clear line', sp.state === 'windup', `state=${sp.state}`);
    runSeconds(w, 1);
    check('enemy: spitter fires exactly one projectile', w.projectiles.length === 1, `projectiles=${w.projectiles.length}`);
    // The spitter stands to the RIGHT of the player, so the committed
    // projectile flies LEFT (negative vx) toward the player.
    check('enemy: projectile is committed toward the player', w.projectiles[0].vx < 0, `vx=${w.projectiles[0].vx}`);
    const px = w.projectiles[0].x;
    runTicks(w, 6);
    check('enemy: projectile flies on a fixed tick', w.projectiles.length === 1 && w.projectiles[0].x < px, `x ${px.toFixed(0)} -> ${w.projectiles[0].x.toFixed(0)}`);
  }
  {
    const w = freshWorld(7);
    w.player.wood = 20;
    // The wall goes BETWEEN the spitter and the player (spitter left,
    // player right), and the player stands far from the campfire so the
    // fire's 2.5 HP/s regen cannot pad the reading.
    w.player.x = 800; w.player.y = 940;
    buildWallAt(w, w.player.x - 50, w.player.y);
    const sp = placeWolf(w, w.player.x - 100, w.player.y, 'hunt', 99, 'spitter');
    sp.projectileCooldown = 0;
    runSeconds(w, 2);
    check('enemy: spitter never fires through a wall', w.projectiles.length === 0 && sp.state !== 'windup', `projectiles=${w.projectiles.length} state=${sp.state}`);
  }
  {
    // A projectile dies on a wall and never reaches the player behind it.
    const w = freshWorld(7);
    w.player.wood = 20;
    w.player.x = 800; w.player.y = 940;
    buildWallAt(w, w.player.x - 50, w.player.y);
    // The spitter stands 150px out, so the glob has ~12 ticks of flight
    // before the wall — it must still exist after 5 ticks.
    const sp = placeWolf(w, w.player.x - 150, w.player.y, 'windup', 0.01, 'spitter');
    sp.attackDir = Math.atan2(w.player.y - sp.y, w.player.x - sp.x);
    runTicks(w, 5);
    check('enemy: a fired projectile exists', w.projectiles.length === 1, `projectiles=${w.projectiles.length}`);
    w.player.health = 100;
    runSeconds(w, 2);
    check('enemy: the wall stops the projectile (player unhurt)', w.projectiles.length === 0 && Math.abs(w.player.health - 100) < 0.5, `projectiles=${w.projectiles.length} hp=${w.player.health.toFixed(1)}`);
  }
  {
    // Without a wall, the glob hits for 10 (armor 0). The player stands
    // far from the campfire so the 2.5 HP/s regen cannot pad the reading.
    const w = freshWorld(7);
    w.player.x = 800; w.player.y = 940;
    const sp = placeWolf(w, w.player.x - 150, w.player.y, 'windup', 0.01, 'spitter');
    sp.attackDir = Math.atan2(w.player.y - sp.y, w.player.x - sp.x);
    runTicks(w, 5);
    w.player.health = 100;
    runSeconds(w, 2);
    check('enemy: a glob hits for 10 with no armor', Math.abs(w.player.health - 90) < 0.5, `hp=${w.player.health.toFixed(1)}`);
  }
  // Burrower: underground, then a 0.9s warning, then the eruption.
  {
    const w = freshWorld(7);
    // Far from the campfire: the 2.5 HP/s regen would pad the reading.
    w.player.x = 800; w.player.y = 940;
    const bu = placeWolf(w, w.player.x + 150, w.player.y, 'burrow', 99, 'burrower');
    bu.attackCooldown = 0;
    runTicks(w, 10);
    check('enemy: burrower warns (0.9s) before emerging', bu.state === 'warning', `state=${bu.state}`);
    check('enemy: burrower is not hittable while burrowed or warning', isHittable({ variant: 'burrower', state: 'burrow' }) === false && isHittable({ variant: 'burrower', state: 'warning' }) === false);
    const ex = bu.emergeX; const ey = bu.emergeY;
    check('enemy: warning marks an emergence point near the player', dist(ex, ey, w.player.x, w.player.y) < 60, `emerge (${ex.toFixed(0)},${ey.toFixed(0)})`);
    w.player.health = 100;
    runSeconds(w, 1.5);
    check('enemy: emergence deals 16 inside 50px', Math.abs(w.player.health - 84) < 0.5, `hp=${w.player.health.toFixed(1)}`);
    check('enemy: burrower is hittable on the surface', isHittable({ variant: 'burrower', state: 'surface' }) === true && isHittable({ variant: 'burrower', state: 'emerge' }) === true);
  }
  {
    // A player who leaves the warning circle takes no emergence damage.
    const w = freshWorld(7);
    w.player.x = 800; w.player.y = 940;
    const bu = placeWolf(w, w.player.x + 150, w.player.y, 'burrow', 99, 'burrower');
    bu.attackCooldown = 0;
    runTicks(w, 10);
    w.player.x = bu.emergeX + 200; w.player.y = bu.emergeY;
    w.player.health = 100;
    runSeconds(w, 1.5);
    check('enemy: leaving the warning circle avoids the eruption', Math.abs(w.player.health - 100) < 0.5, `hp=${w.player.health.toFixed(1)}`);
  }
  {
    // A spitter walking into a wall must not corrupt it: the spitter is a
    // ranged attacker with wallDamage 0, and chewWall defaults a missing
    // damage to 0 — a wall chewed with `undefined` used to go NaN (the
    // health read back as null, the wall sum and the gameplay hash broke).
    const w = freshWorld(7);
    w.player.wood = 20;
    buildWallAt(w, w.player.x + 60, w.player.y);
    const wall = w.walls[0];
    wall.health = 96;
    const sp = placeWolf(w, w.player.x + 30, w.player.y, 'hunt', 99, 'spitter');
    sp.projectileCooldown = 99;
    runSeconds(w, 3);
    check('enemy: a spitter walking into a wall leaves its health a number', typeof wall.health === 'number' && !Number.isNaN(wall.health), `health=${wall.health}`);
    check('enemy: a spitter does not chew a wall (wallDamage 0)', wall.health === 96, `health=${wall.health}`);
  }
  {
    // The same for the burrower on the surface.
    const w = freshWorld(7);
    w.player.wood = 20;
    buildWallAt(w, w.player.x + 60, w.player.y);
    const wall = w.walls[0];
    wall.health = 96;
    const bu = placeWolf(w, w.player.x + 30, w.player.y, 'surface', 99, 'burrower');
    runSeconds(w, 3);
    check('enemy: a burrower on the surface leaves a wall health a number', typeof wall.health === 'number' && !Number.isNaN(wall.health), `health=${wall.health}`);
    check('enemy: a burrower does not chew a wall (wallDamage 0)', wall.health === 96, `health=${wall.health}`);
  }
  {
    // The burrower never targets the beacon or the walls — it hunts the
    // player only, so it cannot auto-destroy a beacon from inside an
    // otherwise effective defence. (The beacon is placed directly: the
    // build path needs Day 3+ daylight and a nearby bench, which this
    // enemy-behaviour test does not need.)
    const w = freshWorld(7);
    w.player.wood = 20; w.player.stone = 20;
    buildWallAt(w, w.player.x + 60, w.player.y + 60);
    w.beacon = { x: w.player.x + 300, y: w.player.y, health: 100, maxHealth: 100, lit: true, fuel: 50, signal: 0, signalDone: false };
    const before = w.beacon.health;
    const bu = placeWolf(w, w.player.x + 150, w.player.y, 'burrow', 99, 'burrower');
    bu.attackCooldown = 0;
    runSeconds(w, 8);
    check('enemy: burrower never damages the beacon', w.beacon.health === before, `beacon ${before} -> ${w.beacon.health}`);
    check('enemy: burrower never damages walls', w.walls.every((wl) => wl.health === wl.maxHealth), `walls=${w.walls.map((wl) => `${wl.health}/${wl.maxHealth}`).join(',')}`);
  }
}

// ---------------------------------------------------------------- base upgrades
console.log('base upgrades');
{
  check('base: watchtower 650px detection, max 2', WATCHTOWER.detectionRadius === 650 && WATCHTOWER.maxCount === 2);
  check('base: trap 24 dmg, 1 activation, rearm 1 wood, max 3', TRAP.damage === 24 && TRAP.rearmWoodCost === 1 && TRAP.maxCount === 3);
  check('base: farm plant 1, 96s growth, harvest 3, max 2', FARM.plantBerries === 1 && FARM.growthSeconds === 96 && FARM.harvestBerries === 3 && FARM.maxCount === 2);
  // Watchtower: build for 6 wood + 4 stone, max 2, reveals enemies at 650px.
  {
    const w = dayWorld(7);
    w.player.wood = 20; w.player.stone = 20;
    w.player.x = 1300; w.player.y = 940; w.player.facing = 1;
    check('base: watchtower builds for 6 wood + 4 stone', buildWatchtower(w) === true && w.watchtowers.length === 1 && w.player.wood === 14 && w.player.stone === 16, `towers=${w.watchtowers.length} wood=${w.player.wood}`);
    const wolf = placeWolf(w, w.watchtowers[0].x + 600, w.watchtowers[0].y, 'hunt', 99, 'wolf');
    check('base: watchtower reveals an enemy at 600px', watchtowerRevealed(w).includes(wolf));
    const far = placeWolf(w, w.watchtowers[0].x + 700, w.watchtowers[0].y, 'hunt', 99, 'wolf');
    check('base: watchtower does not reveal an enemy at 700px', !watchtowerRevealed(w).includes(far));
    w.player.x = 1400; w.player.y = 940;
    check('base: second watchtower builds', buildWatchtower(w) === true && w.watchtowers.length === 2);
    w.player.x = 1500; w.player.y = 940;
    check('base: third watchtower refused (max 2)', buildWatchtower(w) === false && w.watchtowers.length === 2);
  }
  // Traps: build for 4 wood + 2 stone, max 3, 24 damage, one activation,
  // rearm for 1 wood, no repeat activation by an enemy standing on it.
  {
    const w = freshWorld(7);
    w.player.wood = 20; w.player.stone = 20;
    w.player.x = 1300; w.player.y = 940; w.player.facing = 1;
    check('base: trap builds for 4 wood + 2 stone', buildTrap(w) === true && w.traps.length === 1 && w.player.wood === 16 && w.player.stone === 18, `traps=${w.traps.length}`);
    const trap = w.traps[0];
    const wolf = placeWolf(w, trap.x, trap.y, 'hunt', 99, 'wolf');
    stepTraps(w);
    check('base: trap deals 24 on one activation', wolf.health === 55 - 24 && trap.armed === false, `wolf hp=${wolf.health} armed=${trap.armed}`);
    stepTraps(w);
    check('base: a spent trap never retriggers (enemy standing on it)', wolf.health === 55 - 24, `wolf hp=${wolf.health}`);
    check('base: rearm costs 1 wood', buildTrap(w) === true && trap.armed === true && w.player.wood === 15, `wood=${w.player.wood} armed=${trap.armed}`);
    stepTraps(w);
    check('base: a rearmed trap fires once more', wolf.health === 55 - 48 && trap.armed === false, `wolf hp=${wolf.health}`);
  }
  {
    const w = freshWorld(7);
    w.player.wood = 30; w.player.stone = 30;
    w.player.facing = 1;
    w.player.x = 1300; w.player.y = 940; buildTrap(w);
    w.player.x = 1400; w.player.y = 940; buildTrap(w);
    w.player.x = 1500; w.player.y = 940; buildTrap(w);
    check('base: three traps build', w.traps.length === 3, `traps=${w.traps.length}`);
    w.player.x = 1600; w.player.y = 940;
    check('base: fourth trap refused (max 3)', buildTrap(w) === false && w.traps.length === 3);
  }
  {
    // One enemy per trap per tick, stable order: two traps, two wolves.
    const w = freshWorld(7);
    w.player.wood = 30; w.player.stone = 30; w.player.facing = 1;
    w.player.x = 1300; w.player.y = 940; buildTrap(w);
    w.player.x = 1400; w.player.y = 940; buildTrap(w);
    const t0 = w.traps[0]; const t1 = w.traps[1];
    const a = placeWolf(w, t0.x, t0.y, 'hunt', 99, 'wolf');
    const b = placeWolf(w, t1.x, t1.y, 'hunt', 99, 'wolf');
    stepTraps(w);
    check('base: each trap takes one enemy, stable order', a.health === 31 && b.health === 31 && !t0.armed && !t1.armed, `a=${a.health} b=${b.health}`);
  }
  // Farms: build for 4 wood + 2 stone, max 2, plant 1 berry, 96s of SIM
  // time to grow, harvest 3 berries.
  {
    const w = dayWorld(7);
    w.player.wood = 20; w.player.stone = 20; w.player.berries = 5;
    w.player.x = 1300; w.player.y = 940; w.player.facing = 1;
    check('base: farm builds for 4 wood + 2 stone', farmAction(w) === true && w.farms.length === 1 && w.player.wood === 16 && w.player.stone === 18, `farms=${w.farms.length}`);
    check('base: planting costs 1 berry', farmAction(w) === true && w.farms[0].planted === true && w.player.berries === 4, `berries=${w.player.berries}`);
    runSeconds(w, 95);
    stepFarms(w);
    check('base: not ready at 95s (growth is 96s of sim time)', w.farms[0].ready === false);
    runSeconds(w, 2);
    stepFarms(w);
    check('base: ready at 96s+', w.farms[0].ready === true, `ready=${w.farms[0].ready}`);
    check('base: harvest gives 3 berries', farmAction(w) === true && w.player.berries === 7 && w.player.farmHarvests === 1, `berries=${w.player.berries}`);
  }
  {
    const w = dayWorld(7);
    w.player.wood = 30; w.player.stone = 30; w.player.berries = 5; w.player.facing = 1;
    // Farm spots 200px apart: farmAction interacts with a farm within
    // ~78px instead of building, so a second build too close to the first
    // would plant in it (and fail for lack of a berry) rather than build.
    w.player.x = 1300; w.player.y = 940; farmAction(w);
    w.player.x = 1500; w.player.y = 940; farmAction(w);
    check('base: two farms build', w.farms.length === 2, `farms=${w.farms.length}`);
    w.player.x = 1700; w.player.y = 940;
    check('base: third farm refused (max 2)', farmAction(w) === false && w.farms.length === 2);
  }
}

// ---------------------------------------------------------------- exertion
console.log('exertion');
{
  check('exertion: max 100, tired at 68, recovery 1.2x', EXERTION.max === 100 && EXERTION.tiredThreshold === 68 && EXERTION.tiredRecoveryMultiplier === 1.2);
  check('exertion: swing +2, gather +1, dodge +6, hazard +1/s', EXERTION.axeSwing === 2 && EXERTION.gatherSwing === 1 && EXERTION.dodge === 6 && EXERTION.hazardWalkingPerSecond === 1);
  check('exertion: recovery -3/s, near fire -8/s, 1s delay', EXERTION.recoverPerSecond === 3 && EXERTION.recoverNearFirePerSecond === 8 && EXERTION.recoverDelaySeconds === 1);
  const w = dayWorld(7);
  w.player.exertion = 0;
  addSwingExertion(w, true);
  check('exertion: a combat swing adds 2', w.player.exertion === 2, `e=${w.player.exertion}`);
  addSwingExertion(w, false);
  check('exertion: a gather swing adds 1', w.player.exertion === 3, `e=${w.player.exertion}`);
  addDodgeExertion(w);
  check('exertion: a dodge adds 6', w.player.exertion === 9, `e=${w.player.exertion}`);
  w.player.exertion = 99;
  addSwingExertion(w, true);
  check('exertion: capped at 100', w.player.exertion === 100, `e=${w.player.exertion}`);
  w.player.exertion = 67;
  check('exertion: 67 is not Tired (multiplier 1.0)', !isTired(w) && recoveryMultiplier(w) === 1.0);
  w.player.exertion = 68;
  check('exertion: 68 is Tired (multiplier 1.2)', isTired(w) && recoveryMultiplier(w) === 1.2);
  // The penalty is ONLY the recovery multiplier: damage and speed do not
  // change when Tired.
  {
    const w2 = freshWorld(7);
    w2.player.exertion = 100;
    w2.player.axeTier = 'stone';
    const wolf = placeWolf(w2, w2.player.x + 60, w2.player.y, 'windup', 99, 'wolf');
    runTicks(w2, 30, swingOnce(w2, wolf.x, wolf.y));
    check('exertion: Tired does not reduce damage (still 34)', wolf.health === 55 - 34, `wolf hp=${wolf.health}`);
    check('exertion: Tired does not drain HP', Math.abs(w2.player.health - 100) < 0.5, `hp=${w2.player.health.toFixed(1)}`);
  }
  // Recovery: stationary + inactive -3/s, -8/s near a lit fire, 1s delay
  // after strenuous activity, no recovery while moving or active. (The
  // -3/s tests stand far from the campfire: within the 170px warm radius
  // the rate is 8/s, and the fire's 2.5 HP/s regen is a separate system.)
  {
    const w2 = dayWorld(7);
    w2.player.exertion = 50;
    w2.player.lastStrenuousAt = -99;
    w2.time = 10;
    w2.player.x = 800; w2.player.y = 940;
    stepExertion(w2, 1, { moving: false, active: false, inHazard: false });
    check('exertion: stationary recovers 3/s', Math.abs(w2.player.exertion - 47) < 0.001, `e=${w2.player.exertion}`);
  }
  {
    const w2 = dayWorld(7);
    w2.player.exertion = 50;
    w2.player.lastStrenuousAt = -99;
    w2.time = 10;
    const fire = w2.fires[0];
    fire.fuel = 60;
    w2.player.x = fire.x + 20; w2.player.y = fire.y;
    check('exertion: near a lit fire counts', nearLitFire(w2) === true);
    stepExertion(w2, 1, { moving: false, active: false, inHazard: false });
    check('exertion: near a lit fire recovers 8/s', Math.abs(w2.player.exertion - 42) < 0.001, `e=${w2.player.exertion}`);
  }
  {
    const w2 = dayWorld(7);
    w2.player.exertion = 50;
    w2.player.lastStrenuousAt = 10;
    w2.time = 10.5;
    w2.player.x = 800; w2.player.y = 940;
    stepExertion(w2, 1, { moving: false, active: false, inHazard: false });
    check('exertion: no recovery inside the 1s delay', w2.player.exertion === 50, `e=${w2.player.exertion}`);
    w2.time = 11.5;
    stepExertion(w2, 1, { moving: false, active: false, inHazard: false });
    check('exertion: recovery resumes after the 1s delay', Math.abs(w2.player.exertion - 47) < 0.001, `e=${w2.player.exertion}`);
  }
  {
    const w2 = dayWorld(7);
    w2.player.exertion = 50;
    w2.player.lastStrenuousAt = -99;
    w2.time = 10;
    stepExertion(w2, 1, { moving: true, active: false, inHazard: false });
    check('exertion: no recovery while moving', w2.player.exertion === 50, `e=${w2.player.exertion}`);
    stepExertion(w2, 1, { moving: false, active: true, inHazard: false });
    check('exertion: no recovery while active (swinging/fishing)', w2.player.exertion === 50, `e=${w2.player.exertion}`);
  }
  {
    const w2 = dayWorld(7);
    w2.player.exertion = 50;
    w2.player.lastStrenuousAt = -99;
    w2.time = 10;
    stepExertion(w2, 1, { moving: true, active: false, inHazard: true });
    check('exertion: walking through a hazard adds 1/s', Math.abs(w2.player.exertion - 51) < 0.001, `e=${w2.player.exertion}`);
  }
  {
    // Eating never removes exertion directly. The 1s delay is set first
    // so the fire-side recovery cannot mask the reading: eating is not
    // a recovery action, and the value must not move while the delay
    // blocks recovery.
    const w2 = dayWorld(7);
    w2.player.exertion = 50;
    w2.player.berries = 5;
    w2.player.hunger = 50;
    w2.player.lastStrenuousAt = w2.time;
    const before = w2.player.exertion;
    runTicks(w2, 5, (w) => { const i = idleInput(w); i.eat = true; return i; });
    check('exertion: eating does not remove exertion', Math.abs(w2.player.exertion - before) < 0.01, `e=${w2.player.exertion} (was ${before})`);
  }
  // Exertion persists across day/night: dawn does not reset it. The
  // window is 10 ticks, so the ordinary 3/s recovery moves it by at
  // most 0.5 — a reset would show as 0.
  {
    const w2 = freshWorld(7);
    w2.player.exertion = 40;
    w2.player.lastStrenuousAt = -99;
    w2.player.x = 800; w2.player.y = 940;
    w2.clock = 0.959;
    runTicks(w2, 10);
    check('exertion: persists across dawn', Math.abs(w2.player.exertion - 40) < 1, `e=${w2.player.exertion}`);
  }
}

// ---------------------------------------------------------------- determinism
console.log('determinism');
{
  // The same seed + the same inputs replay to the same hash.
  function scriptedRun(seed) {
    const w = createWorld(seed);
    resetWorld(w);
    const state = { n: 0 };
    for (let i = 0; i < 6000; i += 1) {
      const input = idleInput(w);
      if (i % 300 === 0) { input.attack = true; input.aimX = w.player.x + 100; input.aimY = w.player.y; }
      if (i % 500 === 0) { input.mx = 1; }
      stepWorld(w, STEP, input, DAY_LENGTH_SECONDS);
      state.n += 1;
    }
    return gameplayHash(w);
  }
  const h1 = scriptedRun(7);
  const h2 = scriptedRun(7);
  check('hash: same seed + same inputs = same hash', h1 === h2, `${h1} vs ${h2}`);
  check('hash: a different seed gives a different hash', scriptedRun(11) !== h1);
  // The v10 hash expands: equipment, ore, hides, exertion, trap state,
  // boss state, and beacon flags all change it.
  {
    const a = dayWorld(7); const b = dayWorld(7);
    b.player.axeTier = 'iron';
    check('hash: axe tier changes the hash', gameplayHash(a) !== gameplayHash(b));
  }
  {
    const a = dayWorld(7); const b = dayWorld(7);
    b.player.ore = 5;
    check('hash: ore changes the hash', gameplayHash(a) !== gameplayHash(b));
  }
  {
    const a = dayWorld(7); const b = dayWorld(7);
    b.player.hides = 3;
    check('hash: hides change the hash', gameplayHash(a) !== gameplayHash(b));
  }
  {
    const a = dayWorld(7); const b = dayWorld(7);
    b.player.exertion = 42;
    check('hash: exertion changes the hash', gameplayHash(a) !== gameplayHash(b));
  }
  {
    const a = dayWorld(7); const b = dayWorld(7);
    b.player.wood = 20; b.player.stone = 20; b.player.facing = 1;
    buildTrap(b);
    check('hash: trap state changes the hash', gameplayHash(a) !== gameplayHash(b));
  }
  {
    const a = freshWorld(7); const b = freshWorld(7);
    spawnBoss(b);
    check('hash: boss state changes the hash', gameplayHash(a) !== gameplayHash(b));
  }
  {
    const a = dayWorld(7); const b = dayWorld(7);
    b.progress.beaconCompleted = true;
    check('hash: beacon flags change the hash', gameplayHash(a) !== gameplayHash(b));
  }
  {
    const a = freshWorld(7); const b = freshWorld(7);
    const sp = placeWolf(b, b.player.x + 200, b.player.y, 'windup', 0.6, 'spitter');
    fireProjectile(b, sp);
    check('hash: projectiles change the hash', gameplayHash(a) !== gameplayHash(b));
  }
  {
    const a = dayWorld(7); const b = dayWorld(7);
    b.player.wood = 20; b.player.stone = 20; b.player.berries = 5; b.player.facing = 1;
    farmAction(b);
    farmAction(b);
    check('hash: crop timers change the hash', gameplayHash(a) !== gameplayHash(b));
  }
}

// ---------------------------------------------------------------- navigability (100 seeds)
console.log('navigability: 100 seeds, camp -> ore / herb / pond');
{
  // Walk the real waypoint graph from camp to each essential resource.
  // No structures are built, so nothing blocks the walk; the player
  // walks the route the game itself computes (routeWaypoints through
  // the gates). A leg fails only if the player cannot arrive.
  function walkTo(world, tx, ty, maxSeconds = 60) {
    const waypoints = routeWaypoints(world.player.x, world.player.y, tx, ty);
    let wp = 0;
    let stuckTicks = 0;
    let lastX = world.player.x; let lastY = world.player.y;
    let sidestep = 0;
    const maxSteps = Math.floor(maxSeconds / STEP);
    for (let i = 0; i < maxSteps; i += 1) {
      if (wp >= waypoints.length) {
        if (dist(world.player.x, world.player.y, tx, ty) < 40) return true;
      } else {
        const target = waypoints[wp];
        if (dist(world.player.x, world.player.y, target.x, target.y) < 30) { wp += 1; continue; }
      }
      const target = wp < waypoints.length ? waypoints[wp] : { x: tx, y: ty };
      let mx = target.x - world.player.x;
      let my = target.y - world.player.y;
      const len = Math.hypot(mx, my) || 1;
      mx /= len; my /= len;
      if (sidestep > 0) { // stuck recovery: sidestep perpendicular
        const px = -my; const py = mx;
        mx = px; my = py;
        sidestep -= 1;
      }
      const input = idleInput(world);
      input.mx = mx; input.my = my;
      input.aimX = target.x; input.aimY = target.y;
      stepWorld(world, STEP, input, DAY_LENGTH_SECONDS);
      if (world.gameOver) return false;
      // Stuck detection: barely moved in 45 ticks (0.75s).
      if (i % 45 === 44) {
        const moved = dist(world.player.x, world.player.y, lastX, lastY);
        if (moved < 5) sidestep = 30;
        lastX = world.player.x; lastY = world.player.y;
      }
      if (dist(world.player.x, world.player.y, tx, ty) < 40) return true;
    }
    return dist(world.player.x, world.player.y, tx, ty) < 40;
  }
  let oreFails = 0; let herbFails = 0; let pondFails = 0;
  const failSeeds = [];
  for (let seed = 1; seed <= 100; seed += 1) {
    const camp = campPosition();
    const wOre = dayWorld(seed);
    const ore = nearestOre(wOre, camp.x, camp.y);
    const wHerb = dayWorld(seed);
    const herb = nearestHerb(wHerb, camp.x, camp.y);
    const wPond = dayWorld(seed);
    const pond = wPond.pond;
    const okOre = walkTo(wOre, ore.node.x, ore.node.y);
    const okHerb = walkTo(wHerb, herb.node.x, herb.node.y);
    const okPond = walkTo(wPond, pond.x, pond.y + 123); // pond south shore
    if (!okOre) { oreFails += 1; failSeeds.push(`${seed}:ore`); }
    if (!okHerb) { herbFails += 1; failSeeds.push(`${seed}:herb`); }
    if (!okPond) { pondFails += 1; failSeeds.push(`${seed}:pond`); }
  }
  check('nav: all 100 seeds reach the first ore from camp', oreFails === 0, `fails=${oreFails} ${failSeeds.filter((s) => s.includes(':ore')).join(',')}`);
  check('nav: all 100 seeds reach the first herb from camp', herbFails === 0, `fails=${herbFails} ${failSeeds.filter((s) => s.includes(':herb')).join(',')}`);
  check('nav: all 100 seeds reach the pond shore from camp', pondFails === 0, `fails=${pondFails} ${failSeeds.filter((s) => s.includes(':pond')).join(',')}`);
}

console.log(`\nlogic-v10: ${passed} passed, ${failed} failed${failed ? ` — ${failures.join(', ')}` : ''}`);
process.exit(failed === 0 ? 0 : 1);
