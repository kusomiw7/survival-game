// Emberwild v10: base upgrades — watchtower, traps, farm plots.
//   - Watchtower (6 wood + 4 stone, max 2): reveals approaching enemies
//     early (650px detection radius). It never extends weapon range and
//     never exposes a future enemy decision — it shows current positions
//     only, as edge indicators for off-screen enemies.
//   - Traps (4 wood + 2 stone, 24 dmg, 1 activation, rearm 1 wood, max 3):
//     no automatic rearming, no repeat activation by an enemy standing on
//     the same trap. Activation is atomic and in stable array order: the
//     first enemy in range triggers the trap, the trap disarms in the same
//     tick, and a second enemy cannot trigger the same trap that tick.
//   - Farm plots (4 wood + 2 stone, max 2): plant 1 berry, 96s of
//     SIMULATION time to grow (a tick deadline, never wall clock),
//     harvest 3 berries. A harvested plot is empty again, ready to replant.
// Storage is deferred: no inventory constraint justifies it.
import { FARM, TRAP, WATCHTOWER } from './config.js';
import { C } from './palette.js';
import { addResource, awardWoodcuttingXp } from './survival.js';

function note(world, text) {
  world.log.unshift(text);
  if (world.log.length > 4) world.log.length = 4;
}

function tooCloseTo(world, x, y, minGap) {
  const all = [...world.fires, ...world.walls, ...world.workbenches, ...world.torches,
    ...(world.watchtowers || []), ...(world.traps || []), ...(world.farms || [])];
  if (world.beacon) all.push(world.beacon);
  for (const thing of all) {
    const dx = thing.x - x;
    const dy = thing.y - y;
    if (dx * dx + dy * dy < minGap * minGap) return true;
  }
  return false;
}

/** Build a watchtower (key 9): 6 wood + 4 stone, at most 2. */
export function buildWatchtowerAt(world, x, y) {
  const player = world.player;
  if ((world.watchtowers || []).length >= WATCHTOWER.maxCount) {
    note(world, 'Two watchtowers are plenty.');
    return false;
  }
  if (player.wood < WATCHTOWER.woodCost || player.stone < WATCHTOWER.stoneCost) {
    note(world, `A watchtower needs ${WATCHTOWER.woodCost} wood + ${WATCHTOWER.stoneCost} stone.`);
    return false;
  }
  if (tooCloseTo(world, x, y, 56)) { note(world, 'Too close to another structure.'); return false; }
  player.wood -= WATCHTOWER.woodCost;
  player.stone -= WATCHTOWER.stoneCost;
  world.watchtowers.push({ x, y });
  player.builtCount += 1;
  note(world, 'Watchtower raised — approaching enemies show at the screen edge.');
  return true;
}

/** Build a watchtower at the player's facing offset (the 9 key). */
export function buildWatchtower(world) {
  const p = world.player;
  return buildWatchtowerAt(world, p.x + p.facing * 46, p.y + 30);
}

/**
 * Build or rearm a trap (key 0): near a spent trap, rearm it for 1 wood;
 * otherwise build a new one for 4 wood + 2 stone, at most 3 total.
 */
export function buildTrap(world) {
  const player = world.player;
  const p = player;
  // Rearm first: a spent trap within 78px is cheaper than a new one.
  let spent = null;
  let spentDist = 78;
  for (const trap of world.traps || []) {
    if (trap.armed) continue;
    const d = Math.hypot(trap.x - p.x, trap.y - p.y);
    if (d < spentDist) { spentDist = d; spent = trap; }
  }
  if (spent) {
    if (player.wood < TRAP.rearmWoodCost) {
      note(world, `Rearming a trap needs ${TRAP.rearmWoodCost} wood.`);
      return false;
    }
    player.wood -= TRAP.rearmWoodCost;
    spent.armed = true;
    note(world, 'Trap rearmed — one more bite in it.');
    return true;
  }
  if ((world.traps || []).length >= TRAP.maxCount) {
    note(world, 'Three traps are the most the camp can hold.');
    return false;
  }
  if (player.wood < TRAP.woodCost || player.stone < TRAP.stoneCost) {
    note(world, `A trap needs ${TRAP.woodCost} wood + ${TRAP.stoneCost} stone.`);
    return false;
  }
  const x = p.x + p.facing * 46;
  const y = p.y + 30;
  if (tooCloseTo(world, x, y, 44)) { note(world, 'Too close to another structure.'); return false; }
  player.wood -= TRAP.woodCost;
  player.stone -= TRAP.stoneCost;
  world.traps.push({ x, y, armed: true, id: world.traps.length });
  player.builtCount += 1;
  note(world, 'Trap set — 24 damage, one activation.');
  return true;
}

/**
 * One tick of traps: each armed trap, in stable array order, checks the
 * enemies in stable order (wolves, then the boss) for the first one
 * inside its 30px trigger radius. The trigger is atomic: the damage and
 * the disarm happen together, so a second enemy on the same trap this
 * tick cannot trigger it again, and an enemy standing on a spent trap
 * never retriggers it.
 */
