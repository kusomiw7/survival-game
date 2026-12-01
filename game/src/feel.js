// Emberwild v15 — graded game feel (opengame game-feel-craft S/M/H
// table, adapted to Emberwild's shake scale).
//
// opengame's table (game-feel-craft.md): Small trauma 0.08-0.18, no
// hit-stop, 0-4 particles; Medium 0.25-0.45, 45-70ms hit-stop, 6-12
// particles; Heavy 0.55-0.85, 80-120ms hit-stop, 14-24 particles.
// Emberwild's world.shake is an amplitude that decays at 3/s (see
// world.js), so the same proportions read as a light tap / solid hit /
// heavy blow on this game's 0-1 shake scale: Small 0.15, Medium 0.4,
// Heavy 0.8. The mapping of verbs to tiers:
//   Small  — chop / gather / pick (a harvest hit, not a fight hit)
//   Medium — axe hit on a wolf, fishing hook (a landed blow)
//   Heavy  — counterattack, Ashlord heavy / slam, being mob-bitten
//            (a fight-turning hit, or damage taken)
//
// Everything here is presentation only: shake, hit-stop and particle
// counts never enter the gameplay hash and never steer the sim. The
// hit-stop itself is a wall-time freeze in main.js (the v13 pattern):
// the sim posts a request (world.hitstopRequest, ms) and main.js drops
// that much rAF time before stepping. A hit-stop request is NOT sim
// state — it is never hashed, and resetWorld clears it. The input
// buffer (0.12s, combat.js) already covers presses made during a
// hit-stop, so no input is ever lost to one.
//
// Per-actor hit-stop (opengame freezes only attacker + victim) is NOT
// implemented: Emberwild's hit-stop is a wall-time render freeze, not
// a sim freeze, and converting it would touch the fixed-step sim for
// no visible gain at these durations (55-100ms).
export const FEEL = {
  small: { trauma: 0.15, hitstopMs: 0, particles: 4 },
  medium: { trauma: 0.4, hitstopMs: 55, particles: 10 },
  heavy: { trauma: 0.8, hitstopMs: 100, particles: 20 },
};

/** Apply one graded feedback pulse: shake (at least the tier's
 * trauma — a bigger shake already running is never shrunk) and a
 * hit-stop request (the longest pending request wins). */
export function applyFeel(world, tier) {
  const f = FEEL[tier];
  if (!f || !world) return;
  world.shake = Math.max(world.shake || 0, f.trauma);
  if (f.hitstopMs > 0) {
    world.hitstopRequest = Math.max(world.hitstopRequest || 0, f.hitstopMs);
  }
}

/** The particle count for a tier, scaled by the world's visual detail
 * (0 = off, 1 = full). The spawn sites keep their own angle/power
 * rolls; only the count comes from the table. */
export function feelParticles(world, tier) {
  const detail = world.visualDetail === undefined ? 1 : world.visualDetail;
  return Math.round(FEEL[tier].particles * detail);
}
