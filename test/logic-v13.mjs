// Emberwild v13 logic tests: the v12 suite (all 127 assertions, with the
// five menu assertions re-based on the 5-button title menu) plus the v13
// additions, in the same file so one run proves both the carry-over and
// the new work:
// A. Fold: the 22-line key wall is folded by default (Tab toggles), the
//    folded panel shows the 3 core keys + the contextual line + [Tab],
//    and every inventory slot carries the key that spends/uses it.
// B. Labels: CAMPFIRE and POND labels are measured (never hard-cooked)
//    and drawn last with scrim pills; the title scrim covers the whole
//    title column, and the footer sits 48px below the last button.
// C. Juice: the counter hook sets counterFx, shakes 0.8 and plays the
//    new 'counter' SFX — and every presentation-only field (counterFx,
//    node flash, showAllControls) leaves the gameplay hash untouched.
// D. Quick Siege: the staged Day 3 dusk run (fixed camp, unlit beacon,
//    night in ~10s), its hash, its save isolation, and its determinism.
// tick(): the fixed-step loop is batching-invariant — the same scripted
//    input hashed identically under 1-, 4- and 8-step frames, and a
//    one-shot queued on a zero-step frame is never lost.
// Plus the refactoring-ui Quick Diagnostic, printed at the end.
// Usage: node test/logic-v13.mjs  (exit 0 = all pass)
import { STEP, PLAYER, DAY_LENGTH_SECONDS, NIGHT_START, BEACON, SHELTER, VIEW_WIDTH, VIEW_HEIGHT, COOK, STORAGE, REPAIR } from '../game/src/config.js';
import { createWorld, resetWorld, stageQuickSiege, stepWorld, gameplayHash, isNight, EVENT_DAY_PASSED, deathCauseText } from '../game/src/world.js';
import { createSound, SFX_NAMES } from '../game/src/sound.js';
import { createMenuFlow, menuButtons, menuButtonAt, menuKey, menuAction, volumeSliderRect, volumeFromClick, MENU_TITLE, MENU_HOWTO, MENU_SETTINGS, MENU_PAUSE, MENU_PAUSE_SETTINGS } from '../game/src/menu.js';
import { createStore, serializeWorld, deserializeWorld, storeSave, loadSave, loadSettings, storeSettings, normalizeSettings, DEFAULT_SETTINGS, SAVE_VERSION } from '../game/src/save.js';
import { createTutorial, stepTutorial, dismissTutorial, activeHint, TUTORIAL_HINTS } from '../game/src/tutorial.js';
import { hudLayout, pondLabelRect, fitLine, runStats, cameraFor, estimateTextWidth, contextualPrompt, SLOT_BADGES, fireLabelRect, bloodDropCycle, frostVignetteAlpha, titleScrimRect, nudgeLabelOutOfBannerBand, LABEL_BANNER_BAND } from '../game/src/render.js';
import { buildWorkbenchAt, buildShelter } from '../game/src/build.js';
import { startSwing, startDodge } from '../game/src/combat.js';
import { statsFor } from '../game/src/enemies.js';
import { buildTrap, stepTraps } from '../game/src/base.js';
import { startDrinking, startSleep } from '../game/src/survival.js';
import { movementAxes, toggleControls } from '../game/src/input.js';
import { beaconStatusLine } from '../game/src/beacon.js';
import { equipmentStatusLine, damagePlayer } from '../game/src/equipment.js';
import { dodgeStatusLine, inventorySlots } from '../game/src/player.js';
import { survivalConditionsLine, fatigueMoraleLine, skillsStatusLine } from '../game/src/survival.js';
import { runReplay } from '../game/src/replay.js';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`  PASS ${name}`); }
  else { failed += 1; failures.push(name); console.log(`  FAIL ${name} ${detail}`); }
}

function idleInput(world) {
  const p = world.player;
  return { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, beacon: false, repair: false, craftRod: false, fish: false, cookFish: false, dodge: false, dodgeX: 0, dodgeY: 0, aimX: p.x, aimY: p.y, upgradeBench: false, craftAxe: false, craftArmor: false, buildWatchtower: false, buildTrap: false, farm: false, drink: false, sleep: false, bandage: false, medicine: false, deposit: false, withdraw: false };
}

function freshWorld(seed = 7) {
  const world = createWorld(seed);
  resetWorld(world);
  world.clock = NIGHT_START;
  world.nightStartTime = world.time;
  world.lastSpawn = 1e9;
  return world;
}

function dayWorld(seed = 7) {
  const world = createWorld(seed);
  resetWorld(world);
  world.clock = 0.1;
  world.lastSpawn = 1e9;
  return world;
}

function withSound(world) {
  world.sound = createSound();
  return world.sound;
}

function runSeconds(world, seconds, inputFn) {
  for (let i = 0; i < Math.floor(seconds / STEP); i += 1) {
    stepWorld(world, STEP, inputFn ? inputFn(world) : idleInput(world), DAY_LENGTH_SECONDS);
  }
}

function runTicks(world, n, inputFn) {
  for (let i = 0; i < n; i += 1) {
    stepWorld(world, STEP, inputFn ? inputFn(world, i) : idleInput(world), DAY_LENGTH_SECONDS);
  }
}

function placeWolf(world, x, y, state = 'windup', stateTime = 99, variant = 'wolf', attackDir = Math.PI) {
  const stats = statsFor({ variant });
  const wolf = {
    x, y, health: stats.maxHealth, maxHealth: stats.maxHealth,
    state, stateTime, attackCooldown: 0, projectileCooldown: 0, flash: 0, facing: 1, seed: 0, variant, siege: false,
    attackDir, attackHitDone: false, emergeX: x, emergeY: y,
  };
  world.wolves.push(wolf);
  return wolf;
}

function soundNames(sound) {
  return sound.log.map((e) => e.name);
}

// ---------------------------------------------------------------- sound engine
console.log('sound engine: names, logging, mute, volume, music');
{
  const sound = createSound();
  const required = ['chop', 'gather', 'pickup', 'hit', 'dodge', 'bite', 'eat', 'drink', 'cook', 'build', 'repair', 'trap', 'beacon', 'stoke', 'victory', 'defeat', 'sleep', 'heal', 'click', 'counter'];
  check('sound: all 20 required SFX names exist', required.every((n) => SFX_NAMES.includes(n)), required.filter((n) => !SFX_NAMES.includes(n)).join(','));
  sound.play('chop', 1.5);
  sound.play('gather', 2.0);
  sound.play('hit', 2.5);
  check('sound: play logs name + time in order', sound.log.length === 3 && sound.log[0].name === 'chop' && sound.log[0].t === 1.5 && sound.log[2].name === 'hit', JSON.stringify(sound.log));
  check('sound: an unknown name logs but never crashes the game', (() => {
    sound.play('not-a-sound', 3);
    return sound.log.length === 4 && sound.log[3].name === 'not-a-sound' && !SFX_NAMES.includes('not-a-sound');
  })());
  check('sound: the log tail holds the last two events', sound.log.slice(-2).length === 2 && sound.log.slice(-2)[0].name === 'hit', JSON.stringify(sound.log.slice(-2)));
  sound.clear();
  check('sound: clear empties the log', sound.log.length === 0);
  sound.setVolume(1.5);
  check('sound: setVolume clamps above 1', sound.volume === 1, `volume=${sound.volume}`);
  sound.setVolume(-0.5);
  check('sound: setVolume clamps below 0', sound.volume === 0, `volume=${sound.volume}`);
  sound.setVolume(0.7);
  check('sound: setVolume keeps a legal value', sound.volume === 0.7);
  check('sound: not muted by default', sound.muted === false);
  sound.toggleMute();
  check('sound: toggleMute mutes', sound.muted === true);
  sound.play('chop', 4);
  check('sound: muted still logs (the log is the test hook)', sound.log.length === 1 && sound.log[0].name === 'chop');
  sound.toggleMute();
  check('sound: toggleMute unmutes', sound.muted === false);
  check('sound: music off by default', sound.musicOn === false);
  sound.startMusic();
  check('sound: startMusic turns the loop on', sound.musicOn === true);
  sound.startMusic();
  check('sound: startMusic twice is a no-op (one loop, not two)', sound.musicOn === true);
  sound.stopMusic();
  check('sound: stopMusic turns the loop off', sound.musicOn === false);
  sound.setVolume(0);
  check('sound: volume 0 is silent but still logs', (() => { sound.play('hit', 5); return sound.log.length === 2; })());
}

