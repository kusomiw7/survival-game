// The player: what they carry, what they have done, and what they are worth.
import { PLAYER, SCORE } from './config.js';
import { isFireLit } from './build.js';

/** The player's score: gathering, wolves driven off, and days survived. */
export function playerScore(world) {
  const player = world.player;
  return player.woodGathered * SCORE.woodPerPoint
    + player.stoneGathered * SCORE.woodPerPoint
    + player.wolvesSlain * SCORE.wolfPerPoints
    + player.daysSurvived * SCORE.daySurvivedPoints;
}

/** One-line status for the HUD and the title screen. */
export function playerStatus(world) {
  const player = world.player;
  if (world.gameOver) return `You fell on Day ${world.day}.`;
  if (player.hunger <= 0) return 'Starving! Eat berries (F).';
  if (player.health < 30) return 'Hurt! Rest by the campfire.';
  if (world.clock >= 0.58 && world.clock < 0.96) return 'Night — wolves hunt. Stay in the light!';
  return 'Gather by day, survive by night.';
}

/** True when the player stands close enough to a campfire that is still burning to feel warm. */
export function playerNearFire(world) {
  const player = world.player;
  for (const fire of world.fires) {
    if (!isFireLit(fire)) continue;
    const dx = fire.x - player.x;
    const dy = fire.y - player.y;
    if (dx * dx + dy * dy < PLAYER.fireWarmRadius * PLAYER.fireWarmRadius) return true;
  }
  return false;
}

/** Inventory counts in HUD order: wood, stone, berries, torches. */
export function inventorySlots(world) {
  const player = world.player;
  return [
    { key: 'wood', label: 'Wood', count: player.wood, colour: '#b07a3a' },
    { key: 'stone', label: 'Stone', count: player.stone, colour: '#9aa5ad' },
    { key: 'berry', label: 'Berries', count: player.berries, colour: '#ff7b9c' },
    { key: 'meal', label: 'Meals', count: player.meals, colour: '#ff9f1c' },
    { key: 'torch', label: 'Torches', count: player.torches, colour: '#ffb347' },
  ];
}
