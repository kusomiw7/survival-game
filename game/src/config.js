// Every tunable number for Emberwild lives here, so balancing the game means
// editing this one file and nothing else.
export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 720;
export const WORLD_WIDTH = 2600;
export const WORLD_HEIGHT = 1800;
export const STEP = 1 / 60;

export const DAY_LENGTH_SECONDS = 96;
export const NIGHT_START = 0.58;
export const NIGHT_END = 0.96;

export const PLAYER = {
  radius: 16,
  speed: 205,
  maxHealth: 100,
  maxHunger: 100,
  gatherRange: 78,
  attackRange: 84,
  attackDamage: 34,
  attackCooldown: 0.38,
  hungerDrainPerSecond: 0.55,
  nightHungerDrainPerSecond: 0.85,
  starveDamagePerSecond: 3,
  healthRegenNearFirePerSecond: 2.5,
  fireWarmRadius: 170,
};

export const WOLF = {
  radius: 15,
  speed: 132,
  nightSpeed: 158,
  maxHealth: 55,
  damage: 9,
  attackRange: 34,
  attackCooldown: 0.9,
  sightRange: 560,
  howlSeconds: 3,
  wallDamage: 12,
};

// Ashfang: the siege wolf. Bigger, slower, charcoal-dark with ember eyes. It
// does not fear firelight and it goes for the walls first: one Ashfang replaces
// one ordinary wolf each night from Night 2 on, never adding to the pack.
export const ASHFANG = {
  radius: 21,
  speed: 88,
  nightSpeed: 110,
  maxHealth: 90,
  damage: 12,
  attackRange: 38,
  attackCooldown: 1.2,
  sightRange: 560,
  howlSeconds: 3,
  wallDamage: 18,
  wallTargetRange: 340,
};

// The Beacon of Dawn: the win condition. Survive to Day 3, build the beacon
// by a workbench in daylight, light it at night and keep it burning for a
// continuous 25s to complete the signal, then survive until dawn. The beacon
// does not repel wolves, heal, or replace a campfire — it is a target the
// Ashfang will chew, and the storm burns its fuel 1.5x like any fire.
export const BEACON = {
  unlockDay: 3,
  woodCost: 12,
  stoneCost: 9,
  benchRange: 130,
  blockRadius: 26,
  maxHealth: 120,
  activateWoodCost: 4,
  burnSeconds: 45,
  refuelWoodCost: 2,
  refuelSeconds: 15,
  maxFuel: 45,
  signalSeconds: 25,
};

// The Beacon Siege (v7): when the beacon burns, its light draws the pack.
// At most 2 ordinary wolves are assigned to the siege — they go for the
// beacon (or a wall in the way) but they still fear firelight, unlike the
// Ashfang. No extra spawns: the siege reassigns wolves that already exist.
export const SIEGE = {
  maxOrdinary: 2,
  detectionRange: 560,
  beaconDamage: 6,
  attackCooldown: 1.2,
};

// Beacon repair (H): 2 wood patches 18 HP, 3s cooldown, 78px range. The rate
// is deliberately lower than one Ashfang's sustained damage (+6 HP/s vs
// -15 HP/s): repair buys time, it does not win the fight for you.
export const REPAIR = {
  woodCost: 2,
  heal: 18,
  cooldown: 3,
  range: 78,
};

// One reinforced wall: stone-bound timber, 120 HP, one upgrade per wall.
export const REINFORCE = {
  stoneCost: 3,
  health: 120,
  range: 78,
};

// The Ashstorm: a cold rain that hits on Night 3 and every third night after.
// It is predictable — a 12s warning before nightfall, 20s of rain — and it
// punishes exposure, not presence: an exposed fire burns 1.5x, an exposed
// player drains hunger 1.25x. No direct damage, no extra spawns.
export const ASHSTORM = {
  firstNight: 3,
  everyNights: 3,
  warningSeconds: 12,
  durationSeconds: 20,
  fuelMultiplier: 1.5,
  hungerMultiplier: 1.25,
};

