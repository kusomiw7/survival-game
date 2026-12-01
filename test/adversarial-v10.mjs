// Emberwild v10 adversarial suite: the decisive experiment.
// Seven strategies across 12 identical seeds, all played by the real
// replay pilot (no injection, no giveSupplies), all on the same food
// strategy (daytime fishing) and the same FULL campaign (beacon, then the
// Night 5 Ashlord fight), so equipment / base / combat is the only
// variable:
//   S1 — v8 equipment, spam combat: stone axe, no armor, no traps, no
//        farms, no watchtower, walk at the wolf and spam the axe. The
//        unprepared baseline. The boss must filter it.
//   S2 — max equipment: steel axe + iron armor, no base. Equipment only.
//   S3 — trap-heavy: v8 equipment, 3 traps. The base as a weapon.
//   S4 — farming-only: v8 equipment, 2 farm plots. The base as food.
//   S5 — mixed: iron axe + leather armor, 1 trap, 2 farms. The middle.
//   S6 — tactical minimal equipment: v8 equipment, tactical combat
//        (dodge windups, counter recovery). Skill without gear.
//   S7 — fully optimized: steel axe + iron armor, 3 traps, 2 farms,
//        1 watchtower, tactical combat. The reference that proves the
//        campaign is beatable.
// Measures: full-campaign victory rate, boss kill rate, boss TTK (active
// fight time), damage taken during the boss fight, food consumed, resources
// left, structural damage (beacon + walls), travel time away from camp.
// The numbers are reported honestly: if a design claim is refuted, the
// suite FAILS and says so plainly, with a proposal for what to change.
// Boss HP 500: the 340 starting point was refuted by this experiment
// (a spam pilot with a stone axe killed the 340 HP boss 8/12 and won
// 7/12; the fully optimized TTK was 8.7s). At 500 HP the spam pilot
// wins 4/12 and the optimized TTK is ~10.6s.
// Usage: node test/adversarial-v10.mjs  (exit 0 = all scenarios pass)
import { createWorld, resetWorld } from '../game/src/world.js';
import { runReplay } from '../game/src/replay.js';

const SEEDS = [7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47];

const STRATEGIES = {
  S1_v8_spam:    { label: 'S1 v8 + spam',      combatMode: 'spam',     equipment: 'v8',    trapMode: 'none',  farmMode: 'none',  watchtowerMode: 'none' },
  S2_max_equip:  { label: 'S2 max equip',      combatMode: 'tactical', equipment: 'max',   trapMode: 'none',  farmMode: 'none',  watchtowerMode: 'none' },
  S3_trap_heavy: { label: 'S3 trap-heavy',     combatMode: 'tactical', equipment: 'v8',    trapMode: 'heavy', farmMode: 'none',  watchtowerMode: 'none' },
  S4_farm_only:  { label: 'S4 farming-only',   combatMode: 'tactical', equipment: 'v8',    trapMode: 'none',  farmMode: 'heavy', watchtowerMode: 'none' },
  S5_mixed:      { label: 'S5 mixed',          combatMode: 'tactical', equipment: 'mixed', trapMode: 'some',  farmMode: 'some',  watchtowerMode: 'none' },
  S6_tact_min:   { label: 'S6 tactical min',   combatMode: 'tactical', equipment: 'v8',    trapMode: 'none',  farmMode: 'none',  watchtowerMode: 'none' },
  S7_full_opt:   { label: 'S7 fully optimized', combatMode: 'tactical', equipment: 'max',   trapMode: 'heavy', farmMode: 'some',  watchtowerMode: 'some' },
};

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

// One full-campaign run under a strategy.
function runStrategy(seed, opts) {
  const world = createWorld(seed);
  resetWorld(world);
  const r = runReplay(world, (w) => w.fullVictory === true, 560, { campaign: 'full', fishMode: 'day', ...opts });
  const p = world.player;
  let beaconDamage = null;
  if (world.beacon) beaconDamage = 120 - Math.round(world.beacon.health);
  else if (world.day >= 3) beaconDamage = 120;
  // Structural damage: the HP the walls actually lost (reinforced walls
  // hold 120, plain walls 60 — the max is read off the walls, not assumed).
  const wallHpLost = r.walls === 0 ? null
    : world.walls.reduce((a, w) => a + (w.maxHealth - w.health), 0);
  return {
    seed,
    fullVictory: r.fullVictory,
    beaconCompleted: r.beaconCompleted,
    ashlordDefeated: r.ashlordDefeated,
    died: r.gameOver,
    stalled: r.stalled,
    hp: r.player.hp,
    seconds: r.seconds,
    day: r.day,
    bossTtk: r.bossTtk,
    bossDamageTaken: r.bossDamageTaken,
    dodges: r.dodges,
    counterattacks: r.counterattacks,
    bitesTaken: r.bitesTaken,
    biteDamage: r.biteDamage,
    dodgeHungerSpent: r.dodgeHungerSpent,
    mealsCooked: p.mealsCooked,
    mealsLeft: p.meals,
    mealsConsumed: p.mealsCooked - p.meals,
    beaconDamage,
    wallHpLost: r.walls === 0 ? null : wallHpLost,
    timeAway: r.timeAway,
    recoveries: r.recoveries,
    slain: r.player.wolvesSlain,
    axeTier: r.player.axeTier,
    armorTier: r.player.armorTier,
    oreGathered: r.player.oreGathered,
    hides: r.player.hides,
    trapsTriggered: r.player.trapsTriggered,
    farmHarvests: r.player.farmHarvests,
    traps: r.traps,
    farms: r.farms,
    towers: r.watchtowers,
    resourcesLeft: p.wood + p.stone + p.berries + p.ore + p.hides + p.herbs,
  };
}

