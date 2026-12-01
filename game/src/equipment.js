// Emberwild v10: equipment progression. Stone axe -> iron axe -> steel
// axe, leather armor -> iron armor, over a workbench upgrade chain.
// Restrained by construction: normal-hit kill counts never change across
// tiers (wolf 2 hits, Ashfang 3 hits at every axe — the table is computed
// in test/logic-v10.mjs), gathering speed is a cooldown divisor on GATHER
// swings only, and yield per hit never changes. Armor reduces incoming
// COMBAT damage only (bites, strikes, projectiles, emergence) — never
// poison, cold, or starvation.
//
// The counterattack bonus is 1.5x (v9): stone counter 51, iron counter
// 57 (one iron counter kills a 55 HP wolf), steel counter 66.
import { COMBAT, EQUIPMENT } from './config.js';
import { onHeavyDamage, onLowHp } from './survival.js';
import { applyFeel } from './feel.js';
import { playerInvulnerable, POST_HIT_IFRAME_SECONDS } from './iframes.js';

function note(world, text) {
  world.log.unshift(text);
  if (world.log.length > 4) world.log.length = 4;
}

/** The player's current axe damage (34 / 38 / 44). */
export function axeDamage(world) {
  const tier = world.player.axeTier || 'stone';
  return EQUIPMENT.axe[tier].damage;
}

/** The player's current counterattack damage (damage x 1.5). */
export function counterDamage(world) {
  return axeDamage(world) * COMBAT.counterattackMultiplier;
}

/** The player's gathering-speed multiplier (1.0 / 1.15 / 1.30). */
export function gatherSpeed(world) {
  const tier = world.player.axeTier || 'stone';
  return EQUIPMENT.axe[tier].gatherSpeed;
}

/** The player's incoming-combat-damage reduction (0 / 0.10 / 0.20). */
export function armorReduction(world) {
  const tier = world.player.armorTier || 'none';
  return EQUIPMENT.armor[tier].reduction;
}

/**
 * Apply incoming COMBAT damage to the player with the armor reduction.
 * Returns the damage actually dealt (fractional — the simulation already
 * runs on fractional health). Poison, cold and starvation never pass
 * through here. `label` is the attack's name; the log line carries the
 * real (armor-reduced) damage.
 */
export function damagePlayer(world, amount, label, cause) {
  // v15: i-frames (iframes.js) — a dodge or a recent hit makes the
  // player untouchable, so combat damage is refused entirely: no
  // health loss, no hurt flash, no bite count, no morale hit, no log
  // line, and the defeat screen never names a hit that dealt nothing.
  // Poison / cold / hunger / thirst never come through here, so DoT
  // is unaffected. Returns the damage dealt (0 when blocked).
  if (playerInvulnerable(world)) return 0;
  // v12: remember what hurt the player (category only) — the defeat
  // screen names the cause. Starve/poison/bleed/freeze/thirst mark
  // themselves at their own damage sites in world.js / survival.js.
  if (world) world.lastDamageCause = cause || 'unknown';
  const player = world.player;
  const before = player.health;
  const dealt = amount * (1 - armorReduction(world));
  player.health = Math.max(0, player.health - dealt);
  // v15: taking a hit grants post-hit i-frames (iframes.js) — 1.0s
  // during which the next hit is refused, so one bad moment cannot
  // chain into an instant multi-bite death.
  if (dealt > 0) player.invulnerableUntil = world.time + POST_HIT_IFRAME_SECONDS;
  player.hurtFlash = 0.35;
  player.bitesTaken = (player.bitesTaken || 0) + 1;
  player.biteDamage = (player.biteDamage || 0) + dealt;
  // v15: taking a combat hit is Heavy (feel.js) — 0.8 trauma and a
  // 100ms hit-stop. Presentation only, never the hash.
  applyFeel(world, 'heavy');
  // v11 morale events: a single heavy hit (15+ HP after armor) and
  // health crossing below 25 both cost morale (each source has its own
  // cooldown, so one bad night cannot zero it in seconds).
  onHeavyDamage(world, dealt);
  onLowHp(world, before, player.health);
  if (world.log) {
    const line = label ? `${label} (-${Math.round(dealt)} HP)` : `You take ${Math.round(dealt)} damage!`;
    world.log.unshift(line);
    if (world.log.length > 4) world.log.length = 4;
  }
  return dealt;
}

/** The nearest workbench within 130px of the player, or null. */
export function nearestBench(world) {
  const p = world.player;
  let best = null;
  let bestDist = 130;
  for (const bench of world.workbenches) {
    const d = Math.hypot(bench.x - p.x, bench.y - p.y);
    if (d < bestDist) { bestDist = d; best = bench; }
  }
  return best;
}

/**
 * Upgrade a workbench (key 6): T1 -> T2 costs 6 wood + 4 stone, T2 -> T3
 * costs 8 wood + 4 ore. A T3 bench is the top; a further press is refused
 * for free. Every check runs before any resource moves.
 */
