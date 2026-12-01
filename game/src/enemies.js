// Wolves: the night threat. They stalk the campfire light, circle the player,
// telegraph an attack (windup), lunge along the committed direction, and
// recover — a readable attack a player can dodge or counter. They flee when
// their health is gone.
//
// v10: the pack is a mix now. An elite wolf (Night 3+) is a tougher wolf on
// the same readable machine. A spitter (Night 4+) holds at 300px and fires
// a slow projectile along a committed line. A burrower (Night 5+) travels
// underground, marks its emergence with a 0.9s warning mound, and strikes
// from below. All three REPLACE ordinary wolves inside the existing
// population budget — the nightly pack never grows, it gets worse. The
// spawn queue (built per night in world.js) decides the mix.
import { ASHFANG, BEACON, BURROWER, COMBAT, CRAFT, ELITE, PLAYER, SIEGE, SPITTER, WOLF } from './config.js';
import { C } from './palette.js';
import { NOISE } from './noise.js';
import { isFireLit, isTorchLit, wallBetween } from './build.js';
import { beaconTarget, chewBeaconBy } from './beacon.js';
import { damagePlayer } from './equipment.js';
import { maybeBleed } from './survival.js';
import { feelParticles } from './feel.js';

function wolfDistance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** The numbers for this wolf: ordinary pack wolf, Ashfang, elite, spitter, or burrower. */
export function statsFor(wolf) {
  if (wolf.variant === 'ashfang') return ASHFANG;
  if (wolf.variant === 'elite') return ELITE;
  if (wolf.variant === 'spitter') return SPITTER;
  if (wolf.variant === 'burrower') return BURROWER;
  return WOLF;
}