function summarize(runs) {
  const n = runs.length;
  const mean = (f) => runs.reduce((a, r) => a + f(r), 0) / n;
  const ttks = runs.filter((r) => r.bossTtk !== null).map((r) => r.bossTtk);
  const withBeacon = runs.filter((r) => r.beaconDamage !== null);
  const withWalls = runs.filter((r) => r.wallHpLost !== null);
  return {
    n,
    vic: runs.filter((r) => r.fullVictory).length,
    beacon: runs.filter((r) => r.beaconCompleted).length,
    bossDead: runs.filter((r) => r.ashlordDefeated).length,
    died: runs.filter((r) => r.died).length,
    stalled: runs.filter((r) => r.stalled).length,
    meanTtk: ttks.length ? ttks.reduce((a, b) => a + b, 0) / ttks.length : null,
    ttkRuns: ttks.length,
    meanBossDmg: mean((r) => r.bossDamageTaken),
    meanMeals: mean((r) => r.mealsConsumed),
    meanHp: mean((r) => r.hp),
    meanBites: mean((r) => r.bitesTaken),
    meanBiteDamage: mean((r) => r.biteDamage),
    meanDodgeHunger: mean((r) => r.dodgeHungerSpent),
    meanDodges: mean((r) => r.dodges),
    meanCounters: mean((r) => r.counterattacks),
    meanSlain: mean((r) => r.slain),
    meanTimeAway: mean((r) => r.timeAway),
    meanResourcesLeft: mean((r) => r.resourcesLeft),
    meanBeaconDamage: withBeacon.length ? withBeacon.reduce((a, r) => a + r.beaconDamage, 0) / withBeacon.length : null,
    meanWallHpLost: withWalls.length ? withWalls.reduce((a, r) => a + r.wallHpLost, 0) / withWalls.length : null,
    meanTrapsTriggered: mean((r) => r.trapsTriggered),
    meanFarmHarvests: mean((r) => r.farmHarvests),
    meanRecoveries: mean((r) => r.recoveries),
  };
}

function printSummary(label, s) {
  console.log(`  ${label}: full win ${s.vic}/12, beacon ${s.beacon}/12, boss dead ${s.bossDead}/12, died ${s.died}/12, stalled ${s.stalled}/12`);
  console.log(`    boss TTK ${s.meanTtk === null ? 'n/a' : `${s.meanTtk.toFixed(1)}s`} (over ${s.ttkRuns} kills), boss-fight damage ${s.meanBossDmg.toFixed(0)} HP/run, bites ${s.meanBites.toFixed(1)}/run (${s.meanBiteDamage.toFixed(0)} HP)`);
  console.log(`    meals eaten ${s.meanMeals.toFixed(1)}/run, final HP ${s.meanHp.toFixed(0)}, resources left ${s.meanResourcesLeft.toFixed(0)}, time away from camp ${s.meanTimeAway.toFixed(0)}s`);
  console.log(`    beacon damage ${s.meanBeaconDamage === null ? 'n/a' : `${s.meanBeaconDamage.toFixed(0)} HP`}, wall HP lost ${s.meanWallHpLost === null ? 'n/a' : `${s.meanWallHpLost.toFixed(0)} HP`}, traps triggered ${s.meanTrapsTriggered.toFixed(1)}/run, farm harvests ${s.meanFarmHarvests.toFixed(1)}/run`);
  console.log(`    dodges ${s.meanDodges.toFixed(1)}/run, counters ${s.meanCounters.toFixed(1)}/run, wolves slain ${s.meanSlain.toFixed(1)}/run, stuck recoveries ${s.meanRecoveries.toFixed(1)}/run`);
}

