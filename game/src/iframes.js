// Dodge i-frames (v15, opengame skill-flow): a dodge is not just a
// reposition — it is a defensive tool. While the player is
// invulnerable, combat damage is refused entirely (see damagePlayer
// in equipment.js): no health loss, no hurt flash, no bleed, no bite
// sound, no morale hit, no log line. Poison, cold, hunger and thirst
// never come through damagePlayer, so damage-over-time is unaffected
// — the frames only ever block a hit.
//
// The state is one timestamp on the player, `invulnerableUntil`
// (game time in seconds). It enters the gameplay hash (world.js, C
// segment), so a replay that dodges at a different time hashes
// differently — as it should: the dodge changed the fight.
//
// Tuning log (adversarial-v15, 7 strategies x 12 seeds, band in
// brackets — S1 2-5, S2 8-12, S3 7-11, S4 2-6, S5 10-12, S6 8-12,
// S7 10-12; replay-v15 must stay 7/7):
//   - 0.4s dodge / 1.0s post-hit: idle from nightfall survives 6000
//     ticks (Day 2, 83 HP) — the post-hit window lets near-fire regen
//     (2.5 HP/s) outpace the pack. Not run through adversarial.
//   - 0.4s / 0.5s: idle survives 6000 ticks (Day 2, 51 HP).
//   - 0.4s / 0.3s: idle survives 6000 ticks (Day 2, 42 HP);
//     adversarial 15/16 — S3 12/12, one above its 7-11 band.
//   - 0.3s / 0.3s: adversarial 15/16 — S3 still 12/12.
//   - 0.3s / 0.15s: adversarial 16/16 (S1 4, S2 12, S3 11, S4 4,
//     S5 11, S6 12, S7 12) — SHIPPED. The post-hit window is the
//     driver: it only needs to block the immediate second bite in a
//     mobbing, and 0.15s is enough for that without letting the pack's
//     bites desynchronise into regen. At 0.15s the idle gate is
//     untouched too (idle still dies tick 2083, cause wolf — the
//     pack's bites arrive seconds apart, never inside the window).
//   - 0.4s / 0.15s: adversarial 14/16 — S3 back to 12/12 AND S4 to
//     7/12 (band 2-6). The dodge window itself moves S3/S4, so 0.4s
//     cannot ship even with the short post-hit window.
//   The shipped 0.3s dodge is below the 0.4s skill-flow target —
//   that target is a v16 input, not a reason to break the bands.
export const DODGE_IFRAME_SECONDS = 0.3;
export const POST_HIT_IFRAME_SECONDS = 0.15;

/** Whether the player is untouchable right now. */
export function playerInvulnerable(world) {
  const player = world && world.player;
  return !!player && player.invulnerableUntil > world.time;
}