export function stepTraps(world) {
  const traps = world.traps || [];
  if (traps.length === 0) return;
  const enemies = [...world.wolves];
  if (world.boss) enemies.push(world.boss);
  for (const trap of traps) {
    if (!trap.armed) continue;
    for (const enemy of enemies) {
      if (enemy.health <= 0) continue;
      if (Math.hypot(enemy.x - trap.x, enemy.y - trap.y) > TRAP.triggerRadius) continue;
      // Atomic activation: damage + disarm in the same tick.
      trap.armed = false;
      enemy.health -= TRAP.damage;
      enemy.flash = 0.2;
      world.player.trapsTriggered = (world.player.trapsTriggered || 0) + 1;
      // v12: the trap snap — the one sound that is also a victory
      // jingle for the base builder.
      if (world.sound) world.sound.play('trap', world.time);
      if (world.particles) {
        const detail = world.visualDetail === undefined ? 1 : world.visualDetail;
        const random = world.rngVisual || Math.random;
        for (let i = 0; i < Math.round(8 * detail); i += 1) {
          const angle = random() * Math.PI * 2;
          const power = (0.3 + random() * 0.7) * 70;
          world.particles.push({
            x: enemy.x, y: enemy.y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
            life: 0.5 + random() * 0.4, maxLife: 0.9, colour: C.GREY, size: 2 + random() * 3,
          });
        }
      }
      if (world.log) {
        world.log.unshift(enemy.variant === 'boss' ? 'A trap snaps on Ashlord! (-24 HP)' : 'A trap snaps shut! (-24 HP)');
        if (world.log.length > 4) world.log.length = 4;
      }
      break; // one enemy per trap per tick
    }
  }
}

/** The nearest farm plot within 78px of the player, or null. */
function nearestFarm(world) {
  const p = world.player;
  let best = null;
  let bestDist = 78;
  for (const farm of world.farms || []) {
    const d = Math.hypot(farm.x - p.x, farm.y - p.y);
    if (d < bestDist) { bestDist = d; best = farm; }
  }
  return best;
}

/**
 * The farm key (U), context-sensitive: near a ready plot, harvest 3
 * berries; near an empty plot, plant 1 berry (96s of simulation time to
 * grow); otherwise build a new plot for 4 wood + 2 stone, at most 2.
 */
export function farmAction(world) {
  const player = world.player;
  const farm = nearestFarm(world);
  if (farm) {
    if (farm.ready) {
      farm.ready = false;
      farm.planted = false;
      farm.growUntil = 0;
      // v11: the harvest passes through the personal berry cap (99), and
      // a completed harvest earns Woodcutting XP for what actually arrived.
      const added = addResource(world, 'berries', FARM.harvestBerries, 'berriesGathered');
      if (added > 0) awardWoodcuttingXp(world);
      player.farmHarvests = (player.farmHarvests || 0) + 1;
      note(world, `Harvested ${added} berries from the farm plot!`);
      return true;
    }
    if (!farm.planted) {
      if (player.berries < FARM.plantBerries) {
        note(world, `Planting needs ${FARM.plantBerries} berry.`);
        return false;
      }
      player.berries -= FARM.plantBerries;
      farm.planted = true;
      farm.growUntil = world.time + FARM.growthSeconds;
      note(world, 'Berry planted — it grows in 96s of daylight and dark alike.');
      return true;
    }
    note(world, `Still growing — ready in ${Math.max(0, Math.ceil(farm.growUntil - world.time))}s.`);
    return false;
  }
  if ((world.farms || []).length >= FARM.maxCount) {
    note(world, 'Two farm plots are the most the camp can tend.');
    return false;
  }
  if (player.wood < FARM.woodCost || player.stone < FARM.stoneCost) {
    note(world, `A farm plot needs ${FARM.woodCost} wood + ${FARM.stoneCost} stone.`);
    return false;
  }
  const x = player.x + player.facing * 46;
  const y = player.y + 30;
  if (tooCloseTo(world, x, y, 44)) { note(world, 'Too close to another structure.'); return false; }
  player.wood -= FARM.woodCost;
  player.stone -= FARM.stoneCost;
  world.farms.push({ x, y, planted: false, growUntil: 0, ready: false });
  player.builtCount += 1;
  note(world, 'Farm plot tilled — plant a berry in it (U).');
  return true;
}

/** One tick of farm growth: a planted plot whose deadline passed is ready. */
export function stepFarms(world) {
  for (const farm of world.farms || []) {
    if (farm.planted && !farm.ready && world.time >= farm.growUntil) {
      farm.ready = true;
    }
  }
}

/** Enemies a watchtower reveals: off-screen enemies within 650px of any
 * watchtower, in stable order. The renderer draws their edge indicators. */
export function watchtowerRevealed(world) {
  const towers = world.watchtowers || [];
  if (towers.length === 0) return [];
  const revealed = [];
  const enemies = [...world.wolves];
  if (world.boss) enemies.push(world.boss);
  for (const enemy of enemies) {
    for (const tower of towers) {
      if (Math.hypot(enemy.x - tower.x, enemy.y - tower.y) < WATCHTOWER.detectionRadius) {
        revealed.push(enemy);
        break;
      }
    }
  }
  return revealed;
}
