// Emberwild v9 adversarial suite: the decisive combat experiment.
// Three combat strategies across 12 identical seeds, all played by the real
// replay pilot (no injection, no giveSupplies), all on the same food
// strategy (daytime fishing, the v8 default) so combat is the only variable:
//   A — button spam (combatMode 'spam'): walk at the wolf, spam the axe,
//       never dodge. The v8 way of fighting.
//   B — tactical combat (combatMode 'tactical'): dodge a real windup
//       threat perpendicular to the committed line, strike wolves in their
//       recovery window for the 1.5x counterattack.
//   C — excessive dodging (combatMode 'excessive'): dodge on cooldown
//       whenever a wolf is near, windup or not — the food-wasting strategy.
// Measures: victory rate, damage received/dealt, successful dodges and
// counterattacks, hunger spent dodging, meals consumed, beacon damage,
// final HP. The numbers are reported honestly: if B does not beat A, the
// suite FAILS and says so plainly, with a proposal for what to change.
// Usage: node test/adversarial-v9.mjs  (exit 0 = all scenarios pass)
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

// One full run (up to victory or death) under a combat strategy.
function runStrategy(seed, combatMode) {
  const world = createWorld(seed);
  resetWorld(world);
  const r = runReplay(world, (w) => w.victory === true, 400, { fishMode: 'day', combatMode });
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
    dodges: r.dodges,
    counterattacks: r.counterattacks,
    bitesTaken: r.bitesTaken,
    biteDamage: r.biteDamage,
    dodgeHungerSpent: r.dodgeHungerSpent,
    mealsCooked: p.mealsCooked,
    mealsLeft: p.meals,
    mealsConsumed: p.mealsCooked - p.meals,
    beaconDamage,
    reachedBeacon: beaconDamage !== null,
    recoveries: r.recoveries,
    slain: r.player.wolvesSlain,
    damageDealt: r.player.wolvesSlain * 0, // wolves slain is the damage proxy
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
    dodgeRuns: runs.filter((r) => r.dodges > 0).length,
    counterRuns: runs.filter((r) => r.counterattacks > 0).length,
    meanDodges: mean((r) => r.dodges),
    meanCounterattacks: mean((r) => r.counterattacks),
    meanBites: mean((r) => r.bitesTaken),
    meanBiteDamage: mean((r) => r.biteDamage),
    meanDodgeHunger: mean((r) => r.dodgeHungerSpent),
    meanMealsConsumed: mean((r) => r.mealsConsumed),
    meanBeaconDamage: meanBeacon,
    beaconRuns: withBeacon.length,
    meanHp: mean((r) => r.hp),
    meanRecoveries: mean((r) => r.recoveries),
    meanSlain: mean((r) => r.slain),
  };
}

function printSummary(label, s) {
  console.log(`  ${label}: victory ${s.vic}/12, died ${s.died}/12, stalled ${s.stalled}/12`);
  console.log(`    dodges ${s.meanDodges.toFixed(1)}/run (in ${s.dodgeRuns}/12 runs), counterattacks ${s.meanCounterattacks.toFixed(1)}/run (in ${s.counterRuns}/12 runs)`);
  console.log(`    bites taken ${s.meanBites.toFixed(1)}/run, bite damage ${s.meanBiteDamage.toFixed(0)} HP/run, hunger spent dodging ${s.meanDodgeHunger.toFixed(1)}/run`);
  console.log(`    meals consumed ${s.meanMealsConsumed.toFixed(1)}/run, mean beacon damage ${s.meanBeaconDamage === null ? 'n/a' : `${s.meanBeaconDamage.toFixed(0)} HP`} (over ${s.beaconRuns} runs), mean final HP ${s.meanHp.toFixed(0)}`);
  console.log(`    mean stuck recoveries ${s.meanRecoveries.toFixed(1)}, mean wolves slain ${s.meanSlain.toFixed(1)}`);
}

function printTable(a, b, c) {
  console.log('\n  Decisive experiment table (12 identical seeds each, food = daytime fishing):');
  console.log('  strategy        victory  dodges  counters  bites  bite dmg  dodge hunger  meals eaten  beacon dmg  final HP');
  const row = (label, s) => `  ${label.padEnd(15)} ${String(`${s.vic}/12`).padEnd(8)} ${s.meanDodges.toFixed(1).padEnd(8)} ${s.meanCounterattacks.toFixed(1).padEnd(9)} ${s.meanBites.toFixed(1).padEnd(6)} ${`${s.meanBiteDamage.toFixed(0)}`.padEnd(9)} ${s.meanDodgeHunger.toFixed(1).padEnd(13)} ${s.meanMealsConsumed.toFixed(1).padEnd(12)} ${(s.meanBeaconDamage === null ? 'n/a' : `${s.meanBeaconDamage.toFixed(0)} HP`).padEnd(11)} ${s.meanHp.toFixed(0)}`;
  console.log(row('A spam', a));
  console.log(row('B tactical', b));
  console.log(row('C excessive', c));
}

let stratA = null;
let stratB = null;
let stratC = null;

