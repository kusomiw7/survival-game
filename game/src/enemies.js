// Wolves: the night threat. They stalk the campfire light, circle the player,
// lunge when close, and flee when their health is gone.
import { ASHFANG, BEACON, CRAFT, PLAYER, WOLF } from './config.js';
import { isFireLit, isTorchLit, wallBetween } from './build.js';
import { beaconTarget, chewBeacon } from './beacon.js';

function wolfDistance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** The numbers for this wolf: ordinary pack wolf, or the Ashfang siege wolf. */
export function statsFor(wolf) {
  return wolf.variant === 'ashfang' ? ASHFANG : WOLF;
}

/** The nearest standing wall to a wolf, within range, or null. */
function nearestWallWithin(world, wolf, range) {
  let best = null;
  let bestDist = range;
  for (const wall of world.walls) {
    const d = wolfDistance(wolf.x, wolf.y, wall.x, wall.y);
    if (d < bestDist) { bestDist = d; best = wall; }
  }
  return best;
}

/** Spawn `count` wolves at the world edge, at night, howling first. */
export function spawnWolfPack(world, count, variant = 'wolf') {
  const stats = variant === 'ashfang' ? ASHFANG : WOLF;
  for (let i = 0; i < count; i += 1) {
    const side = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;
    if (side === 0) { x = Math.random() * 2600; y = 40; }
    else if (side === 1) { x = Math.random() * 2600; y = 1760; }
    else if (side === 2) { x = 40; y = Math.random() * 1800; }
    else { x = 2560; y = Math.random() * 1800; }
    world.wolves.push({
      x, y, health: stats.maxHealth, maxHealth: stats.maxHealth,
      state: 'stalk', stateTime: stats.howlSeconds, attackCooldown: 0,
      flash: 0, facing: 1, seed: Math.random() * Math.PI * 2, variant,
    });
  }
  if (world.log) {
    world.log.unshift(variant === 'ashfang'
      ? 'Something huge moves in the dark — an Ashfang!'
      : 'Wolves howl in the dark...');
    if (world.log.length > 4) world.log.length = 4;
  }
}