// A Storm Shelter: a lean-to roof over one campfire. It blocks the storm, not
// the cold — the shelter itself gives no heat, light, healing, or cooking;
// those still need a lit fire underneath it.
export const SHELTER = {
  woodCost: 6,
  stoneCost: 3,
  range: 78,
  radius: 120,
};

export const GATHER = {
  treeWood: 3,
  rockStone: 3,
  bushBerries: 2,
  treeHits: 3,
  rockHits: 3,
  bushHits: 2,
  respawnSeconds: 45,
};

export const BUILD_COST = {
  campfire: { wood: 5, stone: 3 },
  wall: { wood: 4, stone: 0 },
  workbench: { wood: 6, stone: 4 },
  torch: { wood: 2, stone: 1 },
};

export const CRAFT = {
  torchLightRadius: 190,
  campfireLightRadius: 260,
  wallHealth: 60,
  wallBlockRadius: 24,
  campfireBurnSeconds: 65,
  refuelWoodCost: 2,
  refuelSeconds: 30,
  torchBurnSeconds: 120,
  campfireHealSeconds: 1,
  berriesHealHunger: 34,
  berriesHealHealth: 6,
};

export const COOK = {
  berriesPerMeal: 2,
  mealHunger: 70,
  mealHealth: 30,
  cookRange: 170,
};

// Wildwater Expedition (v8): fishing from the pond. A rod crafted at the
// workbench, a 3s still cast at the elliptical shoreline, 2 fish a day, and
// a fish meal cooked at a lit campfire — the SAME cooked meal the berry
// recipe makes, not a new food type. Fishing is an alternative food
// strategy: berries stay viable, and nothing about fishing is required to
// win. No thirst, no third survival meter.
export const FISHING = {
  rodWoodCost: 4,
  rodStoneCost: 2,
  benchRange: 130,
  castSeconds: 3,
  shoreRange: 48,
  stockMax: 2,
  fishWoodCost: 1,
};

// Tactical Combat (v9): readable enemy attacks, a dodge, directional axe
// swings, and a counterattack bonus. The numbers are derived from the
// existing code, not guessed:
// - The 1.2s Ashfang kill happened because the old lunge only triggered
//   inside 34-38px while the axe reaches 84px (114px effective): the wolf
//   died before it could ever bite. The windup therefore triggers at
//   140px — beyond the axe's reach — so the wolf telegraphs and strikes
//   before the player can kill it at range.
// - The strike must cover that 140px: an ordinary wolf lunges at
//   2.1x its 158px/s night speed (332px/s), so 0.35s carries it 116px and
//   ends 24px from the player, inside the 44px bite check; an Ashfang at
//   2.1x its 110px/s night speed (231px/s) needs 0.45s to end 36px away.
// - The counterattack bonus is 1.5x because 1.2x changes no hit count:
//   34 x 1.2 = 40.8, still 3 hits for an Ashfang (90 HP) and 2 for a wolf
//   (55 HP). At 1.5x a counterattack deals 51, so two counterattacks
//   (102) kill an Ashfang where three ordinary hits are needed.
// - The dodge (95px in 0.20s = 475px/s) outruns every lunge, so a
//   perpendicular dodge escapes; dodging INTO the trajectory still gets
//   hit, because the strike's hit check is purely distance-based.
export const COMBAT = {
  attackArcDegrees: 120,
  windupSeconds: 0.10,
  recoverySeconds: 0.28,
  inputBufferSeconds: 0.12,
  counterattackMultiplier: 1.5,
  windupRange: 140,
  wolfWindupSeconds: 0.25,
  wolfStrikeSeconds: 0.35,
  wolfRecoverySeconds: 0.45,
  ashfangWindupSeconds: 0.45,
  ashfangStrikeSeconds: 0.45,
  ashfangRecoverySeconds: 0.50,
  lungeSpeedMultiplier: 2.1,
};