const summaries = {};
for (const [key, strat] of Object.entries(STRATEGIES)) {
  scenario(`${strat.label} (12 seeds)`, () => {
    const runs = SEEDS.map((seed) => runStrategy(seed, strat));
    const s = summarize(runs);
    summaries[key] = s;
    printSummary(strat.label, s);
    console.log(`  per seed: ${runs.map((r) => `${r.seed}:${r.fullVictory ? 'WIN' : r.died ? 'died' : 'stall'}${r.ashlordDefeated ? ' bossDead' : ''} hp${r.hp} ttk${r.bossTtk ?? '-'}`).join(', ')}`);
    // The scenario itself only measures; the design claims are checked
    // in the comparison scenarios below. It fails only on a broken run.
    const pass = s.stalled === 0;
    return { pass, note: pass ? `measured: full win ${s.vic}/12, boss dead ${s.bossDead}/12, TTK ${s.meanTtk === null ? 'n/a' : `${s.meanTtk.toFixed(1)}s`}, final HP ${s.meanHp.toFixed(0)}` : `${s.stalled} runs stalled (navigation failure, not a lost fight)` };
  });
}

scenario('Design claim 1 — the boss filters the unprepared (S1 wins at most half)', () => {
  const s1 = summaries.S1_v8_spam;
  const pass = s1.vic <= 6;
  return { pass, note: pass
    ? `v8 equipment + spam wins ${s1.vic}/12 full campaigns (boss dead ${s1.bossDead}/12) — Ashlord is a real filter, not a speed bump`
    : `THE BOSS DOES NOT FILTER THE UNPREPARED: v8 equipment + spam wins ${s1.vic}/12 full campaigns and kills the boss ${s1.bossDead}/12. Proposal: raise Ashlord HP (500 -> 650) and/or raise heavy damage (22 -> 28) so an unprepared player cannot trade through the fight.` };
});

scenario('Design claim 2 — equipment progression matters (S2 beats S1)', () => {
  const s1 = summaries.S1_v8_spam;
  const s2 = summaries.S2_max_equip;
  const pass = s2.vic >= s1.vic + 4 && s2.meanHp > s1.meanHp && s2.bossDead >= s1.bossDead;
  return { pass, note: pass
    ? `max equipment wins ${s2.vic}/12 vs v8 spam ${s1.vic}/12, final HP ${s2.meanHp.toFixed(0)} vs ${s1.meanHp.toFixed(0)}, boss dead ${s2.bossDead}/12 vs ${s1.bossDead}/12`
    : `EQUIPMENT DOES NOT MATTER: max equipment wins ${s2.vic}/12 (HP ${s2.meanHp.toFixed(0)}) vs v8 spam ${s1.vic}/12 (HP ${s1.meanHp.toFixed(0)}). Proposal: widen the axe gap (steel 44 -> 50) or the armor gap (iron 20% -> 30%), so the upgrade chain is worth the expedition.` };
});

scenario('Design claim 3 — tactical combat matters without gear (S6 beats S1)', () => {
  const s1 = summaries.S1_v8_spam;
  const s6 = summaries.S6_tact_min;
  const pass = s6.vic >= s1.vic + 4 && s6.meanBiteDamage < s1.meanBiteDamage;
  return { pass, note: pass
    ? `tactical minimal wins ${s6.vic}/12 vs spam ${s1.vic}/12 with the same stone axe and no armor, bite damage ${s6.meanBiteDamage.toFixed(0)} vs ${s1.meanBiteDamage.toFixed(0)} HP/run`
    : `TACTICAL COMBAT DOES NOT MATTER WITHOUT GEAR: tactical minimal wins ${s6.vic}/12 vs spam ${s1.vic}/12, bite damage ${s6.meanBiteDamage.toFixed(0)} vs ${s1.meanBiteDamage.toFixed(0)} HP/run. Proposal: the windup/dodge/counter loop is not rewarding timing at v10 scale — lengthen the boss windup or raise the counter bonus so timing decides fights.` };
});

scenario('Design claim 4 — traps are a weapon (S3 triggers them and wins)', () => {
  const s1 = summaries.S1_v8_spam;
  const s3 = summaries.S3_trap_heavy;
  const pass = s3.meanTrapsTriggered >= 1 && s3.vic > s1.vic;
  return { pass, note: pass
    ? `trap-heavy triggers ${s3.meanTrapsTriggered.toFixed(1)} traps/run and wins ${s3.vic}/12 vs v8 spam ${s1.vic}/12, with the same stone axe and no armor`
    : `TRAPS DO NOT CARRY THEIR WEIGHT: trap-heavy triggers ${s3.meanTrapsTriggered.toFixed(1)} traps/run and wins ${s3.vic}/12 vs v8 spam ${s1.vic}/12. Proposal: raise trap damage (24 -> 32) or the cap (3 -> 4), so the base is a real weapon.` };
});

