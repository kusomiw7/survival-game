// Building and crafting: campfires, walls, workbenches and torches. Every build
// spends gathered resources, and every structure answers a night danger.
import { BEACON, BUILD_COST, COOK, CRAFT, REINFORCE, SHELTER } from './config.js';

/** True when a campfire carries a Storm Shelter roof. */
export function isFireSheltered(fire) {
  return fire.shelter === true;
}

/** True when a standing wall's blocking circle crosses the segment (ax,ay)-(bx,by). */
export function wallBetween(world, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  for (const wall of world.walls) {
    const r = CRAFT.wallBlockRadius;
    let t = len2 === 0 ? 0 : ((wall.x - ax) * dx + (wall.y - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + t * dx;
    const cy = ay + t * dy;
    const d2 = (wall.x - cx) * (wall.x - cx) + (wall.y - cy) * (wall.y - cy);
    if (d2 < r * r) return true;
  }
  // The beacon is a structure too: an axe swing cannot reach through it.
  if (world.beacon) {
    const r = BEACON.blockRadius;
    let t = len2 === 0 ? 0 : ((world.beacon.x - ax) * dx + (world.beacon.y - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + t * dx;
    const cy = ay + t * dy;
    const d2 = (world.beacon.x - cx) * (world.beacon.x - cx) + (world.beacon.y - cy) * (world.beacon.y - cy);
    if (d2 < r * r) return true;
  }
  return false;
}

/** One rule for "is this fire still burning", shared by the world, the wolves, the player and the renderer. */
export function isFireLit(fire) {
  return fire.fuel > 0;
}

/** One rule for "is this torch still burning", shared the same way. */
export function isTorchLit(torch) {
  return torch.life > 0;
}

function canAfford(player, cost) {
  return player.wood >= cost.wood && player.stone >= cost.stone;
}

function payFor(player, cost) {
  player.wood -= cost.wood;
  player.stone -= cost.stone;
}

function tooCloseTo(world, x, y, minGap) {
  const all = [...world.fires, ...world.walls, ...world.workbenches, ...world.torches];
  if (world.beacon) all.push(world.beacon);
  for (const thing of all) {
    const dx = thing.x - x;
    const dy = thing.y - y;
    if (dx * dx + dy * dy < minGap * minGap) return true;
  }
  return false;
}

function note(world, text) {
  world.log.unshift(text);
  if (world.log.length > 4) world.log.length = 4;
}

/** Build a campfire: light, warmth and slow healing. Costs wood and stone. */
export function buildCampfireAt(world, x, y, free) {
  const player = world.player;
  if (!free && !canAfford(player, BUILD_COST.campfire)) {
    note(world, `Campfire needs ${BUILD_COST.campfire.wood} wood + ${BUILD_COST.campfire.stone} stone.`);
    return false;
  }
  if (tooCloseTo(world, x, y, 56)) { note(world, 'Too close to another structure.'); return false; }
  if (!free) payFor(player, BUILD_COST.campfire);
  world.fires.push({
    x, y, flicker: 0, radius: CRAFT.campfireLightRadius,
    fuel: CRAFT.campfireBurnSeconds, maxFuel: CRAFT.campfireBurnSeconds, dead: false,
    shelter: false,
  });
  player.builtCount += 1;
  note(world, 'Campfire built — its light holds the wolves back.');
  return true;
}

/** Stoke the nearest campfire: wood becomes more burning time. Relights a fire that burned out. */
export function refuelCampfire(world) {
  const player = world.player;
  let best = null;
  let bestDist = COOK.cookRange;
  for (const fire of world.fires) {
    const d = Math.hypot(fire.x - player.x, fire.y - player.y);
    if (d < bestDist) { bestDist = d; best = fire; }
  }
  if (!best) { note(world, 'Stand by a campfire to stoke it (X).'); return false; }
  if (player.wood < CRAFT.refuelWoodCost) {
    note(world, `Stoking needs ${CRAFT.refuelWoodCost} wood.`);
    return false;
  }
  player.wood -= CRAFT.refuelWoodCost;
  const wasOut = !isFireLit(best);
  best.fuel = Math.min(best.maxFuel, best.fuel + CRAFT.refuelSeconds);
  best.dead = false;
  note(world, wasOut
    ? 'Fire relit — its light holds the wolves back again.'
    : `Stoked the fire (+${CRAFT.refuelSeconds}s of light).`);
  return true;
}

/** Build a wooden wall: a wolf has to chew through it before reaching you. */
export function buildWallAt(world, x, y) {
  const player = world.player;
  if (!canAfford(player, BUILD_COST.wall)) {
    note(world, `Wall needs ${BUILD_COST.wall.wood} wood.`);
    return false;
  }
  if (tooCloseTo(world, x, y, 44)) { note(world, 'Too close to another structure.'); return false; }
  payFor(player, BUILD_COST.wall);
  world.walls.push({ x, y, health: CRAFT.wallHealth, maxHealth: CRAFT.wallHealth, flash: 0, reinforced: false });
  player.builtCount += 1;
  note(world, 'Wooden wall raised.');
  return true;
}

/** Upgrade one standing wall to reinforced: 120 HP of stone-bound timber. */
export function reinforceWallAt(world, wall) {
  const player = world.player;
  if (wall.reinforced) { note(world, 'That wall is already reinforced.'); return false; }
  if (player.stone < REINFORCE.stoneCost) {
    note(world, `Reinforcing needs ${REINFORCE.stoneCost} stone.`);
    return false;
  }
  player.stone -= REINFORCE.stoneCost;
  wall.reinforced = true;
  wall.maxHealth = REINFORCE.health;
  wall.health = REINFORCE.health;
  player.builtCount += 1;
  note(world, 'Wall reinforced — 120 HP of stone-bound timber.');
  return true;
}

/** Reinforce the nearest wall to the player: stand by a wall, press Z. */
export function reinforceWall(world) {
  const player = world.player;
  let best = null;
  let bestDist = REINFORCE.range;
  for (const wall of world.walls) {
    const d = Math.hypot(wall.x - player.x, wall.y - player.y);
    if (d < bestDist) { bestDist = d; best = wall; }
  }
  if (!best) { note(world, 'Stand by a wall to reinforce it (Z).'); return false; }
  return reinforceWallAt(world, best);
}

/** Raise a Storm Shelter roof over one campfire: it blocks the Ashstorm's
 * rain, so a lit sheltered fire burns at 1x and a player under the roof
 * drains hunger normally. One roof per fire, and the roof is not a wall:
 * it adds no collision obstacle. */
export function shelterFireAt(world, fire) {
  const player = world.player;
  if (isFireSheltered(fire)) { note(world, 'That campfire already has a shelter.'); return false; }
  if (player.wood < SHELTER.woodCost || player.stone < SHELTER.stoneCost) {
    note(world, `A shelter needs ${SHELTER.woodCost} wood + ${SHELTER.stoneCost} stone.`);
    return false;
  }
  player.wood -= SHELTER.woodCost;
  player.stone -= SHELTER.stoneCost;
  fire.shelter = true;
  player.builtCount += 1;
  note(world, 'Storm shelter raised over the campfire — the rain cannot reach the flames.');
  return true;
}

/** Shelter the nearest campfire to the player: stand by a fire, press B. */
export function buildShelter(world) {
  const player = world.player;
  let best = null;
  let bestDist = SHELTER.range;
  for (const fire of world.fires) {
    const d = Math.hypot(fire.x - player.x, fire.y - player.y);
    if (d < bestDist) { bestDist = d; best = fire; }
  }
  if (!best) { note(world, 'Stand by a campfire to shelter it (B).'); return false; }
  return shelterFireAt(world, best);
}

/** Build a workbench: the heart of the camp, where torches are crafted. */
export function buildWorkbenchAt(world, x, y) {
  const player = world.player;
  if (!canAfford(player, BUILD_COST.workbench)) {
    note(world, `Workbench needs ${BUILD_COST.workbench.wood} wood + ${BUILD_COST.workbench.stone} stone.`);
    return false;
  }
  if (world.workbenches.length >= 2) { note(world, 'Two workbenches are plenty.'); return false; }
  if (tooCloseTo(world, x, y, 60)) { note(world, 'Too close to another structure.'); return false; }
  payFor(player, BUILD_COST.workbench);
  // v10: a new bench starts at tier 1; key 6 upgrades it (T2, then T3).
  world.workbenches.push({ x, y, tier: 1 });
  player.builtCount += 1;
  note(world, 'Workbench built — press 4 near it to craft a torch.');
  return true;
}

/** Light a torch at your feet: a small moving circle of light for the night. */
export function lightTorchAt(world, x, y) {
  const player = world.player;
  if (player.torches <= 0) {
    note(world, 'No torches — craft one at the workbench (press 4).');
    return false;
  }
  if (tooCloseTo(world, x, y, 40)) { note(world, 'Too close to another structure.'); return false; }
  player.torches -= 1;
  world.torches.push({ x, y, radius: CRAFT.torchLightRadius, life: CRAFT.torchBurnSeconds });
  note(world, 'Torch planted — it burns for two minutes.');
  return true;
}

/** Craft a torch at the workbench: spends wood and stone, needs the bench near. */
export function craftTorch(world) {
  const player = world.player;
  let nearBench = false;
  for (const bench of world.workbenches) {
    const dx = bench.x - player.x;
    const dy = bench.y - player.y;
    if (dx * dx + dy * dy < 130 * 130) { nearBench = true; break; }
  }
  if (!nearBench) { note(world, 'Stand by the workbench to craft a torch.'); return false; }
  if (!canAfford(player, BUILD_COST.torch)) {
    note(world, `Torch needs ${BUILD_COST.torch.wood} wood + ${BUILD_COST.torch.stone} stone.`);
    return false;
  }
  payFor(player, BUILD_COST.torch);
  player.torches += 1;
  note(world, 'Torch crafted! Press 5 to plant it.');
  return true;
}
