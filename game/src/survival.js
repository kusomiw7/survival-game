// Emberwild v11: the Project Zomboid needs systems — thirst, temperature,
// injuries / illness, sleep / fatigue, morale, skills, storage + caps.
// One module owns all seven; the world only calls stepSurvival each tick
// and the action sites call the small hooks (XP awards, bleed rolls,
// morale events, capped resource adds).
//
// Determinism rules, all enforced here:
// - Thirst and bleeding run on INTEGER tick counters (240 ticks per thirst
//   point, 120 ticks per bleed HP), never on accumulated floats, so the
//   drain is exact at any render frequency.
// - One RNG roll per confirmed eligible bite (world.rngGame) — and no roll
//   at all while already bleeding. Sickness is EVENT-based (raw fish, fog
//   entry), never a per-tick roll.
// - Every new state enters the gameplay hash (see world.js): thirst,
//   warmth, bleed timers, sickness, fatigue, morale + cooldowns, skill
//   XP, sleep progress, warehouse inventories, the RNG state itself.
// - No import cycles: this module reads armorTier as a plain string and
//   keeps local near-bench / near-fire / shelter helpers, so equipment.js,
//   exertion.js, cooking.js, beacon.js, enemies.js, fishing.js and
//   base.js can all import it without a cycle back.
import {
  INJURY, MORALE, PLAYER, RECOVERY_FLOOR, SHELTER, SICKNESS, SKILLS,
  SLEEP, STORAGE, THIRST, WARMTH, skillLevelFor,
} from './config.js';
import { inCold, inPoisonFog, isNearShore } from './zones.js';
import { isFireLit, isFireSheltered, isTorchLit } from './build.js';

function note(world, text) {
  world.log.unshift(text);
  if (world.log.length > 4) world.log.length = 4;
}

function clamp01_100(n) {
  return Math.max(0, Math.min(100, n));
}

// ---------------------------------------------------------------- skills

/** The player's level in a skill (0-5): thresholds 10/30/70/150/300. */
export function skillLevel(world, skill) {
  return skillLevelFor(world.player.skillXp?.[skill] || 0);
}

/** Combat swing-recovery multiplier right now: the 0.28s recovery phase
 * (COMBAT.recoverySeconds) is multiplied by (1 - 5%/level), cap 0.75x at
 * level 5 (0.21s). The swing cycle is the 0.10s windup plus the recovery,
 * so it goes 0.38s -> 0.31s at level 5. This REPLACED the starting-point
 * damage bonus (+5%/level damage): the max-skill test refuted damage —
 * level-5 steel at +25% dealt 55 damage and one-shot a 55 HP wolf
 * (probe-combat5, seed 7), which trivialises the pack. Recovery speed
 * keeps the wolf at 2 steel hits and the Ashlord TTK above 8s while
 * still rewarding combat XP. */
export function combatRecoveryMultiplier(world) {
  return 1 - SKILLS.bonusPerLevel * skillLevel(world, 'combat');
}

/** Woodcutting gather-speed multiplier: +5%/level, cap +25%. */
export function woodcuttingGatherBonus(world) {
  return 1 + SKILLS.bonusPerLevel * skillLevel(world, 'woodcutting');
}

const SKILL_NAMES = { woodcutting: 'Woodcutting', fishing: 'Fishing', combat: 'Combat' };
const SKILL_BONUS_TEXT = {
  woodcutting: 'gather speed',
  fishing: 'cast speed',
  combat: 'swing recovery',
};

function addXp(world, skill, amount) {
  const p = world.player;
  const before = p.skillXp[skill] || 0;
  const after = before + amount;
  p.skillXp[skill] = after;
  const beforeLevel = skillLevelFor(before);
  const afterLevel = skillLevelFor(after);
  if (afterLevel > beforeLevel) {
    note(world, `${SKILL_NAMES[skill]} level ${afterLevel}! (+5% ${SKILL_BONUS_TEXT[skill]})`);
  }
}

/** A successful harvest (any node yield, or a farm harvest): +1 XP. */
export function awardWoodcuttingXp(world, amount = SKILLS.woodcuttingXpPerYield) {
  addXp(world, 'woodcutting', amount);
}