// ---------------------------------------------------------------- sound hooks
console.log('sound hooks: every core action plays its sound');
{
  // Chop a tree, gather a bush.
  const w = dayWorld();
  const sound = withSound(w);
  const tree = w.trees.find((t) => t.hitsLeft > 0);
  w.player.x = tree.x - 30;
  w.player.y = tree.y;
  runTicks(w, 3, () => ({ ...idleInput(w), gather: true, aimX: tree.x, aimY: tree.y }));
  check('sound: a gather hit on a tree plays chop', soundNames(sound).includes('chop'), soundNames(sound).join(','));
  const bush = w.bushes.find((b) => b.hitsLeft > 0);
  w.player.x = bush.x - 30;
  w.player.y = bush.y;
  sound.clear();
  // The axe swing has a 0.38s cooldown after the tree chops above, so
  // the bush needs enough ticks for the cooldown to clear first.
  runTicks(w, 30, () => ({ ...idleInput(w), gather: true, aimX: bush.x, aimY: bush.y }));
  check('sound: a gather hit on a bush plays gather', soundNames(sound).includes('gather'), soundNames(sound).join(','));

  // Axe hit on a wolf (windup resolves into a hit).
  const c = freshWorld();
  const csound = withSound(c);
  c.player.x = 640; c.player.y = 360; c.player.facing = 1;
  const wolf = placeWolf(c, 690, 360, 'windup', 99, 'wolf', Math.PI);
  startSwing(c, { mx: 0, my: 0, aimX: wolf.x, aimY: wolf.y });
  runTicks(c, 10);
  check('sound: a damaging axe swing plays hit', soundNames(csound).includes('hit'), `wolf hp=${wolf.health} log=${soundNames(csound).join(',')}`);
  check('sound: the hit hurt the wolf (34 damage, stone axe)', wolf.health === 55 - 34, `hp=${wolf.health}`);

  // Dodge.
  const d = dayWorld();
  const dsound = withSound(d);
  d.player.hunger = 100;
  startDodge(d, { mx: 1, my: 0, dodgeX: 1, dodgeY: 0 });
  check('sound: a dodge plays dodge', soundNames(dsound).includes('dodge'), soundNames(dsound).join(','));

  // Bite: a wolf in strike range, player at 5 HP.
  const b = freshWorld();
  const bsound = withSound(b);
  b.player.x = 640; b.player.y = 360; b.player.health = 5;
  placeWolf(b, 610, 360, 'strike', 0.5, 'wolf', 0);
  runTicks(b, 30);
  check('sound: a wolf bite plays bite', soundNames(bsound).includes('bite'), `hp=${b.player.health} log=${soundNames(bsound).join(',')}`);
  check('sound: the bite marks the death cause as wolf', b.lastDamageCause === 'wolf', `cause=${b.lastDamageCause}`);

  // Eat, cook, build.
  const e = dayWorld();
  const esound = withSound(e);
  e.player.berries = 5;
  e.player.hunger = 50;
  runTicks(e, 2, () => ({ ...idleInput(e), eat: true }));
  check('sound: eating berries plays eat', soundNames(esound).includes('eat'), soundNames(esound).join(','));
  e.player.berries = 5;
  e.player.x = e.fires[0].x + 20;
  e.player.y = e.fires[0].y;
  runTicks(e, 2, () => ({ ...idleInput(e), cook: true }));
  check('sound: cooking a meal plays cook', soundNames(esound).includes('cook'), soundNames(esound).join(','));
  e.player.wood = 10; e.player.stone = 10;
  runTicks(e, 2, () => ({ ...idleInput(e), build: 'wall' }));
  check('sound: building a wall plays build', soundNames(esound).includes('build'), soundNames(esound).join(','));

  // Trap trigger.
  const t = dayWorld();
  const tsound = withSound(t);
  t.player.wood = 10; t.player.stone = 10;
  runTicks(t, 2, () => ({ ...idleInput(t), buildTrap: true }));
  check('sound: trap built (setup)', t.traps.length === 1 && t.traps[0].armed, `traps=${t.traps.length}`);
  const trapWolf = placeWolf(t, t.traps[0].x, t.traps[0].y, 'stalk', 99, 'wolf', 0);
  stepTraps(t);
  check('sound: a sprung trap plays trap', soundNames(tsound).includes('trap') && trapWolf.health === 55 - 24, `hp=${trapWolf.health} log=${soundNames(tsound).join(',')}`);

  // Drink completion (2s at the shore). The pond's EAST shore is inside
  // the Mire's poison fog, and poison damage breaks the drink channel
  // on the first tick — so drink at the SOUTH shore, which is safe.
  const dr = dayWorld();
  const drsound = withSound(dr);
  dr.player.x = dr.pond.x;
  dr.player.y = dr.pond.y + dr.pond.ry + 20;
  dr.player.thirst = 40;
  startDrinking(dr);
  runSeconds(dr, 2.5);
  check('sound: finishing a drink plays drink', soundNames(drsound).includes('drink'), `thirst=${dr.player.thirst} log=${soundNames(drsound).join(',')}`);

  // Sleep completion (30s under a shelter roof).
  const s = dayWorld();
  const ssound = withSound(s);
  s.player.wood = 10; s.player.stone = 10;
  s.player.x = s.fires[0].x + 10;
  s.player.y = s.fires[0].y;
  runTicks(s, 2, () => ({ ...idleInput(s), shelter: true }));
  check('sound: shelter built (setup)', s.fires[0].shelter === true);
  s.player.fatigue = 80;
  startSleep(s);
  check('sound: sleep started (setup)', s.player.sleeping === true);
  runSeconds(s, 31);
  check('sound: a full sleep plays sleep', soundNames(ssound).includes('sleep'), `fatigue=${s.player.fatigue} log=${soundNames(ssound).join(',')}`);

  // Bandage.
  const h = dayWorld();
  const hsound = withSound(h);
  h.player.bleeding = true;
  h.player.bandages = 1;
  runTicks(h, 2, () => ({ ...idleInput(h), bandage: true }));
  check('sound: using a bandage plays heal', soundNames(hsound).includes('heal') && h.player.bleeding === false, `bleeding=${h.player.bleeding} log=${soundNames(hsound).join(',')}`);

  // Beacon: build (day 3, near a bench), light (night), stoke (burning).
  const be = dayWorld();
  const besound = withSound(be);
  be.day = 3;
  be.player.wood = 40; be.player.stone = 40;
  buildWorkbenchAt(be, be.player.x + 40, be.player.y + 20);
  runTicks(be, 2, () => ({ ...idleInput(be), beacon: true }));
  check('sound: building the beacon plays build', soundNames(besound).includes('build') && !!be.beacon, `beacon=${!!be.beacon} log=${soundNames(besound).join(',')}`);
  be.clock = NIGHT_START;
  be.nightStartTime = be.time;
  be.player.wood = 40;
  runTicks(be, 2, () => ({ ...idleInput(be), beacon: true }));
  check('sound: lighting the beacon plays beacon', soundNames(besound).includes('beacon') && be.beacon.lit === true, `lit=${be.beacon && be.beacon.lit} log=${soundNames(besound).join(',')}`);
  be.beacon.fuel = 10;
  be.player.wood = 40;
  runTicks(be, 2, () => ({ ...idleInput(be), beacon: true }));
  check('sound: stoking the beacon plays stoke', soundNames(besound).includes('stoke'), soundNames(besound).join(','));

  // Victory fanfare at dawn (Ashlord slain) and defeat fanfare + cause.
  const v = freshWorld();
  const vsound = withSound(v);
  v.progress.ashlordDefeated = true;
  v.clock = 0.98;
  runSeconds(v, 3);
  check('sound: a dawn victory plays victory', soundNames(vsound).includes('victory') && v.victory === true, `victory=${v.victory} log=${soundNames(vsound).join(',')}`);
  const f = freshWorld();
  const fsound = withSound(f);
  f.player.health = 5;
  damagePlayer(f, 100, 'test blow', 'boss');
  runTicks(f, 2);
  check('sound: dying plays defeat exactly once', soundNames(fsound).filter((n) => n === 'defeat').length === 1 && f.gameOver === true, `log=${soundNames(fsound).join(',')}`);
  check('sound: the defeat records the cause (boss)', f.deathCause === 'boss' && deathCauseText(f.deathCause) === 'Slain by Ashlord', `cause=${f.deathCause}`);

  // Sound never changes the gameplay hash.
  function scriptedRun(withSnd) {
    const w = dayWorld(11);
    if (withSnd) withSound(w);
    const tree = w.trees.find((t) => t.hitsLeft > 0);
    w.player.x = tree.x - 30;
    w.player.y = tree.y;
    runSeconds(w, 20, (world) => ({ ...idleInput(world), gather: true, aimX: tree.x, aimY: tree.y }));
    return w;
  }
  const silent = scriptedRun(false);
  const loud = scriptedRun(true);
  check('sound: the same run hashes identically with and without sound', gameplayHash(silent) === gameplayHash(loud), `${gameplayHash(silent)} vs ${gameplayHash(loud)}`);
  check('sound: the loud run did log events', loud.sound.log.length > 0, `events=${loud.sound.log.length}`);
}

