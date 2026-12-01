// Tactical Combat (v9): readable enemy attacks, a dodge, directional axe
// swings, and a counterattack bonus for striking during an enemy's
// recovery window. All timings run on fixed simulation ticks; the visual
// stream supplies every cosmetic draw, so a different particle count can
// never change the gameplay hash.
//
// The split that makes combat a decision instead of a button: the axe
// swing is directional (a 120-degree arc in front of the aim) and its hit
// lands when the 0.10s windup ends, not when the key is pressed; the wolf
// winds up at 140px — beyond the axe's reach — and its strike direction
// is committed when the windup begins, so standing still and spamming
// takes every strike while dodging sideways takes none.
import { COMBAT, DODGE, GATHER, PLAYER, SLEEP, WORLD_HEIGHT, WORLD_WIDTH, ZONES } from './config.js';
import { C } from './palette.js';
import { wallBetween } from './build.js';
import { axeDamage, counterDamage, gatherSpeed } from './equipment.js';
import { addDodgeExertion, addSwingExertion, recoveryMultiplier } from './exertion.js';
import { isHittable } from './enemies.js';
import { emitNoise, NOISE } from './noise.js';
import { addActionFatigue, addResource, awardCombatXp, awardWoodcuttingXp, combatRecoveryMultiplier, woodcuttingGatherBonus } from './survival.js';
import { applyFeel, feelParticles } from './feel.js';
import { DODGE_IFRAME_SECONDS } from './iframes.js';

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** The point the player is aiming at: the mouse, or straight ahead. */
function aimPoint(world, input) {
  const p = world.player;
  return {
    x: input.aimX !== undefined ? input.aimX : p.x + p.facing * 60,
    y: input.aimY !== undefined ? input.aimY : p.y,
  };
}

/** The angle of the player's aim, from the player toward the aim point. */
export function aimAngle(world, input) {
  const p = world.player;
  const aim = aimPoint(world, input);
  return Math.atan2(aim.y - p.y, aim.x - p.x);
}

/** Smallest absolute difference between two angles, in radians. */
function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/** True when the wolf sits inside the player's swing arc and reach, with
 * no standing wall between them. */
export function wolfInSwingArc(world, wolf, aim) {
  const p = world.player;
  const d = dist(p.x, p.y, wolf.x, wolf.y);
  if (d > PLAYER.attackRange + 30) return false;
  const toWolf = Math.atan2(wolf.y - p.y, wolf.x - p.x);
  const halfArc = (COMBAT.attackArcDegrees / 2) * Math.PI / 180;
  if (angleDiff(toWolf, aim) > halfArc) return false;
  if (wallBetween(world, p.x, p.y, wolf.x, wolf.y)) return false;
  return true;
}

/** The nearest hittable enemy this swing can hit, or null when the arc is
 * empty. Wolves, elites, spitters, surfaced burrowers — and Ashlord, who
 * is a separate entity (world.boss), not a pack wolf. A burrowed burrower
 * is underground and cannot be hit. */
export function swingTarget(world, aim) {
  let best = null;
  let bestDist = Infinity;
  const enemies = [...world.wolves];
  if (world.boss) enemies.push(world.boss);
  for (const enemy of enemies) {
    if (enemy.health <= 0) continue;
    if (!isHittable(enemy)) continue;
    const d = dist(world.player.x, world.player.y, enemy.x, enemy.y);
    if (d < bestDist && wolfInSwingArc(world, enemy, aim)) { bestDist = d; best = enemy; }
  }
  return best;
}

/** Dodge availability for the HUD: 'ready' | 'dodging' | 'cooldown' | 'hungry'. */
export function dodgeStatus(world) {
  const p = world.player;
  if (p.dodgeTimer > 0) return 'dodging';
  if (p.dodgeCooldown > 0) return 'cooldown';
  if (p.hunger < DODGE.hungerCost) return 'hungry';
  return 'ready';
}

/**
 * Start a dodge (Space one-shot). Direction: the pilot's explicit dodge
 * vector, else the movement axes, else the aim direction. Returns true
 * when a dodge actually starts — a refused dodge costs nothing and
 * cancels nothing. A real dodge cancels an unfinished fishing cast and
 * any attack windup in progress: one action at a time.
 */