/** A completed catch: +3 XP. */
export function awardFishingXp(world, amount = SKILLS.fishingXpPerCatch) {
  addXp(world, 'fishing', amount);
}

/** A damaging hit (ordinary or counter, any enemy): +1 XP. */
export function awardCombatXp(world, amount = SKILLS.combatXpPerHit) {
  addXp(world, 'combat', amount);
}

/** Fatigue from a strenuous action: combat swing +0.2, gather +0.1, dodge +0.5. */
export function addActionFatigue(world, amount) {
  const p = world.player;
  p.fatigue = Math.min(SLEEP.max, (p.fatigue || 0) + amount);
}

// ---------------------------------------------------------------- storage + caps

/** The personal cap for a resource kind (Infinity when uncapped). */
export function personalCap(kind) {
  return STORAGE.personalCaps[kind] ?? Infinity;
}

const CAPPED_KINDS = ['wood', 'stone', 'berries', 'ore', 'hides'];

/**
 * Add a resource through its personal cap: only what fits enters the
 * inventory, the rest is lost, and the score/XP counter (when given)
 * counts only what actually arrived. Returns the amount added.
 */
export function addResource(world, kind, amount, counter) {
  const p = world.player;
  const room = Math.max(0, personalCap(kind) - (p[kind] || 0));
  const added = Math.min(amount, room);
  if (added > 0) {
    p[kind] = (p[kind] || 0) + added;
    if (counter) p[counter] = (p[counter] || 0) + added;
  }
  if (added < amount) {
    p.capsHit = (p.capsHit || 0) + 1;
    // One warning per 10s: a capped gather swing every 0.4s must not
    // flood the log.
    if (world.time - (world.lastCapLogAt || -99) > 10) {
      world.lastCapLogAt = world.time;
      note(world, `Pockets full — ${kind} capped at ${personalCap(kind)}. Store it in a warehouse (L).`);
    }
  }
  return added;
}

// ---------------------------------------------------------------- thirst + warmth

/** True while the player stands close enough to a lit campfire to warm up. */
function nearLitFire(world) {
  const p = world.player;
  for (const fire of world.fires) {
    if (!isFireLit(fire)) continue;
    if (Math.hypot(fire.x - p.x, fire.y - p.y) < PLAYER.fireWarmRadius) return true;
  }
  return false;
}

/** True while the player stands close to a planted, still-burning torch. */
function nearLitTorch(world) {
  const p = world.player;
  for (const torch of world.torches) {
    if (!isTorchLit(torch)) continue;
    if (Math.hypot(torch.x - p.x, torch.y - p.y) < WARMTH.torchRadius) return true;
  }
  return false;
}

/** True while the player stands under a shelter roof (a roof blocks rain,
 * never warms: warmth comes only from a lit fire or torch). */
function underShelterRoof(world) {
  const p = world.player;
  for (const fire of world.fires) {
    if (!isFireSheltered(fire)) continue;
    if (Math.hypot(fire.x - p.x, fire.y - p.y) < SHELTER.radius) return true;
  }
  return false;
}

/** Start drinking at the pond shore (T): 2s standing still, +40 thirst. */
export function startDrinking(world) {
  const p = world.player;
  const drinking = world.drinking;
  if (drinking.active) return false;
  if (!isNearShore(world, p.x, p.y)) {
    note(world, 'Drink at the pond shore — stand by the water (T).');
    return false;
  }
  drinking.active = true;
  drinking.elapsed = 0;
  drinking.healthAtStart = p.health;
  note(world, 'Drinking… stand still for 2s.');
  return true;
}

/** One tick of an active drink: movement, attacking, pain or leaving the
 * shore cancels it; a full 2s awards +40 thirst. */
function stepDrinking(world, dt, input) {
  const drinking = world.drinking;
  if (!drinking.active) return;
  const p = world.player;
  const moved = input.mx !== 0 || input.my !== 0;
  const attacked = input.attack || input.gather;
  const hurt = p.health < drinking.healthAtStart;
  const leftShore = !isNearShore(world, p.x, p.y);
  if (moved || attacked || hurt || leftShore) {
    drinking.active = false;
    drinking.elapsed = 0;
    if (hurt) note(world, 'Pain broke your drink — no water.');
    else if (moved || leftShore) note(world, 'You moved — the drink is lost.');
    else note(world, 'Your drink was interrupted — no water.');
    return;
  }
  drinking.elapsed += dt;
  if (drinking.elapsed >= THIRST.drinkSeconds - 1e-6) {
    drinking.active = false;
    drinking.elapsed = 0;
    p.thirst = Math.min(THIRST.max, p.thirst + THIRST.drinkAmount);
    p.drinksTaken = (p.drinksTaken || 0) + 1;
    // v12: the drink gulp — the reward sound for standing still 2s.
    if (world.sound) world.sound.play('drink', world.time);
    note(world, `Drank deeply (+${THIRST.drinkAmount} thirst).`);
  }
}

