// The Beacon of Dawn: the win condition. One beacon, built in daylight from
// Day 3 on, near a workbench; lit only at night (V), it burns for a signal.
// Keep it lit for a continuous 25s and the signal completes; survive until
// dawn with the beacon still standing and the player alive, and the night is
// won. The beacon does not repel wolves, heal, or replace a campfire — it is
// a target: an Ashfang chews it like a wall, and the Ashstorm burns its fuel
// 1.5x. This module owns all beacon rules; the world only calls stepBeacon
// each tick and checks signalComplete at dawn.
// This module imports config only: no cycle back into world.js.
import { ASHFANG, BEACON, NIGHT_END, NIGHT_START, REPAIR, SIEGE } from './config.js';
import { C } from './palette.js';
import { onBeaconDamage, onBeaconLit } from './survival.js';

function note(world, text) {
  world.log.unshift(text);
  if (world.log.length > 4) world.log.length = 4;
}

/** True while the beacon carries a flame. */
export function isBeaconLit(beacon) {
  return !!beacon && beacon.lit === true && beacon.fuel > 0;
}

/** True when the beacon stands with a completed signal this night. */
export function signalComplete(world) {
  return !!world.beacon && world.beacon.signalDone === true;
}

/** The nearest workbench within beacon range of a point, or null. */
function nearestBenchWithin(world, x, y) {
  let best = null;
  let bestDist = BEACON.benchRange;
  for (const bench of world.workbenches) {
    const d = Math.hypot(bench.x - x, bench.y - y);
    if (d < bestDist) { bestDist = d; best = bench; }
  }
  return best;
}

function tooCloseTo(world, x, y, minGap) {
  // Workbenches are NOT in this list on purpose: the beacon is meant to
  // stand next to a bench (its placement is anchored to one), and a bench is
  // a flat table with no collision. Fires, walls and torches still block.
  const all = [...world.fires, ...world.walls, ...world.torches];
  if (world.beacon) all.push(world.beacon);
  for (const thing of all) {
    const dx = thing.x - x;
    const dy = thing.y - y;
    if (dx * dx + dy * dy < minGap * minGap) return true;
  }
  return false;
}

/**
 * Build the beacon (V, daylight, Day 3+): 12 wood + 9 stone, within 130px
 * of a workbench, at most one. Every check runs before any resource moves.
 */
export function buildBeacon(world) {
  const player = world.player;
  if (world.beacon) { note(world, 'The beacon already stands.'); return false; }
  if (world.day < BEACON.unlockDay) {
    note(world, `The beacon unlocks on Day ${BEACON.unlockDay} — survive until then.`);
    return false;
  }
  if (world.clock >= NIGHT_START && world.clock < NIGHT_END) {
    note(world, 'Build the beacon in daylight — the signal is lit at night.');
    return false;
  }
  if (player.wood < BEACON.woodCost || player.stone < BEACON.stoneCost) {
    note(world, `Beacon needs ${BEACON.woodCost} wood + ${BEACON.stoneCost} stone.`);
    return false;
  }
  const x = player.x + player.facing * 46;
  const y = player.y + 30;
  if (!nearestBenchWithin(world, x, y)) {
    note(world, 'Build the beacon near a workbench (V).');
    return false;
  }
  if (tooCloseTo(world, x, y, 56)) { note(world, 'Too close to another structure.'); return false; }
  player.wood -= BEACON.woodCost;
  player.stone -= BEACON.stoneCost;
  world.beacon = {
    x, y, health: BEACON.maxHealth, maxHealth: BEACON.maxHealth,
    lit: false, fuel: 0, maxFuel: BEACON.maxFuel,
    signal: 0, signalDone: false, flash: 0, repairCooldown: 0,
  };
  player.builtCount += 1;
  note(world, 'Signal beacon built — light it tonight (V) and keep it burning!');
  return true;
}

