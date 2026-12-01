// Cooking: turn gathered berries into a cooked meal at a campfire. A meal is
// the portable answer to a wolf bite — raw berries barely help, a cooked meal
// puts back real health and hunger, but it costs berries and a fire to stand by.
import { COOK, FISHING, PLAYER } from './config.js';
import { C } from './palette.js';
import { isFireLit } from './build.js';
import { onMealEaten } from './survival.js';

function note(world, text) {
  world.log.unshift(text);
  if (world.log.length > 4) world.log.length = 4;
}

function floater(world, x, y, text, colour) {
  world.floaters.push({ x, y, text, colour: colour || C.CREAM, life: 1.1 });
}

function mealParticles(world, x, y) {
  const detail = world.visualDetail === undefined ? 1 : world.visualDetail;
  const random = world.rngVisual || Math.random;
  for (let i = 0; i < Math.round(10 * detail); i += 1) {
    const angle = random() * Math.PI * 2;
    const power = (0.3 + random() * 0.7) * 60;
    world.particles.push({
      x, y, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power,
      life: 0.5 + random() * 0.4, maxLife: 0.9, colour: C.GOLD, size: 2 + random() * 3,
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

/** Cook a meal: berries at a campfire become one portable cooked meal.
 * With no berries, 2 herbs from the Mire cook into the same meal — the
 * fish rule, not a new food type. */
export function cookMeal(world) {
  const player = world.player;
  if (!playerNearCampfire(world)) {
    note(world, 'Cook at a campfire — stand by the flames (C).');
    return false;
  }
  if (player.berries >= COOK.berriesPerMeal) {
    player.berries -= COOK.berriesPerMeal;
  } else if (player.herbs >= COOK.berriesPerMeal) {
    player.herbs -= COOK.berriesPerMeal;
  } else {
    note(world, `A cooked meal needs ${COOK.berriesPerMeal} berries or ${COOK.berriesPerMeal} herbs.`);
    return false;
  }
  player.meals += 1;
  player.mealsCooked += 1;
  floater(world, player.x, player.y - 28, '+1 Cooked Meal', C.GOLD);
  mealParticles(world, player.x, player.y);
  note(world, `Cooked meal ready — eat it with G (+${COOK.mealHunger} food, +${COOK.mealHealth} HP).`);
  return true;
}

/** Cook a fish meal (K): 1 raw fish + 1 wood at a lit campfire becomes one
 * cooked meal — the SAME meal the berry recipe makes (+70 hunger / +30 HP),
 * eaten with the same G key. There is no separate fish-meal type: the fish
 * is just a second way to fill the same plate. Cooking at a fire that has
 * burned out is refused, and every check runs before anything is spent. */
export function cookFishMeal(world) {
  const player = world.player;
  if (!playerNearCampfire(world)) {
    note(world, 'Cook a fish at a lit campfire — stand by the flames (K).');
    return false;
  }
  if (player.fish < 1) {
    note(world, 'You need a fish to cook — fish at the pond (Q).');
    return false;
  }
  if (player.wood < FISHING.fishWoodCost) {
    note(world, `Cooking a fish meal needs ${FISHING.fishWoodCost} wood.`);
    return false;
  }
  player.fish -= 1;
  player.wood -= FISHING.fishWoodCost;
  player.meals += 1;
  player.mealsCooked += 1;
  floater(world, player.x, player.y - 28, '+1 Cooked Meal', C.GOLD);
  mealParticles(world, player.x, player.y);
  note(world, `Fish meal ready — eat it with G (+${COOK.mealHunger} food, +${COOK.mealHealth} HP).`);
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
  // v11: eating a cooked meal raises morale (+5).
  onMealEaten(world);
  floater(world, player.x, player.y - 28, `+${COOK.mealHunger} food +${COOK.mealHealth} HP`, C.OLIVE);
  mealParticles(world, player.x, player.y);
  return true;
}