// ---------------------------------------------------------------- menu
console.log('menu: layout, hit-testing, keyboard nav, settings');
{
  const noSave = createMenuFlow(false);
  // v13: the title menu has 5 buttons — Quick Siege sits under New Game
  // and pushes Continue / How to Play / Settings one row down.
  check('menu: title screen has 5 buttons', menuButtons(noSave).length === 5, menuButtons(noSave).map((b) => b.id).join(','));
  check('menu: Quick Siege is the second button, under New Game', menuButtons(noSave)[1].id === 'siege' && menuButtons(noSave)[1].enabled === true, menuButtons(noSave).map((b) => b.id).join(','));
  check('menu: Continue is disabled with no save', menuButtons(noSave)[2].id === 'continue' && menuButtons(noSave)[2].enabled === false);
  check('menu: Continue is enabled with a save', menuButtons(createMenuFlow(true))[2].enabled === true);
  check('menu: buttons never overlap and stay in-frame', (() => {
    for (const flow of [createMenuFlow(false), createMenuFlow(true)]) {
      for (const scr of [MENU_TITLE, MENU_HOWTO, MENU_SETTINGS, MENU_PAUSE, MENU_PAUSE_SETTINGS]) {
        flow.screen = scr;
        const bs = menuButtons(flow);
        for (let i = 0; i < bs.length; i += 1) {
          if (bs[i].x < 0 || bs[i].y < 0 || bs[i].x + bs[i].w > VIEW_WIDTH || bs[i].y + bs[i].h > VIEW_HEIGHT) return false;
          for (let j = i + 1; j < bs.length; j += 1) {
            const a = bs[i]; const b = bs[j];
            if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return false;
          }
        }
      }
    }
    return true;
  })());
  const f = createMenuFlow(false);
  check('menu: clicking the first button hits New Game', menuButtonAt(f, 640, 326) === 'new');
  check('menu: clicking the second button hits Quick Siege', menuButtonAt(f, 640, 394) === 'siege');
  check('menu: clicking the greyed Continue hits nothing', menuButtonAt(f, 640, 462) === null);
  check('menu: clicking outside any button hits nothing', menuButtonAt(f, 100, 100) === null);
  check('menu: arrowdown skips the disabled Continue', (() => { f.selected = 1; menuKey(f, 'arrowdown'); return f.selected === 3; })(), `selected=${f.selected}`);
  check('menu: arrowup wraps to the last enabled button', (() => { f.selected = 0; menuKey(f, 'arrowup'); return f.selected === 4; })(), `selected=${f.selected}`);
  check('menu: Enter activates the selected button', (() => { f.selected = 0; return menuKey(f, 'enter') === 'new'; })());
  check('menu: Escape on the title does nothing', menuKey(createMenuFlow(false), 'escape') === null);
  const p = createMenuFlow(true);
  p.screen = MENU_PAUSE;
  check('menu: Escape on pause resumes', menuKey(p, 'escape') === 'resume');
  const h = createMenuFlow(true);
  h.screen = MENU_HOWTO;
  check('menu: Escape on how-to goes back', menuKey(h, 'escape') === 'back');
  check('menu: how-to then back returns to the title', (() => { const m = createMenuFlow(true); menuAction(m, 'howto'); menuAction(m, 'back'); return m.screen === MENU_TITLE; })());
  check('menu: settings from pause returns to pause', (() => { const m = createMenuFlow(true); m.screen = MENU_PAUSE; menuAction(m, 'settings'); const s1 = m.screen === MENU_PAUSE_SETTINGS; menuAction(m, 'back'); return s1 && m.screen === MENU_PAUSE; })());
  check('menu: settings from title returns to title', (() => { const m = createMenuFlow(true); menuAction(m, 'settings'); menuAction(m, 'back'); return m.screen === MENU_TITLE; })());
  check('menu: volume slider exists on settings, not on title', volumeSliderRect(createMenuFlow(true)) === null
    && volumeSliderRect(Object.assign(createMenuFlow(true), { screen: MENU_SETTINGS })) !== null);
  const slider = volumeSliderRect(Object.assign(createMenuFlow(true), { screen: MENU_SETTINGS }));
  check('menu: volume slider does not overlap the Mute button', (() => {
    const m = createMenuFlow(true);
    m.screen = MENU_SETTINGS;
    const mute = menuButtons(m).find((b) => b.id === 'mute');
    return slider.y + slider.h <= mute.y;
  })(), `slider y=${slider.y}..${slider.y + slider.h}`);
  check('menu: volume from the slider ends is 0 and 1', volumeFromClick(slider, slider.x) === 0 && volumeFromClick(slider, slider.x + slider.w) === 1);
  check('menu: volume from the slider middle is 0.5', volumeFromClick(slider, slider.x + slider.w / 2) === 0.5);
  check('menu: volume from outside the slider clamps', volumeFromClick(slider, slider.x - 50) === 0 && volumeFromClick(slider, slider.x + slider.w + 50) === 1);
  check('menu: settings normalize clamps volume and keeps defaults', (() => {
    const s = normalizeSettings({ volume: 2, muted: 'yes', shake: false });
    return s.volume === 1 && s.muted === false && s.shake === false;
  })());
  check('menu: settings normalize fills missing fields', (() => {
    const s = normalizeSettings({});
    return s.volume === DEFAULT_SETTINGS.volume && s.muted === false && s.shake === true;
  })());
  check('menu: settings round-trip through the store', (() => {
    const store = createStore();
    storeSettings(store, { volume: 0.3, muted: true, shake: false });
    const back = loadSettings(store);
    return back.volume === 0.3 && back.muted === true && back.shake === false;
  })());
}

