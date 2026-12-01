// Emberwild v10: Ashlord, the Ashen King — the Night 5 boss. Two attack
// patterns only, both on the v9 attack-state architecture (windup /
// strike / recovery, committed direction):
//   - Heavy strike: 0.8s windup, then a committed lunge (22 dmg).
//   - Ground slam: 1.0s windup, then a 130px shockwave (16 dmg) the
//     player must walk out of.
// The pattern alternates by attack count (heavy, slam, heavy, slam...),
// so it is deterministic. Recovery is 1.0s (inside the 0.8-1.2s window).
//
// Ashlord fears no fire, chews walls like an Ashfang (the existing
// structural attack system), and is never silently despawned by dawn:
// an unfinished encounter retreats at dawn and RETRIES on a later night.
//
// Terminal-state precedence (boss and player dying on the same tick):
// the player's swing resolves before the boss's attack in the tick
// order, so a killing blow that lands on the tick the boss would strike
// kills the boss first and the boss's pending attack is cancelled. A
// slain boss never attacks. The defeat flag is set before the game-over
// check, so a boss killed on the tick the player dies still counts as
// defeated — but the run is still a loss.
import { ASHLORD, BEACON, CRAFT } from './config.js';
import { C } from './palette.js';
import { chewBeaconBy } from './beacon.js';
import { damagePlayer } from './equipment.js';

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** The boss's numbers (its own table, not a wolf's). */
export function bossStats() {
  return ASHLORD;
}

/** Spawn Ashlord at the world edge, howling first. One active at most:
 * if a boss is already alive, the existing one is returned and no second
 * boss is created. */
export function spawnBoss(world) {
  if (world.boss) return world.boss;
  const random = world.rngGame || Math.random;
  const side = Math.floor(random() * 4);
  let x = 0;
  let y = 0;
  if (side === 0) { x = random() * 2600; y = 40; }
  else if (side === 1) { x = random() * 2600; y = 1760; }
  else if (side === 2) { x = 40; y = random() * 1800; }
  else { x = 2560; y = random() * 1800; }
  world.boss = {
    x, y, health: ASHLORD.maxHealth, maxHealth: ASHLORD.maxHealth,
    state: 'stalk', stateTime: 3, attackCooldown: 0,
    flash: 0, facing: 1, seed: random() * Math.PI * 2, variant: 'boss',
    attackDir: 0, attackHitDone: false, attackPattern: null, attackCount: 0,
    slamX: 0, slamY: 0,
  };
  world.bossSpawnedAt = world.time;
  world.bossSpawnedTonight = true;
  if (world.log) {
    world.log.unshift('ASHLORD, THE ASHEN KING, RISES — the mountain itself walks!');
    if (world.log.length > 4) world.log.length = 4;
  }
  return world.boss;
}

/** A wall the boss is about to chew: damage on a cooldown, a hit flash. */
function chewWall(world, boss, wall) {
  if (boss.attackCooldown > 0) return;
  boss.attackCooldown = 1.2;
  wall.health = Math.max(0, wall.health - ASHLORD.wallDamage);
  wall.flash = 0.25;
  if (world.particles) {
    const detail = world.visualDetail === undefined ? 1 : world.visualDetail;
    for (let i = 0; i < Math.round(6 * detail); i += 1) {
      world.particles.push({
        x: wall.x + (world.rngVisual() - 0.5) * 20, y: wall.y + (world.rngVisual() - 0.5) * 16,
        vx: (world.rngVisual() - 0.5) * 90, vy: (world.rngVisual() - 0.5) * 90,
        life: 0.4, maxLife: 0.4, colour: C.TIMBER, size: 3,
      });
    }
  }
}

/** Push the boss out of any wall circle it overlaps, without chewing. */
function clampOutOfWalls(world, boss) {
  for (const wall of world.walls) {
    const blockDist = CRAFT.wallBlockRadius + ASHLORD.radius;
    const d = Math.hypot(boss.x - wall.x, boss.y - wall.y);
    if (d < blockDist) {
      const push = blockDist - d;
      boss.x += ((boss.x - wall.x) / (d || 1)) * push;
      boss.y += ((boss.y - wall.y) / (d || 1)) * push;
    }
  }
  if (world.beacon) {
    const blockDist = BEACON.blockRadius + ASHLORD.radius;
    const d = Math.hypot(boss.x - world.beacon.x, boss.y - world.beacon.y);
    if (d < blockDist) {
      const push = blockDist - d;
      boss.x += ((boss.x - world.beacon.x) / (d || 1)) * push;
      boss.y += ((boss.y - world.beacon.y) / (d || 1)) * push;
    }
  }
}