/** The nightly spawn cycle: the variant mix for a night, Ashfang first.
// The queue is shuffled once per night (world.js); a refill after the
// queue empties drops the Ashfang, so exactly one hunts each night. */
export function spawnCycleForNight(day) {
  if (day >= 5) return ['ashfang', 'elite', 'spitter', 'burrower', 'wolf', 'wolf'];
  if (day === 4) return ['ashfang', 'elite', 'spitter', 'wolf', 'wolf'];
  if (day === 3) return ['ashfang', 'elite', 'wolf', 'wolf', 'wolf'];
  if (day >= 2) return ['ashfang', 'wolf', 'wolf', 'wolf'];
  return ['wolf', 'wolf', 'wolf', 'wolf'];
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
  const stats = statsFor({ variant });
  const random = world.rngGame || Math.random;
  for (let i = 0; i < count; i += 1) {
    const side = Math.floor(random() * 4);
    let x = 0;
    let y = 0;
    if (side === 0) { x = random() * 2600; y = 40; }
    else if (side === 1) { x = random() * 2600; y = 1760; }
    else if (side === 2) { x = 40; y = random() * 1800; }
    else { x = 2560; y = random() * 1800; }
    world.wolves.push({
      x, y, health: stats.maxHealth, maxHealth: stats.maxHealth,
      // A burrower starts underground; every other variant starts
      // stalking (howling) like a wolf.
      state: variant === 'burrower' ? 'burrow' : 'stalk',
      stateTime: stats.howlSeconds, attackCooldown: 0,
      flash: 0, facing: 1, seed: random() * Math.PI * 2, variant, siege: false,
      attackDir: 0, attackHitDone: false,
      // Spitter: the 2s fire cooldown. Burrower: the emergence point and
      // its own 3s cooldown (shared field, different meaning per variant).
      projectileCooldown: 0,
      emergeX: 0, emergeY: 0,
    });
  }
  if (world.log) {
    world.log.unshift(variant === 'ashfang'
      ? 'Something huge moves in the dark — an Ashfang!'
      : variant === 'elite' ? 'An elite wolf pads out of the dark — bigger, redder, angrier.'
      : variant === 'spitter' ? 'Something spits in the dark — a spitter!'
      : variant === 'burrower' ? 'The ground stirs — something burrows below!'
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

  // v15: an investigating wolf walks to the noise source instead of
  // running its normal machine. A burrower that was underground stays
  // underground while it investigates.
  if (wolf.state === 'investigate') return stepInvestigate(world, wolf, dt, distToPlayer);

  // The new variants run their own machines (below); the ordinary wolf,
  // the elite and the Ashfang share the v9 machine that follows.
  if (wolf.variant === 'spitter') return stepSpitter(world, wolf, dt, distToPlayer);
  if (wolf.variant === 'burrower') return stepBurrower(world, wolf, dt, distToPlayer);

  if (wolf.state === 'stalk') {
    // A siege wolf does not circle the player: the beacon is the target,
    // so it goes straight to the hunt.
    if (wolf.siege && world.beacon && world.beacon.lit) {
      wolf.state = 'hunt';
      wolf.stateTime = 6 + (world.rngGame || Math.random)() * 4;
    }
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
    if (wolf.stateTime <= 0) { wolf.state = 'hunt'; wolf.stateTime = 6 + (world.rngGame || Math.random)() * 4; }
  } else if (wolf.state === 'hunt') {
    // The windup check runs BEFORE the wolf moves or chews: a player in
    // range is always a valid target, and a chew must not spend the
    // cooldown that the windup needs. (Otherwise a siege wolf at the
    // beacon face would chew forever and never bite a player standing
    // next to it.)
    // v9: the windup triggers at 140px — beyond the axe's reach — so the
    // wolf telegraphs and strikes before the player can kill it at range.
    // That is the whole fix for the 1.2-second Ashfang kill. The attack
    // direction is committed here, at windup start: the wolf cannot track
    // the player during the lunge that follows.
    if (distToPlayer < COMBAT.windupRange && wolf.attackCooldown <= 0 && !wallBetween(world, wolf.x, wolf.y, player.x, player.y)) {
      wolf.state = 'windup';
      wolf.stateTime = wolf.variant === 'ashfang' ? COMBAT.ashfangWindupSeconds : COMBAT.wolfWindupSeconds;
      wolf.attackDir = Math.atan2(player.y - wolf.y, player.x - wolf.x);
      wolf.attackHitDone = false;
    } else {
    // A siege wolf goes for the beacon: it walks at the beacon and chews
    // whatever stands in the way (a wall it bumps into, then the beacon
    // itself), but it still fears firelight — a lit fire between it and the
    // beacon holds it back, and it still winds up on a player in reach.
    if (wolf.siege && world.beacon && world.beacon.lit) {
      moveWolf(world, wolf, world.beacon.x, world.beacon.y, speed, dt);
    } else if (wolf.variant === 'ashfang') {
      // An Ashfang goes for the walls first, then a lit beacon, then the
      // player: it attacks a nearby defence even while the player shelters by
      // a lit fire. Only with no wall or beacon in reach does it fall back to
      // chasing the player.
      const siegeWall = nearestWallWithin(world, wolf, ASHFANG.wallTargetRange);
      const siegeBeacon = !siegeWall ? beaconTarget(world, wolf) : null;
      if (siegeWall) {
        moveWolf(world, wolf, siegeWall.x, siegeWall.y, speed, dt);
      } else if (siegeBeacon) {
        moveWolf(world, wolf, siegeBeacon.x, siegeBeacon.y, speed, dt);
      } else {
        // An Ashfang with no wall in reach does NOT circle the fire like an
        // ordinary wolf: it fears no flame, so it hunts the player directly.
        moveWolf(world, wolf, player.x, player.y, speed, dt);
      }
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
    if (wolf.stateTime <= 0) {
      wolf.state = 'stalk';
      wolf.stateTime = stats.howlSeconds;
    }
    }
  } else if (wolf.state === 'windup') {
    // Committed: the wolf stands still and telegraphs. The direction was
    // fixed when the windup began — it cannot track the player now, so a
    // player who steps off the line is safe when the strike comes.
    if (wolf.stateTime <= 0) {
      wolf.state = 'strike';
      wolf.stateTime = wolf.variant === 'ashfang' ? COMBAT.ashfangStrikeSeconds : COMBAT.wolfStrikeSeconds;
    }
  } else if (wolf.state === 'strike') {
    // Lunge along the committed direction. One hit, at most: the first
    // tick inside bite range lands the bite, and the flag stops a second
    // one. A player who dodged sideways is off the line and takes nothing;
    // a player who dodged INTO the line is still in range and gets hit.
    // The lunge stops at a wall or beacon face (clamp, no chew) and can
    // never pass through one.
    const lungeStep = speed * COMBAT.lungeSpeedMultiplier * dt;
    wolf.x += Math.cos(wolf.attackDir || 0) * lungeStep;
    wolf.y += Math.sin(wolf.attackDir || 0) * lungeStep;
    clampOutOfWalls(world, wolf);
    if (!wolf.attackHitDone && wolfDistance(wolf.x, wolf.y, player.x, player.y) < stats.attackRange + 6 && !wallBetween(world, wolf.x, wolf.y, player.x, player.y)) {
      wolf.attackHitDone = true;
      wolf.attackCooldown = stats.attackCooldown;
      // Armor reduces combat damage (see equipment.js): the log line
      // carries the real, reduced damage.
      const dealt = damagePlayer(world, stats.damage, wolf.variant === 'ashfang'
        ? 'An Ashfang mauls you!'
        : wolf.variant === 'elite' ? 'An elite wolf mauls you!' : 'A wolf bites you!', wolf.variant);
      // v15: a bite that lands on i-frames deals 0 — and a blocked bite
      // is not a bite at all: no snap, no bleed roll, no blood. The
      // wolf still spent its attack (attackHitDone / cooldown above),
      // so a dodge costs the wolf its lunge.
      if (dealt > 0) {
        // v12: the bite snap — the defeat screen names the variant.
        if (world.sound) world.sound.play('bite', world.time);
        // v11: a confirmed bite rolls once for bleeding (no armor 25% /
        // leather 20% / iron 15%, non-stacking, one gameplay-stream draw).
        // Spitter globs, burrower eruptions and boss strikes are not bites
        // and never roll.
        maybeBleed(world);
        if (world.particles) {
          // v15: a bite's blood burst is Heavy (feel.js) — 20 particles.
          for (let i = 0; i < feelParticles(world, 'heavy'); i += 1) {
            world.particles.push({
              x: player.x, y: player.y, vx: (world.rngVisual() - 0.5) * 160, vy: (world.rngVisual() - 0.5) * 160,
              life: 0.5, maxLife: 0.5, colour: C.EMBER, size: 3,
            });
          }
        }
      }
    }
    if (wolf.stateTime <= 0) {
      wolf.state = 'recovery';
      wolf.stateTime = wolf.variant === 'ashfang' ? COMBAT.ashfangRecoverySeconds : COMBAT.wolfRecoverySeconds;
    }
  } else if (wolf.state === 'recovery') {
    // Vulnerable: a player strike that lands in this window deals the
    // counterattack bonus (see combat.js). When the window ends the wolf
    // circles again, and its attack cooldown gates the next windup.
    if (wolf.stateTime <= 0) {
      wolf.attackCooldown = stats.attackCooldown;
      wolf.state = 'stalk';
      wolf.stateTime = 1.2;
    }
  }

  // A wolf that wanders too close to a burning campfire or a lit torch keeps
  // its distance. An Ashfang does not: it fears no flame, which is exactly
  // why it can chew a wall that stands right by the fire. A winding-up or
  // striking wolf is committed and does not flinch from the fire either —
  // otherwise a telegraph next to the campfire would never resolve.
  applyFirePush(world, wolf, speed, dt);
  clampOutOfWalls(world, wolf);
  // During an attack the wolf faces its committed direction, not the
  // player — that is what the telegraph shows.
  if (wolf.state === 'windup' || wolf.state === 'strike' || wolf.state === 'recovery') {
    wolf.facing = Math.cos(wolf.attackDir || 0) >= 0 ? 1 : -1;
  } else {
    wolf.facing = player.x >= wolf.x ? 1 : -1;
  }
  return 'alive';
}

/** v15: one tick of an investigating wolf. It walks to the noise
 * source, looks around for ~6s, then resumes exactly what it was
 * doing, with the time it had left when the noise interrupted it.
 * Arriving early means waiting at the source, not leaving early. A
 * burrower that was underground stays underground (it follows the
 * vibration, not the sightline) and never winds up from below. A
 * surfaced enemy that walks into the player mid-investigation attacks
 * — it found the player, so the hunt resumes on the spot — at the
 * hunt windup range (140px), like a hunting wolf: the investigate is
 * checking a sound, but once the player is found the attack is the
 * same. A gentler find range (60px) and a cautious approach (0.55x)
 * were measured and rejected: they make the game too easy for the
 * prepared pilots (S3 and Siege 12/12) while only saving one v3
 * scenario, and no (find range, approach speed) pair satisfies both
 * the bands and v3. */
function stepInvestigate(world, wolf, dt, distToPlayer) {
  const player = world.player;
  const stats = statsFor(wolf);
  const night = world.clock >= 0.58 && world.clock < 0.96;
  const speed = night ? stats.nightSpeed : stats.speed;
  const underground = wolf.prevState === 'burrow';
  // Found the player on the way: wind up on the player, like a hunting
  // wolf would, at the hunt windup range. A spitter fires from its own
  // windup machine.
  if (!underground && wolf.variant !== 'burrower'
    && distToPlayer < COMBAT.windupRange && wolf.attackCooldown <= 0
    && !wallBetween(world, wolf.x, wolf.y, player.x, player.y)) {
    wolf.state = 'windup';
    wolf.stateTime = wolf.variant === 'spitter' ? SPITTER.windupSeconds
      : wolf.variant === 'ashfang' ? COMBAT.ashfangWindupSeconds : COMBAT.wolfWindupSeconds;
    wolf.attackDir = Math.atan2(player.y - wolf.y, player.x - wolf.x);
    wolf.attackHitDone = false;
    return 'alive';
  }
  const d = Math.hypot(wolf.investigateX - wolf.x, wolf.investigateY - wolf.y);
  if (d > NOISE.arrivePx) {
    if (underground) {
      // Underground: no walls, no fire push — straight at the source.
      const len = d || 1;
      wolf.x += ((wolf.investigateX - wolf.x) / len) * BURROWER.speed * dt;
      wolf.y += ((wolf.investigateY - wolf.y) / len) * BURROWER.speed * dt;
      wolf.x = Math.max(24, Math.min(2576, wolf.x));
      wolf.y = Math.max(24, Math.min(1776, wolf.y));
    } else {
      // Full speed at the source: the wolf heard a sound and goes to
      // check it, it does not creep. A cautious approach (0.55x) was
      // measured and rejected (see NOISE): it makes the prepared
      // pilots win too much (S3 and Siege 12/12).
      moveWolf(world, wolf, wolf.investigateX, wolf.investigateY, speed, dt);
    }
  }
  if (wolf.stateTime <= 0) {
    wolf.state = wolf.prevState || 'stalk';
    wolf.stateTime = wolf.prevStateTime ?? stats.howlSeconds;
    wolf.prevState = null;
    wolf.prevStateTime = 0;
    wolf.investigateX = 0;
    wolf.investigateY = 0;
  }
  if (!underground) {
    applyFirePush(world, wolf, speed, dt);
    clampOutOfWalls(world, wolf);
  }
  wolf.facing = player.x >= wolf.x ? 1 : -1;
  return 'alive';
}

/** A burrowed burrower is underground: the axe cannot reach it. It is
 * hittable only once it surfaces (or in the instant it emerges). */
export function isHittable(wolf) {
  if (wolf.variant === 'burrower') return wolf.state === 'surface' || wolf.state === 'emerge';
  return true;
}

/**
 * The spitter: holds at 180-300px, winds up for 0.6s along a committed
 * line, and fires one slow projectile at the player's position at fire
 * time. A wall between spitter and player holds the shot — it never
 * fires through a wall. After firing: 0.5s recovery, 2s cooldown.
 */
function stepSpitter(world, wolf, dt, distToPlayer) {
  const player = world.player;
  const night = world.clock >= 0.58 && world.clock < 0.96;
  const speed = night ? SPITTER.speed * 1.2 : SPITTER.speed;
  if (wolf.projectileCooldown > 0) wolf.projectileCooldown -= dt;

  if (wolf.state === 'stalk') {
    const angle = Math.atan2(wolf.y - player.y, wolf.x - player.x) + 1.1;
    const targetX = player.x + Math.cos(angle) * 220;
    const targetY = player.y + Math.sin(angle) * 220;
    moveWolf(world, wolf, targetX, targetY, speed * 0.55, dt);
    if (wolf.stateTime <= 0) { wolf.state = 'hunt'; wolf.stateTime = 6 + (world.rngGame || Math.random)() * 4; }
  } else if (wolf.state === 'hunt') {
    if (distToPlayer <= SPITTER.range && wolf.projectileCooldown <= 0
      && !wallBetween(world, wolf.x, wolf.y, player.x, player.y)) {
      wolf.state = 'windup';
      wolf.stateTime = SPITTER.windupSeconds;
      wolf.attackDir = Math.atan2(player.y - wolf.y, player.x - wolf.x);
      wolf.attackHitDone = false;
    } else if (distToPlayer > SPITTER.range) {
      moveWolf(world, wolf, player.x, player.y, speed, dt);
    } else if (distToPlayer < 180) {
      // Kite: back away from a player who closed the distance.
      const away = Math.atan2(wolf.y - player.y, wolf.x - player.x);
      moveWolf(world, wolf, wolf.x + Math.cos(away) * 100, wolf.y + Math.sin(away) * 100, speed, dt);
    }
    if (wolf.stateTime <= 0 && wolf.state === 'hunt') {
      wolf.state = 'stalk';
      wolf.stateTime = SPITTER.howlSeconds;
    }
  } else if (wolf.state === 'windup') {
    if (wolf.stateTime <= 0) {
      // Fire: the projectile is committed to the player's position at
      // fire time — a player who moved during the 0.6s windup is already
      // off the line.
      fireProjectile(world, wolf);
      wolf.state = 'recovery';
      wolf.stateTime = SPITTER.recoverySeconds;
      wolf.projectileCooldown = SPITTER.cooldownSeconds;
    }
  } else if (wolf.state === 'recovery') {
    if (wolf.stateTime <= 0) {
      wolf.state = 'stalk';
      wolf.stateTime = 1.2;
    }
  }

  // A spitter fears fire like an ordinary wolf, and cannot pass walls.
  applyFirePush(world, wolf, speed, dt);
  clampOutOfWalls(world, wolf);
  if (wolf.state === 'windup' || wolf.state === 'recovery') {
    wolf.facing = Math.cos(wolf.attackDir || 0) >= 0 ? 1 : -1;
  } else {
    wolf.facing = player.x >= wolf.x ? 1 : -1;
  }
  return 'alive';
}

/** One spitter projectile, committed at fire time, fixed-tick flight. */
export function fireProjectile(world, wolf) {
  const player = world.player;
  const dir = Math.atan2(player.y - wolf.y, player.x - wolf.x);
  world.projectiles.push({
    x: wolf.x + Math.cos(dir) * 20,
    y: wolf.y + Math.sin(dir) * 20,
    vx: Math.cos(dir) * SPITTER.projectileSpeed,
    vy: Math.sin(dir) * SPITTER.projectileSpeed,
    damage: SPITTER.projectileDamage,
    id: (world.projectileSeq = (world.projectileSeq || 0) + 1),
  });
}

/**
 * One tick of projectiles: fixed-step flight, wall collision (a wall or
 * the beacon stops the glob), and a player hit (armor-reduced). A 4.3px
 * step is far smaller than any wall's block radius, so a point test
 * cannot tunnel.
 */
export function stepProjectiles(world, dt) {
  const projectiles = world.projectiles || [];
  for (let i = projectiles.length - 1; i >= 0; i -= 1) {
    const pr = projectiles[i];
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    let dead = false;
    if (pr.x < 0 || pr.x > 2600 || pr.y < 0 || pr.y > 1800) dead = true;
    if (!dead) {
      for (const wall of world.walls) {
        if (Math.hypot(pr.x - wall.x, pr.y - wall.y) < CRAFT.wallBlockRadius) { dead = true; break; }
      }
    }
    if (!dead && world.beacon && Math.hypot(pr.x - world.beacon.x, pr.y - world.beacon.y) < BEACON.blockRadius) dead = true;
    if (!dead) {
      const player = world.player;
      if (Math.hypot(pr.x - player.x, pr.y - player.y) < PLAYER.radius + 6) {
        damagePlayer(world, pr.damage, 'A spitter glob hits you!', 'spitter');
        dead = true;
      }
    }
    if (dead) projectiles.splice(i, 1);
  }
}

/**
 * The burrower: travels underground toward the player, marks its
 * emergence with a 0.9s warning mound, erupts, and fights on the surface
 * for 3s before burrowing again. It never targets the beacon or the
 * walls — it hunts the player only, so it can never auto-destroy a beacon
 * from inside an otherwise effective defence. It never emerges inside an
 * occupied structure: the emergence point is clamped out of every wall,
 * beacon and campfire circle.
 */
function stepBurrower(world, wolf, dt, distToPlayer) {
  const player = world.player;
  if (wolf.state === 'burrow') {
    // Underground: no wall collision, no fire push — it goes under both.
    const dx = player.x - wolf.x;
    const dy = player.y - wolf.y;
    const len = Math.hypot(dx, dy) || 1;
    wolf.x += (dx / len) * BURROWER.speed * dt;
    wolf.y += (dy / len) * BURROWER.speed * dt;
    wolf.x = Math.max(24, Math.min(2576, wolf.x));
    wolf.y = Math.max(24, Math.min(1776, wolf.y));
    if (distToPlayer < 200 && wolf.attackCooldown <= 0) {
      const point = clampEmergencePoint(world, player.x, player.y);
      wolf.emergeX = point.x;
      wolf.emergeY = point.y;
      wolf.state = 'warning';
      wolf.stateTime = BURROWER.warningSeconds;
    }
  } else if (wolf.state === 'warning') {
    // The mound is the warning: the player has 0.9s to leave the circle.
    if (wolf.stateTime <= 0) {
      wolf.state = 'emerge';
      wolf.stateTime = 0.05;
      const d = Math.hypot(player.x - wolf.emergeX, player.y - wolf.emergeY);
      if (d < BURROWER.emergenceRadius) {
        damagePlayer(world, BURROWER.emergenceDamage, 'A burrower erupts beneath you!', 'burrower');
      }
      world.shake = 0.8;
    }
  } else if (wolf.state === 'emerge') {
    if (wolf.stateTime <= 0) {
      wolf.state = 'surface';
      wolf.stateTime = BURROWER.surfaceSeconds;
    }
  } else if (wolf.state === 'surface') {
    // Above ground for 3s: slow, no bite — the threat was the eruption.
    // It is hittable now, and then it burrows again.
    const dx = player.x - wolf.x;
    const dy = player.y - wolf.y;
    const len = Math.hypot(dx, dy) || 1;
    wolf.x += (dx / len) * BURROWER.speed * 0.5 * dt;
    wolf.y += (dy / len) * BURROWER.speed * 0.5 * dt;
    clampOutOfWalls(world, wolf);
    if (wolf.stateTime <= 0) {
      wolf.state = 'burrow';
      wolf.stateTime = 99;
      wolf.attackCooldown = BURROWER.cooldownSeconds;
    }
  }
  wolf.facing = player.x >= wolf.x ? 1 : -1;
  return 'alive';
}

/** Push an emergence point out of every occupied structure circle. */
export function clampEmergencePoint(world, x, y) {
  let px = x;
  let py = y;
  for (const wall of world.walls) {
    const blockDist = CRAFT.wallBlockRadius + 10;
    const d = Math.hypot(px - wall.x, py - wall.y);
    if (d < blockDist) {
      const push = blockDist - d;
      px += ((px - wall.x) / (d || 1)) * push;
      py += ((py - wall.y) / (d || 1)) * push;
    }
  }
  if (world.beacon) {
    const blockDist = BEACON.blockRadius + 10;
    const d = Math.hypot(px - world.beacon.x, py - world.beacon.y);
    if (d < blockDist) {
      const push = blockDist - d;
      px += ((px - world.beacon.x) / (d || 1)) * push;
      py += ((py - world.beacon.y) / (d || 1)) * push;
    }
  }
  for (const fire of world.fires) {
    const d = Math.hypot(px - fire.x, py - fire.y);
    if (d < 30) {
      const push = 30 - d;
      px += ((px - fire.x) / (d || 1)) * push;
      py += ((py - fire.y) / (d || 1)) * push;
    }
  }
  return { x: Math.max(24, Math.min(2576, px)), y: Math.max(24, Math.min(1776, py)) };
}

/** The fire-avoidance push, shared by the wolf machine and the spitter:
 * an ordinary wolf (or spitter, or elite) keeps its distance from a
 * burning campfire or a lit torch. An Ashfang never does. */
function applyFirePush(world, wolf, speed, dt) {
  if (wolf.variant === 'ashfang') return;
  if (wolf.state === 'windup' || wolf.state === 'strike') return;
  const player = world.player;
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

/** A wolf chewing a wall: damage on a cooldown, a hit flash, wood chips.
 * NB: the damage defaults to 0 — a variant without a wallDamage (a ranged
 * spitter, a burrower that hunts the player, not structures) must never
 * corrupt a wall's health to NaN by chewing it with `undefined`. */
function chewWall(world, wolf, wall) {
  if (wolf.attackCooldown > 0) return;
  const stats = statsFor(wolf);
  const damage = stats.wallDamage || 0;
  if (damage <= 0) return;
  wolf.attackCooldown = stats.attackCooldown;
  wall.health = Math.max(0, wall.health - damage);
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
  // it like a wall, and a siege wolf chews it for 6 HP a bite. An ordinary
  // wolf just cannot pass through.
  const beacon = world.beacon;
  if (beacon) {
    const blockDist = BEACON.blockRadius + stats.radius;
    const d = Math.hypot(nx - beacon.x, ny - beacon.y);
    if (d < blockDist) {
      const push = blockDist - d;
      nx += ((nx - beacon.x) / (d || 1)) * push;
      ny += ((ny - beacon.y) / (d || 1)) * push;
      if (wolf.variant === 'ashfang' || wolf.siege) chewBeaconBy(world, wolf, beacon);
    }
  }
  wolf.x = nx;
  wolf.y = ny;
}

/** How many ordinary wolves are currently assigned to the beacon siege. */
export function siegeCount(world) {
  let n = 0;
  for (const wolf of world.wolves) if (wolf.variant === 'wolf' && wolf.siege) n += 1;
  return n;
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