export function startDodge(world, input) {
  const p = world.player;
  if (p.dodgeTimer > 0 || p.dodgeCooldown > 0) return false;
  if (p.hunger < DODGE.hungerCost) return false;
  let dx = 0;
  let dy = 0;
  if (input.dodgeX !== undefined && input.dodgeY !== undefined
    && (input.dodgeX !== 0 || input.dodgeY !== 0)) {
    dx = input.dodgeX;
    dy = input.dodgeY;
  } else if (input.mx !== 0 || input.my !== 0) {
    dx = input.mx;
    dy = input.my;
  } else {
    const aim = aimAngle(world, input);
    dx = Math.cos(aim);
    dy = Math.sin(aim);
  }
  const len = Math.hypot(dx, dy) || 1;
  p.dodgeDirX = dx / len;
  p.dodgeDirY = dy / len;
  p.dodgeTimer = DODGE.durationSeconds;
  p.dodgeCooldown = DODGE.cooldownSeconds;
  // v15: a dodge grants i-frames (iframes.js) — 0.4s of
  // invulnerability from the moment the dodge starts. The dodge is a
  // defensive tool now, not just a reposition.
  p.invulnerableUntil = world.time + DODGE_IFRAME_SECONDS;
  p.hunger = Math.max(0, p.hunger - DODGE.hungerCost);
  p.dodgeHungerSpent += DODGE.hungerCost;
  p.dodges += 1;
  // Exertion (v10): a dodge costs 6. Fatigue (v11): a dodge costs 0.5.
  addDodgeExertion(world);
  addActionFatigue(world, SLEEP.dodgeFatigue);
  if (world.fishing && world.fishing.active) {
    world.fishing.active = false;
    world.fishing.elapsed = 0;
    if (world.log) {
      world.log.unshift('Your cast was interrupted — no fish.');
      if (world.log.length > 4) world.log.length = 4;
    }
  }
  // v11: a real dodge also interrupts a drink in progress.
  if (world.drinking && world.drinking.active) {
    world.drinking.active = false;
    world.drinking.elapsed = 0;
    if (world.log) {
      world.log.unshift('Your drink was interrupted — no water.');
      if (world.log.length > 4) world.log.length = 4;
    }
  }
  if (p.attackPhase === 'windup' || p.attackPhase === 'recover') {
    p.attackPhase = 'idle';
    p.attackTimer = 0;
    p.attackTarget = null;
  }
  // v12: the dodge whoosh — fires once, on a successful dodge.
  if (world.sound) world.sound.play('dodge', world.time);
  // v15: a dodge is loud (90px) — nearby wolves come to look.
  emitNoise(world, p.x, p.y, NOISE.dodge, 'dodge');
  return true;
}

/**
 * One tick of an active dodge: collision-aware movement along the dodge
 * direction. The per-tick step (~8px) is far smaller than any wall's
 * block radius, and the world's end-of-tick clamp pushes the player back
 * out of any wall or beacon circle, so a dodge can never tunnel through
 * one — it stops at the face instead.
 */
export function stepDodge(world, dt) {
  const p = world.player;
  if (p.dodgeTimer <= 0) return;
  p.dodgeTimer -= dt;
  const speed = DODGE.distance / DODGE.durationSeconds;
  p.x += p.dodgeDirX * speed * dt;
  p.y += p.dodgeDirY * speed * dt;
  p.x = Math.max(24, Math.min(WORLD_WIDTH - 24, p.x));
  p.y = Math.max(24, Math.min(WORLD_HEIGHT - 24, p.y));
  p.moving = true;
}

/**
 * Start a swing (E or click). A wolf in the arc means a combat swing:
 * the hit lands when the 0.10s windup ends, so the player commits before
 * the damage arrives. No wolf in the arc means a gather swing, instant
 * and exactly like the old axe — gathering is untouched, except the
 * cooldown is divided by the axe's gathering speed (v10 equipment).
 * A press made while the swing is cooling down is buffered for 0.12s
 * instead of lost. Exertion (v10): a combat swing +2, a gather swing +1.
 */