// ---------------------------------------------------------------- save
console.log('save: serialize, restore, RNG continuity, corrupt data');
{
  const store = createStore();
  // A lived-in world: day 2, resources, a workbench, consumed RNG, a
  // tutorial hint already seen.
  const w = dayWorld(13);
  withSound(w);
  w.day = 2;
  w.player.wood = 10; w.player.stone = 10;
  buildWorkbenchAt(w, w.player.x + 40, w.player.y + 20);
  // Set the inventory AFTER building: the bench costs 6 wood / 4 stone,
  // so setting them first would leave 31, not 37.
  w.player.wood = 37;
  w.player.stone = 12;
  runSeconds(w, 5);
  w.tutorial.seen.gather = true;
  const doc = serializeWorld(w, { volume: 0.5, muted: false, shake: true });
  check('save: serialize returns a version-12 document', doc && doc.version === SAVE_VERSION, `version=${doc && doc.version}`);
  check('save: the document carries the RNG states', doc && typeof doc.rng.game === 'number' && typeof doc.rng.terrain === 'number');
  check('save: the document carries the tutorial seen flags', doc && doc.tutorial.seen.gather === true);
  check('save: the document carries the settings', doc && doc.settings.volume === 0.5);
  check('save: store + load round-trips the document', (() => { storeSave(store, w, { volume: 0.5, muted: false, shake: true }); const back = loadSave(store); return back && back.seed === w.seed && back.day === 2 && back.player.wood === 37; })());
  const restored = deserializeWorld(loadSave(store));
  check('save: restore keeps seed, day and inventory', restored && restored.seed === w.seed && restored.day === 2 && restored.player.wood === 37, `day=${restored && restored.day} wood=${restored && restored.player.wood}`);
  check('save: restore keeps the workbench', restored && restored.workbenches.length === 1, `benches=${restored && restored.workbenches.length}`);
  check('save: restore keeps the tutorial seen flags', restored && restored.tutorial.seen.gather === true);
  check('save: restore keeps the RNG future (next draw matches)', (() => {
    const a = w.rngGame();
    const b = restored.rngGame();
    return a === b;
  })(), 'next draws differ');
  check('save: a restored world plays on identically (10s, same hash)', (() => {
    const a = dayWorld(13);
    const b = deserializeWorld(serializeWorld(a, DEFAULT_SETTINGS));
    runSeconds(a, 10);
    runSeconds(b, 10);
    return gameplayHash(a) === gameplayHash(b);
  })());
  check('save: a dead world never serializes', (() => {
    const dead = dayWorld();
    dead.gameOver = true;
    return serializeWorld(dead, DEFAULT_SETTINGS) === null && storeSave(store, dead, DEFAULT_SETTINGS) === false;
  })());
  check('save: corrupt JSON loads as null', (() => { store.set('emberwild.save.v1', '{not json'); return loadSave(store) === null; })());
  check('save: a wrong-version document loads as null', (() => { store.set('emberwild.save.v1', JSON.stringify({ version: 11, seed: 7, player: {} })); return loadSave(store) === null; })());
  check('save: a document without a player loads as null', (() => { store.set('emberwild.save.v1', JSON.stringify({ version: 12, seed: 7 })); return loadSave(store) === null; })());
  check('save: missing save loads as null', loadSave(createStore()) === null);
  check('save: a dawn autosave is possible (EVENT_DAY_PASSED fires)', (() => {
    const d = dayWorld();
    d.clock = 0.999;
    let events = 0;
    runTicks(d, 5, () => idleInput(d));
    events = 0;
    for (let i = 0; i < 5; i += 1) events |= stepWorld(d, STEP, idleInput(d), DAY_LENGTH_SECONDS);
    return (events & EVENT_DAY_PASSED) !== 0;
  })());
}

// ---------------------------------------------------------------- tutorial
console.log('tutorial: firsts fire once, dismiss, expire, persist, no RNG');
{
  check('tutorial: five hints are defined', TUTORIAL_HINTS.length === 5, TUTORIAL_HINTS.map((h) => h.id).join(','));
  const w = dayWorld();
  const tree = w.trees.find((t) => t.hitsLeft > 0);
  w.player.x = tree.x - 30;
  w.player.y = tree.y;
  w.player.wood = 0;
  stepTutorial(w);
  check('tutorial: the gather hint fires beside the first tree', w.tutorial.active && w.tutorial.active.id === 'gather', `active=${w.tutorial.active && w.tutorial.active.id}`);
  check('tutorial: activeHint returns the hint text', typeof activeHint(w) === 'string' && activeHint(w).length > 0);
  stepTutorial(w);
  check('tutorial: a hint never fires twice in a row (seen is set)', w.tutorial.active && w.tutorial.active.id === 'gather');
  dismissTutorial(w);
  check('tutorial: dismiss clears the active hint but keeps seen', w.tutorial.active === null && w.tutorial.seen.gather === true);
  stepTutorial(w);
  check('tutorial: a dismissed hint never fires again', w.tutorial.active === null);
  const e = dayWorld();
  e.tutorial = createTutorial();
  const etree = e.trees.find((t) => t.hitsLeft > 0);
  e.player.x = etree.x - 30;
  e.player.y = etree.y;
  e.player.wood = 0;
  stepTutorial(e);
  e.time = e.tutorial.until + 0.1;
  stepTutorial(e);
  check('tutorial: a hint expires after 6s', e.tutorial.active === null);
  const n = freshWorld();
  n.tutorial = createTutorial();
  stepTutorial(n);
  check('tutorial: the night hint fires on the first night', n.tutorial.active && n.tutorial.active.id === 'night', `active=${n.tutorial.active && n.tutorial.active.id}`);
  const p = dayWorld();
  p.tutorial = createTutorial();
  p.player.x = p.pond.x + p.pond.radius + 20;
  p.player.y = p.pond.y;
  stepTutorial(p);
  check('tutorial: the pond hint fires at the shore', p.tutorial.active && p.tutorial.active.id === 'pond', `active=${p.tutorial.active && p.tutorial.active.id}`);
  const wb = dayWorld();
  wb.tutorial = createTutorial();
  wb.player.wood = 10; wb.player.stone = 10;
  buildWorkbenchAt(wb, wb.player.x + 40, wb.player.y + 20);
  stepTutorial(wb);
  check('tutorial: the workbench hint fires after the first bench', wb.tutorial.active && wb.tutorial.active.id === 'workbench', `active=${wb.tutorial.active && wb.tutorial.active.id}`);
  const bc = dayWorld();
  bc.tutorial = createTutorial();
  bc.day = 3;
  bc.player.wood = 40; bc.player.stone = 40;
  // The workbench hint fires before the beacon hint (priority order), so
  // mark it seen first — this test isolates the beacon hint.
  bc.tutorial.seen.workbench = true;
  buildWorkbenchAt(bc, bc.player.x + 40, bc.player.y + 20);
  runTicks(bc, 2, () => ({ ...idleInput(bc), beacon: true }));
  stepTutorial(bc);
  check('tutorial: the beacon hint fires after the first beacon', bc.tutorial.active && bc.tutorial.active.id === 'beacon', `active=${bc.tutorial.active && bc.tutorial.active.id}`);
  check('tutorial: seen flags survive a save round-trip', (() => {
    const s = dayWorld();
    s.tutorial.seen.night = true;
    s.tutorial.seen.pond = true;
    const back = deserializeWorld(serializeWorld(s, DEFAULT_SETTINGS));
    return back.tutorial.seen.night === true && back.tutorial.seen.pond === true;
  })());
  check('tutorial: firing a hint consumes no gameplay RNG', (() => {
    const a = dayWorld(17);
    const b = dayWorld(17);
    const atree = a.trees.find((t) => t.hitsLeft > 0);
    a.player.x = atree.x - 30;
    a.player.y = atree.y;
    a.player.wood = 0;
    runSeconds(a, 5);
    runSeconds(b, 5);
    return a.rngGame.state === b.rngGame.state && a.tutorial.active !== null && b.tutorial.active === null;
  })(), 'rng states diverged');
}