// The dodge (Space): real collision-aware movement, no invulnerability
// frames. 2 hunger per dodge ties evasive fighting to the food economy.
export const DODGE = {
  distance: 95,
  durationSeconds: 0.20,
  cooldownSeconds: 1.2,
  hungerCost: 2,
};

export const SCORE = {
  woodPerPoint: 1,
  wolfPerPoints: 25,
  daySurvivedPoints: 100,
};

// Emberwild v10: the super-large expansion — three zones, equipment
// progression, a Night 5 boss, new enemies, base upgrades, and cumulative
// exertion. Every number below is a STARTING point: the adversarial suite
// decides, and a number the tests refute gets changed with evidence.

// --- Three zones (one continuous 2600x1800 world) ---
// Emberwood (the starter forest) is everything not otherwise claimed.
// The Mire is the north-east swamp (the pond sits in it); deep Mire, the
// far east, carries the poison fog. Frost Ridge is the southern mountains,
// where the ore is. The zone test is a pure function of position, so it
// can never drift between runs.
export const ZONES = {
  mireMinX: 1650,
  mireMaxY: 950,
  ridgeMinY: 1150,
  // Deep Mire (poison fog): the far east of the swamp.
  poisonMinX: 2100,
  // Ore: the first deposit is guaranteed inside the 600-1000px annulus
  // around the starting camp (1300, 940); the rest scatter deeper south.
  oreFirstDy: 700,
  oreFirstDyJitter: 60,
  oreFirstDx: 120,
  oreScatterMinY: 1560,
  oreScatterMaxY: 1750,
  oreCount: 10,
  oreHits: 3,
  orePerHit: 2,
  // Herbs grow across the Mire; the pond shore stays poison-free so the
  // v8 fishing economy is untouched by the fog.
  herbCount: 14,
  herbHits: 2,
  herbPerHit: 2,
};

// --- Equipment progression (restrained) ---
// Normal-hit kill counts must NOT change across tiers: wolf 2 hits and
// Ashfang 3 hits at every axe. The counterattack bonus is 1.5x (v9), so:
//   stone counter 34*1.5 = 51, iron counter 38*1.5 = 57 (one iron counter
//   kills a 55 HP wolf), steel counter 44*1.5 = 66. The full table lives
//   in test/logic-v10.mjs, computed, not asserted from memory.
// Gathering speed is a cooldown divisor on GATHER swings only — combat
// swings keep the 0.38s cadence, and yield per hit never changes.
export const EQUIPMENT = {
  axe: {
    stone: { damage: 34, gatherSpeed: 1.0 },
    iron: { damage: 38, gatherSpeed: 1.15 },
    steel: { damage: 44, gatherSpeed: 1.30 },
  },
  armor: {
    none: { reduction: 0 },
    leather: { reduction: 0.10 },
    iron: { reduction: 0.20 },
  },
  benchT2: { wood: 6, stone: 4 },
  benchT3: { wood: 8, ore: 4 },
  ironAxe: { ore: 4, wood: 3 },
  steelAxe: { ore: 6, wood: 4 },
  leatherArmor: { hides: 3, wood: 2 },
  ironArmor: { ore: 6 },
  // Deterministic drops: every slain wolf leaves a hide, no roll.
  hideDrops: { wolf: 1, elite: 1, spitter: 1, burrower: 1, ashfang: 2, boss: 0 },
};

// --- Two victory milestones (independent flags) ---
// Beacon victory: the survival ending (~280s campaign, Night 3-4).
// Ashlord defeat: the full campaign completion (Night 5, ~440-480s).
export const BOSS_NIGHT = 5;