/** One wolf, one tick. Returns 'slain' when the wolf's health hits zero, 'fled' when dawn sends it running for the trees. */
export function stepWolf(world, wolf, dt) {
  const player = world.player;
  if (wolf.health <= 0) return 'slain';
  if (wolf.flash > 0) wolf.flash -= dt;
  if (wolf.attackCooldown > 0) wolf.attackCooldown -= dt;
  wolf.stateTime -= dt;

  const night = world.clock >= 0.58 && world.clock < 0.96;
  const stats = statsFor(wolf);
  const speed = night ? stats.nightSpeed : stats.speed;

  if (!night && wolf.state !== 'flee') wolf.state = 'flee';
  if (wolf.state === 'flee') {
    // Daybreak: run straight away from the player until far enough to vanish.
    const away = Math.atan2(wolf.y - player.y, wolf.x - player.x);
    wolf.x += Math.cos(away) * speed * dt;
    wolf.y += Math.sin(away) * speed * dt;
    wolf.facing = player.x >= wolf.x ? 1 : -1;
    clampOutOfWalls(world, wolf); // fleeing wolves still cannot pass through walls
    if (wolfDistance(wolf.x, wolf.y, player.x, player.y) > 800) return 'fled';
    return 'alive';
  }

  const distToPlayer = wolfDistance(wolf.x, wolf.y, player.x, player.y);

  if (wolf.state === 'stalk') {
    // Circle at 220px: the target is a point on the 220 circle ahead of the
    // wolf's current radial position, so the wolf orbits instead of cutting
    // in toward the player. (The old target used the wolf-to-player angle
    // +0.9, which points mostly AT the player: wolves spiralled in and bit
    // through the campfire's protection during the stalk itself.)
    const angle = Math.atan2(wolf.y - player.y, wolf.x - player.x) + 1.1;
    const orbit = wolf.variant === 'ashfang' ? 240 : 220;
    const targetX = player.x + Math.cos(angle) * orbit;
    const targetY = player.y + Math.sin(angle) * orbit;
    moveWolf(world, wolf, targetX, targetY, speed * 0.55, dt);
    if (wolf.stateTime <= 0) { wolf.state = 'hunt'; wolf.stateTime = 6 + Math.random() * 4; }
  } else if (wolf.state === 'hunt') {
    // An Ashfang goes for the walls first, then a lit beacon, then the
    // player: it attacks a nearby defence even while the player shelters by
    // a lit fire. Only with no wall or beacon in reach does it fall back to
    // chasing the player.
    const siegeWall = wolf.variant === 'ashfang' ? nearestWallWithin(world, wolf, ASHFANG.wallTargetRange) : null;
    const siegeBeacon = !siegeWall && wolf.variant === 'ashfang' ? beaconTarget(world, wolf) : null;
    if (siegeWall) {
      moveWolf(world, wolf, siegeWall.x, siegeWall.y, speed, dt);
    } else if (siegeBeacon) {
      moveWolf(world, wolf, siegeBeacon.x, siegeBeacon.y, speed, dt);
    } else if (wolf.variant === 'ashfang') {
      // An Ashfang with no wall in reach does NOT circle the fire like an
      // ordinary wolf: it fears no flame, so it hunts the player directly.
      moveWolf(world, wolf, player.x, player.y, speed, dt);
    } else {
      // A player sheltering by a burning fire or a lit torch is not worth the burn: circle instead.
      let sheltering = false;
      for (const fire of world.fires) {
        if (isFireLit(fire) && wolfDistance(player.x, player.y, fire.x, fire.y) < 150) { sheltering = true; break; }
      }
      if (!sheltering) {
        for (const torch of world.torches) {
          if (isTorchLit(torch) && wolfDistance(player.x, player.y, torch.x, torch.y) < 130) { sheltering = true; break; }
        }
      }
      if (sheltering) {
        const angle = Math.atan2(wolf.y - player.y, wolf.x - player.x);
        moveWolf(world, wolf, player.x + Math.cos(angle) * 210, player.y + Math.sin(angle) * 210, speed * 0.7, dt);
      } else {
        moveWolf(world, wolf, player.x, player.y, speed, dt);
      }
    }
    if (distToPlayer < stats.attackRange && wolf.attackCooldown <= 0 && !wallBetween(world, wolf.x, wolf.y, player.x, player.y)) {
      wolf.state = 'lunge';
      wolf.stateTime = 0.28;
    } else if (wolf.stateTime <= 0) {
      wolf.state = 'stalk';
      wolf.stateTime = stats.howlSeconds;
    }
  } else if (wolf.state === 'lunge') {
    moveWolf(world, wolf, player.x, player.y, speed * 2.1, dt);
    if (distToPlayer < stats.attackRange + 6 && wolf.attackCooldown <= 0 && !wallBetween(world, wolf.x, wolf.y, player.x, player.y)) {
      wolf.attackCooldown = stats.attackCooldown;
      player.health = Math.max(0, player.health - stats.damage);
      player.hurtFlash = 0.35;
      world.shake = 0.8;
      if (world.particles) {
        for (let i = 0; i < 10; i += 1) {
          world.particles.push({
            x: player.x, y: player.y, vx: (Math.random() - 0.5) * 160, vy: (Math.random() - 0.5) * 160,
            life: 0.5, maxLife: 0.5, colour: '#ff6b6b', size: 3,
          });
        }
      }
      if (world.log) {
        world.log.unshift(wolf.variant === 'ashfang' ? `An Ashfang mauls you! (-${stats.damage} HP)` : 'A wolf bites you! (-9 HP)');
        if (world.log.length > 4) world.log.length = 4;
      }
      wolf.state = 'stalk';
      wolf.stateTime = 1.2;
    }
    if (wolf.stateTime <= 0 && wolf.state !== 'stalk') { wolf.state = 'hunt'; wolf.stateTime = 5; }
  }

  // A wolf that wanders too close to a burning campfire or a lit torch keeps
  // its distance. An Ashfang does not: it fears no flame, which is exactly
  // why it can chew a wall that stands right by the fire.
  if (wolf.variant !== 'ashfang') {
    for (const fire of world.fires) {
      if (!isFireLit(fire)) continue;
      const d = wolfDistance(wolf.x, wolf.y, fire.x, fire.y);
      if (d < 110) {
        const push = (110 - d) / 110;
        wolf.x += ((wolf.x - fire.x) / (d || 1)) * push * speed * dt * 2;
        wolf.y += ((wolf.y - fire.y) / (d || 1)) * push * speed * dt * 2;
      }
    }
    for (const torch of world.torches) {
      if (!isTorchLit(torch)) continue;
      const d = wolfDistance(wolf.x, wolf.y, torch.x, torch.y);
      if (d < 80) {
        const push = (80 - d) / 80;
        wolf.x += ((wolf.x - torch.x) / (d || 1)) * push * speed * dt * 2;
        wolf.y += ((wolf.y - torch.y) / (d || 1)) * push * speed * dt * 2;
      }
    }
  }
  clampOutOfWalls(world, wolf);
  wolf.facing = player.x >= wolf.x ? 1 : -1;
  return 'alive';
}