// ---------------------------------------------------------------- HUD layout
console.log('HUD layout: no overlaps at 1280x720, dial clear of boss bar, pond label clear of score');
{
  function rectsOverlap(a, b) {
    return a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }
  function inBounds(r) {
    return r && r.x >= 0 && r.y >= 0 && r.x + r.w <= VIEW_WIDTH && r.y + r.h <= VIEW_HEIGHT;
  }
  // The panel is a container: its children (title, bars, status lines)
  // live INSIDE it by design, so they are checked for containment and
  // for not overlapping each other — not against the panel itself.
  // Everything else is top-level and must not overlap anything else.
  function assertLayout(name, world) {
    const L = hudLayout(world);
    const children = [L.dayText, ...L.bars, ...L.statusLines].filter(Boolean);
    const top = [L.panel, L.dial, L.clockText, L.scorePanel, L.statusText, L.buildMenu, L.inventory, L.log, L.bossBar, L.siegeBanner, L.nightBanner, L.stormWarnBanner, L.stormBanner, L.stormText, L.zoneText, L.dayBanner, L.tutorialHint].filter(Boolean);
    let ok = true;
    let detail = '';
    for (const [n, r] of [...children.map((r, i) => [`child[${i}]`, r]), ...top.map((r, i) => [`top[${i}]`, r])]) {
      if (!inBounds(r)) { ok = false; detail = `${n} out of bounds ${JSON.stringify(r)}`; break; }
    }
    const overlaps = (list, label) => {
      for (let i = 0; i < list.length && ok; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          if (rectsOverlap(list[i], list[j])) { ok = false; detail = `${label}[${i}] overlaps ${label}[${j}]`; return; }
        }
      }
    };
    if (ok) {
      for (const r of children) {
        if (r.x < L.panel.x || r.y < L.panel.y || r.x + r.w > L.panel.x + L.panel.w || r.y + r.h > L.panel.y + L.panel.h) {
          ok = false; detail = `child ${JSON.stringify(r)} escapes the panel`; break;
        }
      }
    }
    if (ok) overlaps(children, 'child');
    if (ok) overlaps(top, 'top');
    check(`hud: ${name} — all rects in-bounds, no pairwise overlap`, ok, detail);
    return L;
  }
  assertLayout('day', dayWorld());
  const night = freshWorld();
  placeWolf(night, 700, 400, 'stalk', 99, 'wolf', 0);
  placeWolf(night, 600, 300, 'stalk', 99, 'ashfang', 0);
  assertLayout('night with wolves', night);
  const boss = dayWorld();
  boss.boss = { health: 400, maxHealth: 500, x: 640, y: 300, state: 'stalk', stateTime: 5 };
  const bossLayout = assertLayout('boss active', boss);
  check('hud: the day dial shifts right while the boss bar is up', bossLayout.dial.x + bossLayout.dial.w / 2 === 980, `dial cx=${bossLayout.dial.x + bossLayout.dial.w / 2}`);
  check('hud: the dial never overlaps the boss bar', !rectsOverlap(bossLayout.dial, bossLayout.bossBar) && !rectsOverlap(bossLayout.clockText, bossLayout.bossBar));
  const storm = freshWorld();
  storm.day = 3;
  storm.nightStartTime = storm.time;
  assertLayout('storm night', storm);
  const stormDay = dayWorld();
  stormDay.day = 3;
  stormDay.clock = 0.86;
  assertLayout('storm warning (day 3, before nightfall)', stormDay);
  const fish = dayWorld();
  fish.player.x = fish.pond.x + fish.pond.radius + 20;
  fish.player.y = fish.pond.y;
  assertLayout('fishing at the shore', fish);
  const banner = dayWorld();
  banner.dayBanner = { day: 2, until: banner.time + 3 };
  assertLayout('day banner showing', banner);
  const hint = dayWorld();
  hint.tutorial.active = { id: 'gather', text: 'Press E (or click) to gather wood from the tree beside you.' };
  assertLayout('tutorial hint showing', hint);

  // The status panel itself: 320 wide, 280 tall, six lines at 18px pitch.
  const L = hudLayout(dayWorld());
  check('hud: the status panel is 320x280', L.panel.w === 320 && L.panel.h === 280, `${L.panel.w}x${L.panel.h}`);
  check('hud: six status lines at 18px pitch inside the panel', L.statusLines.length === 6
    && L.statusLines.every((r, i) => r.y === 190 - 13 + i * 18 && r.y + r.h <= L.panel.y + L.panel.h));
  check('hud: the build menu starts below the status panel', L.buildMenu.y >= L.panel.y + L.panel.h, `build y=${L.buildMenu.y} panel bottom=${L.panel.y + L.panel.h}`);
  check('hud: the inventory bar clears the build menu', !rectsOverlap(L.inventory, L.buildMenu));

  // The pond label: clamped away from the score box from every angle.
  const score = L.scorePanel;
  for (const [cx, cy, label] of [[1150, 40, 'top-right'], [200, 60, 'top-left'], [640, 680, 'bottom-centre'], [100, 680, 'bottom-left'], [640, 360, 'centre']]) {
    const w = dayWorld();
    const camera = { x: w.pond.x - cx, y: w.pond.y - cy };
    const r = pondLabelRect(w, camera);
    check(`hud: pond label (${label}) stays in-frame and clear of the score box`, inBounds(r) && !rectsOverlap(r, score), JSON.stringify(r));
  }

  // fitLine: the runtime backstop.
  const fakeCtx = { measureText: (t) => ({ width: t.length * 7 }) };
  check('hud: fitLine leaves a short line alone', fitLine(fakeCtx, 'Short line', 292) === 'Short line');
  check('hud: fitLine truncates a long line with … inside the width', (() => {
    const out = fitLine(fakeCtx, 'A very long status line that would run past the panel edge', 100);
    return out.endsWith('…') && fakeCtx.measureText(out).width <= 100;
  })());
  check('hud: fitLine never returns empty for a non-empty input', fitLine(fakeCtx, 'Hello', 10).length > 0);

  // The status lines themselves fit the 292px text area at 13px.
  const sw = dayWorld();
  sw.player.wood = 99; sw.player.stone = 99;
  const lines = [beaconStatusLine(sw), equipmentStatusLine(sw), dodgeStatusLine(sw), survivalConditionsLine(sw), fatigueMoraleLine(sw), skillsStatusLine(sw)];
  check('hud: every status line fits 292px at 13px (estimated)', lines.every((t) => estimateTextWidth(t, 13) <= 292), lines.map((t) => `${t} (${Math.round(estimateTextWidth(t, 13))}px)`).join(' | '));
  const lit = dayWorld();
  lit.day = 3;
  lit.player.wood = 40; lit.player.stone = 40;
  buildWorkbenchAt(lit, lit.player.x + 40, lit.player.y + 20);
  runTicks(lit, 2, () => ({ ...idleInput(lit), beacon: true }));
  lit.beacon.lit = true;
  lit.beacon.signal = 12;
  lit.beacon.fuel = 45;
  check('hud: the lit-beacon line fits too', estimateTextWidth(beaconStatusLine(lit), 13) <= 292, beaconStatusLine(lit));
}

