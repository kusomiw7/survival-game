// Emberwild v15 — noise / threat-memory perception.
//
// Every player action makes sound, and enemies hunt by sound: a wolf
// inside the noise radius leaves its stalk / hunt / patrol and walks to
// the noise source, looks around for ~6s, then resumes what it was
// doing. The player sees every noise as a brief expanding ring, so
// "loud = dangerous" is learned by playing, not by reading.
//
// Starting numbers (brief): walking 30px, dodge 90px, chopping 160px,
// mining 220px, combat 140px, fishing 20px; investigate ~6s. Two of
// them were tuned by the adversarial evidence — walk 30 -> 20 and
// combat 140 -> 110 (see the NOISE table below) — and the tuned values
// are what the tests pin. Change them only with adversarial evidence
// — never to fix a balance number (enemy HP / damage / player damage
// are off-limits).
//
// Determinism: every noise event bumps world.noiseSeq, which enters
// the gameplay hash, and the investigating wolf's full state (source,
// previous state and its remaining time) is hashed with the wolf. The
// rings themselves are presentation only (like particles): they are
// created by deterministic events and never steer the simulation.
import { C } from './palette.js';

export const NOISE = {
  // Tuned from the brief's starting values by the adversarial evidence
  // (see test/adversarial-v15.mjs): walk 30 -> 20 and combat 140 ->
  // 110. At the starting values the farming-only strategy won 1/12
  // (band 2-6) and the trap-heavy strategy 12/12 (band 7-11); at the
  // tuned values the full table lands in band (S1 3, S2 12, S3 11,
  // S4 2, S5 11, S6 11, S7 12). The investigate duration was swept
  // 1-6s and made no difference to any win count, so it stays at 6s.
  // Why these two: a footstep at 30px alerts wolves already on top of
  // the player, so its investigate interrupt mostly perturbs fight
  // timing (a wolf about to wind up investigates instead, desyncing
  // the pilot's dodge/counter timing); at 20px only wolves in
  // immediate contact hear footsteps. A swing whoosh at 140px reaches
  // wolves still stalking at range and pulls them into the fight; at
  // 110px it reaches only wolves already closing in, so the fight
  // stays local. No other radius moved, and no HP/damage number did.
  walk: 20,
  dodge: 90,
  chop: 160,
  mine: 220,
  combat: 110,
  fish: 20,
  investigateSeconds: 6,
  ringSeconds: 0.6,
  // A footstep sounds every 60px travelled (~0.3s at walk speed).
  walkStepPx: 60,
  // Close enough to the source to stop and look around.
  arrivePx: 20,
  // The investigate itself uses the hunt's windup range and full speed
  // (see stepInvestigate): a wolf that finds the player at the source
  // attacks like a hunting wolf would. Two gentler variants were tried
  // and measured, and both break the adversarial bands — the grid is in
  // the report. A 60px find range + 0.55x approach lands S1 5, S3 12,
  // Siege 12, v3 5/7 (S3/Siege one win over); a 90px find range + 0.55x
  // lands S1 7, S3 11, Siege 10, v3 4/7 (S1 over, scenario 3 lost);
  // 70px and 80px at 0.55x land S3 12 with S1 6 and 3. The original
  // (hunt range, full speed) is the only one with all bands in range
  // (S1 3, S2 12, S3 11, S4 2, S5 11, S6 11, S7 12, Siege 11). The
  // windup during investigate is essential, not optional: without it
  // the noise becomes a free-kill lure (the pilot kills investigating
  // wolves that never fight back) and the bands break upward
  // (S1 7/12, S3 12/12, S4 9/12, Siege 12/12).
};

/** The states a noise can interrupt. Committed states (windup / strike
 *  / recovery), fleeing wolves, and a burrower's warning / emergence
 *  never drop what they are doing for a sound. */
export function isInterruptible(wolf) {
  return wolf.state === 'stalk' || wolf.state === 'hunt'
    || wolf.state === 'burrow' || wolf.state === 'surface';
}

/**
 * Emit a noise event at (x, y). Every enemy inside the radius that can
 * be interrupted investigates the source. The ring is visual only; the
 * sequence counter and the wolves' investigate state are gameplay and
 * enter the hash. No RNG is drawn here — the event is a pure function
 * of the caller's deterministic action.
 */
export function emitNoise(world, x, y, radius, kind) {
  if (!world) return;
  world.noiseSeq = (world.noiseSeq || 0) + 1;
  if (!world.noiseRings) world.noiseRings = [];
  world.noiseRings.push({ x, y, radius, life: NOISE.ringSeconds, maxLife: NOISE.ringSeconds, kind });
  for (const wolf of world.wolves || []) {
    if (!isInterruptible(wolf)) continue;
    if (Math.hypot(wolf.x - x, wolf.y - y) > radius) continue;
    wolf.prevState = wolf.state;
    wolf.prevStateTime = wolf.stateTime;
    wolf.state = 'investigate';
    wolf.stateTime = NOISE.investigateSeconds;
    wolf.investigateX = x;
    wolf.investigateY = y;
  }
}

/** One tick of the noise rings (visual only — rings never enter the hash). */
export function stepNoise(world, dt) {
  const rings = world.noiseRings || [];
  for (let i = rings.length - 1; i >= 0; i -= 1) {
    rings[i].life -= dt;
    if (rings[i].life <= 0) rings.splice(i, 1);
  }
}

/** How many wolves are investigating right now (HUD / tests). */
export function investigatingCount(world) {
  let n = 0;
  for (const wolf of world.wolves || []) if (wolf.state === 'investigate') n += 1;
  return n;
}

// The ring colour: gold reads over dark ground and dark night alike,
// and it is a frozen palette colour — no new colour is introduced.
export const NOISE_RING_COLOUR = C.GOLD;
export const INVESTIGATE_MARK_COLOUR = C.GOLD;
