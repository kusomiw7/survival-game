// Emberwild v10: cumulative exertion — the Project Zomboid benchmark
// system, reduced to one variable. No new button, no sleep system.
//   Gains: axe swing +2, gathering swing +1, dodge +6, walking through
//   an active hazard +1/s; walking 0, fishing 0; max 100; persists across
//   encounters and day/night.
//   Penalty: the attack-recovery multiplier ONLY — 1.2x at 68/100
//   ("Tired"). No damage reduction, no movement penalty, no HP drain.
//   Recovery: stationary + inactive -3/s, stationary + inactive near a
//   lit campfire -8/s, after a 1s delay following strenuous activity.
//   Attacking / gathering / dodging / fishing = no recovery. Eating never
//   removes exertion directly.
// Everything runs on fixed simulation ticks, the value is stored in the
// gameplay state, and it enters the gameplay hash.
//
// v11: the Tired check runs on the EFFECTIVE exertion, E_effective =
// min(100, E + 0.5F) (fatigue feeds the threshold, never the cap), and
// the recovery rate is multiplied by the combined v11 factor (thirst-0,
// sickness, low morale — floored at 0.35x).
import { EXERTION, PLAYER } from './config.js';
import { isFireLit } from './build.js';
import { effectiveExertion, recoveryRateMultiplier } from './survival.js';

/**
 * True while the player counts as "Tired": recovery is 1.2x. v11: the
 * check runs on the EFFECTIVE exertion, E_effective = min(100, E + 0.5F)
 * — fatigue feeds the threshold, it never halves the cap.
 */
export function isTired(world) {
  return effectiveExertion(world) >= EXERTION.tiredThreshold;
}

/** The attack-recovery multiplier right now: 1.2x when Tired, else 1.0x. */
export function recoveryMultiplier(world) {
  return isTired(world) ? EXERTION.tiredRecoveryMultiplier : 1.0;
}

/** Mark a strenuous action: the 1s recovery delay restarts from now. */
export function markStrenuous(world) {
  world.player.lastStrenuousAt = world.time;
}

/** Add exertion from a swing: +2 for a combat swing, +1 for a gather. */
export function addSwingExertion(world, combat) {
  const p = world.player;
  p.exertion = Math.min(EXERTION.max, (p.exertion || 0) + (combat ? EXERTION.axeSwing : EXERTION.gatherSwing));
  markStrenuous(world);
}

/** Add exertion from a dodge: +6. */
export function addDodgeExertion(world) {
  const p = world.player;
  p.exertion = Math.min(EXERTION.max, (p.exertion || 0) + EXERTION.dodge);
  markStrenuous(world);
}

/** True while the player stands close enough to a lit campfire to recover fast. */
export function nearLitFire(world) {
  const p = world.player;
  for (const fire of world.fires) {
    if (!isFireLit(fire)) continue;
    if (Math.hypot(fire.x - p.x, fire.y - p.y) < PLAYER.fireWarmRadius) return true;
  }
  return false;
}

/**
 * One tick of exertion. Walking through an active hazard adds +1/s;
 * recovery only runs while the player is stationary AND inactive AND
 * past the 1s delay after the last strenuous action. `active` is true
 * while the player is attacking, gathering, dodging, or fishing this
 * tick. `moving` is true while the player moves (keys or dodge).
 */
export function stepExertion(world, dt, { moving, active, inHazard }) {
  const p = world.player;
  if (p.exertion === undefined) p.exertion = 0;
  if (moving && inHazard) {
    p.exertion = Math.min(EXERTION.max, p.exertion + EXERTION.hazardWalkingPerSecond * dt);
    markStrenuous(world);
    return;
  }
  if (moving || active) return; // no recovery while moving or acting
  // NB: ?? not || — lastStrenuousAt is legitimately 0 at the start of a
  // run (world.time starts at 0), and 0 || -99 would silently substitute
  // -99 and skip the delay entirely for any strenuous action at t=0.
  if (world.time - (p.lastStrenuousAt ?? -99) < EXERTION.recoverDelaySeconds) return;
  const rate = nearLitFire(world) ? EXERTION.recoverNearFirePerSecond : EXERTION.recoverPerSecond;
  // v11: thirst-0, sickness and low morale each halve the recovery rate,
  // floored at 0.35x combined — never 0.125x.
  p.exertion = Math.max(0, p.exertion - rate * recoveryRateMultiplier(world) * dt);
}

/** One-line exertion status for the HUD (effective exertion: fatigue counts). */
export function exertionStatusLine(world) {
  const e = Math.round(effectiveExertion(world));
  return isTired(world) ? `⚡ Exertion ${e}/100 — TIRED (recovery 1.2x)` : `⚡ Exertion ${e}/100`;
}