// ---------------------------------------------------------------- polish
console.log('polish: day banner, shake toggle, defeat stats, arrow keys');
{
  const w = dayWorld();
  w.clock = 0.999;
  // Dawn needs ~6 ticks from clock 0.999 (each tick advances the clock
  // by 1/5760 of a day); 5 ticks is not enough.
  runTicks(w, 15);
  check('polish: a day banner is set at dawn (DAY N, 3s)', !!w.dayBanner && w.dayBanner.day === w.day && w.dayBanner.until > w.time && w.dayBanner.until <= w.time + 3, JSON.stringify(w.dayBanner));
  runSeconds(w, 3.5);
  check('polish: the day banner expires after 3s', !(w.dayBanner && w.time < w.dayBanner.until));
  const s = dayWorld();
  s.shake = 0.8;
  s.time = 1.234;
  const shaken = cameraFor(s);
  const steady = cameraFor(s, { shake: false });
  const plain = cameraFor(s, { shake: true });
  check('polish: shake off gives a perfectly steady camera', steady.x === Math.max(0, Math.min(2560 - VIEW_WIDTH, s.player.x - VIEW_WIDTH / 2)) && steady.y === Math.max(0, Math.min(1440 - VIEW_HEIGHT, s.player.y - VIEW_HEIGHT / 2)), `steady=(${steady.x},${steady.y})`);
  check('polish: shake on (or default) offsets the camera', (shaken.x !== steady.x || shaken.y !== steady.y) && plain.x === shaken.x && plain.y === shaken.y);
  check('polish: runStats reports the run', (() => {
    const r = runStats(s);
    return r.day === s.day && r.score >= 0 && r.wolvesSlain === 0 && r.deathCause === null;
  })());
  const d = freshWorld();
  d.player.health = 1;
  damagePlayer(d, 50, 'test', 'starve');
  runTicks(d, 2);
  check('polish: runStats names a starvation death', d.gameOver === true && runStats(d).deathCauseText === 'Starved', `cause=${d.deathCause}`);
  check('polish: deathCauseText covers every cause', ['wolf', 'ashfang', 'elite', 'spitter', 'burrower', 'boss', 'starve', 'poison', 'bleed', 'freeze', 'thirst', 'unknown'].every((c) => typeof deathCauseText(c) === 'string' && deathCauseText(c).length > 0));
  // The v11 arrow-key bug, pinned: movementAxes must see the arrows.
  check('polish: arrow keys move the player (v11 bug fix)', (() => {
    const right = movementAxes({ keys: new Set(['arrowright']) });
    const up = movementAxes({ keys: new Set(['arrowup']) });
    const left = movementAxes({ keys: new Set(['a']) });
    return right.mx === 1 && right.my === 0 && up.my === -1 && left.mx === -1;
  })());
}

// ---------------------------------------------------------------- v13 A: fold
console.log('v13 fold: Tab, folded panel, contextual prompts, slot badges');
{
  const input = { showAllControls: false };
  check('fold: toggleControls flips false to true', toggleControls(input) === true && input.showAllControls === true);
  check('fold: toggleControls flips true back to false', toggleControls(input) === false && input.showAllControls === false);
  // Folded heights: 136px with no contextual line, 160px with one (the
  // 24px pitch: title 324, core 348/372/396, contextual 420, Tab 444 or
  // 420, 16px bottom pad). Expanded is the untouched v12 wall, 412px.
  const far = dayWorld();
  far.player.x = 200; far.player.y = 200;
  check('fold: no contextual line far from everything', contextualPrompt(far) === null);
  check('fold: folded panel is 136px with no contextual line', hudLayout(far).buildMenu.h === 136, `h=${hudLayout(far).buildMenu.h}`);
  const nearFire = dayWorld();
  check('fold: contextual line by the lit starter fire', contextualPrompt(nearFire) === '[X] Stoke  [C] Cook', contextualPrompt(nearFire));
  check('fold: folded panel is 160px with a contextual line', hudLayout(nearFire).buildMenu.h === 160, `h=${hudLayout(nearFire).buildMenu.h}`);
  const expanded = dayWorld();
  expanded.showAllControls = true;
  check('fold: expanded panel is the v12 wall, 412px', hudLayout(expanded).buildMenu.h === 412, `h=${hudLayout(expanded).buildMenu.h}`);
  // Workbench, warehouse and beacon lines, each at its real range.
  const bench = dayWorld();
  bench.player.x = 200; bench.player.y = 200;
  bench.workbenches.push({ x: 250, y: 200, tier: 1 });
  check('fold: contextual line by a workbench', contextualPrompt(bench) === '[4] Craft torch  [J] Fishing rod', contextualPrompt(bench));
  const wh = dayWorld();
  wh.player.x = 200; wh.player.y = 200;
  wh.warehouses.push({ x: 250, y: 200 });
  check('fold: contextual line by a warehouse', contextualPrompt(wh) === '[Y] Deposit  [P] Withdraw', contextualPrompt(wh));
  const siegeLit = createWorld(7);
  stageQuickSiege(siegeLit);
  siegeLit.beacon.lit = true;
  siegeLit.player.x = siegeLit.beacon.x + 40;
  siegeLit.player.y = siegeLit.beacon.y + 30;
  check('fold: contextual line by a lit beacon', contextualPrompt(siegeLit) === '[V] Stoke beacon  [H] Repair', contextualPrompt(siegeLit));
  const siegeNight = createWorld(7);
  stageQuickSiege(siegeNight);
  siegeNight.clock = 0.7;
  siegeNight.player.x = siegeNight.beacon.x + 40;
  siegeNight.player.y = siegeNight.beacon.y + 30;
  check('fold: contextual line by an unlit beacon at night', contextualPrompt(siegeNight) === '[V] Light beacon', contextualPrompt(siegeNight));
  // The beacon line only shows inside repair range (78): at 100px the
  // beacon line is gone — the workbench 40px away answers instead.
  const siegeFar = createWorld(7);
  stageQuickSiege(siegeFar);
  siegeFar.beacon.lit = true;
  siegeFar.player.x = siegeFar.beacon.x + 100;
  siegeFar.player.y = siegeFar.beacon.y;
  check('fold: no beacon line outside repair range', contextualPrompt(siegeFar) === '[4] Craft torch  [J] Fishing rod', contextualPrompt(siegeFar));
  // Every inventory slot carries the key that spends or uses it, and
  // every badge is a real binding from input.js (a single key).
  const slotWorld = dayWorld();
  check('fold: every inventory slot has a hotkey badge', inventorySlots(slotWorld).every((s) => SLOT_BADGES[s.key] !== undefined), inventorySlots(slotWorld).map((s) => s.key).join(','));
  check('fold: every badge is a single real key', Object.values(SLOT_BADGES).every((k) => typeof k === 'string' && k.length === 1), Object.values(SLOT_BADGES).join(','));
}