scenario('1. Strategy A — button spam (12 seeds)', () => {
  const runs = SEEDS.map((seed) => runStrategy(seed, 'spam'));
  stratA = summarize(runs);
  printSummary('A spam', stratA);
  console.log(`  per seed: ${runs.map((r) => `${r.seed}:${r.victory ? 'WIN' : r.died ? 'died' : 'stall'} hp${r.hp} bites${r.bitesTaken}`).join(', ')}`);
  // The spam pilot must genuinely never dodge: that is what makes A a
  // spam baseline. Counterattacks are NOT excluded: any pilot that swings
  // constantly lands some swings inside recovery windows by luck (A gets
  // ~17/run), so the counter count cannot tell intent — the dodge can.
  const pass = runs.every((r) => r.dodges === 0) && stratA.stalled === 0;
  return { pass, note: pass ? `spam baseline measured: victory ${stratA.vic}/12, bite damage ${stratA.meanBiteDamage.toFixed(0)} HP/run, final HP ${stratA.meanHp.toFixed(0)}, 0 dodges by construction (${stratA.meanCounterattacks.toFixed(1)} incidental counters/run — spam lands recovery hits by luck, so counters do not separate the strategies; the dodge does)` : `spam baseline is not clean: dodges leaked in, or ${stratA.stalled} stalled` };
});

scenario('2. Strategy B — tactical combat (12 seeds)', () => {
  const runs = SEEDS.map((seed) => runStrategy(seed, 'tactical'));
  stratB = summarize(runs);
  printSummary('B tactical', stratB);
  console.log(`  per seed: ${runs.map((r) => `${r.seed}:${r.victory ? 'WIN' : r.died ? 'died' : 'stall'} hp${r.hp} dodge${r.dodges} ctr${r.counterattacks} bites${r.bitesTaken}`).join(', ')}`);
  // The design claim, stated as a test: tactical combat must measurably
  // beat button spam — higher victory and/or final HP, less damage taken —
  // and it must actually dodge and counter, not win by accident.
  const genuinelyTactical = stratB.dodgeRuns >= 10 && stratB.counterRuns >= 8;
  const beatsSpam = (stratB.vic > stratA.vic || stratB.meanHp > stratA.meanHp)
    && stratB.meanBiteDamage < stratA.meanBiteDamage;
  const pass = genuinelyTactical && beatsSpam && stratB.stalled === 0;
  let note;
  if (!genuinelyTactical) note = `tactical pilot did not play tactically: dodges in ${stratB.dodgeRuns}/12 runs, counters in ${stratB.counterRuns}/12 runs`;
  else if (!beatsSpam) note = `TACTICAL DID NOT BEAT SPAM: victory ${stratB.vic}/12 vs spam ${stratA.vic}/12, final HP ${stratB.meanHp.toFixed(0)} vs ${stratA.meanHp.toFixed(0)}, bite damage ${stratB.meanBiteDamage.toFixed(0)} vs ${stratA.meanBiteDamage.toFixed(0)} HP/run — the windup/dodge/counter loop is not rewarding timing yet. Proposal: lengthen the wolf windup (0.25s -> 0.35s) so the dodge window is readable, and/or raise the counterattack bonus (1.5x -> 2.0x) so recovery strikes end fights faster.`;
  else note = `tactical beats spam: victory ${stratB.vic}/12 vs ${stratA.vic}/12, final HP ${stratB.meanHp.toFixed(0)} vs ${stratA.meanHp.toFixed(0)}, bite damage ${stratB.meanBiteDamage.toFixed(0)} vs ${stratA.meanBiteDamage.toFixed(0)} HP/run, ${stratB.meanDodges.toFixed(1)} dodges and ${stratB.meanCounterattacks.toFixed(1)} counters per run`;
  return { pass, note };
});

scenario('3. Strategy C — excessive dodging (12 seeds)', () => {
  const runs = SEEDS.map((seed) => runStrategy(seed, 'excessive'));
  stratC = summarize(runs);
  printSummary('C excessive', stratC);
  console.log(`  per seed: ${runs.map((r) => `${r.seed}:${r.victory ? 'WIN' : r.died ? 'died' : 'stall'} hp${r.hp} dodge${r.dodges} hunger${r.dodgeHungerSpent}`).join(', ')}`);
  // Excessive dodging must waste food and must not dominate: it dodges
  // far more than tactical, spends far more hunger on it, and wins no
  // more than tactical does.
  const wastesFood = stratC.meanDodges > stratB.meanDodges * 1.5
    && stratC.meanDodgeHunger > stratB.meanDodgeHunger * 1.5;
  const notDominant = stratC.vic <= stratB.vic;
  const pass = wastesFood && notDominant && stratC.stalled === 0;
  let note;
  if (!wastesFood) note = `excessive dodging did not waste food: ${stratC.meanDodges.toFixed(1)} dodges/run and ${stratC.meanDodgeHunger.toFixed(1)} hunger/run vs tactical ${stratB.meanDodges.toFixed(1)} / ${stratB.meanDodgeHunger.toFixed(1)} — the cooldown or the hunger cost is too weak to punish it`;
  else if (!notDominant) note = `EXCESSIVE DODGING DOMINATES: victory ${stratC.vic}/12 vs tactical ${stratB.vic}/12 — dodging on cooldown wins more than dodging with intent, so the dodge is too strong or too cheap. Proposal: raise the hunger cost (2 -> 4) and/or lengthen the cooldown (1.2s -> 2.0s).`;
  else note = `excessive dodging wastes food without dominating: ${stratC.meanDodges.toFixed(1)} dodges/run (${stratB.meanDodges.toFixed(1)} tactical), ${stratC.meanDodgeHunger.toFixed(1)} hunger/run (${stratB.meanDodgeHunger.toFixed(1)} tactical), victory ${stratC.vic}/12 vs tactical ${stratB.vic}/12`;
  return { pass, note };
});

printTable(stratA, stratB, stratC);

console.log(`\nadversarial-v9: ${passed} passed, ${failed} failed`);
for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'} ${r.name} — ${r.note}`);
process.exit(failed ? 1 : 0);
