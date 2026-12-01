// Emberwild v8 adversarial suite: the decisive food-strategy experiment.
// Three food strategies across 12 identical seeds, all played by the real
// replay pilot (no injection, no giveSupplies):
//   A — berry-only (fishMode 'none'): the v7 pilot, no fishing at all.
//   B — daytime fishing (fishMode 'day'): craft a rod, fish the pond in
//       daylight, return to camp and cook before dusk.
//   C — late fishing (fishMode 'late'): fish during the Night 3 siege,
//       while the beacon is burning and the wolves are on it.
// Measures: victory rate, meals consumed, wood expenditure, time away from
// camp (> 300px from the starter fire), beacon damage, final HP.
// The numbers are reported honestly — the suite passes on integrity
// (the expedition completes, the strategies are genuinely different, the
// late trip is measurably riskier), never by forcing a fishing win.
// Usage: node test/adversarial-v8.mjs  (exit 0 = all scenarios pass)
import { createWorld, resetWorld } from '../game/src/world.js';
import { runReplay } from '../game/src/replay.js';

const SEEDS = [7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47];

let passed = 0;
let failed = 0;
const results = [];

function scenario(name, fn) {
  console.log(`\n=== ${name} ===`);
  const r = fn();
  results.push({ name, ...r });
  if (r.pass) { passed += 1; console.log(`  RESULT: PASS — ${r.note}`); }
  else { failed += 1; console.log(`  RESULT: FAIL — ${r.note}`); }
}

// One full run (up to victory or death) under a food strategy.
function runStrategy(seed, fishMode) {
  const world = createWorld(seed);
  resetWorld(world);
  const woodStart = 0; // the pilot gathers everything it spends
  const r = runReplay(world, (w) => w.victory === true, 400, { fishMode });
  const p = world.player;
  // Beacon damage: a destroyed beacon reads 120; a run that died before
  // Day 3 never built one, so it is excluded from the beacon mean.
  let beaconDamage = null;
  if (world.beacon) beaconDamage = 120 - Math.round(world.beacon.health);
  else if (world.day >= 3) beaconDamage = 120;
  return {
    seed,
    victory: r.victory,
    died: r.gameOver,
    stalled: r.stalled,
    hp: r.player.hp,
    seconds: r.seconds,
    day: r.day,
    fishCaught: r.fishCaught,
    fishMealsCooked: r.fishMealsCooked,
    mealsCooked: p.mealsCooked,
    mealsLeft: p.meals,
    mealsConsumed: p.mealsCooked - p.meals,
    woodGathered: p.woodGathered,
    woodLeft: p.wood,
    woodSpent: p.woodGathered - p.wood,
    timeAway: r.timeAway,
    beaconDamage,
    reachedBeacon: beaconDamage !== null,
    recoveries: r.recoveries,
    slain: r.player.wolvesSlain,
    woodStart,
  };
}

function summarize(runs) {
  const n = runs.length;
  const mean = (f) => runs.reduce((a, r) => a + f(r), 0) / n;
  const withBeacon = runs.filter((r) => r.reachedBeacon);
  const meanBeacon = withBeacon.length
    ? withBeacon.reduce((a, r) => a + r.beaconDamage, 0) / withBeacon.length
    : null;
  return {
    n,
    vic: runs.filter((r) => r.victory).length,
    died: runs.filter((r) => r.died).length,
    stalled: runs.filter((r) => r.stalled).length,
    fishRuns: runs.filter((r) => r.fishCaught).length,
    totalFishMeals: runs.reduce((a, r) => a + r.fishMealsCooked, 0),
    meanMealsConsumed: mean((r) => r.mealsConsumed),
    meanWoodSpent: mean((r) => r.woodSpent),
    meanTimeAway: mean((r) => r.timeAway),
    meanBeaconDamage: meanBeacon,
    beaconRuns: withBeacon.length,
    meanHp: mean((r) => r.hp),
    meanRecoveries: mean((r) => r.recoveries),
    meanSlain: mean((r) => r.slain),
  };
}

function printSummary(label, s) {
  console.log(`  ${label}: victory ${s.vic}/12, died ${s.died}/12, stalled ${s.stalled}/12`);
  console.log(`    fish caught in ${s.fishRuns}/12 runs, fish meals cooked ${s.totalFishMeals} total`);
  console.log(`    mean meals consumed ${s.meanMealsConsumed.toFixed(1)}, mean wood spent ${s.meanWoodSpent.toFixed(0)}, mean time away from camp ${s.meanTimeAway.toFixed(0)}s`);
  console.log(`    mean beacon damage ${s.meanBeaconDamage === null ? 'n/a' : `${s.meanBeaconDamage.toFixed(0)} HP`} (over ${s.beaconRuns} runs that reached the beacon), mean final HP ${s.meanHp.toFixed(0)}`);
  console.log(`    mean stuck recoveries ${s.meanRecoveries.toFixed(1)}, mean wolves slain ${s.meanSlain.toFixed(1)}`);
}