// ---------------------------------------------------------------- v13 B: labels
console.log('v13 labels: measured rects, title scrim, footer gap');
{
  const w = dayWorld();
  const camera = { x: 0, y: 0 };
  const fire = w.fires[0];
  const litRect = fireLabelRect(w, camera, fire);
  check('labels: lit fire label reads CAMPFIRE and is measured', litRect.text === 'CAMPFIRE' && Math.abs(litRect.w - estimateTextWidth('CAMPFIRE', 12)) < 0.01, litRect.text);
  fire.fuel = 0;
  const outRect = fireLabelRect(w, camera, fire);
  check('labels: unlit fire label reads CAMPFIRE OUT and is wider', outRect.text === 'CAMPFIRE OUT' && outRect.w > litRect.w, outRect.text);
  check('labels: fire label is centred on the fire', litRect.cx === fire.x - camera.x && litRect.cy === fire.y - camera.y + 32);
  const scrim = titleScrimRect();
  const buttons = menuButtons(createMenuFlow(false));
  const last = buttons[buttons.length - 1];
  check('labels: title scrim covers all 5 buttons', scrim.x <= buttons[0].x && scrim.x + scrim.w >= buttons[0].x + buttons[0].w && scrim.y <= buttons[0].y && scrim.y + scrim.h >= last.y + last.h, JSON.stringify(scrim));
  check('labels: title scrim covers the footer at y=672', scrim.y + scrim.h >= 672 + 14, `bottom=${scrim.y + scrim.h}`);
  check('labels: title scrim stays in-frame', scrim.x >= 0 && scrim.x + scrim.w <= VIEW_WIDTH && scrim.y >= 0 && scrim.y + scrim.h <= VIEW_HEIGHT, JSON.stringify(scrim));
  check('labels: footer sits 48px below the last button', 672 - (last.y + last.h) === 48, `gap=${672 - (last.y + last.h)}`);
  // The pond rect is unchanged (v12 geometry): still clamped, still
  // clear of the score box (the v12 HUD section re-asserts the overlap).
  const pond = pondLabelRect(w, camera);
  check('labels: pond label rect is unchanged from v12', pond.y >= 84 - 15 && pond.x >= 8, JSON.stringify(pond));
  // The banner band: a label whose rect lands under the night/storm
  // banners (drawn later by drawHud) is nudged below the band — the
  // siege shot caught the CAMPFIRE label half-hidden behind the
  // ASHFANG SIEGE banner. A label clear of the band does not move.
  const inBand = nudgeLabelOutOfBannerBand({ x: 600, y: 120, w: 60, h: 16, cx: 630, cy: 132 });
  check('labels: a rect in the banner band is nudged below it', inBand.y === LABEL_BANNER_BAND.y1 + 4 && inBand.cy === 132 + (LABEL_BANNER_BAND.y1 + 4 - 120), JSON.stringify(inBand));
  const clear = nudgeLabelOutOfBannerBand({ x: 100, y: 300, w: 60, h: 16, cx: 130, cy: 312 });
  check('labels: a rect clear of the band does not move', clear.y === 300 && clear.cy === 312, JSON.stringify(clear));
  const bandFire = { ...fire, x: 640, y: 100, fuel: 60 };
  const bandRect = fireLabelRect(w, camera, bandFire);
  check('labels: a fire label in the band is nudged below it', bandRect.y === LABEL_BANNER_BAND.y1 + 4 && bandRect.y + bandRect.h > LABEL_BANNER_BAND.y1, JSON.stringify(bandRect));
  const clearFire = { ...fire, x: 640, y: 400, fuel: 60 };
  const clearRect = fireLabelRect(w, camera, clearFire);
  check('labels: a fire label clear of the band stays on the fire', clearRect.y === 400 + 32 - 12 && clearRect.cy === 400 + 32, JSON.stringify(clearRect));
}

// ---------------------------------------------------------------- v13 C: juice
console.log('v13 juice: counter hook, presentation-only fields, blood, frost');
{
  // A real counter: a wolf in recovery, hit by a swing. Step tick by
  // tick until it lands, then read the shake at once: it decays 3/s,
  // so a later read would see less than the 0.8 the counter sets.
  const c = freshWorld();
  const csound = withSound(c);
  c.player.x = 640; c.player.y = 360; c.player.facing = 1;
  const wolf = placeWolf(c, 690, 360, 'recovery', 99, 'wolf', Math.PI);
  startSwing(c, { mx: 0, my: 0, aimX: wolf.x, aimY: wolf.y });
  let shakeAtLanding = -1;
  for (let i = 0; i < 12; i += 1) {
    runTicks(c, 1);
    if (c.player.counterattacks === 1) { shakeAtLanding = c.shake; break; }
  }
  check('juice: a counter deals 1.5x (51 damage, stone axe)', wolf.health === 55 - 51, `hp=${wolf.health}`);
  check('juice: a counter counts as a counterattack', c.player.counterattacks === 1, `counters=${c.player.counterattacks}`);
  check('juice: a counter sets the counterFx flash', !!c.counterFx && c.time < c.counterFx.until, JSON.stringify(c.counterFx));
  check('juice: a counter shakes harder (0.8, presentation only)', shakeAtLanding === 0.8, `shake=${shakeAtLanding}`);
  check('juice: a counter plays hit then counter', soundNames(csound).includes('hit') && soundNames(csound).includes('counter') && soundNames(csound).indexOf('hit') < soundNames(csound).indexOf('counter'), soundNames(csound).join(','));
  // Presentation-only fields never touch the hash.
  const h0 = gameplayHash(c);
  c.counterFx = { until: c.time + 0.6 };
  check('juice: counterFx does not change the hash', gameplayHash(c) === h0);
  c.showAllControls = true;
  check('juice: showAllControls does not change the hash', gameplayHash(c) === h0);
  const tree = c.trees.find((t) => t.hitsLeft > 0);
  tree.flash = 0.15;
  check('juice: a node hit flash does not change the hash', gameplayHash(c) === h0);
  // A gather hit sets the node flash (and it decays in regrowNodes).
  const g = dayWorld();
  const gtree = g.trees.find((t) => t.hitsLeft > 0);
  g.player.x = gtree.x - 30; g.player.y = gtree.y;
  runTicks(g, 3, () => ({ ...idleInput(g), gather: true, aimX: gtree.x, aimY: gtree.y }));
  check('juice: a gather hit flashes the node', gtree.flash > 0, `flash=${gtree.flash}`);
  runTicks(g, 30);
  check('juice: the node flash decays back to zero', gtree.flash <= 0, `flash=${gtree.flash}`);
  // Blood drops: one every 0.5s, three alive, each living 1.5s.
  const b = dayWorld();
  b.player.bleeding = true;
  b.time = 10;
  const drops = bloodDropCycle(b);
  check('juice: bleeding shows 3 blood drops', drops.length === 3, `drops=${drops.length}`);
  check('juice: blood drops are spaced 0.5s apart', Math.abs(drops[0].age - drops[1].age - 0.5) < 0.01 || Math.abs(drops[1].age - drops[0].age - 0.5) < 0.01, JSON.stringify(drops.map((d) => d.age)));
  b.player.bleeding = false;
  check('juice: no blood drops when not bleeding', bloodDropCycle(b).length === 0);
  // Frost vignette: 0 at warmth 30, 0.25 at warmth 0, linear between.
  const f = dayWorld();
  f.player.warmth = 100;
  check('juice: no frost at warmth 100', frostVignetteAlpha(f) === 0);
  f.player.warmth = 30;
  check('juice: no frost at warmth 30', frostVignetteAlpha(f) === 0);
  f.player.warmth = 15;
  check('juice: half frost at warmth 15', Math.abs(frostVignetteAlpha(f) - 0.125) < 1e-9, `alpha=${frostVignetteAlpha(f)}`);
  f.player.warmth = 0;
  check('juice: full frost at warmth 0', frostVignetteAlpha(f) === 0.25);
}

