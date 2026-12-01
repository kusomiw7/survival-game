// Emberwild v12 tutorial: first-time contextual hints that teach by
// doing. Each hint fires once, the first time its condition is true, and
// is then recorded as seen — in the world, so a save carries it and it
// never repeats. A hint shows as a banner for 6 seconds (or until any
// key/click dismisses it); the banner never pauses the world. The checks
// are pure reads of world state: no RNG is consumed and nothing here
// enters the gameplay hash, so the tutorial cannot steer a replay.
import { PLAYER, NIGHT_START } from './config.js';
import { isNight } from './world.js';
import { isNearShore } from './zones.js';

export const TUTORIAL_DURATION_SECONDS = 6;

export function createTutorial() {
  return { seen: {}, active: null, until: 0 };
}

function nearestTreeInRange(world) {
  const p = world.player;
  for (const tree of world.trees) {
    if (tree.hitsLeft <= 0) continue;
    if (Math.hypot(tree.x - p.x, tree.y - p.y) <= PLAYER.gatherRange) return tree;
  }
  return null;
}

export const TUTORIAL_HINTS = [
  {
    id: 'gather',
    text: 'Press E (or click) to gather wood from the tree beside you.',
    condition(world) {
      const p = world.player;
      return p.wood === 0 && !p.sleeping && nearestTreeInRange(world) !== null;
    },
  },
  {
    id: 'night',
    text: 'Night — wolves hunt in the dark. Stay in the firelight!',
    condition(world) {
      return isNight(world) && world.day >= 1;
    },
  },
  {
    id: 'pond',
    text: 'Thirsty? Press T to drink at the pond — stand still for 2s.',
    condition(world) {
      const p = world.player;
      return isNearShore(world, p.x, p.y) && !p.sleeping;
    },
  },
  {
    id: 'workbench',
    text: 'Workbench built — press 4 to craft a torch, J for a fishing rod.',
    condition(world) {
      return world.workbenches.length > 0;
    },
  },
  {
    id: 'beacon',
    text: 'Beacon built — light it at night (V) and keep it burning 25s.',
    condition(world) {
      return !!world.beacon;
    },
  },
];

/** One tick: expire an active hint, or fire the first unseen hint whose
 * condition holds. Firing marks it seen immediately, so it can never
 * fire twice even if the player dismisses it in the same tick. */
export function stepTutorial(world) {
  if (!world.tutorial) world.tutorial = createTutorial();
  const tut = world.tutorial;
  if (tut.active) {
    if (world.time >= tut.until) tut.active = null;
    return;
  }
  for (const hint of TUTORIAL_HINTS) {
    if (tut.seen[hint.id]) continue;
    if (!hint.condition(world)) continue;
    tut.seen[hint.id] = true;
    tut.active = { id: hint.id, text: hint.text };
    tut.until = world.time + TUTORIAL_DURATION_SECONDS;
    return;
  }
}

/** Dismiss the active hint (any key or click). The seen flag stays set. */
export function dismissTutorial(world) {
  if (world.tutorial) world.tutorial.active = null;
}

/** The active hint's text, or null when nothing is showing. */
export function activeHint(world) {
  return world.tutorial && world.tutorial.active ? world.tutorial.active.text : null;
}