/** A wolf chewing a wall: damage on a cooldown, a hit flash, wood chips. */
function chewWall(world, wolf, wall) {
  if (wolf.attackCooldown > 0) return;
  const stats = statsFor(wolf);
  wolf.attackCooldown = stats.attackCooldown;
  wall.health = Math.max(0, wall.health - stats.wallDamage);
  wall.flash = 0.25;
  if (world.particles) {
    for (let i = 0; i < 6; i += 1) {
      world.particles.push({
        x: wall.x + (Math.random() - 0.5) * 20, y: wall.y + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * 90, vy: (Math.random() - 0.5) * 90,
        life: 0.4, maxLife: 0.4, colour: '#a9743c', size: 3,
      });
    }
  }
}

/** Push a wolf out of any wall circle it overlaps, without chewing. */
function clampOutOfWalls(world, wolf) {
  const stats = statsFor(wolf);
  for (const wall of world.walls) {
    const blockDist = CRAFT.wallBlockRadius + stats.radius;
    const d = Math.hypot(wolf.x - wall.x, wolf.y - wall.y);
    if (d < blockDist) {
      const push = blockDist - d;
      wolf.x += ((wolf.x - wall.x) / (d || 1)) * push;
      wolf.y += ((wolf.y - wall.y) / (d || 1)) * push;
    }
  }
  // The beacon is solid for wolves too: no passing through the signal tower.
  if (world.beacon) {
    const blockDist = BEACON.blockRadius + stats.radius;
    const d = Math.hypot(wolf.x - world.beacon.x, wolf.y - world.beacon.y);
    if (d < blockDist) {
      const push = blockDist - d;
      wolf.x += ((wolf.x - world.beacon.x) / (d || 1)) * push;
      wolf.y += ((wolf.y - world.beacon.y) / (d || 1)) * push;
    }
  }
}

/** Wall-aware movement: a wolf walks into a wall, stops at its face, and chews it. */
function moveWolf(world, wolf, tx, ty, speed, dt) {
  const stats = statsFor(wolf);
  const dx = tx - wolf.x;
  const dy = ty - wolf.y;
  const length = Math.hypot(dx, dy) || 1;
  const step = speed * dt;
  let nx = wolf.x + (dx / length) * step;
  let ny = wolf.y + (dy / length) * step;
  for (const wall of world.walls) {
    const blockDist = CRAFT.wallBlockRadius + stats.radius;
    const d = Math.hypot(nx - wall.x, ny - wall.y);
    if (d < blockDist) {
      const push = blockDist - d;
      nx += ((nx - wall.x) / (d || 1)) * push;
      ny += ((ny - wall.y) / (d || 1)) * push;
      chewWall(world, wolf, wall);
    }
  }
  // A wolf that walks into the beacon stops at its face; an Ashfang chews
  // it like a wall, an ordinary wolf just cannot pass through.
  const beacon = world.beacon;
  if (beacon) {
    const blockDist = BEACON.blockRadius + stats.radius;
    const d = Math.hypot(nx - beacon.x, ny - beacon.y);
    if (d < blockDist) {
      const push = blockDist - d;
      nx += ((nx - beacon.x) / (d || 1)) * push;
      ny += ((ny - beacon.y) / (d || 1)) * push;
      if (wolf.variant === 'ashfang') chewBeacon(world, wolf, beacon);
    }
  }
  wolf.x = nx;
  wolf.y = ny;
}

/** How many wolves are on screen right now. */
export function wolfCount(world) {
  return world.wolves.length;
}

/** The nearest wolf to a point, or null when the woods are quiet. */
export function nearestWolf(world, x, y) {
  let best = null;
  let bestDist = Infinity;
  for (const wolf of world.wolves) {
    const d = wolfDistance(x, y, wolf.x, wolf.y);
    if (d < bestDist) { bestDist = d; best = wolf; }
  }
  return best;
}