/** Wall-aware movement: the boss walks into a wall, stops at its face,
 * and chews it — the existing structural attack system, same as Ashfang. */
function moveBoss(world, boss, tx, ty, speed, dt) {
  const dx = tx - boss.x;
  const dy = ty - boss.y;
  const length = Math.hypot(dx, dy) || 1;
  const step = speed * dt;
  let nx = boss.x + (dx / length) * step;
  let ny = boss.y + (dy / length) * step;
  for (const wall of world.walls) {
    const blockDist = CRAFT.wallBlockRadius + ASHLORD.radius;
    const d = Math.hypot(nx - wall.x, ny - wall.y);
    if (d < blockDist) {
      const push = blockDist - d;
      nx += ((nx - wall.x) / (d || 1)) * push;
      ny += ((ny - wall.y) / (d || 1)) * push;
      chewWall(world, boss, wall);
    }
  }
  const beacon = world.beacon;
  if (beacon) {
    const blockDist = BEACON.blockRadius + ASHLORD.radius;
    const d = Math.hypot(nx - beacon.x, ny - beacon.y);
    if (d < blockDist) {
      const push = blockDist - d;
      nx += ((nx - beacon.x) / (d || 1)) * push;
      ny += ((ny - beacon.y) / (d || 1)) * push;
      chewBeaconBy(world, boss, beacon);
    }
  }
  boss.x = nx;
  boss.y = ny;
}

/**
 * One boss, one tick. Returns 'slain' when its health hits zero,
 * 'retreated' when dawn sends it back to the mountain (it retries on a
 * later night), 'alive' otherwise. A slain boss never attacks — the
 * health check runs first, before any state work.
 */
