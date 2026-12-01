// Wolves: the night threat. They stalk the campfire light, circle the player,
// lunge when close, and flee when their health is gone.
import { PLAYER, WOLF } from './config.js';

function wolfDistance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** Spawn `count` wolves at the world edge, at night, howling first. */
export function spawnWolfPack(world, count) {
  for (let i = 0; i < count; i += 1) {
    const side = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;
    if (side === 0) { x = Math.random() * 2600; y = 40; }
    else if (side === 1) { x = Math.random() * 2600; y = 1760; }
    else if (side === 2) { x = 40; y = Math.random() * 1800; }
    else { x = 2560; y = Math.random() * 1800; }
    world.wolves.push({
      x, y, health: WOLF.maxHealth, maxHealth: WOLF.maxHealth,
      state: 'stalk', stateTime: WOLF.howlSeconds, attackCooldown: 0,
      flash: 0, facing: 1, seed: Math.random() * Math.PI * 2,
    });
  }
  if (world.log) {
    world.log.unshift('Wolves howl in the dark...');
    if (world.log.length > 4) world.log.length = 4;
  }
}

/** One wolf, one tick. Returns 'slain' when the wolf's health hits zero. */
export function stepWolf(world, wolf, dt) {
  const player = world.player;
  if (wolf.health <= 0) return 'slain';
  if (wolf.flash > 0) wolf.flash -= dt;
  if (wolf.attackCooldown > 0) wolf.attackCooldown -= dt;
  wolf.stateTime -= dt;

  const distToPlayer = wolfDistance(wolf.x, wolf.y, player.x, player.y);
  const speed = (world.clock >= 0.58 && world.clock < 0.96) ? WOLF.nightSpeed : WOLF.speed;

  if (wolf.state === 'stalk') {
    // Circle at a distance, closing slowly, until the howl is done.
    const angle = Math.atan2(player.y - wolf.y, player.x - wolf.x) + 0.9;
    const targetX = player.x + Math.cos(angle) * 220;
    const targetY = player.y + Math.sin(angle) * 220;
    moveToward(wolf, targetX, targetY, speed * 0.55, dt);
    if (wolf.stateTime <= 0) { wolf.state = 'hunt'; wolf.stateTime = 6 + Math.random() * 4; }
  } else if (wolf.state === 'hunt') {
    // A player sheltering by the fire is not worth the burn: circle instead.
    let sheltering = false;
    for (const fire of world.fires) {
      if (wolfDistance(player.x, player.y, fire.x, fire.y) < 150) { sheltering = true; break; }
    }
    if (sheltering) {
      const angle = Math.atan2(wolf.y - player.y, wolf.x - player.x);
      moveToward(wolf, player.x + Math.cos(angle) * 210, player.y + Math.sin(angle) * 210, speed * 0.7, dt);
    } else {
      moveToward(wolf, player.x, player.y, speed, dt);
    }
    if (distToPlayer < WOLF.attackRange && wolf.attackCooldown <= 0) {
      wolf.state = 'lunge';
      wolf.stateTime = 0.28;
    } else if (wolf.stateTime <= 0) {
      wolf.state = 'stalk';
      wolf.stateTime = WOLF.howlSeconds;
    }
  } else if (wolf.state === 'lunge') {
    moveToward(wolf, player.x, player.y, speed * 2.1, dt);
    if (distToPlayer < WOLF.attackRange + 6 && wolf.attackCooldown <= 0) {
      wolf.attackCooldown = WOLF.attackCooldown;
      player.health = Math.max(0, player.health - WOLF.damage);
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
        world.log.unshift('A wolf bites you! (-9 HP)');
        if (world.log.length > 4) world.log.length = 4;
      }
      wolf.state = 'stalk';
      wolf.stateTime = 1.2;
    }
    if (wolf.stateTime <= 0 && wolf.state !== 'stalk') { wolf.state = 'hunt'; wolf.stateTime = 5; }
  }

  // A wolf that wanders too close to a burning campfire keeps its distance.
  for (const fire of world.fires) {
    const d = wolfDistance(wolf.x, wolf.y, fire.x, fire.y);
    if (d < 110) {
      const push = (110 - d) / 110;
      wolf.x += ((wolf.x - fire.x) / (d || 1)) * push * speed * dt * 2;
      wolf.y += ((wolf.y - fire.y) / (d || 1)) * push * speed * dt * 2;
    }
  }
  wolf.facing = player.x >= wolf.x ? 1 : -1;
  return 'alive';
}

function moveToward(wolf, tx, ty, speed, dt) {
  const dx = tx - wolf.x;
  const dy = ty - wolf.y;
  const length = Math.hypot(dx, dy) || 1;
  wolf.x += (dx / length) * speed * dt;
  wolf.y += (dy / length) * speed * dt;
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