// --- Night 5 boss: Ashlord, the Ashen King ---
// Two attack patterns only, both on the v9 attack-state architecture
// (windup / strike / recovery, committed direction). The heavy strike is
// a committed lunge; the ground slam is a 130px shockwave the player
// must walk out of. Recovery is 1.0s (inside the 0.8-1.2s window).
// Ashlord fears no fire, chews walls like an Ashfang, and is never
// silently despawned by dawn — an unfinished encounter retries next night.
// HP 500 (raised from the 340 starting point — see below): the decisive
// experiment refuted 340. A spam pilot with a stone axe killed the 340 HP
// boss 8/12 seeds and won the full campaign 7/12, and the fully optimized
// pilot's TTK was only 8.7s. A 9-second boss is trivial, not a credible
// capstone to a 480s campaign. 500 HP is the re-measured point: the
// steel axe still kills it in 12 normal hits (8 counters), but the fight
// lasts long enough for the boss to land its attacks.
export const ASHLORD = {
  radius: 30,
  speed: 95,
  maxHealth: 500,
  heavyDamage: 22,
  heavyWindupSeconds: 0.8,
  heavyStrikeSeconds: 0.6,
  slamDamage: 16,
  slamRadius: 130,
  slamWindupSeconds: 1.0,
  recoverySeconds: 1.0,
  attackRange: 44,
  windupRange: 140,
  sightRange: 700,
  wallDamage: 18,
  wallTargetRange: 340,
  lungeSpeedMultiplier: 2.1,
};

// --- New enemies (v10): they REPLACE ordinary wolves inside the existing
// population budget — the nightly pack never grows, it gets worse.
// Elite from Night 3, Spitter from Night 4, Burrower from Night 5.
export const ELITE = {
  radius: 18,
  speed: 145,
  nightSpeed: 145,
  maxHealth: 75,
  damage: 14,
  attackRange: 36,
  attackCooldown: 0.9,
  sightRange: 560,
  howlSeconds: 3,
  wallDamage: 12,
  firstNight: 3,
};

export const SPITTER = {
  radius: 14,
  speed: 120,
  maxHealth: 45,
  projectileDamage: 10,
  range: 300,
  windupSeconds: 0.6,
  cooldownSeconds: 2.0,
  recoverySeconds: 0.5,
  projectileSpeed: 260,
  sightRange: 560,
  howlSeconds: 3,
  wallDamage: 0, // a ranged attacker: it walks into a wall and is pushed out, it never chews one
  firstNight: 4,
};

export const BURROWER = {
  radius: 16,
  speed: 110,
  maxHealth: 65,
  emergenceDamage: 16,
  emergenceRadius: 50,
  warningSeconds: 0.9,
  cooldownSeconds: 3.0,
  surfaceSeconds: 3.0,
  sightRange: 560,
  howlSeconds: 3,
  wallDamage: 0, // it hunts the player only: it never targets walls or the beacon
  firstNight: 5,
};

// --- Base upgrades (v10) ---
// Watchtower: reveals approaching enemies early (650px), nothing more —
// it never extends weapon range and never exposes a future decision.
// Traps: one activation, rearm for 1 wood, max 3, no auto-rearm.
// Farm plots: plant 1 berry, 96s of SIMULATION time to grow, harvest 3.
// Storage is deferred: no inventory constraint justifies it.
export const WATCHTOWER = {
  woodCost: 6,
  stoneCost: 4,
  detectionRadius: 650,
  maxCount: 2,
};

export const TRAP = {
  woodCost: 4,
  stoneCost: 2,
  damage: 24,
  triggerRadius: 30,
  rearmWoodCost: 1,
  maxCount: 3,
};

export const FARM = {
  woodCost: 4,
  stoneCost: 2,
  plantBerries: 1,
  growthSeconds: 96,
  harvestBerries: 3,
  maxCount: 2,
};

// --- Zone hazards (v10) ---
// Deep Mire poison fog: 1 HP/s while standing in it. Frost Ridge cold:
// hunger drains 1.5x while in the mountains. Both are pure functions of
// position and the fixed tick — no RNG, no wall clock.
export const HAZARDS = {
  poisonDamagePerSecond: 1,
  coldHungerMultiplier: 1.5,
};