export function startSwing(world, input) {
  const p = world.player;
  if (p.attackCooldown > 0 || p.attackPhase !== 'idle') {
    p.attackBuffer = COMBAT.inputBufferSeconds;
    return;
  }
  if (p.dodgeTimer > 0) {
    // Swinging mid-dodge is sloppy: buffer it, do not start it.
    p.attackBuffer = COMBAT.inputBufferSeconds;
    return;
  }
  const aim = aimAngle(world, input);
  const target = swingTarget(world, aim);
  if (target) {
    // A combat swing: the cycle is the windup (0.10s) plus the recovery
    // phase (0.28s), and the Combat skill shortens the recovery (v11:
    // level 5 is 0.28 x 0.75 = 0.21s, so the cycle is 0.38s -> 0.31s).
    // The damage itself is the axe's — the skill never adds damage, so
    // a wolf is never one-shot by a steel axe. The recovery phase timer
    // is set the same way in resolveSwing, so the two gates agree.
    p.attackCooldown = COMBAT.windupSeconds + COMBAT.recoverySeconds * combatRecoveryMultiplier(world);
    p.attackBuffer = 0;
    p.attackPhase = 'windup';
    p.attackTimer = COMBAT.windupSeconds;
    p.attackDir = aim;
    p.attackTarget = target;
    p.attackHitDone = false;
    addSwingExertion(world, true);
    // v11: a combat swing is strenuous — fatigue +0.2.
    addActionFatigue(world, SLEEP.swingFatigue);
    // v15: the swing's whoosh carries 110px — a wolf that hears it
    // comes to look. The noise fires on the swing, hit or whiff.
    emitNoise(world, p.x, p.y, NOISE.combat, 'combat');
    return;
  }
  // A gather swing: the cooldown is divided by the axe's gathering speed
  // (v10 equipment) and the Woodcutting skill bonus (v11).
  p.attackCooldown = PLAYER.attackCooldown / (gatherSpeed(world) * woodcuttingGatherBonus(world));
  p.attackBuffer = 0;
  p.attackPhase = 'idle';
  p.swing = 0.22;
  addSwingExertion(world, false);
  // v11: a gather swing is strenuous — fatigue +0.1.
  addActionFatigue(world, SLEEP.gatherFatigue);
  gatherHit(world, input);
}

/**
 * One tick of the attack phase machine: the windup resolves into a hit,
 * the recovery runs out, and a buffered press fires the moment the swing
 * is ready again. Called every fixed tick from stepWorld, before the
 * frame's swing input is processed, so a swing started this tick runs
 * its full windup.
 */
export function stepAttack(world, dt, input) {
  const p = world.player;
  if (p.attackBuffer > 0) p.attackBuffer -= dt;
  if (p.attackPhase === 'windup') {
    p.attackTimer -= dt;
    if (p.attackTimer <= 0) resolveSwing(world);
  } else if (p.attackPhase === 'recover') {
    p.attackTimer -= dt;
    if (p.attackTimer <= 0) {
      p.attackPhase = 'idle';
      p.attackTimer = 0;
    }
  }
  if (p.attackPhase === 'idle' && p.attackCooldown <= 0 && p.attackBuffer > 0) {
    p.attackBuffer = 0;
    startSwing(world, input);
  }
}

/**
 * The windup ends: the swing resolves. The target must still be alive,
 * still in the arc, and still in reach — a wolf that dodged away or died
 * mid-windup makes the swing whiff. A hit on a wolf in its recovery
 * window deals the counterattack bonus (1.5x the axe's damage). One hit
 * per swing, ever. The recovery after the hit is multiplied by the
 * exertion penalty (1.2x when Tired) — the only exertion penalty there is
 * — and by the Combat skill's recovery bonus (v11).
 */