export function stepBoss(world, dt) {
  const boss = world.boss;
  if (!boss) return 'alive';
  if (boss.health <= 0) {
    world.boss = null;
    world.progress.ashlordDefeated = true;
    world.bossSlainAt = world.time;
    if (world.log) {
      world.log.unshift('ASHLORD HAS FALLEN! Survive until dawn to complete the campaign!');
      if (world.log.length > 4) world.log.length = 4;
    }
    return 'slain';
  }
  const player = world.player;
  if (boss.flash > 0) boss.flash -= dt;
  if (boss.attackCooldown > 0) boss.attackCooldown -= dt;
  boss.stateTime -= dt;

  const night = world.clock >= 0.58 && world.clock < 0.96;
  // Dawn: the encounter retreats, it does not despawn silently — it
  // retries on a later night (the spawn rule below re-arms each night).
  if (!night && boss.state !== 'retreat') {
    world.boss = null;
    world.bossRetreated = true;
    if (world.log) {
      world.log.unshift('Ashlord melts back into the mountain — it will return tomorrow night.');
      if (world.log.length > 4) world.log.length = 4;
    }
    return 'retreated';
  }

  const distToPlayer = dist(boss.x, boss.y, player.x, player.y);
  const speed = ASHLORD.speed;

  if (boss.state === 'stalk') {
    // Circle at 260px, then close in: the boss does not fear fire, so it
    // never circles a sheltering player — it walks straight at them.
    const angle = Math.atan2(boss.y - player.y, boss.x - player.x) + 1.1;
    const targetX = player.x + Math.cos(angle) * 260;
    const targetY = player.y + Math.sin(angle) * 260;
    moveBoss(world, boss, targetX, targetY, speed * 0.55, dt);
    if (boss.stateTime <= 0) { boss.state = 'hunt'; boss.stateTime = 6 + (world.rngGame || Math.random)() * 4; }
  } else if (boss.state === 'hunt') {
    // The windup triggers at 140px with a committed direction (heavy) or
    // a committed ground circle (slam). The pattern alternates by attack
    // count, so the player can learn the rhythm — but never which one is
    // coming from the boss's position alone.
    if (distToPlayer < ASHLORD.windupRange && boss.attackCooldown <= 0) {
      boss.attackPattern = boss.attackCount % 2 === 0 ? 'heavy' : 'slam';
      boss.attackDir = Math.atan2(player.y - boss.y, player.x - boss.x);
      boss.attackHitDone = false;
      if (boss.attackPattern === 'heavy') {
        boss.state = 'windup';
        boss.stateTime = ASHLORD.heavyWindupSeconds;
      } else {
        boss.state = 'windup';
        boss.stateTime = ASHLORD.slamWindupSeconds;
        // The slam circle is committed at windup start: it stays where
        // the boss stood, so a player who walks out of it is safe.
        boss.slamX = boss.x;
        boss.slamY = boss.y;
      }
      boss.attackCount += 1;
    } else {
      // No fire fear: straight at the player, chewing whatever stands
      // in the way (walls, then the beacon).
      moveBoss(world, boss, player.x, player.y, speed, dt);
    }
    if (boss.stateTime <= 0 && boss.state === 'hunt') {
      boss.state = 'stalk';
      boss.stateTime = 3;
    }
  } else if (boss.state === 'windup') {
    // Committed: the boss stands still and telegraphs. The direction (or
    // the slam circle) was fixed when the windup began.
    if (boss.stateTime <= 0) {
      if (boss.attackPattern === 'heavy') {
        boss.state = 'strike';
        boss.stateTime = ASHLORD.heavyStrikeSeconds;
      } else {
        // The slam lands now: 16 damage to a player still inside the
        // committed 130px circle. Walls do not block a shockwave — the
        // answer is to move, not to hide.
        boss.state = 'slam';
        boss.stateTime = 0.12;
        const d = dist(boss.slamX, boss.slamY, player.x, player.y);
        if (d < ASHLORD.slamRadius) {
          damagePlayer(world, ASHLORD.slamDamage, 'Ashlord\'s ground slam crushes you! (-16 HP)', 'boss');
        }
        world.shake = 1.0;
        if (world.particles) {
          const detail = world.visualDetail === undefined ? 1 : world.visualDetail;
          for (let i = 0; i < Math.round(16 * detail); i += 1) {
            const angle = (i / 16) * Math.PI * 2;
            world.particles.push({
              x: boss.slamX + Math.cos(angle) * ASHLORD.slamRadius,
              y: boss.slamY + Math.sin(angle) * ASHLORD.slamRadius,
              vx: Math.cos(angle) * 60, vy: Math.sin(angle) * 60,
              life: 0.5, maxLife: 0.5, colour: C.EMBER, size: 3,
            });
          }
        }
      }
    }
  } else if (boss.state === 'strike') {
    // The heavy lunge along the committed direction. One hit, at most.
    const lungeStep = speed * ASHLORD.lungeSpeedMultiplier * dt;
    boss.x += Math.cos(boss.attackDir || 0) * lungeStep;
    boss.y += Math.sin(boss.attackDir || 0) * lungeStep;
    clampOutOfWalls(world, boss);
    if (!boss.attackHitDone && dist(boss.x, boss.y, player.x, player.y) < ASHLORD.attackRange + 6) {
      boss.attackHitDone = true;
      boss.attackCooldown = 1.2;
      damagePlayer(world, ASHLORD.heavyDamage, 'Ashlord\'s heavy strike mauls you! (-22 HP)', 'boss');
    }
    if (boss.stateTime <= 0) {
      boss.state = 'recovery';
      boss.stateTime = ASHLORD.recoverySeconds;
    }
  } else if (boss.state === 'slam') {
    if (boss.stateTime <= 0) {
      boss.state = 'recovery';
      boss.stateTime = ASHLORD.recoverySeconds;
    }
  } else if (boss.state === 'recovery') {
    // Vulnerable: a player strike that lands in this window deals the
    // counterattack bonus (see combat.js). When the window ends the boss
    // circles again, and its attack cooldown gates the next windup.
    if (boss.stateTime <= 0) {
      boss.attackCooldown = 1.2;
      boss.state = 'stalk';
      boss.stateTime = 1.2;
    }
  }

  clampOutOfWalls(world, boss);
  if (boss.state === 'windup' || boss.state === 'strike' || boss.state === 'recovery' || boss.state === 'slam') {
    boss.facing = Math.cos(boss.attackDir || 0) >= 0 ? 1 : -1;
  } else {
    boss.facing = player.x >= boss.x ? 1 : -1;
  }
  return 'alive';
}

/** True while Ashlord is active in the world. */
export function bossActive(world) {
  return !!world.boss;
}

/** The boss's health ratio for the HUD bar, or null when no boss. */
export function bossHealthRatio(world) {
  if (!world.boss) return null;
  return Math.max(0, world.boss.health / world.boss.maxHealth);
}