// --- Cumulative exertion (v10) ---
// One variable, no new button, no sleep system. Axe swing +2, gathering
// swing +1, dodge +6, walking through an active hazard +1/s; walking 0,
// fishing 0; max 100; persists across encounters and day/night. The ONLY
// penalty is the attack-recovery multiplier (1.2x at 68/100 "Tired") — no
// damage reduction, no movement penalty, no HP drain. Recovery: stationary
// + inactive -3/s, stationary + inactive near a lit campfire -8/s, after a
// 1s delay following strenuous activity; attacking / gathering / dodging /
// fishing = no recovery; eating never removes exertion directly.
export const EXERTION = {
  max: 100,
  axeSwing: 2,
  gatherSwing: 1,
  dodge: 6,
  hazardWalkingPerSecond: 1,
  tiredThreshold: 68,
  tiredRecoveryMultiplier: 1.2,
  recoverPerSecond: 3,
  recoverNearFirePerSecond: 8,
  recoverDelaySeconds: 1,
};

export const WORLD_SEED_DEFAULT = 7;

// --- Emberwild v11: the PZ needs systems (thirst, temperature, injuries /
// illness, sleep / fatigue, morale, skills, storage + caps). Every number
// below is a STARTING point: the adversarial suite decides, and a number
// the tests refute gets changed with evidence. ---
//
// Thirst 0-100, drain 1 point per 4s (an integer tick counter, 240 fixed
// ticks per point, so the drain is exact at any render frequency). Drink
// at the pond shore: 2s standing still, +40. At 0: HP -1 per 5s, and
// exertion recovery is halved.
export const THIRST = {
  max: 100,
  drainSecondsPerPoint: 4,
  drinkSeconds: 2,
  drinkAmount: 40,
  zeroDamageSeconds: 5,
  zeroRecoveryMultiplier: 0.5,
};

// Temperature: warmth 0-100. Frost Ridge drains -2/s; leather armor
// -25% cold drain. A lit campfire warms +6/s inside its warm radius, a
// planted lit torch +1.5/s inside its radius. A shelter roof alone gives
// NO warmth (v5 rule). Warmth 0 REPLACES (never multiplies) the zone
// cold hunger penalty: at 0 warmth in the cold the 1.5x hunger drain
// stops and freezing costs 1 HP/s instead.
export const WARMTH = {
  max: 100,
  coldDrainPerSecond: 2,
  leatherDrainMultiplier: 0.75,
  fireRegenPerSecond: 6,
  torchRegenPerSecond: 1.5,
  torchRadius: 120,
  freezeDamagePerSecond: 1,
};

// Injuries / illness / first aid: bleeding is ONE non-stacking condition.
// A confirmed bite rolls once (gameplay stream) for bleeding: no armor
// 25% / leather 20% / iron 15%. Bleeding costs 1 HP per 2s until a
// bandage (1 herb + 1 hide at a workbench) stops it; sleep never cures
// it. Sickness comes only from events — eating raw fish, or stepping
// into the Mire poison fog — never from per-tick rolls. Medicine (2
// herbs at a workbench) cures it. Raw berries are SAFE (v8 economy).
export const INJURY = {
  bleedChance: { none: 0.25, leather: 0.20, iron: 0.15 },
  bleedDamageSeconds: 2,
  bandageHerbs: 1,
  bandageHides: 1,
  medicineHerbs: 2,
  starterBandages: 1,
};

// Sickness: the only penalty is halved exertion recovery (it shares the
// combined recovery floor with thirst and morale).
export const SICKNESS = {
  recoveryMultiplier: 0.5,
};