// ---------------------------------------------------------------- sleep / fatigue

/** Wake the sleeper with a reason; an interrupted sleep gives nothing. */
export function wakeSleep(world, reason) {
  const p = world.player;
  if (!p.sleeping) return;
  p.sleeping = false;
  p.sleepElapsed = 0;
  note(world, reason);
}

/** Start sleeping at a shelter roof (N): 30s, -70 fatigue + 20 HP. */
export function startSleep(world) {
  const p = world.player;
  if (p.sleeping) return false;
  // No sleep during a siege: the beacon burning means wolves are coming
  // for it, and a wolf close by means the camp is not safe to doze in.
  if (world.beacon && world.beacon.lit) {
    note(world, 'No sleep during a siege — the beacon is burning!');
    return false;
  }
  for (const wolf of world.wolves) {
    if (Math.hypot(wolf.x - p.x, wolf.y - p.y) < SLEEP.siegeBlockRadius) {
      note(world, 'Too dangerous to sleep — a wolf is close!');
      return false;
    }
  }
  if (!underShelterRoof(world)) {
    note(world, 'Sleep under a shelter roof — build one over a campfire (B).');
    return false;
  }
  p.sleeping = true;
  p.sleepElapsed = 0;
  p.sleepStartFatigue = p.fatigue;
  p.sleepStartHealth = p.health;
  note(world, 'Sleeping… 30s. The world keeps moving — pain wakes you.');
  return true;
}

/** One tick of sleep: pain or a wolf close by interrupts; a full 30s
 * removes 70 fatigue and, when fatigue was not already low, heals 20 HP.
 * Sleep never cures bleeding — a bleed tick wakes the sleeper instead. */
function stepSleep(world, dt) {
  const p = world.player;
  if (!p.sleeping) return;
  if (p.health < p.sleepStartHealth) {
    wakeSleep(world, 'Pain wakes you — the sleep is lost.');
    return;
  }
  for (const wolf of world.wolves) {
    if (Math.hypot(wolf.x - p.x, wolf.y - p.y) < SLEEP.wakeRadius) {
      wakeSleep(world, 'Something stirs nearby — you wake up.');
      return;
    }
  }
  p.sleepElapsed += dt;
  if (p.sleepElapsed >= SLEEP.sleepSeconds - 1e-6) {
    const startFatigue = p.sleepStartFatigue;
    p.sleeping = false;
    p.sleepElapsed = 0;
    p.fatigue = Math.max(0, p.fatigue - SLEEP.fatigueRemoved);
    p.sleepsTaken = (p.sleepsTaken || 0) + 1;
    // v12: the morning birdsong — a full sleep is the safest sound in
    // the game.
    if (world.sound) world.sound.play('sleep', world.time);
    if (startFatigue >= SLEEP.healMinStartFatigue) {
      p.health = Math.min(PLAYER.maxHealth, p.health + SLEEP.healHp);
      note(world, `You wake rested — fatigue -${SLEEP.fatigueRemoved}, HP +${SLEEP.healHp}.`);
    } else {
      note(world, `You wake rested — fatigue -${SLEEP.fatigueRemoved}. (Too rested to heal.)`);
    }
  }
}

// ---------------------------------------------------------------- injuries / illness

/**
 * The bleed roll after a confirmed bite: one draw from the gameplay
 * stream, against the armor-tier chance (none 25% / leather 20% /
 * iron 15%). Bleeding is ONE non-stacking condition — while already
 * bleeding there is no roll at all, so no RNG is consumed.
 */
