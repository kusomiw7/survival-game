// Wildwater Expedition (v8): fishing from the pond. A rod crafted at the
// workbench, a 3s still cast at the pond's elliptical shoreline, 2 fish a
// day, and a fish meal cooked at a lit campfire (see cooking.js — the meal
// is the existing cooked meal, not a new food type). This module owns the
// rod, the cast and the shoreline geometry; the world only calls
// startFishing on the Q one-shot and stepFishing every tick, and the pond
// stock is replenished by the day rollover in world.js.
//
// Determinism: the cast timer advances only through simulation ticks, a
// completed 3s cast always awards exactly 1 fish when stock is available
// (there is no catch-probability roll), and every visual effect (ripples,
// splashes) draws from the visual stream, never the gameplay hash.
import { FISHING } from './config.js';

function note(world, text) {
  world.log.unshift(text);
  if (world.log.length > 4) world.log.length = 4;
}

/**
 * Distance from a point to the pond's elliptical shoreline, measured along
 * the radial line from the pond centre. The pond is an ellipse (rx = the
 * drawn radius, ry = 0.62 of it), not a circle: a point 48px from the
 * circle can be 86px from the ellipse on a diagonal, so the shoreline test
 * must use the real ellipse geometry.
 */
export function distanceToShore(world, x, y) {
  const pond = world.pond;
  const dx = x - pond.x;
  const dy = y - pond.y;
  const rx = pond.radius;
  const ry = pond.ry;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.min(rx, ry);
  // Normalised radius: 1.0 exactly on the ellipse. The ellipse radius in
  // this direction is r(theta); the point sits at q * r(theta), so the
  // radial distance to the shoreline is |q - 1| * r(theta).
  const q = Math.sqrt((dx / rx) * (dx / rx) + (dy / ry) * (dy / ry));
  const cos = dx / len;
  const sin = dy / len;
  const rTheta = (rx * ry) / Math.sqrt((ry * cos) * (ry * cos) + (rx * sin) * (rx * sin));
  return Math.abs(q - 1) * rTheta;
}

/** True when the point stands within FISHING.shoreRange of the shoreline. */
export function isNearShore(world, x, y) {
  return distanceToShore(world, x, y) <= FISHING.shoreRange;
}

/**
 * Craft a fishing rod (J): 4 wood + 2 stone at a workbench, Day 1 on.
 * Unlimited durability, one rod only — a second craft is refused and
 * spends nothing. Every check runs before any resource moves.
 */
export function craftFishingRod(world) {
  const player = world.player;
  if (player.hasRod) { note(world, 'You already have a fishing rod.'); return false; }
  let nearBench = false;
  for (const bench of world.workbenches) {
    const dx = bench.x - player.x;
    const dy = bench.y - player.y;
    if (dx * dx + dy * dy < FISHING.benchRange * FISHING.benchRange) { nearBench = true; break; }
  }
  if (!nearBench) { note(world, 'Stand by the workbench to craft a fishing rod (J).'); return false; }
  if (player.wood < FISHING.rodWoodCost || player.stone < FISHING.rodStoneCost) {
    note(world, `A fishing rod needs ${FISHING.rodWoodCost} wood + ${FISHING.rodStoneCost} stone.`);
    return false;
  }
  player.wood -= FISHING.rodWoodCost;
  player.stone -= FISHING.rodStoneCost;
  player.hasRod = true;
  note(world, 'Fishing rod crafted — stand by the pond shore and press Q to fish.');
  return true;
}

/**
 * Start a cast (Q): rod in hand, standing by the shoreline, fish in the
 * pond. A repeated Q while a cast is already running is ignored — it never
 * restarts the timer and never starts a parallel cast.
 */
export function startFishing(world) {
  const player = world.player;
  const fishing = world.fishing;
  if (fishing.active) return false;
  if (!player.hasRod) { note(world, 'You need a fishing rod — craft one at the workbench (J).'); return false; }
  if (!isNearShore(world, player.x, player.y)) { note(world, 'Stand by the pond shore to fish (Q).'); return false; }
  if (world.pond.fishStock <= 0) { note(world, 'The pond is fished out — it restocks at dawn.'); return false; }
  fishing.active = true;
  fishing.elapsed = 0;
  fishing.healthAtStart = player.health;
  note(world, 'Casting… stand still for 3s.');
  return true;
}

/**
 * One tick of an active cast. Movement, attacking, taking damage, or
 * leaving the shoreline cancels the cast with no fish. A full 3s of
 * standing still awards exactly 1 fish and spends exactly 1 stock — the
 * stock decreases only here, on a completed catch, never on a cancel.
 */
export function stepFishing(world, dt, input) {
  const fishing = world.fishing;
  if (!fishing.active) return;
  const player = world.player;
  const moved = input.mx !== 0 || input.my !== 0;
  const attacked = input.attack || input.gather;
  const hurt = player.health < fishing.healthAtStart;
  const leftShore = !isNearShore(world, player.x, player.y);
  if (moved || attacked || hurt || leftShore) {
    fishing.active = false;
    fishing.elapsed = 0;
    if (hurt) note(world, 'The bite broke your cast — no fish.');
    else if (moved || leftShore) note(world, 'You moved — the fish scattered.');
    else note(world, 'Your cast was interrupted — no fish.');
    return;
  }
  fishing.elapsed += dt;
  if (fishing.elapsed >= FISHING.castSeconds - 1e-6) {
    fishing.active = false;
    fishing.elapsed = 0;
    if (world.pond.fishStock > 0) {
      world.pond.fishStock -= 1;
      player.fish += 1;
      world.floaters.push({ x: player.x, y: player.y - 28, text: '+1 Fish', colour: '#5a9bc4', life: 1.1 });
      // Ripples are visual only: the visual stream supplies every draw, so
      // the splash can never steer the simulation or the gameplay hash.
      const detail = world.visualDetail === undefined ? 1 : world.visualDetail;
      const random = world.rngVisual || Math.random;
      for (let i = 0; i < Math.round(8 * detail); i += 1) {
        const angle = random() * Math.PI * 2;
        const power = (0.3 + random() * 0.7) * 50;
        world.particles.push({
          x: player.x, y: player.y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
          life: 0.5 + random() * 0.4, maxLife: 0.9, colour: '#5a9bc4', size: 2 + random() * 3,
        });
      }
      note(world, 'Caught a fish! Cook it at a lit campfire (K).');
    }
  }
}

/**
 * The contextual fishing line for the HUD: what the player can do about
 * fishing right now, or null when fishing is not the thing in front of them.
 */
export function fishingPrompt(world) {
  const fishing = world.fishing;
  const player = world.player;
  if (fishing && fishing.active) {
    return `🎣 Fishing… stand still! ${fishing.elapsed.toFixed(1)}s / ${FISHING.castSeconds}s`;
  }
  if (isNearShore(world, player.x, player.y)) {
    if (!player.hasRod) return '🎣 No rod — craft one at the workbench (J)';
    if (world.pond.fishStock <= 0) return '🎣 Pond fished out — restocks at dawn';
    return '🎣 Press Q to fish (stand still 3s)';
  }
  return null;
}
