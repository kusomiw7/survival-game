// Emberwild v12 save + settings: one JSON document in localStorage, and
// the serialize/deserialize pair that turns a live world into it and back.
// The save is a true continuation, not a fresh start: it stores the RNG
// stream states (see random.js setState), so a continued run plays the
// same future the saved run would have had. Nothing with a function or
// an AudioContext is ever stored — the sound engine, particles and
// floaters are runtime-only and are left out on purpose. A save from a
// dead run is never written (Continue always resumes a living player).
// Corrupt or wrong-version data loads as null, never as a half world.
import { createWorld, resetWorld } from './world.js';

export const SAVE_VERSION = 12;
export const SAVE_KEY = 'emberwild.save.v1';
export const SETTINGS_KEY = 'emberwild.settings.v1';

export const DEFAULT_SETTINGS = { volume: 0.7, muted: false, shake: true };

export function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) {
      s.volume = Math.max(0, Math.min(1, raw.volume));
    }
    if (typeof raw.muted === 'boolean') s.muted = raw.muted;
    if (typeof raw.shake === 'boolean') s.shake = raw.shake;
  }
  return s;
}

// A storage backend: localStorage in the browser, a plain object in Node
// tests (pass your own). Everything is try/catch — a denied or full
// localStorage must never crash the game.
export function createStore(backend) {
  const store = backend || (typeof localStorage !== 'undefined' ? localStorage : null);
  const memory = {};
  return {
    get(key) {
      try {
        if (store) return store.getItem(key);
        return key in memory ? memory[key] : null;
      } catch { return null; }
    },
    set(key, value) {
      try {
        if (store) store.setItem(key, value);
        else memory[key] = value;
        return true;
      } catch { return false; }
    },
    remove(key) {
      try {
        if (store) store.removeItem(key);
        else delete memory[key];
      } catch { /* ignore */ }
    },
  };
}

export function loadSettings(store) {
  try {
    const raw = store.get(SETTINGS_KEY);
    return normalizeSettings(raw ? JSON.parse(raw) : null);
  } catch { return { ...DEFAULT_SETTINGS }; }
}

export function storeSettings(store, settings) {
  return store.set(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)));
}

/** Serialize a living world into a JSON-safe save document. Returns null
 * for a dead run (a game-over world is never saved). */
export function serializeWorld(world, settings) {
  if (!world || !world.player || world.gameOver) return null;
  // v13: a siege run is never saved — a deserialized world is always a
  // classic run (its mode is the createWorld default, 'classic').
  if (world.mode === 'siege') return null;
  const p = world.player;
  const doc = {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    seed: world.seed,
    time: world.time,
    day: world.day,
    clock: world.clock,
    wonDay: world.wonDay,
    victory: !!world.victory,
    fullVictory: !!world.fullVictory,
    progress: { ...world.progress },
    player: JSON.parse(JSON.stringify(p)),
    trees: world.trees,
    rocks: world.rocks,
    bushes: world.bushes,
    ores: world.ores || [],
    herbs: world.herbs || [],
    walls: world.walls,
    fires: world.fires,
    torches: world.torches,
    workbenches: world.workbenches,
    watchtowers: world.watchtowers || [],
    traps: world.traps || [],
    farms: world.farms || [],
    warehouses: world.warehouses || [],
    beacon: world.beacon,
    wolves: world.wolves,
    boss: world.boss,
    projectiles: world.projectiles || [],
    pond: { fishStock: world.pond ? world.pond.fishStock : 0 },
    fishing: { ...world.fishing },
    drinking: { ...world.drinking },
    moraleBeaconNight: world.moraleBeaconNight || 0,
    lastCapLogAt: world.lastCapLogAt ?? -99,
    spawnQueue: world.spawnQueue || [],
    spawnQueueIndex: world.spawnQueueIndex || 0,
    spawnQueueNight: world.spawnQueueNight || 0,
    nightAnnounced: !!world.nightAnnounced,
    nightStartTime: world.nightStartTime || 0,
    stormWarned: !!world.stormWarned,
    wolvesSpawnedTonight: world.wolvesSpawnedTonight || 0,
    ashfangSpawnedTonight: !!world.ashfangSpawnedTonight,
    bossSpawnedTonight: !!world.bossSpawnedTonight,
    bossRetreated: !!world.bossRetreated,
    bossSpawnedAt: world.bossSpawnedAt || 0,
    bossSlainAt: world.bossSlainAt || 0,
    siegeWarnUntil: world.siegeWarnUntil || 0,
    beaconAttackedAt: world.beaconAttackedAt ?? -99,
    lastSpawn: world.lastSpawn || 0,
    log: world.log ? world.log.slice(0, 4) : [],
    rng: {
      terrain: world.rngTerrain ? world.rngTerrain.state : 1,
      game: world.rngGame ? world.rngGame.state : 1,
      visual: world.rngVisual ? world.rngVisual.state : 1,
    },
    tutorial: { seen: { ...(world.tutorial ? world.tutorial.seen : {}) } },
    settings: normalizeSettings(settings),
  };
  return doc;
}