export function maybeBleed(world) {
  const p = world.player;
  if (p.bleeding) return false;
  const chance = INJURY.bleedChance[p.armorTier || 'none'] ?? INJURY.bleedChance.none;
  if (world.rngGame() < chance) {
    p.bleeding = true;
    p.bleedTicks = 0;
    note(world, 'The bite tore deep — you are bleeding! Bandage it (I).');
    return true;
  }
  return false;
}

function nearBench(world) {
  const p = world.player;
  for (const bench of world.workbenches) {
    if (Math.hypot(bench.x - p.x, bench.y - p.y) < 130) return true;
  }
  return false;
}

/** Craft a bandage at a workbench: 1 herb + 1 hide. */
export function craftBandage(world) {
  const p = world.player;
  if (!nearBench(world)) {
    note(world, 'Stand by a workbench to craft a bandage (I).');
    return false;
  }
  if (p.herbs < INJURY.bandageHerbs || p.hides < INJURY.bandageHides) {
    note(world, `A bandage needs ${INJURY.bandageHerbs} herb + ${INJURY.bandageHides} hide.`);
    return false;
  }
  p.herbs -= INJURY.bandageHerbs;
  p.hides -= INJURY.bandageHides;
  p.bandages = (p.bandages || 0) + 1;
  note(world, 'Bandage crafted (1 herb + 1 hide).');
  return true;
}

/** Use a bandage: stops the bleeding. */
function useBandageNow(world) {
  const p = world.player;
  if (!p.bleeding) return false;
  if ((p.bandages || 0) <= 0) return false;
  p.bandages -= 1;
  p.bleeding = false;
  p.bleedTicks = 0;
  note(world, 'Bandaged — the bleeding stops.');
  return true;
}

/**
 * The I key, context-sensitive: a bleeding player with a bandage uses it
 * (healing is urgent, even at a bench); otherwise, at a bench, it crafts
 * one; in the field with nothing to do it says so.
 */
export function bandageAction(world) {
  const p = world.player;
  if (p.bleeding && (p.bandages || 0) > 0) return useBandageNow(world);
  if (nearBench(world)) return craftBandage(world);
  if (p.bleeding) {
    note(world, 'No bandages — craft one at a workbench (I).');
    return false;
  }
  note(world, 'You are not bleeding. Stand by a workbench to craft a bandage (I).');
  return false;
}

/** Craft medicine at a workbench: 2 herbs. */
export function craftMedicine(world) {
  const p = world.player;
  if (!nearBench(world)) {
    note(world, 'Stand by a workbench to brew medicine (M).');
    return false;
  }
  if (p.herbs < INJURY.medicineHerbs) {
    note(world, `Medicine needs ${INJURY.medicineHerbs} herbs.`);
    return false;
  }
  p.herbs -= INJURY.medicineHerbs;
  p.medicine = (p.medicine || 0) + 1;
  note(world, 'Medicine brewed (2 herbs).');
  return true;
}

/** Take medicine: cures sickness. */
function useMedicineNow(world) {
  const p = world.player;
  if (!p.sick) return false;
  if ((p.medicine || 0) <= 0) return false;
  p.medicine -= 1;
  p.sick = false;
  note(world, 'Medicine taken — the sickness clears.');
  return true;
}

/** The M key: a sick player with medicine takes it; otherwise, at a
 * bench, it brews one. */
export function medicineAction(world) {
  const p = world.player;
  if (p.sick && (p.medicine || 0) > 0) return useMedicineNow(world);
  if (nearBench(world)) return craftMedicine(world);
  if (p.sick) {
    note(world, 'No medicine — brew some at a workbench (M).');
    return false;
  }
  note(world, 'You are not sick. Stand by a workbench to brew medicine (M).');
  return false;
}

/**
 * Catch a sickness from an EVENT (never a per-tick roll): eating raw fish,
 * or stepping into the Mire poison fog. Already sick: nothing happens.
 */
export function catchSickness(world, cause) {
  const p = world.player;
  if (p.sick) return false;
  p.sick = true;
  note(world, cause === 'fish'
    ? 'That fish was raw — you feel sick. Take medicine (M).'
    : 'The poison fog seeps into you — you feel sick. Take medicine (M).');
  return true;
}

// ---------------------------------------------------------------- morale

function moraleCooldowns(p) {
  if (!p.moraleCooldowns) p.moraleCooldowns = { heavy: -99, beacon: -99, lowHp: -99 };
  return p.moraleCooldowns;
}

