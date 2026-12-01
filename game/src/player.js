// The player: what they carry, what they have done, and what they are worth.
import { DODGE, PLAYER, SCORE } from './config.js';
import { isFireLit } from './build.js';
import { dodgeStatus } from './combat.js';

/** One line for the HUD: whether the dodge is ready, cooling down, or
 * unaffordable — so the 2-hunger cost reads before the player presses it. */
export function dodgeStatusLine(world) {
  const player = world.player;
  const status = dodgeStatus(world);
  if (status === 'dodging') return 'SPACE — dodging…';
  if (status === 'cooldown') return `SPACE — Dodge … ${player.dodgeCooldown.toFixed(1)}s`;
  if (status === 'hungry') return 'SPACE — Dodge needs 2 hunger';
  return 'SPACE — Dodge ready (95px, 2 hunger)';
}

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
  // v11 survival warnings come first — they are the urgent ones.
  if (player.bleeding) return 'Bleeding! Use a bandage (I).';
  if (player.sick) return 'Sick! Take medicine (M).';
  if ((player.thirst ?? 100) <= 25) return 'Thirsty! Drink at the pond (T).';
  if ((player.warmth ?? 100) <= 20) return 'Freezing! Warm up by a fire.';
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

/** Inventory counts in HUD order: wood, stone, berries, fish, meals, torches,
 * ore, hides, herbs, bandages, medicine. The fish slot also carries the rod:
 * a 🎣 in the label means the player owns a fishing rod. */
export function inventorySlots(world) {
  const player = world.player;
  return [
    { key: 'wood', label: 'Wood', count: player.wood, colour: '#b07a3a' },
    { key: 'stone', label: 'Stone', count: player.stone, colour: '#9aa5ad' },
    { key: 'berry', label: 'Berries', count: player.berries, colour: '#ff7b9c' },
    { key: 'fish', label: player.hasRod ? 'Fish 🎣' : 'Fish', count: player.fish, colour: '#5a9bc4' },
    { key: 'meal', label: 'Meals', count: player.meals, colour: '#ff9f1c' },
    { key: 'torch', label: 'Torches', count: player.torches, colour: '#ffb347' },
    { key: 'ore', label: 'Ore', count: player.ore, colour: '#d8b25a' },
    { key: 'hide', label: 'Hides', count: player.hides, colour: '#8a6d4b' },
    { key: 'herb', label: 'Herbs', count: player.herbs, colour: '#7ddc8a' },
    { key: 'bandage', label: 'Bandages', count: player.bandages || 0, colour: '#e8e8e8' },
    { key: 'medicine', label: 'Medicine', count: player.medicine || 0, colour: '#c39bd3' },
  ];
}
