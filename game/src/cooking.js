// Cooking: turn gathered berries into a cooked meal at a campfire. A meal is
// the portable answer to a wolf bite — raw berries barely help, a cooked meal
// puts back real health and hunger, but it costs berries and a fire to stand by.
import { COOK, PLAYER } from './config.js';
import { isFireLit } from './build.js';

function note(world, text) {
  world.log.unshift(text);
  if (world.log.length > 4) world.log.length = 4;
}

function floater(world, x, y, text, colour) {
  world.floaters.push({ x, y, text, colour: colour || '#fff7d6', life: 1.1 });
}

function mealParticles(world, x, y) {
  for (let i = 0; i < 10; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const power = (0.3 + Math.random() * 0.7) * 60;
    world.particles.push({
      x, y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
      life: 0.5 + Math.random() * 0.4, maxLife: 0.9, colour: '#ffb347', size: 2 + Math.random() * 3,
    });
  }
}

/** True when the player stands close enough to a campfire that is still burning to cook at it. */
export function playerNearCampfire(world) {
  const player = world.player;
  for (const fire of world.fires) {
    if (!isFireLit(fire)) continue;
    const dx = fire.x - player.x;
    const dy = fire.y - player.y;
    if (dx * dx + dy * dy < COOK.cookRange * COOK.cookRange) return true;
  }
  return false;
}

/** Cook a meal: berries at a campfire become one portable cooked meal. */
export function cookMeal(world) {
  const player = world.player;
  if (!playerNearCampfire(world)) {
    note(world, 'Cook at a campfire — stand by the flames (C).');
    return false;
  }
  if (player.berries < COOK.berriesPerMeal) {
    note(world, `A cooked meal needs ${COOK.berriesPerMeal} berries.`);
    return false;
  }
  player.berries -= COOK.berriesPerMeal;
  player.meals += 1;
  player.mealsCooked += 1;
  floater(world, player.x, player.y - 28, '+1 Cooked Meal', '#ffb347');
  mealParticles(world, player.x, player.y);
  note(world, `Cooked meal ready — eat it with G (+${COOK.mealHunger} food, +${COOK.mealHealth} HP).`);
  return true;
}

/** Eat a cooked meal: big hunger and health back, wherever you are. */
export function eatMeal(world) {
  const player = world.player;
  if (player.meals <= 0) {
    note(world, 'No cooked meals — cook one at a campfire (C).');
    return false;
  }
  if (player.hunger >= PLAYER.maxHunger && player.health >= PLAYER.maxHealth) return false;
  player.meals -= 1;
  player.hunger = Math.min(PLAYER.maxHunger, player.hunger + COOK.mealHunger);
  player.health = Math.min(PLAYER.maxHealth, player.health + COOK.mealHealth);
  floater(world, player.x, player.y - 28, `+${COOK.mealHunger} food +${COOK.mealHealth} HP`, '#9dff8a');
  mealParticles(world, player.x, player.y);
  return true;
}