scenario('Design claim 5 — farming alone does not carry the boss (S4 harvests but wins less than S6)', () => {
  const s4 = summaries.S4_farm_only;
  const s6 = summaries.S6_tact_min;
  const pass = s4.meanFarmHarvests >= 0.5 && s4.vic < s6.vic;
  return { pass, note: pass
    ? `farming-only harvests ${s4.meanFarmHarvests.toFixed(1)} plots/run but wins ${s4.vic}/12 vs tactical minimal ${s6.vic}/12 — food alone does not beat Ashlord, which is the design (farms feed the fighter, they are not the fighter)`
    : s4.meanFarmHarvests < 0.5
      ? `FARMS DO NOT PRODUCE: farming-only harvests ${s4.meanFarmHarvests.toFixed(1)} plots/run — the 96s growth or the plant step is not firing in the pilot. Proposal: check the farm task in replay.js.`
      : `FARMING ALONE CARRIES THE BOSS: farming-only wins ${s4.vic}/12 vs tactical minimal ${s6.vic}/12 — berries are out-scaling combat. Proposal: cut the farm harvest (3 -> 2) or lengthen growth (96s -> 144s).` };
});

scenario('Design claim 6 — the mixed build is the reliable middle (S5 wins at least 10/12)', () => {
  const s5 = summaries.S5_mixed;
  const pass = s5.vic >= 10;
  return { pass, note: pass
    ? `mixed (iron axe + leather armor + 1 trap + 2 farms) wins ${s5.vic}/12, boss dead ${s5.bossDead}/12, TTK ${s5.meanTtk === null ? 'n/a' : `${s5.meanTtk.toFixed(1)}s`}, final HP ${s5.meanHp.toFixed(0)}`
    : `THE MIDDLE BUILD IS NOT RELIABLE: mixed wins ${s5.vic}/12. Proposal: the iron/leather step is too weak for the price — cut the iron axe ore cost (4 -> 3) or raise leather armor (10% -> 15%).` };
});

scenario('Design claim 7 — the fully optimized campaign is beatable (S7 wins at least 10/12, boss dead at least 10/12)', () => {
  const s7 = summaries.S7_full_opt;
  const pass = s7.vic >= 10 && s7.bossDead >= 10;
  return { pass, note: pass
    ? `fully optimized wins ${s7.vic}/12 full campaigns, boss dead ${s7.bossDead}/12, TTK ${s7.meanTtk === null ? 'n/a' : `${s7.meanTtk.toFixed(1)}s`}, final HP ${s7.meanHp.toFixed(0)} — the campaign is beatable with preparation`
    : `THE FULL CAMPAIGN IS NOT BEATABLE WHEN OPTIMIZED: fully optimized wins ${s7.vic}/12, boss dead ${s7.bossDead}/12. Proposal: the boss or the Night 5 pack is overtuned — cut Ashlord HP (500 -> 420) or the Night 5 pack size, and re-measure.` };
});

console.log('\n  Decisive experiment table (7 strategies x 12 identical seeds, food = daytime fishing, full campaign):');
console.log('  strategy           full win  boss dead  TTK     boss dmg  meals  final HP  time away  beacon dmg  wall HP lost  traps  harvests');
const row = (label, s) => `  ${label.padEnd(18)} ${String(`${s.vic}/12`).padEnd(9)} ${String(`${s.bossDead}/12`).padEnd(10)} ${(s.meanTtk === null ? 'n/a' : `${s.meanTtk.toFixed(1)}s`).padEnd(8)} ${`${s.meanBossDmg.toFixed(0)}`.padEnd(9)} ${s.meanMeals.toFixed(1).padEnd(6)} ${`${s.meanHp.toFixed(0)}`.padEnd(9)} ${`${s.meanTimeAway.toFixed(0)}s`.padEnd(11)} ${(s.meanBeaconDamage === null ? 'n/a' : `${s.meanBeaconDamage.toFixed(0)} HP`).padEnd(12)} ${(s.meanWallHpLost === null ? 'n/a' : `${s.meanWallHpLost.toFixed(0)} HP`).padEnd(14)} ${s.meanTrapsTriggered.toFixed(1).padEnd(6)} ${s.meanFarmHarvests.toFixed(1)}`;
for (const [key, strat] of Object.entries(STRATEGIES)) console.log(row(strat.label, summaries[key]));

console.log(`\nadversarial-v10: ${passed} passed, ${failed} failed`);
for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'} ${r.name} — ${r.note}`);
process.exit(failed ? 1 : 0);
