// Emberwild v15 replay check: the FULL campaign — same pilot, same
// campaign as v11/v12/v13/v14; v15 adds the noise / threat-memory
// perception system, so the v15 records do NOT reproduce the v14 ones
// (the noise sequence enters the hash, and investigating wolves change
// the fights) — what must hold is 7/7 wins, zero navigation failures,
// and determinism (the same seed, run twice, gives the same hash).
// The campaign: beacon victory on Night 3, then the ore expedition to
// Frost Ridge, bench upgrades, steel axe and iron armor, traps and farms,
// and the Night 5 Ashlord boss fight — must win from a fresh reset with
// legitimate inputs only, on all 7 seeds. The v11 pilot is the v10 pilot
// plus the survival systems: it drinks at the pond (thirst < 50), sleeps
// under the shelter roof (fatigue >= 50), uses bandages when bleeding,
// crafts bandages to 2 at the bench, gathers safe herbs on the fishing
// return, builds a warehouse on Day 4 and deposits once, keeps a 2-meal
// stock by cooking whenever it has the berries and a lit fire, and
// harvests a ripe farm when passing near it. Prints the run record (seed,
// steps, actions, boss TTK, equipment, final state, v11 survival state)
// so the screenshots are reproducible. A non-win is classified: combat
// death (gameOver) vs navigation failure (stalled — the pilot never
// finished, which is a navigation bug, not a lost fight). A win with zero
// dodges would mean the pilot never met the new combat at all, so it is
// reported too. Plus the v15 Quick Siege determinism check: the same
// seed, staged twice, played by the siege pilot, must end the same way
// with the same outcome hash.
// Usage: node test/replay-v15.mjs [seed ...]  (default seeds: 7 11 13 17 19 23 29)
import { writeFileSync } from 'node:fs';
import { createWorld, resetWorld, stageQuickSiege, gameplayHash } from '../game/src/world.js';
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
  console.log(`  v15: thirst=${r.player.thirst} warmth=${r.player.warmth} fatigue=${r.player.fatigue} morale=${r.player.morale} bleeding=${r.player.bleeding} sick=${r.player.sick} bandages=${r.player.bandages} medicine=${r.player.medicine} skillXp wood=${r.player.skillXp.woodcutting}/fish=${r.player.skillXp.fishing}/combat=${r.player.skillXp.combat} capsHit=${r.player.capsHit} drinks=${r.player.drinksTaken} sleeps=${r.player.sleepsTaken} warehouses=${r.warehouses} warehouseStock=${JSON.stringify(r.warehouseStock)} noise=${world.noiseSeq}`);
  console.log(`  actions (${r.actions.length}): ${r.actions.slice(0, 100).map((a) => `${a.t}s:${a.action}`).join(' | ')}${r.actions.length > 100 ? ' | ...' : ''}`);
}
const meanTtk = bossTtks.length
  ? Math.round((bossTtks.reduce((a, b) => a + b, 0) / bossTtks.length) * 10) / 10 : null;
console.log(`\nreplay-v15: ${wins}/${seeds.length} seeds won the full campaign, ${navFailures} navigation failures, ${zeroDodgeWins} wins with zero dodges`);
console.log(`  boss TTK: ${bossTtks.join('s, ')}s (mean ${meanTtk}s) — Ashlord 500 HP vs the fully optimized pilot (steel axe, iron armor)`);
console.log(`  seed 7 (screenshot seed) ${seed7Won ? 'WON' : 'did NOT win'}`);
writeFileSync(new URL('./replay-v15.json', import.meta.url), `${JSON.stringify(records, null, 2)}\n`);
console.log('  wrote test/replay-v15.json');
// v15: Quick Siege determinism — the same seed, staged twice, played by
// the siege pilot, must end the same way with the same outcome hash.
const siegeStop = (w) => w.day >= 4 || w.gameOver;
const siegeA = createWorld(7);
stageQuickSiege(siegeA);
const siegeRa = runReplay(siegeA, siegeStop, 120, { mode: 'siege' });
const siegeB = createWorld(7);
stageQuickSiege(siegeB);
const siegeRb = runReplay(siegeB, siegeStop, 120, { mode: 'siege' });
const siegeHashA = gameplayHash(siegeA);
const siegeHashB = gameplayHash(siegeB);
const siegeDeterministic = siegeHashA === siegeHashB && siegeRa.victory === siegeRb.victory && siegeRa.steps === siegeRb.steps;
console.log(`  siege determinism: seed 7 twice — ${siegeRa.victory ? 'WIN' : siegeRa.gameOver ? 'died' : 'stall'} (${siegeRa.steps} steps) vs ${siegeRb.victory ? 'WIN' : siegeRb.gameOver ? 'died' : 'stall'} (${siegeRb.steps} steps), hash ${siegeHashA} vs ${siegeHashB} — ${siegeDeterministic ? 'DETERMINISTIC' : 'NON-DETERMINISTIC'}`);
process.exit(seed7Won && navFailures === 0 && zeroDodgeWins === 0 && wins === seeds.length && siegeDeterministic ? 0 : 1);