export function upgradeWorkbench(world) {
  const player = world.player;
  const bench = nearestBench(world);
  if (!bench) { note(world, 'Stand by a workbench to upgrade it (6).'); return false; }
  const tier = bench.tier || 1;
  if (tier >= 3) { note(world, 'This workbench is already masterwork (T3).'); return false; }
  const cost = tier === 1 ? EQUIPMENT.benchT2 : EQUIPMENT.benchT3;
  if (player.wood < (cost.wood || 0) || player.stone < (cost.stone || 0) || player.ore < (cost.ore || 0)) {
    note(world, tier === 1
      ? `Workbench T2 needs ${EQUIPMENT.benchT2.wood} wood + ${EQUIPMENT.benchT2.stone} stone.`
      : `Workbench T3 needs ${EQUIPMENT.benchT3.wood} wood + ${EQUIPMENT.benchT3.ore} ore.`);
    return false;
  }
  player.wood -= cost.wood || 0;
  player.stone -= cost.stone || 0;
  player.ore -= cost.ore || 0;
  bench.tier = tier + 1;
  player.builtCount += 1;
  note(world, tier === 1 ? 'Workbench upgraded to T2 — ironwork unlocked!' : 'Workbench upgraded to T3 — masterwork!');
  return true;
}

/**
 * Craft the next axe (key 7) at a workbench: iron needs a T2 bench and
 * 4 ore + 3 wood; steel needs a T3 bench, the iron axe, and 6 ore + 4
 * wood. A steel axe is the top; a further press is refused for free.
 */
export function craftAxe(world) {
  const player = world.player;
  const bench = nearestBench(world);
  if (!bench) { note(world, 'Stand by a workbench to forge an axe (7).'); return false; }
  const tier = player.axeTier || 'stone';
  if (tier === 'steel') { note(world, 'Your steel axe is already the best there is.'); return false; }
  if (tier === 'stone') {
    if ((bench.tier || 1) < 2) { note(world, 'An iron axe needs a T2 workbench — upgrade it first (6).'); return false; }
    if (player.ore < EQUIPMENT.ironAxe.ore || player.wood < EQUIPMENT.ironAxe.wood) {
      note(world, `An iron axe needs ${EQUIPMENT.ironAxe.ore} ore + ${EQUIPMENT.ironAxe.wood} wood.`);
      return false;
    }
    player.ore -= EQUIPMENT.ironAxe.ore;
    player.wood -= EQUIPMENT.ironAxe.wood;
    player.axeTier = 'iron';
    note(world, 'Iron axe forged! 38 damage, 1.15x gathering speed.');
    return true;
  }
  // tier === 'iron': steel.
  if ((bench.tier || 1) < 3) { note(world, 'A steel axe needs a T3 workbench — upgrade it first (6).'); return false; }
  if (player.ore < EQUIPMENT.steelAxe.ore || player.wood < EQUIPMENT.steelAxe.wood) {
    note(world, `A steel axe needs ${EQUIPMENT.steelAxe.ore} ore + ${EQUIPMENT.steelAxe.wood} wood.`);
    return false;
  }
  player.ore -= EQUIPMENT.steelAxe.ore;
  player.wood -= EQUIPMENT.steelAxe.wood;
  player.axeTier = 'steel';
  note(world, 'Steel axe forged! 44 damage, 1.30x gathering speed.');
  return true;
}

/**
 * Craft the next armor (key 8) at a workbench: leather needs 3 hides +
 * 2 wood; iron needs the leather armor and 6 ore. Iron armor is the top.
 */
export function craftArmor(world) {
  const player = world.player;
  const bench = nearestBench(world);
  if (!bench) { note(world, 'Stand by a workbench to craft armor (8).'); return false; }
  const tier = player.armorTier || 'none';
  if (tier === 'iron') { note(world, 'Your iron armor is already the best there is.'); return false; }
  if (tier === 'none') {
    if (player.hides < EQUIPMENT.leatherArmor.hides || player.wood < EQUIPMENT.leatherArmor.wood) {
      note(world, `Leather armor needs ${EQUIPMENT.leatherArmor.hides} wolf hides + ${EQUIPMENT.leatherArmor.wood} wood.`);
      return false;
    }
    player.hides -= EQUIPMENT.leatherArmor.hides;
    player.wood -= EQUIPMENT.leatherArmor.wood;
    player.armorTier = 'leather';
    note(world, 'Leather armor crafted! 10% less damage from attacks.');
    return true;
  }
  // tier === 'leather': iron.
  if (player.ore < EQUIPMENT.ironArmor.ore) {
    note(world, `Iron armor needs ${EQUIPMENT.ironArmor.ore} ore.`);
    return false;
  }
  player.ore -= EQUIPMENT.ironArmor.ore;
  player.armorTier = 'iron';
  note(world, 'Iron armor crafted! 20% less damage from attacks.');
  return true;
}

/** A slain enemy's deterministic hide drop: no roll, always the table. */
export function hideDropFor(variant) {
  return EQUIPMENT.hideDrops[variant] || 0;
}

/** One-line equipment status for the HUD. */
export function equipmentStatusLine(world) {
  const p = world.player;
  const axe = (p.axeTier || 'stone')[0].toUpperCase() + (p.axeTier || 'stone').slice(1);
  const armor = p.armorTier && p.armorTier !== 'none'
    ? ` · ${p.armorTier[0].toUpperCase() + p.armorTier.slice(1)} armor`
    : '';
  // v12: the ore/hide emojis are dropped — the words fit the panel and
  // the axe/armor emojis carry the line's identity.
  return `🪓 ${axe} axe${armor} · ${p.ore} ore · ${p.hides} hides`;
}