function addMorale(world, delta) {
  const p = world.player;
  p.morale = clamp01_100((p.morale || MORALE.start) + delta);
}

/** A single hit of 15+ HP (after armor): morale -8, at most once per 5s. */
export function onHeavyDamage(world, dealt) {
  if (dealt < MORALE.heavyDamageThreshold) return;
  const p = world.player;
  const cd = moraleCooldowns(p);
  if (world.time - cd.heavy < MORALE.heavyDamageCooldownSeconds) return;
  cd.heavy = world.time;
  addMorale(world, -MORALE.heavyDamageDrop);
  note(world, 'That hurt — morale falls.');
}

/** Health crossing below 25: morale -10, at most once per 10s. */
export function onLowHp(world, before, after) {
  if (before < MORALE.lowHpThreshold || after >= MORALE.lowHpThreshold) return;
  const p = world.player;
  const cd = moraleCooldowns(p);
  if (world.time - cd.lowHp < MORALE.lowHpCooldownSeconds) return;
  cd.lowHp = world.time;
  addMorale(world, -MORALE.lowHpDrop);
  note(world, 'Barely standing — morale falls.');
}

/** The beacon taking damage: morale -5, at most once per 10s. */
export function onBeaconDamage(world) {
  const p = world.player;
  const cd = moraleCooldowns(p);
  if (world.time - cd.beacon < MORALE.beaconDamageCooldownSeconds) return;
  cd.beacon = world.time;
  addMorale(world, -MORALE.beaconDamageDrop);
  note(world, 'The beacon is taking damage — morale falls.');
}

/** Eating a cooked meal: morale +5. */
export function onMealEaten(world) {
  addMorale(world, MORALE.mealRise);
}

/** Slaying an Ashfang: morale +10. */
export function onAshfangSlain(world) {
  addMorale(world, MORALE.ashfangKillRise);
  note(world, 'Ashfang slain — morale rises!');
}

/** Lighting the beacon: morale +10, once per night (no relight spam). */
export function onBeaconLit(world) {
  if (world.moraleBeaconNight === world.day) return;
  world.moraleBeaconNight = world.day;
  addMorale(world, MORALE.beaconLitRise);
  note(world, 'The beacon burns — morale rises!');
}

// ---------------------------------------------------------------- exertion coupling

/**
 * The effective exertion for the Tired check: E_effective = min(100,
 * E + 0.5F). Fatigue feeds the threshold — it NEVER halves the exertion
 * cap (that would make an exhausted player less exhausted).
 */
export function effectiveExertion(world) {
  const p = world.player;
  return Math.min(100, (p.exertion || 0) + 0.5 * (p.fatigue || 0));
}

/**
 * The exertion-recovery rate multiplier: thirst-0 halves it, sickness
 * halves it, morale below 30 halves it — but the product never drops
 * below the 0.35x floor (three halvings would be 0.125x).
 */
export function recoveryRateMultiplier(world) {
  const p = world.player;
  let m = 1;
  if ((p.thirst ?? THIRST.max) <= 0) m *= THIRST.zeroRecoveryMultiplier;
  if (p.sick) m *= SICKNESS.recoveryMultiplier;
  if ((p.morale ?? MORALE.start) < MORALE.lowThreshold) m *= MORALE.lowRecoveryMultiplier;
  return Math.max(RECOVERY_FLOOR, m);
}

// ---------------------------------------------------------------- warehouse

function tooCloseTo(world, x, y, minGap) {
  const all = [...world.fires, ...world.walls, ...world.workbenches, ...world.torches,
    ...(world.warehouses || [])];
  if (world.beacon) all.push(world.beacon);
  for (const thing of all) {
    const dx = thing.x - x;
    const dy = thing.y - y;
    if (dx * dx + dy * dy < minGap * minGap) return true;
  }
  return false;
}

