// Emberwild v10: the three-zone world. One continuous 2600x1800 map —
// Emberwood (the starter forest), the Mire (the north-east swamp, fish
// and herbs, poison fog in the deep east), and Frost Ridge (the southern
// mountains, stone and ore, cold). The zone test is a pure function of
// position, so it can never drift between runs, and the hazards are pure
// functions of position and the fixed tick — no RNG, no wall clock.
//
// Stable per-zone seed derivation: ore and herbs draw from their own
// streams (salts 4 and 5), so the v8 terrain draws — trees, rocks, bushes
// in their exact order — never move for the same seed. The first ore
// deposit is guaranteed inside the 600-1000px annulus around the starting
// camp; the pond (the first fishing spot) already sits at ~887px.
import { FISHING, WORLD_HEIGHT, WORLD_WIDTH, ZONES } from './config.js';
import { deriveStream, randomInt } from './random.js';

export const ZONE_EMBERWOOD = 'emberwood';
export const ZONE_MIRE = 'mire';
export const ZONE_RIDGE = 'ridge';

/**
 * Distance from a point to the pond's elliptical shoreline, measured along
 * the radial line from the pond centre. The pond is an ellipse (rx = the
 * drawn radius, ry = 0.62 of it), not a circle: a point 48px from the
 * circle can be 86px from the ellipse on a diagonal, so the shoreline test
 * must use the real ellipse geometry. (Moved here from fishing.js in v11:
 * drinking at the shore needs the same test, and fishing.js must not be
 * imported by the survival module — the cast-time skill bonus lives there.)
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

/** The zone a point stands in: ridge south, mire north-east, forest else. */
export function zoneAt(x, y) {
  if (y >= ZONES.ridgeMinY) return ZONE_RIDGE;
  if (x >= ZONES.mireMinX && y < ZONES.mireMaxY) return ZONE_MIRE;
  return ZONE_EMBERWOOD;
}

/** True while the point stands in the deep-Mire poison fog. */
export function inPoisonFog(x, y) {
  return zoneAt(x, y) === ZONE_MIRE && x >= ZONES.poisonMinX;
}

/** True while the point stands in the Frost Ridge cold. */
export function inCold(x, y) {
  return zoneAt(x, y) === ZONE_RIDGE;
}

/** True while the point stands in any active hazard (poison fog or cold). */
export function inHazard(x, y) {
  return inPoisonFog(x, y) || inCold(x, y);
}

/** The starting camp: the centre of the world, where the player spawns. */
export function campPosition() {
  return { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 + 40 };
}

/** The zone gates: the deterministic entry points the pilot routes
 * through when crossing into another zone. */
export const ZONE_GATES = {
  ridge: { x: WORLD_WIDTH / 2, y: ZONES.ridgeMinY + 30 },
  mire: { x: ZONES.mireMinX + 60, y: 700 },
};

/** The waypoint route from (fx, fy) to (tx, ty): zone gates first, then
 * the target. The world is open terrain, so a straight line between
 * waypoints is the whole graph — the v8 stuck recovery handles the
 * local obstacles along each leg. */
export function routeWaypoints(fx, fy, tx, ty) {
  const fromZone = zoneAt(fx, fy);
  const toZone = zoneAt(tx, ty);
  const points = [];
  if (fromZone !== toZone) {
    if (toZone === ZONE_RIDGE) points.push({ ...ZONE_GATES.ridge });
    else if (toZone === ZONE_MIRE) points.push({ ...ZONE_GATES.mire });
    else if (fromZone === ZONE_RIDGE) points.push({ x: WORLD_WIDTH / 2, y: ZONES.ridgeMinY - 60 });
    else if (fromZone === ZONE_MIRE) points.push({ x: ZONES.mireMinX - 60, y: 700 });
  }
  points.push({ x: tx, y: ty });
  return points;
}