function printTable(a, b, c) {
  console.log('\n  Decisive experiment table (12 identical seeds each):');
  console.log('  strategy        victory  fish runs  fish meals  meals eaten  wood spent  time away  beacon dmg  final HP');
  const row = (label, s) => `  ${label.padEnd(15)} ${String(`${s.vic}/12`).padEnd(8)} ${String(`${s.fishRuns}/12`).padEnd(10)} ${String(s.totalFishMeals).padEnd(11)} ${s.meanMealsConsumed.toFixed(1).padEnd(12)} ${s.meanWoodSpent.toFixed(0).padEnd(11)} ${`${s.meanTimeAway.toFixed(0)}s`.padEnd(10)} ${(s.meanBeaconDamage === null ? 'n/a' : `${s.meanBeaconDamage.toFixed(0)} HP`).padEnd(11)} ${s.meanHp.toFixed(0)}`;
  console.log(row('A berry-only', a));
  console.log(row('B day fishing', b));
  console.log(row('C late fishing', c));
}

let stratA = null;
let stratB = null;
let stratC = null;

scenario('1. Strategy A — berry-only (12 seeds)', () => {
  const runs = SEEDS.map((seed) => runStrategy(seed, 'none'));
  stratA = summarize(runs);
  printSummary('A berry-only', stratA);
  console.log(`  per seed: ${runs.map((r) => `${r.seed}:${r.victory ? 'WIN' : r.died ? 'died' : 'stall'} hp${r.hp}`).join(', ')}`);
  return { pass: true, note: `baseline measured: victory ${stratA.vic}/12, meals eaten ${stratA.meanMealsConsumed.toFixed(1)}, wood spent ${stratA.meanWoodSpent.toFixed(0)}, time away ${stratA.meanTimeAway.toFixed(0)}s` };
});

scenario('2. Strategy B — daytime fishing (12 seeds)', () => {
  const runs = SEEDS.map((seed) => runStrategy(seed, 'day'));
  stratB = summarize(runs);
  printSummary('B day fishing', stratB);
  console.log(`  per seed: ${runs.map((r) => `${r.seed}:${r.victory ? 'WIN' : r.died ? 'died' : 'stall'} hp${r.hp}${r.fishCaught ? ' 🎣' : ''}`).join(', ')}`);
  // Integrity checks: the expedition genuinely runs and genuinely feeds,
  // and daytime fishing does not tank the win rate against berries-only.
  const pass = stratB.fishRuns >= 10
    && stratB.totalFishMeals >= 8
    && stratB.vic >= stratA.vic - 2
    && stratB.stalled === 0;
  return {
    pass,
    note: pass
      ? `fishing is a real alternative food source: fish caught in ${stratB.fishRuns}/12 runs, ${stratB.totalFishMeals} fish meals cooked, victory ${stratB.vic}/12 vs berries-only ${stratA.vic}/12, time away ${stratB.meanTimeAway.toFixed(0)}s vs ${stratA.meanTimeAway.toFixed(0)}s`
      : `fishing did not hold up: fish in ${stratB.fishRuns}/12 runs, ${stratB.totalFishMeals} fish meals, victory ${stratB.vic}/12 vs berries-only ${stratA.vic}/12, stalled ${stratB.stalled}/12`,
  };
});

scenario('3. Strategy C — late fishing during the siege (12 seeds)', () => {
  const runs = SEEDS.map((seed) => runStrategy(seed, 'late'));
  stratC = summarize(runs);
  printSummary('C late fishing', stratC);
  console.log(`  per seed: ${runs.map((r) => `${r.seed}:${r.victory ? 'WIN' : r.died ? 'died' : 'stall'} hp${r.hp}${r.fishCaught ? ' 🎣' : ''}`).join(', ')}`);
  // Leaving camp mid-siege must be measurably riskier than fishing in
  // daylight: the beacon takes more damage, or fewer runs win. Either
  // signal counts — the point is that the late trip is not free.
  const riskier = (stratC.meanBeaconDamage !== null && stratB.meanBeaconDamage !== null
      && stratC.meanBeaconDamage > stratB.meanBeaconDamage)
    || stratC.vic < stratB.vic;
  const pass = riskier && stratC.stalled === 0;
  return {
    pass,
    note: pass
      ? `late fishing is measurably riskier: beacon damage ${stratC.meanBeaconDamage === null ? 'n/a' : `${stratC.meanBeaconDamage.toFixed(0)} HP`} vs daytime ${stratB.meanBeaconDamage === null ? 'n/a' : `${stratB.meanBeaconDamage.toFixed(0)} HP`}, victory ${stratC.vic}/12 vs ${stratB.vic}/12, time away ${stratC.meanTimeAway.toFixed(0)}s`
      : `late fishing looked free (beacon damage ${stratC.meanBeaconDamage === null ? 'n/a' : `${stratC.meanBeaconDamage.toFixed(0)} HP`} vs daytime ${stratB.meanBeaconDamage === null ? 'n/a' : `${stratB.meanBeaconDamage.toFixed(0)} HP`}, victory ${stratC.vic}/12 vs ${stratB.vic}/12) — the siege does not punish leaving camp`,
  };
});

printTable(stratA, stratB, stratC);

console.log(`\nadversarial-v8: ${passed} passed, ${failed} failed`);
for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'} ${r.name} — ${r.note}`);
process.exit(failed ? 1 : 0);