/** Light the beacon (V, night only): 4 wood for 45s of flame. */
export function activateBeacon(world) {
  const player = world.player;
  const beacon = world.beacon;
  if (!beacon) { note(world, 'No beacon — build one near a workbench (V).'); return false; }
  if (beacon.lit) { note(world, 'The beacon is already burning.'); return false; }
  if (world.clock < NIGHT_START || world.clock >= NIGHT_END) {
    note(world, 'Light the beacon at night — the signal is for the dark.');
    return false;
  }
  if (player.wood < BEACON.activateWoodCost) {
    note(world, `Lighting the beacon needs ${BEACON.activateWoodCost} wood.`);
    return false;
  }
  player.wood -= BEACON.activateWoodCost;
  beacon.lit = true;
  beacon.fuel = BEACON.burnSeconds;
  beacon.signal = 0;
  // v11: lighting the beacon raises morale (+10), once per night.
  onBeaconLit(world);
  // Ignition draws the siege: a 3s warning, then up to 2 ordinary wolves
  // are assigned to the beacon while it burns.
  world.siegeWarnUntil = world.time + 3;
  note(world, 'Beacon lit — keep the flame alive for 25s to send the signal!');
  note(world, '⚠ The beacon light draws the siege — wolves converge on it!');
  return true;
}

/** Stoke the burning beacon (V while lit): 2 wood = +15s, capped at 45s. */
export function refuelBeacon(world) {
  const player = world.player;
  const beacon = world.beacon;
  if (!beacon || !beacon.lit) { note(world, 'Light the beacon first (V).'); return false; }
  if (beacon.fuel >= beacon.maxFuel) { note(world, 'The beacon is already full of fuel.'); return false; }
  if (player.wood < BEACON.refuelWoodCost) {
    note(world, `Stoking the beacon needs ${BEACON.refuelWoodCost} wood.`);
    return false;
  }
  player.wood -= BEACON.refuelWoodCost;
  beacon.fuel = Math.min(beacon.maxFuel, beacon.fuel + BEACON.refuelSeconds);
  note(world, `Beacon stoked (+${BEACON.refuelSeconds}s of flame).`);
  return true;
}

/**
 * The V key, context-sensitive: build when there is no beacon, light when it
 * stands unlit at night, stoke when it burns. Every path validates first.
 */
export function interactBeacon(world) {
  const beacon = world.beacon;
  if (!beacon) return buildBeacon(world);
  if (beacon.lit) return refuelBeacon(world);
  return activateBeacon(world);
}

/**
 * Repair the beacon (H): 2 wood patches 18 HP, 3s cooldown, 78px range.
 * Every check runs before any wood moves: full HP, out of range, no wood,
 * cooling down, or no beacon at all are all refused for free. A destroyed
 * beacon cannot be resurrected — repair is maintenance, not a rebuild.
 */
export function repairBeacon(world) {
  const player = world.player;
  const beacon = world.beacon;
  if (!beacon) { note(world, 'No beacon — build one near a workbench (V).'); return false; }
  if (beacon.health >= beacon.maxHealth) { note(world, 'The beacon is already at full strength.'); return false; }
  if (Math.hypot(beacon.x - player.x, beacon.y - player.y) > REPAIR.range) {
    note(world, 'Stand by the beacon to repair it (H).');
    return false;
  }
  if ((beacon.repairCooldown || 0) > 0) { note(world, 'Repair is still on cooldown — hold the line!'); return false; }
  if (player.wood < REPAIR.woodCost) {
    note(world, `Repairing the beacon needs ${REPAIR.woodCost} wood.`);
    return false;
  }
  player.wood -= REPAIR.woodCost;
  beacon.health = Math.min(beacon.maxHealth, beacon.health + REPAIR.heal);
  beacon.repairCooldown = REPAIR.cooldown;
  note(world, `Beacon repaired +${REPAIR.heal} HP (2 wood).`);
  return true;
}

/** True while the beacon has taken damage recently: the off-screen attack
 * indicator shows within one simulation step of a chew landing. */
export function beaconUnderAttack(world) {
  return !!world.beacon && (world.time - (world.beaconAttackedAt ?? -99)) < 3;
}

/**
 * One tick of the beacon: while lit at night it burns fuel (1.5x in the
 * Ashstorm) and the signal accumulates; at 25s the signal completes. When
 * the fuel runs out the flame dies and the progress resets. At dawn the flame
 * dies too — the signal must be sent in one night.
 */
