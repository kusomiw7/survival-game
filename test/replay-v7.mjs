// Emberwild v7 replay check: the genuine replay must win from a fresh reset
// with legitimate inputs only, on the screenshot seed. Prints the run record
// (seed, steps, actions, final state) so the screenshots are reproducible.
// Usage: node test/replay-v7.mjs [seed ...]  (default seeds: 7 11 13)
import { createWorld, resetWorld, gameplayHash } from '../game/src/world.js';
import { runReplay } from '../game/src/replay.js';

const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(7, 11, 13);

let allWon = true;
for (const seed of seeds) {
  const world = createWorld(seed);
  resetWorld(world);
  const r = runReplay(world, (w) => w.victory === true, 400);
  console.log(`seed ${seed}: victory=${r.victory} gameOver=${r.gameOver} day=${r.day} clock=${r.clock} steps=${r.steps} (${r.seconds}s) hp=${r.player.hp} hunger=${r.player.hunger} wood=${r.player.wood} stone=${r.player.stone} meals=${r.player.meals} slain=${r.player.wolvesSlain} repairs=${r.repairs} beacon=${JSON.stringify(r.beacon)} walls=${r.walls} wallHp=${r.wallHp} hash=${gameplayHash(world)}`);
  console.log(`  actions (${r.actions.length}): ${r.actions.slice(0, 80).map((a) => `${a.t}s:${a.action}`).join(' | ')}${r.actions.length > 80 ? ' | ...' : ''}`);
  if (!r.victory) allWon = false;
}
process.exit(allWon ? 0 : 1);
