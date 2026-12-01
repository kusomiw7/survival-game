// Emberwild v10 replay check: the FULL campaign — beacon victory on
// Night 3, then the ore expedition to Frost Ridge, bench upgrades, steel
// axe and iron armor, traps and farms, and the Night 5 Ashlord boss fight
// — must win from a fresh reset with legitimate inputs only, on all 7
// seeds. The pilot is the same deterministic machine as v9, extended with
// zone routing (waypoints through the gates) and a boss pilot that reads
// only the boss's windup telegraphs. Prints the run record (seed, steps,
// actions, boss TTK, equipment, final state) so the screenshots are
// reproducible. A non-win is classified: combat death (gameOver) vs
// navigation failure (stalled — the pilot never finished, which is a
// navigation bug, not a lost fight). A win with zero dodges would mean
// the pilot never met the new combat at all, so it is reported too.
// Usage: node test/replay-v10.mjs [seed ...]  (default seeds: 7 11 13 17 19 23 29)
import { writeFileSync } from 'node:fs';
import { createWorld, resetWorld, gameplayHash } from '../game/src/world.js';
import { runReplay } from '../game/src/replay.js';

const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n));
if (!seeds.length) seeds.push(7, 11, 13, 17, 19, 23, 29);

const records = [];
let seed7Won = false;
let navFailures = 0;
let wins = 0;
let zeroDodgeWins = 0;
let bossTtks = [];
for (const seed of seeds) {
  const world = createWorld(seed);
  resetWorld(world);
  const r = runReplay(world, (w) => w.fullVictory === true, 560, {
    campaign: 'full', fishMode: 'day', combatMode: 'tactical',
    equipment: 'max', trapMode: 'heavy', farmMode: 'some', watchtowerMode: 'some',
  });
  const outcome = r.fullVictory ? 'FULL WIN' : r.gameOver ? 'combat death' : 'NAVIGATION FAILURE (stalled)';
  if (r.fullVictory) wins += 1;
  if (r.fullVictory && r.dodges === 0) zeroDodgeWins += 1;
  if (!r.fullVictory && !r.gameOver) navFailures += 1;
  if (seed === 7 && r.fullVictory) seed7Won = true;
  if (r.bossTtk !== null) bossTtks.push(r.bossTtk);
  r.hash = gameplayHash(world);
  records.push(r);
  console.log(`seed ${seed}: ${outcome} day=${r.day} clock=${r.clock} steps=${r.steps} (${r.seconds}s) hp=${r.player.hp} hunger=${r.player.hunger} axe=${r.player.axeTier} armor=${r.player.armorTier} bench=${r.benchTier} ore=${r.player.oreGathered} hides=${r.player.hides} slain=${r.player.wolvesSlain} repairs=${r.repairs} recoveries=${r.recoveries} traps=${r.traps} trapsTriggered=${r.player.trapsTriggered} farms=${r.farms} farmHarvests=${r.player.farmHarvests} towers=${r.watchtowers} bossTtk=${r.bossTtk}s bossDmg=${r.bossDamageTaken} dodges=${r.dodges} counters=${r.counterattacks} bites=${r.bitesTaken} biteDmg=${r.biteDamage} dodgeHunger=${r.dodgeHungerSpent} timeAway=${r.timeAway}s hash=${r.hash}`);
  console.log(`  actions (${r.actions.length}): ${r.actions.slice(0, 100).map((a) => `${a.t}s:${a.action}`).join(' | ')}${r.actions.length > 100 ? ' | ...' : ''}`);
}
const meanTtk = bossTtks.length
  ? Math.round((bossTtks.reduce((a, b) => a + b, 0) / bossTtks.length) * 10) / 10 : null;
console.log(`\nreplay-v10: ${wins}/${seeds.length} seeds won the full campaign, ${navFailures} navigation failures, ${zeroDodgeWins} wins with zero dodges`);
console.log(`  boss TTK: ${bossTtks.join('s, ')}s (mean ${meanTtk}s) — Ashlord 500 HP vs the fully optimized pilot (steel axe, iron armor)`);
console.log(`  seed 7 (screenshot seed) ${seed7Won ? 'WON' : 'did NOT win'}`);
writeFileSync(new URL('./replay-v10.json', import.meta.url), `${JSON.stringify(records, null, 2)}\n`);
console.log('  wrote test/replay-v10.json');
process.exit(seed7Won && navFailures === 0 && zeroDodgeWins === 0 && wins === seeds.length ? 0 : 1);