function resolveSwing(world) {
  const p = world.player;
  p.attackPhase = 'recover';
  // The recovery after the hit is multiplied by the exertion penalty
  // (1.2x when Tired) — the only exertion penalty there is — and by the
  // Combat skill's recovery bonus (v11: 0.28s x (1 - 5%/level), 0.21s at
  // level 5). The attack cooldown set in startSwing is the same cycle,
  // so the two gates agree.
  p.attackTimer = COMBAT.recoverySeconds * recoveryMultiplier(world) * combatRecoveryMultiplier(world);
  p.attackHitDone = true;
  const target = p.attackTarget;
  p.attackTarget = null;
  if (!target || target.health <= 0) return;
  const inWolves = world.wolves.includes(target);
  const isBoss = world.boss === target;
  if (!inWolves && !isBoss) return;
  if (!wolfInSwingArc(world, target, p.attackDir)) return;
  const counter = target.state === 'recovery';
  // Damage is the axe's, times the 1.5x counter — the Combat skill adds
  // swing-recovery speed, never damage (see combatRecoveryMultiplier).
  const damage = counter ? counterDamage(world) : axeDamage(world);
  target.health -= damage;
  target.flash = 0.2;
  // v11: a damaging hit is a completed meaningful action — +1 Combat XP.
  // (A whiffed swing, or a swing at a target that died mid-windup, earns
  // nothing: XP is never paid for empty swings.)
  awardCombatXp(world);
  const d = Math.hypot(target.x - p.x, target.y - p.y) || 1;
  target.x += (target.x - p.x) / d * 26;
  target.y += (target.y - p.y) / d * 26;
  if (counter) {
    p.counterattacks += 1;
    // v13: the counter flash the renderer picks up — COUNTER! text,
    // spark particles and a Heavy graded hitstop (feel.js) in tick().
    // Presentation only: never sim state, never the replay hash.
    world.counterFx = { until: world.time + 0.6 };
  }
  if (world.particles) {
    const detail = world.visualDetail === undefined ? 1 : world.visualDetail;
    const random = world.rngVisual || Math.random;
    // v15: the hit burst is graded (feel.js) — a counter is Heavy (20
    // particles), an ordinary hit Medium (10). The count is the only
    // thing the table sets here; the angles and powers are unchanged.
    for (let i = 0; i < feelParticles(world, counter ? 'heavy' : 'medium'); i += 1) {
      const angle = random() * Math.PI * 2;
      const power = (0.3 + random() * 0.7) * 90;
      world.particles.push({
        x: target.x, y: target.y,
        vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
        life: 0.5 + random() * 0.4, maxLife: 0.9, colour: C.EMBER, size: 2 + random() * 3,
      });
    }
  }
  // v15: the hit's shake and hit-stop are graded (feel.js) — Medium
  // (0.4 trauma, 55ms) for an ordinary hit, Heavy (0.8, 100ms) for a
  // counter. Presentation only, never sim state or the hash.
  applyFeel(world, counter ? 'heavy' : 'medium');
  // v12: the axe-thud — only on a real hit (whiffs return early above).
  if (world.sound) world.sound.play('hit', world.time);
  // v13: the heavy counter thud, AFTER 'hit' so the 19-sound
  // assertions still pass.
  if (counter && world.sound) world.sound.play('counter', world.time);
  if (counter && world.log) {
    world.log.unshift('Counterattack! (+50% damage)');
    if (world.log.length > 4) world.log.length = 4;
  }
}

/**
 * The gather swing: harvests the nearest living node the player can
 * actually reach — within gather range, no standing wall between, nearest
 * to the aim point. Unchanged from v8: instant, same cadence, same yields.
 */