// Sleep / fatigue: fatigue 0-100, passive +0.15/s awake plus a strenuous
// contribution (combat swing +0.2, gather swing +0.1, dodge +0.5). Sleep
// at a shelter roof, 30s, removes 70 fatigue + 20 HP — but no HP when
// fatigue is already low (no sleep-heal spam). E_effective = min(100,
// E + 0.5F): fatigue feeds the Tired threshold, it NEVER halves the
// exertion cap. The world keeps running during sleep; damage interrupts;
// no sleep while the beacon burns (siege) or a wolf is close.
export const SLEEP = {
  max: 100,
  passivePerSecond: 0.15,
  swingFatigue: 0.2,
  gatherFatigue: 0.1,
  dodgeFatigue: 0.5,
  sleepSeconds: 30,
  fatigueRemoved: 70,
  healHp: 20,
  healMinStartFatigue: 20,
  siegeBlockRadius: 300,
  wakeRadius: 200,
  nightfallBufferSeconds: 35,
};

// Morale 0-100, EVENT-based only (no per-tick drain). Drops on
// heavy-damage / beacon-damage / HP<25 events (each source has its own
// cooldown); rises on meals, Ashfang kills, beacon lighting (once per
// night). Below 30: exertion recovery halved.
export const MORALE = {
  max: 100,
  start: 70,
  lowThreshold: 30,
  lowRecoveryMultiplier: 0.5,
  heavyDamageThreshold: 15,
  heavyDamageDrop: 8,
  heavyDamageCooldownSeconds: 5,
  beaconDamageDrop: 5,
  beaconDamageCooldownSeconds: 10,
  lowHpThreshold: 25,
  lowHpDrop: 10,
  lowHpCooldownSeconds: 10,
  mealRise: 5,
  ashfangKillRise: 10,
  beaconLitRise: 10,
};

// Skills: Woodcutting / Fishing / Combat. XP only on completed meaningful
// actions (a successful harvest, a completed catch, a damaging hit —
// never an empty swing). Cumulative thresholds 0/10/30/70/150/300 give
// levels 0-5; each level is +5% (cap +25%): woodcutting speeds
// gathering, fishing shortens the cast, combat speeds swing recovery
// (the 0.28s recovery phase x (1 - 5%/level), 0.21s at level 5; the
// swing cycle is the 0.10s windup plus the recovery, 0.38s -> 0.31s).
// Combat was damage in the starting point (+25% at level 5): the
// max-skill test REFUTED it — level-5 steel dealt 44 x 1.25 = 55 and
// one-shot a 55 HP wolf (probe-combat5, seed 7). The Ashlord TTK at
// level-5 damage was 9.4s (not below ~8s), so damage was not the
// problem for the boss — the one-shot was. Do NOT inflate enemy HP.
export const SKILLS = {
  thresholds: [10, 30, 70, 150, 300],
  bonusPerLevel: 0.05,
  maxLevel: 5,
  woodcuttingXpPerYield: 1,
  fishingXpPerCatch: 3,
  combatXpPerHit: 1,
};

/** The level for a cumulative XP total: thresholds 10/30/70/150/300. */
export function skillLevelFor(xp) {
  let level = 0;
  for (const t of SKILLS.thresholds) if (xp >= t) level += 1;
  return Math.min(SKILLS.maxLevel, level);
}

// Storage + caps: personal caps wood/stone/berries 99, ore/hides 50
// (herbs, fish, meals, torches are uncapped). A warehouse (6 wood +
// 4 stone, max 2) holds 297/150, LOCAL ONLY — deposit/withdraw within
// 130px of it, no remote access. Yields that overflow a cap are lost,
// and XP/score count only what actually entered the inventory.
export const STORAGE = {
  personalCaps: { wood: 99, stone: 99, berries: 99, ore: 50, hides: 50 },
  warehouseWood: 6,
  warehouseStone: 4,
  warehouseCaps: { wood: 297, stone: 297, berries: 297, ore: 150, hides: 150 },
  warehouseMaxCount: 2,
  interactRange: 130,
};

// The combined exertion-recovery multiplier floor: thirst-0, sickness
// and low morale each halve recovery, but three halvings (0.125x) would
// mean a minute to recover 60 exertion beside a fire — the floor is 0.35x.
export const RECOVERY_FLOOR = 0.35;
