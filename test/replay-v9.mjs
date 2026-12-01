// Emberwild v9 replay check: the genuine replay (with the daytime fishing
// expedition, the stuck-recovery navigation, and the new tactical combat
// pilot — dodge windups, counter recovery) must win from a fresh reset with
// legitimate inputs only, on the screenshot seed. Prints the run record
// (seed, steps, actions, combat counters, final state) so the screenshots
// are reproducible. A non-win is classified: combat death (gameOver) vs
// navigation failure (stalled — the pilot never finished, which is a
// navigation bug, not a lost fight). A win with zero dodges would mean the
// pilot never met the new combat at all, so it is reported too.
// Usage: node test/replay-v9.mjs [seed ...]  (default seeds: 7 11 13 17 19 23 29)
import { createWorld, resetWorld, gameplayHash } from '../game/src/world.js';
import { runReplay } from '../game/src/replay.js';

const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(7, 11, 13, 17, 19, 23, 29);

let seed7Won = false;
let navFailures = 0;
let wins = 0;
let zeroDodgeWins = 0;
for (const seed of seeds) {
  const world = createWorld(seed);
  resetWorld(world);
  const r = runReplay(world, (w) => w.victory === true, 400, { fishMode: 'day', combatMode: 'tactical' });
  const outcome = r.victory ? 'WIN' : r.gameOver ? 'combat death' : 'NAVIGATION FAILURE (stalled)';
  if (r.victory) wins += 1;
  if (r.victory && r.dodges === 0) zeroDodgeWins += 1;
  if (!r.victory && !r.gameOver) navFailures += 1;
  if (seed === 7 && r.victory) seed7Won = true;
  console.log(`seed ${seed}: ${outcome} day=${r.day} clock=${r.clock} steps=${r.steps} (${r.seconds}s) hp=${r.player.hp} hunger=${r.player.hunger} wood=${r.player.wood} stone=${r.player.stone} fish=${r.player.fish} hasRod=${r.player.hasRod} meals=${r.player.meals} slain=${r.player.wolvesSlain} repairs=${r.repairs} recoveries=${r.recoveries} fishCaught=${r.fishCaught} fishMeals=${r.fishMealsCooked} timeAway=${r.timeAway}s beacon=${JSON.stringify(r.beacon)} walls=${r.walls} wallHp=${r.wallHp} dodges=${r.dodges} counters=${r.counterattacks} bites=${r.bitesTaken} biteDmg=${r.biteDamage} dodgeHunger=${r.dodgeHungerSpent} hash=${gameplayHash(world)}`);
  console.log(`  actions (${r.actions.length}): ${r.actions.slice(0, 80).map((a) => `${a.t}s:${a.action}`).join(' | ')}${r.actions.length > 80 ? ' | ...' : ''}`);
}
console.log(`\nreplay-v9: ${wins}/${seeds.length} seeds won, ${navFailures} navigation failures, ${zeroDodgeWins} wins with zero dodges`);
console.log(`  seed 7 (screenshot seed) ${seed7Won ? 'WON' : 'did NOT win'}`);
process.exit(seed7Won && navFailures === 0 && zeroDodgeWins === 0 ? 0 : 1);