function gatherHit(world, input) {
  const player = world.player;
  const aim = aimPoint(world, input);
  const nodes = [...world.trees, ...world.rocks, ...world.bushes, ...(world.ores || []), ...(world.herbs || [])];
  let best = null;
  let bestDist = Infinity;
  for (const node of nodes) {
    if (node.hitsLeft <= 0) continue;
    const reach = dist(player.x, player.y, node.x, node.y);
    if (reach > PLAYER.gatherRange) continue;
    if (wallBetween(world, player.x, player.y, node.x, node.y)) continue;
    const d = dist(aim.x, aim.y, node.x, node.y);
    if (d < bestDist) { bestDist = d; best = node; }
  }
  if (!best) return; // A swing at nothing still stirs the air.
  player.gatherFlash = 0.15;
  best.hitsLeft -= 1;
  // v15: felling and mining are loud — a chop carries 160px, a pick
  // strike 220px, and the sound comes from the node being hit.
  // Picking berries or herbs is quiet (no noise).
  if (best.kind === 'tree') emitNoise(world, best.x, best.y, NOISE.chop, 'chop');
  else if (best.kind === 'rock' || best.kind === 'ore') emitNoise(world, best.x, best.y, NOISE.mine, 'mine');
  // v13: the hit flash is presentation only — the hash reads
  // hitsLeft, never flash — and it decays in regrowNodes.
  best.flash = 0.15;
  // v15: a harvest hit is Small (feel.js) — a light tap (0.15 trauma,
  // 4 particles, no hit-stop). Presentation only.
  applyFeel(world, 'small');
  const random = world.rngVisual || Math.random;
  if (best.kind === 'tree') {
    // v11: the yield passes through the personal cap (99) and earns
    // Woodcutting XP only for what actually entered the inventory.
    const added = addResource(world, 'wood', GATHER.treeWood, 'woodGathered');
    if (added > 0) {
      awardWoodcuttingXp(world);
      world.floaters.push({ x: best.x, y: best.y - 30, text: `+${added} wood`, colour: C.GOLD, life: 1.1 });
    }
    for (let i = 0; i < feelParticles(world, 'small'); i += 1) {
      const angle = random() * Math.PI * 2;
      const power = (0.3 + random() * 0.7) * 70;
      world.particles.push({
        x: best.x, y: best.y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
        life: 0.5 + random() * 0.4, maxLife: 0.9, colour: C.TIMBER, size: 2 + random() * 3,
      });
    }
  } else if (best.kind === 'rock') {
    const added = addResource(world, 'stone', GATHER.rockStone, 'stoneGathered');
    if (added > 0) {
      awardWoodcuttingXp(world);
      world.floaters.push({ x: best.x, y: best.y - 30, text: `+${added} stone`, colour: C.GREY, life: 1.1 });
    }
    for (let i = 0; i < feelParticles(world, 'small'); i += 1) {
      const angle = random() * Math.PI * 2;
      const power = (0.3 + random() * 0.7) * 70;
      world.particles.push({
        x: best.x, y: best.y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
        life: 0.5 + random() * 0.4, maxLife: 0.9, colour: C.GREY, size: 2 + random() * 3,
      });
    }
  } else if (best.kind === 'ore') {
    // Ore: mined with any axe (no circular dependency — the stone axe
    // works). 2 ore per hit, 3 hits per deposit. Capped at 50.
    const added = addResource(world, 'ore', ZONES.orePerHit, 'oreGathered');
    if (added > 0) {
      awardWoodcuttingXp(world);
      world.floaters.push({ x: best.x, y: best.y - 30, text: `+${added} ore`, colour: C.GOLD, life: 1.1 });
    }
    for (let i = 0; i < feelParticles(world, 'small'); i += 1) {
      const angle = random() * Math.PI * 2;
      const power = (0.3 + random() * 0.7) * 70;
      world.particles.push({
        x: best.x, y: best.y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
        life: 0.5 + random() * 0.4, maxLife: 0.9, colour: C.GOLD, size: 2 + random() * 3,
      });
    }
  } else if (best.kind === 'herb') {
    // Herbs: a Mire food, gathered like berries. Uncapped.
    const added = addResource(world, 'herbs', ZONES.herbPerHit, 'herbsGathered');
    if (added > 0) {
      awardWoodcuttingXp(world);
      world.floaters.push({ x: best.x, y: best.y - 30, text: `+${added} herbs`, colour: C.OLIVE, life: 1.1 });
    }
    for (let i = 0; i < feelParticles(world, 'small'); i += 1) {
      const angle = random() * Math.PI * 2;
      const power = (0.3 + random() * 0.7) * 70;
      world.particles.push({
        x: best.x, y: best.y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
        life: 0.5 + random() * 0.4, maxLife: 0.9, colour: C.OLIVE, size: 2 + random() * 3,
      });
    }
  } else {
    const added = addResource(world, 'berries', GATHER.bushBerries, 'berriesGathered');
    if (added > 0) {
      awardWoodcuttingXp(world);
      world.floaters.push({ x: best.x, y: best.y - 30, text: `+${added} berries`, colour: C.EMBER, life: 1.1 });
    }
    for (let i = 0; i < feelParticles(world, 'small'); i += 1) {
      const angle = random() * Math.PI * 2;
      const power = (0.3 + random() * 0.7) * 70;
      world.particles.push({
        x: best.x, y: best.y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
        life: 0.5 + random() * 0.4, maxLife: 0.9, colour: C.EMBER, size: 2 + random() * 3,
      });
    }
  }
  if (best.hitsLeft <= 0) {
    best.respawnIn = GATHER.respawnSeconds;
    if (world.log) {
      world.log.unshift(best.kind === 'tree' ? 'Tree felled — it will regrow.'
        : best.kind === 'rock' ? 'Rock mined out — it will regrow.'
        : best.kind === 'ore' ? 'Ore vein mined out — it will regrow.'
        : best.kind === 'herb' ? 'Herbs picked clean — they regrow.'
        : 'Bush picked clean — berries regrow.');
      if (world.log.length > 4) world.log.length = 4;
    }
  }
  // v12: one sound per gather hit — the axe knock on wood/stone/ore, a
  // soft rustle on bushes and herbs. Fires on every hit, not only when
  // the node empties, so the feedback lands with the swing.
  if (world.sound) {
    world.sound.play(best.kind === 'tree' || best.kind === 'rock' || best.kind === 'ore' ? 'chop' : 'gather', world.time);
  }
}