export function storeSave(store, world, settings) {
  const doc = serializeWorld(world, settings);
  if (!doc) return false;
  return store.set(SAVE_KEY, JSON.stringify(doc));
}

export function loadSave(store) {
  try {
    const raw = store.get(SAVE_KEY);
    if (!raw) return null;
    const doc = JSON.parse(raw);
    if (!doc || doc.version !== SAVE_VERSION || typeof doc.seed !== 'number' || !doc.player) return null;
    return doc;
  } catch { return null; }
}

export function clearSave(store) {
  store.remove(SAVE_KEY);
}

/** Restore a save document into a live world: a fresh reset from the
 * seed, then every saved field laid back on top, including the RNG
 * stream states. Returns null for a bad document. */
export function deserializeWorld(doc) {
  if (!doc || doc.version !== SAVE_VERSION || typeof doc.seed !== 'number' || !doc.player) return null;
  const world = createWorld(doc.seed);
  resetWorld(world);
  world.time = doc.time;
  world.day = doc.day;
  world.clock = doc.clock;
  world.wonDay = doc.wonDay || 0;
  world.victory = !!doc.victory;
  world.fullVictory = !!doc.fullVictory;
  world.progress = { beaconCompleted: false, ashlordDefeated: false, ...(doc.progress || {}) };
  world.player = JSON.parse(JSON.stringify(doc.player));
  world.trees = doc.trees || [];
  world.rocks = doc.rocks || [];
  world.bushes = doc.bushes || [];
  world.ores = doc.ores || [];
  world.herbs = doc.herbs || [];
  world.walls = doc.walls || [];
  world.fires = doc.fires || [];
  world.torches = doc.torches || [];
  world.workbenches = doc.workbenches || [];
  world.watchtowers = doc.watchtowers || [];
  world.traps = doc.traps || [];
  world.farms = doc.farms || [];
  world.warehouses = doc.warehouses || [];
  world.beacon = doc.beacon || null;
  world.wolves = doc.wolves || [];
  world.boss = doc.boss || null;
  world.projectiles = doc.projectiles || [];
  if (world.pond && doc.pond) world.pond.fishStock = doc.pond.fishStock;
  world.fishing = { active: false, elapsed: 0, healthAtStart: 0, ...(doc.fishing || {}) };
  world.drinking = { active: false, elapsed: 0, healthAtStart: 0, ...(doc.drinking || {}) };
  world.moraleBeaconNight = doc.moraleBeaconNight || 0;
  world.lastCapLogAt = doc.lastCapLogAt ?? -99;
  world.spawnQueue = doc.spawnQueue || [];
  world.spawnQueueIndex = doc.spawnQueueIndex || 0;
  world.spawnQueueNight = doc.spawnQueueNight || 0;
  world.nightAnnounced = !!doc.nightAnnounced;
  world.nightStartTime = doc.nightStartTime || 0;
  world.stormWarned = !!doc.stormWarned;
  world.wolvesSpawnedTonight = doc.wolvesSpawnedTonight || 0;
  world.ashfangSpawnedTonight = !!doc.ashfangSpawnedTonight;
  world.bossSpawnedTonight = !!doc.bossSpawnedTonight;
  world.bossRetreated = !!doc.bossRetreated;
  world.bossSpawnedAt = doc.bossSpawnedAt || 0;
  world.bossSlainAt = doc.bossSlainAt || 0;
  world.siegeWarnUntil = doc.siegeWarnUntil || 0;
  world.beaconAttackedAt = doc.beaconAttackedAt ?? -99;
  world.lastSpawn = doc.lastSpawn || 0;
  world.log = doc.log ? doc.log.slice(0, 4) : [];
  world.particles = [];
  world.floaters = [];
  world.shake = 0;
  world.gameOver = false;
  // The RNG states: a continued run draws the same future the saved run
  // would have drawn. setState restores the closure state exactly.
  if (doc.rng) {
    if (world.rngTerrain && world.rngTerrain.setState) world.rngTerrain.setState(doc.rng.terrain);
    if (world.rngGame && world.rngGame.setState) world.rngGame.setState(doc.rng.game);
    if (world.rngVisual && world.rngVisual.setState) world.rngVisual.setState(doc.rng.visual);
  }
  world.tutorial = { seen: { ...(doc.tutorial ? doc.tutorial.seen : {}) }, active: null, until: 0 };
  return world;
}