/** Build a warehouse (L): 6 wood + 4 stone, holds 297/150, max 2. */
export function buildWarehouse(world) {
  const p = world.player;
  if ((world.warehouses || []).length >= STORAGE.warehouseMaxCount) {
    note(world, 'Two warehouses are plenty.');
    return false;
  }
  if (p.wood < STORAGE.warehouseWood || p.stone < STORAGE.warehouseStone) {
    note(world, `A warehouse needs ${STORAGE.warehouseWood} wood + ${STORAGE.warehouseStone} stone.`);
    return false;
  }
  const x = p.x + p.facing * 46;
  const y = p.y + 30;
  if (tooCloseTo(world, x, y, 56)) {
    note(world, 'Too close to another structure.');
    return false;
  }
  p.wood -= STORAGE.warehouseWood;
  p.stone -= STORAGE.warehouseStone;
  world.warehouses.push({ x, y, wood: 0, stone: 0, berries: 0, ore: 0, hides: 0 });
  p.builtCount += 1;
  note(world, 'Warehouse built — deposit surplus here (Y), withdraw (P).');
  return true;
}

/** The nearest warehouse within interaction range, or null (local only —
 * there is no remote access). */
export function nearestWarehouse(world) {
  const p = world.player;
  let best = null;
  let bestDist = STORAGE.interactRange;
  for (const wh of world.warehouses || []) {
    const d = Math.hypot(wh.x - p.x, wh.y - p.y);
    if (d < bestDist) { bestDist = d; best = wh; }
  }
  return best;
}

/** Deposit everything carried into the nearest warehouse (Y), up to its caps. */
export function depositAll(world) {
  const wh = nearestWarehouse(world);
  if (!wh) {
    note(world, 'Stand by a warehouse to deposit (Y).');
    return false;
  }
  let moved = false;
  for (const kind of CAPPED_KINDS) {
    const room = Math.max(0, STORAGE.warehouseCaps[kind] - wh[kind]);
    const take = Math.min(world.player[kind] || 0, room);
    if (take > 0) {
      world.player[kind] -= take;
      wh[kind] += take;
      moved = true;
    }
  }
  note(world, moved ? 'Deposited into the warehouse.' : 'Nothing to deposit — the warehouse is full or your pockets are empty.');
  return moved;
}

/** Withdraw from the nearest warehouse (P), up to the personal caps. */
export function withdrawAll(world) {
  const wh = nearestWarehouse(world);
  if (!wh) {
    note(world, 'Stand by a warehouse to withdraw (P).');
    return false;
  }
  let moved = false;
  for (const kind of CAPPED_KINDS) {
    const room = Math.max(0, personalCap(kind) - (world.player[kind] || 0));
    const take = Math.min(wh[kind], room);
    if (take > 0) {
      wh[kind] -= take;
      world.player[kind] = (world.player[kind] || 0) + take;
      moved = true;
    }
  }
  note(world, moved ? 'Withdrew from the warehouse.' : 'Nothing to withdraw — the warehouse is empty or your pockets are full.');
  return moved;
}

// ---------------------------------------------------------------- per-tick step

/**
 * One tick of the v11 systems, in stable order: drink channel, sleep
 * channel, thirst (integer ticks), warmth + freezing, fatigue (awake
 * only), bleed ticks, fog-entry sickness. Called late in stepWorld, so
 * every HP change this tick is already visible to the sleep interrupt.
 */