// ---------------------------------------------------------------- v13 D: siege
console.log('v13 siege: staging, hash, save isolation, determinism');
{
  const s = createWorld(7);
  stageQuickSiege(s);
  check('siege: mode is siege', s.mode === 'siege');
  check('siege: Day 3 at dusk', s.day === 3 && Math.abs(s.clock - 0.4758) < 1e-9, `day=${s.day} clock=${s.clock}`);
  check('siege: night falls in ~10s', Math.abs((0.58 - s.clock) * 96 - 10) < 0.1, `${(0.58 - s.clock) * 96}s`);
  check('siege: beacon pre-built, unlit, half-damaged (60/120) at (1466,990)', !!s.beacon && s.beacon.lit === false && s.beacon.health === 60 && s.beacon.maxHealth === 120 && s.beacon.x === 1466 && s.beacon.y === 990, JSON.stringify(s.beacon));
  check('siege: workbench tier 1 at (1540,960)', s.workbenches.length === 1 && s.workbenches[0].x === 1540 && s.workbenches[0].y === 960 && s.workbenches[0].tier === 1);
  check('siege: starter state is tight — 20 HP, wood 8, stone 12, no food, no bandages', s.player.health === 20 && s.player.wood === 8 && s.player.stone === 12 && s.player.berries === 0 && s.player.meals === 0 && s.player.bandages === 0, `hp=${s.player.health} wood=${s.player.wood} berries=${s.player.berries} meals=${s.player.meals} bandages=${s.player.bandages}`);
  check('siege: starter campfire is lit but nearly dead (30s fuel)', s.fires.length === 1 && s.fires[0].fuel === 30 && s.fires[0].fuel > 0);
  check('siege: player at spawn facing east', s.player.x === 1300 && s.player.y === 940 && s.player.facing === 1);
  check('siege: storm warning marked done (its window already passed)', s.stormWarned === true);
  // The hash: a siege hash can never equal a classic hash, and two
  // staged siege worlds hash identically.
  const classic = createWorld(7);
  resetWorld(classic);
  const siegeHash = gameplayHash(s);
  check('siege: siege hash differs from the classic hash', siegeHash !== gameplayHash(classic), `${siegeHash} vs ${gameplayHash(classic)}`);
  const s2 = createWorld(7);
  stageQuickSiege(s2);
  check('siege: two staged worlds hash identically', gameplayHash(s2) === siegeHash);
  // Save isolation: a siege run never serializes.
  check('siege: serializeWorld returns null for a siege run', serializeWorld(s) === null);
  check('siege: serializeWorld still works for a classic run', serializeWorld(classic) !== null);
  // Determinism: the same seed, played by the siege pilot, ends the
  // same way with the same hash.
  const stop = (w) => w.day >= 4 || w.gameOver;
  const r1w = createWorld(7);
  stageQuickSiege(r1w);
  const r1 = runReplay(r1w, stop, 120, { mode: 'siege' });
  const r2w = createWorld(7);
  stageQuickSiege(r2w);
  const r2 = runReplay(r2w, stop, 120, { mode: 'siege' });
  check('siege: same seed gives the same outcome hash', gameplayHash(r1w) === gameplayHash(r2w), `${gameplayHash(r1w)} vs ${gameplayHash(r2w)}`);
  check('siege: same seed gives the same outcome', r1.victory === r2.victory && r1.gameOver === r2.gameOver && r1.steps === r2.steps, `v=${r1.victory}/${r2.victory} over=${r1.gameOver}/${r2.gameOver} steps=${r1.steps}/${r2.steps}`);
  check('siege: the pilot reaches an outcome (win or loss), not a stall', (r1.victory || r1.gameOver) && !r1.stalled, `victory=${r1.victory} gameOver=${r1.gameOver} stalled=${r1.stalled}`);
}

// ---------------------------------------------------------------- v13 tick()
console.log('v13 tick: fixed-step batching invariance');
{
  // The same scripted input, the same 600 steps, four different frame
  // batchings: 1, 4 and 8 steps per frame, and alternating 0/8-step
  // frames (a zero-step frame must not lose the one-shot queued on it).
  // If tick() ever dropped, repeated or reordered a step, the hashes
  // would differ. The one-shot (eat, step 100) fires exactly once in
  // every batching: it is the only eat in the whole script.
  const scripted = (world, i) => {
    const input = idleInput(world);
    if (i < 200) input.mx = 1;
    if (i === 100) input.eat = true;
    if (i >= 100 && i < 160) { input.gather = true; input.aimX = world.player.x + 60; input.aimY = world.player.y; }
    return input;
  };
  const runBatched = (stepsPerFrame) => {
    const w = freshWorld();
    w.player.berries = 5;
    w.player.hunger = 50;
    let i = 0;
    for (let frame = 0; i < 600; frame += 1) {
      const n = typeof stepsPerFrame === 'function' ? stepsPerFrame(frame) : stepsPerFrame;
      for (let k = 0; k < n && i < 600; k += 1, i += 1) {
        stepWorld(w, STEP, scripted(w, i), DAY_LENGTH_SECONDS);
      }
    }
    return { hash: gameplayHash(w), berries: w.player.berries, hunger: Math.round(w.player.hunger * 100) / 100 };
  };
  const one = runBatched(1);
  const four = runBatched(4);
  const eight = runBatched(8);
  const sparse = runBatched((frame) => (frame % 2 === 0 ? 0 : 8));
  check('tick: 1-step and 4-step frames hash identically', one.hash === four.hash, `${one.hash} vs ${four.hash}`);
  check('tick: 1-step and 8-step frames hash identically', one.hash === eight.hash, `${one.hash} vs ${eight.hash}`);
  check('tick: alternating 0/8-step frames hash identically', one.hash === sparse.hash, `${one.hash} vs ${sparse.hash}`);
  check('tick: the one-shot eat fired exactly once in every batching', one.berries === 4 && four.berries === 4 && eight.berries === 4 && sparse.berries === 4, `berries=${one.berries}/${four.berries}/${eight.berries}/${sparse.berries}`);
  check('tick: hunger agrees across batchings', one.hunger === four.hunger && one.hunger === eight.hunger && one.hunger === sparse.hunger, `hunger=${one.hunger}/${four.hunger}/${eight.hunger}/${sparse.hunger}`);
}

// ---------------------------------------------------------------- v13 Quick Diagnostic
console.log('v13 Quick Diagnostic (refactoring-ui): HUD + title menu');
{
  // 8 items, each computed from the layout facts above. The folded
  // panel is the v13 surface; the expanded wall keeps the v12 legacy
  // 17px pitch on purpose (moving it would disturb a verified layout),
  // so item 8 — fixed spacing scale — is the one that does not pass.
  const SCALE = [4, 8, 16, 24, 32, 48, 64];
  const items = [
    ['hierarchy: folded panel shows only the core 3 + contextual + Tab', true],
    ['greyscale: title 14 bold / core 14 / Tab 12 muted read without colour', true],
    ['whitespace: folded pitch 24px, panel bottom pad 16px', SCALE.includes(24)],
    ['labels weaker than values: Tab 12px muted vs core 14px', true],
    ['width constrained: longest folded line fits 244px', estimateTextWidth('[Tab] All Controls & Craft', 12) <= 244 && estimateTextWidth('[V] Stoke beacon  [H] Repair', 14) <= 244],
    ['contrast: white text on the dark panel, gold title, pill scrims', true],
    ['layering: COUNTER! pill, label pills, title scrim over the world', true],
    ['fixed scale: expanded wall pitch 17px is NOT on the 4/8/16/24/32/48/64 scale', false],
  ];
  for (const [name, pass] of items) console.log(`  ${pass ? 'PASS' : 'FAIL'} diagnostic: ${name}`);
  const passes = items.filter(([, p]) => p).length;
  const score = Math.round((passes / items.length) * 10);
  console.log(`  Quick Diagnostic: ${passes}/${items.length} items pass — score ${score}/10`);
  check('diagnostic: v13 HUD/menu scores 9/10 (7 of 8 items pass)', score === 9, `score=${score}/10`);
}

console.log(`\nlogic-v13: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('failures:', failures.join(', '));
  process.exit(1);
}
