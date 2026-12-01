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

export const SCORE = {
  woodPerPoint: 1,
  wolfPerPoints: 25,
  daySurvivedPoints: 100,
};

export const WORLD_SEED_DEFAULT = 7;