export function stepSurvival(world, dt, input) {
  const p = world.player;
  if (!p || world.gameOver) return;
  const wasSleeping = p.sleeping === true;

  stepDrinking(world, dt, input);
  stepSleep(world, dt);

  // Thirst: 1 point per 4s on an integer tick counter (240 fixed ticks).
  p.thirstTicks = (p.thirstTicks || 0) + 1;
  if (p.thirstTicks >= THIRST.drainSecondsPerPoint * 60) {
    p.thirstTicks = 0;
    p.thirst = Math.max(0, (p.thirst ?? THIRST.max) - 1);
  }
  // At 0 thirst: 1 HP per 5s (300 ticks), and exertion recovery halves
  // (see recoveryRateMultiplier).
  if ((p.thirst ?? THIRST.max) <= 0) {
    p.thirstZeroTicks = (p.thirstZeroTicks || 0) + 1;
    if (p.thirstZeroTicks >= THIRST.zeroDamageSeconds * 60) {
      p.thirstZeroTicks = 0;
      p.health = Math.max(0, p.health - 1);
      world.lastDamageCause = 'thirst';
    }
  } else {
    p.thirstZeroTicks = 0;
  }

  // Warmth: Frost Ridge drains -2/s (leather -25%); a lit campfire warms
  // +6/s, a planted lit torch +1.5/s. A shelter roof warms nothing.
  let warmthDelta = 0;
  if (inCold(p.x, p.y)) {
    warmthDelta -= WARMTH.coldDrainPerSecond
      * (p.armorTier === 'leather' ? WARMTH.leatherDrainMultiplier : 1) * dt;
  }
  if (nearLitFire(world)) warmthDelta += WARMTH.fireRegenPerSecond * dt;
  if (nearLitTorch(world)) warmthDelta += WARMTH.torchRegenPerSecond * dt;
  p.warmth = clamp01_100((p.warmth ?? WARMTH.max) + warmthDelta);
  // Warmth 0 REPLACES the zone cold hunger penalty (see drainHunger):
  // in the cold at 0 warmth the hunger drain is normal and freezing
  // costs 1 HP/s instead. Never multiplied, never stacked.
  if (inCold(p.x, p.y) && (p.warmth ?? WARMTH.max) <= 0 && p.health > 0) {
    p.health = Math.max(0, p.health - WARMTH.freezeDamagePerSecond * dt);
    world.lastDamageCause = 'freeze';
    if (world.rngVisual() < dt * 0.5) note(world, 'You are freezing — get to a fire!');
  }

  // Fatigue: passive +0.15/s while awake; sleep pauses it (the sleep
  // itself removes 70 on completion).
  if (!wasSleeping) {
    p.fatigue = Math.min(SLEEP.max, (p.fatigue || 0) + SLEEP.passivePerSecond * dt);
  }

  // Bleeding: 1 HP per 2s (120 ticks) until a bandage stops it. Sleep
  // never cures it — the HP loss wakes the sleeper (see stepSleep).
  if (p.bleeding) {
    p.bleedTicks = (p.bleedTicks || 0) + 1;
    if (p.bleedTicks >= INJURY.bleedDamageSeconds * 60) {
      p.bleedTicks = 0;
      p.health = Math.max(0, p.health - 1);
      world.lastDamageCause = 'bleed';
    }
  } else {
    p.bleedTicks = 0;
  }

  // Sickness from the Mire poison: the ENTRY is the event. Standing in
  // the fog never re-rolls while already sick; leaving and re-entering
  // after a cure triggers it again.
  const inFogNow = inPoisonFog(p.x, p.y);
  if (inFogNow && !p.inFog) catchSickness(world, 'fog');
  p.inFog = inFogNow;
}

// ---------------------------------------------------------------- HUD lines

/** The survival status line: active conditions, fatigue, morale. */
export function survivalStatusLine(world) {
  return `${survivalConditionsLine(world)} · ${fatigueMoraleLine(world)}`;
}

/** v12: the conditions half of the survival line — the HUD draws it on
 * its own row so a long condition list can never crowd the beacon line.
 * "✓ Healthy" when nothing ails the player. */
export function survivalConditionsLine(world) {
  const p = world.player;
  const bits = [];
  if (p.bleeding) bits.push('🩸 Bleeding (I)');
  if (p.sick) bits.push('🤒 Sick (M)');
  if (p.sleeping) bits.push(`💤 Sleeping ${Math.floor(p.sleepElapsed || 0)}s/30s`);
  return bits.length ? bits.join(' · ') : '✓ Healthy';
}

/** v12: the fatigue/morale half of the survival line — its own HUD row. */
export function fatigueMoraleLine(world) {
  const p = world.player;
  const morale = Math.round(p.morale ?? MORALE.start);
  return `😴 Fatigue ${Math.round(p.fatigue || 0)} · ${(p.morale ?? MORALE.start) < MORALE.lowThreshold
    ? `💔 Morale ${morale} LOW` : `🙂 Morale ${morale}`}`;
}

/** The skills line: Woodcutting / Fishing / Combat levels. */
export function skillsStatusLine(world) {
  // v12: short labels — "Wood"/"Fish" fit the panel; the full names
  // are in the How to Play screen.
  return `🌲 Wood Lv${skillLevel(world, 'woodcutting')} · 🎣 Fish Lv${skillLevel(world, 'fishing')} · ⚔️ Combat Lv${skillLevel(world, 'combat')}`;
}