export function stepBeacon(world, dt, stormIsActive) {
  const beacon = world.beacon;
  if (!beacon) return;
  if (beacon.flash > 0) beacon.flash -= dt;
  if ((beacon.repairCooldown || 0) > 0) beacon.repairCooldown -= dt;
  if (!beacon.lit) return;
  if (world.clock < NIGHT_START || world.clock >= NIGHT_END) {
    // Dawn: the flame dies; a signal left unfinished is lost with it.
    beacon.lit = false;
    beacon.signal = 0;
    return;
  }
  const burn = stormIsActive ? 1.5 : 1;
  beacon.fuel = Math.max(0, beacon.fuel - dt * burn);
  beacon.signal += dt;
  // Floating point: 25s of 1/60 ticks sums to 24.99999…, so the completion
  // check carries a tiny epsilon — a full 25s of flame is a full 25s.
  if (beacon.signal >= BEACON.signalSeconds - 1e-6 && !beacon.signalDone) {
    beacon.signalDone = true;
    note(world, 'Signal sent! Survive until dawn — and keep the beacon standing!');
  }
  if (beacon.fuel <= 0) {
    beacon.lit = false;
    beacon.signal = 0;
    note(world, 'The beacon burned out — the signal is lost. Light it again (V).');
  }
}

/**
 * The Ashfang's beacon target: a lit beacon within its 340px siege range.
 * Walls come first (the enemy code checks those before calling this).
 */
export function beaconTarget(world, wolf) {
  const beacon = world.beacon;
  if (!beacon || !beacon.lit) return null;
  const d = Math.hypot(beacon.x - wolf.x, beacon.y - wolf.y);
  if (d > ASHFANG.wallTargetRange) return null;
  return beacon;
}

/**
 * A wolf chewing the beacon: an Ashfang deals its 18 HP wall damage, an
 * ordinary siege wolf deals 6 HP; both share a 1.2s cooldown. The damage
 * stamps the attack time, so the off-screen warning appears on the very
 * next frame. At 0 HP the beacon is destroyed, not just dark.
 */
export function chewBeaconBy(world, wolf, beacon) {
  if (wolf.attackCooldown > 0) return;
  const isAsh = wolf.variant === 'ashfang';
  const damage = isAsh ? ASHFANG.wallDamage : SIEGE.beaconDamage;
  const cooldown = isAsh ? ASHFANG.attackCooldown : SIEGE.attackCooldown;
  wolf.attackCooldown = cooldown;
  beacon.health = Math.max(0, beacon.health - damage);
  beacon.flash = 0.25;
  world.beaconAttackedAt = world.time;
  // v11: the beacon taking damage costs morale (-5, at most once per 10s).
  onBeaconDamage(world);
  if (world.particles) {
    const detail = world.visualDetail === undefined ? 1 : world.visualDetail;
    const random = world.rngVisual || Math.random;
    for (let i = 0; i < Math.round(6 * detail); i += 1) {
      world.particles.push({
        x: beacon.x + (random() - 0.5) * 20, y: beacon.y + (random() - 0.5) * 16,
        vx: (random() - 0.5) * 90, vy: (random() - 0.5) * 90,
        life: 0.4, maxLife: 0.4, colour: C.GOLD, size: 3,
      });
    }
  }
  if (beacon.health <= 0) {
    world.beacon = null;
    note(world, 'The beacon was smashed — the signal is lost!');
  }
}

/** An Ashfang chewing the beacon: same damage and cooldown as a wall chew. */
export function chewBeacon(world, wolf, beacon) {
  chewBeaconBy(world, wolf, beacon);
}

/** One-line objective for the HUD: what the beacon needs next. Kept short
 * so it fits the 300px top-left panel. While lit it shows the real state:
 * signal progress, integrity (HP), fuel, and the [V] stoke / [H] repair keys. */
export function beaconStatusLine(world) {
  const beacon = world.beacon;
  if (!beacon) {
    return world.day < BEACON.unlockDay
      ? `🎯 Beacon unlocks Day ${BEACON.unlockDay}`
      : '🎯 Build a signal beacon near a bench (V)';
  }
  if (beacon.signalDone) return '🎯 Signal sent! Survive until dawn!';
  // v12: the lit line drops the "/max" — "120 HP" reads at a glance and
  // fits the widened status panel without truncation.
  if (beacon.lit) return `🎯 Signal ${Math.min(BEACON.signalSeconds, Math.floor(beacon.signal))}/${BEACON.signalSeconds}s · ${Math.ceil(beacon.health)} HP · ${Math.ceil(beacon.fuel)}s fuel`;
  return `🎯 Beacon ${Math.ceil(beacon.health)}/${beacon.maxHealth} HP — light it tonight (V)`;
}