/**
 * Scatter the v10 nodes into a fresh world: ore deposits in Frost Ridge
 * and herb bushes in the Mire. Draws only from the per-zone streams, so
 * the v8 tree/rock/bush positions never move. The first ore deposit is
 * placed by construction inside the 600-1000px annulus around the camp:
 * camp + (120 +/- 40, 700 +/- 60) is 700-780px away, due south in the
 * Ridge. The rest scatter across the deep south.
 */
export function scatterZoneNodes(world) {
  const camp = campPosition();
  const oreRandom = deriveStream(world.seed, 4);
  const herbRandom = deriveStream(world.seed, 5);
  world.ores = [];
  world.herbs = [];
  // The guaranteed first deposit: due south, in the 600-1000px band.
  const firstOre = {
    x: camp.x + ZONES.oreFirstDx + (oreRandom() - 0.5) * 80,
    y: camp.y + ZONES.oreFirstDy + (oreRandom() - 0.5) * ZONES.oreFirstDyJitter * 2,
    kind: 'ore', hitsLeft: ZONES.oreHits, maxHits: ZONES.oreHits,
    size: randomInt(oreRandom, 16, 26), respawnIn: 0,
  };
  world.ores.push(firstOre);
  let tries = 0;
  while (world.ores.length < ZONES.oreCount && tries < ZONES.oreCount * 40) {
    tries += 1;
    const x = 100 + oreRandom() * (WORLD_WIDTH - 200);
    const y = ZONES.oreScatterMinY + oreRandom() * (ZONES.oreScatterMaxY - ZONES.oreScatterMinY);
    let clear = true;
    for (const other of world.ores) {
      const dx = other.x - x;
      const dy = other.y - y;
      if (dx * dx + dy * dy < 80 * 80) { clear = false; break; }
    }
    if (!clear) continue;
    world.ores.push({
      x, y, kind: 'ore', hitsLeft: ZONES.oreHits, maxHits: ZONES.oreHits,
      size: randomInt(oreRandom, 16, 26), respawnIn: 0,
    });
  }
  // Herbs across the Mire (shallow and deep): the pond shore itself stays
  // clear of the poison, so fishing never pays the fog's price.
  tries = 0;
  while (world.herbs.length < ZONES.herbCount && tries < ZONES.herbCount * 40) {
    tries += 1;
    const x = ZONES.mireMinX + 40 + herbRandom() * (WORLD_WIDTH - ZONES.mireMinX - 80);
    const y = 60 + herbRandom() * (ZONES.mireMaxY - 120);
    let clear = true;
    for (const other of world.herbs) {
      const dx = other.x - x;
      const dy = other.y - y;
      if (dx * dx + dy * dy < 70 * 70) { clear = false; break; }
    }
    if (!clear) continue;
    world.herbs.push({
      x, y, kind: 'herb', hitsLeft: ZONES.herbHits, maxHits: ZONES.herbHits,
      size: randomInt(herbRandom, 13, 18), respawnIn: 0, herbs: ZONES.herbPerHit,
    });
  }
  return world;
}

/** The nearest living ore deposit to a point, or null. */
export function nearestOre(world, x, y) {
  let best = null;
  let bestDist = Infinity;
  for (const ore of world.ores || []) {
    if (ore.hitsLeft <= 0) continue;
    const d = Math.hypot(ore.x - x, ore.y - y);
    if (d < bestDist) { bestDist = d; best = ore; }
  }
  return best ? { node: best, d: bestDist } : null;
}

/** The nearest living herb bush to a point, or null. */
export function nearestHerb(world, x, y) {
  let best = null;
  let bestDist = Infinity;
  for (const herb of world.herbs || []) {
    if (herb.hitsLeft <= 0) continue;
    const d = Math.hypot(herb.x - x, herb.y - y);
    if (d < bestDist) { bestDist = d; best = herb; }
  }
  return best ? { node: best, d: bestDist } : null;
}

/** The pond shore (the first fishing spot) and its distance from camp —
 * the v8 pond already sits at ~887px, inside the 600-1000px band. */
export function pondDistanceFromCamp(world) {
  const camp = campPosition();
  return Math.hypot(world.pond.x - camp.x, world.pond.y - camp.y);
}
