// Emberwild boot: screens, the fixed-step loop, and the ?shot= scenes that
// stage a deterministic frame for screenshots.
// v12: the title screen is a real menu (New Game / Continue / How to Play
// / Settings), Esc pauses the game (the world freezes under the overlay),
// settings and saves live in localStorage (autosave at each dawn, save on
// quit), and the WebAudio sound engine starts on the first gesture.
import { DAY_LENGTH_SECONDS, STEP, VIEW_HEIGHT, VIEW_WIDTH } from './config.js';
import { createWorld, resetWorld, stageQuickSiege, stepWorld, isNight, EVENT_DAY_PASSED } from './world.js';
import { consumeAnyKey, consumeMenuKeys, consumeOneShots, createInput, escapePressed, pollWorldInput, restartPressed } from './input.js';
import { cameraFor, drawGameOver, drawHud, drawMenu, drawVictory, drawWorld, SCREEN_OVER, SCREEN_PAUSE, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';
import { stageShot, stageTitle } from './shots.js';
import { craftTorch } from './build.js';
import { createSound } from './sound.js';
import { createMenuFlow, fixSelection, menuAction, menuButtonAt, menuKey, volumeFromClick, volumeSliderRect, MENU_PAUSE, MENU_TITLE } from './menu.js';
import { clearSave, createStore, deserializeWorld, loadSave, loadSettings, storeSave, storeSettings } from './save.js';
import { dismissTutorial } from './tutorial.js';

const canvas = document.getElementById('game');
canvas.width = VIEW_WIDTH;
canvas.height = VIEW_HEIGHT;
const ctx = canvas.getContext('2d');
const statusLine = document.getElementById('status');

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number(params.get('seed'));
const seed = Number.isFinite(seedParam) && seedParam > 0 ? Math.floor(seedParam) : 7;

let world = createWorld(seed);
const input = createInput(canvas);
const store = createStore();
let settings = loadSettings(store);
const sound = createSound();
sound.setVolume(settings.volume);
sound.muted = settings.muted;
world.sound = sound;
let screen = SCREEN_TITLE;
let menuFlow = createMenuFlow(!!loadSave(store));
let accumulator = 0;
let lastTime = 0;
// v13/v15: the graded hit-stop — a wall-time freeze, never sim time.
// See tick(): when a graded hit lands, the sim posts a request
// (world.hitstopRequest, ms — Medium 55, Heavy 100, see feel.js) and
// the next rAF frame drops that much time before stepping. The request
// is consumed in tick() and cleared by resetWorld, so a world reset
// never triggers a stale freeze.
let hitstopUntil = 0;

// v15: the ambient music pauses when the tab hides (opengame
// game-audio) and resumes when it comes back, only while playing.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) sound.stopMusic();
  else if (screen === SCREEN_PLAY) sound.startMusic();
});

function announce(text) {
  if (statusLine) statusLine.textContent = text;
}

function applySettings() {
  sound.setVolume(settings.volume);
  sound.muted = settings.muted;
  storeSettings(store, settings);
}

/** Execute one menu action (from a button click or a keyboard nav key).
 * Game actions change the screen; navigation actions move the flow;
 * settings actions apply immediately and persist. */
function executeMenuAction(action) {
  if (!action || action === 'noop') return;
  // Every menu activation clicks — the one sound the menus make.
  if (world.sound) world.sound.play('click', world.time);
  switch (action) {
    case 'new':
      resetWorld(world);
      hitstopUntil = 0;
      screen = SCREEN_PLAY;
      sound.startMusic();
      announce('Playing Emberwild. Gather by day, survive the night.');
      return;
    case 'siege': {
      // v13: Quick Siege — a fixed staged Day 3 dusk run. stageQuickSiege
      // resets the world itself, then stages the camp, the unlit beacon
      // and the starter resources. It never touches the classic save.
      stageQuickSiege(world);
      hitstopUntil = 0;
      screen = SCREEN_PLAY;
      sound.startMusic();
      announce('Quick Siege — Day 3 dusk. Light the beacon (V) and hold the signal 25s.');
      return;
    }
    case 'continue': {
      const doc = loadSave(store);
      const restored = doc ? deserializeWorld(doc) : null;
      if (!restored) {
        // The save vanished (or was corrupt): grey the button out rather
        // than crashing into a half world.
        menuFlow.hasSave = false;
        fixSelection(menuFlow);
        return;
      }
      world = restored;
      world.sound = sound;
      screen = SCREEN_PLAY;
      sound.startMusic();
      window.__emberwildWorld = world;
      announce(`Welcome back — Day ${world.day}.`);
      return;
    }
    case 'resume':
      screen = SCREEN_PLAY;
      sound.startMusic();
      return;
    case 'quit':
      // Save & Quit to Menu: the run waits exactly where it is.
      // v13: a siege run never saves — quitting it leaves the classic
      // save exactly as it was.
      if (world.mode !== 'siege') storeSave(store, world, settings);
      sound.stopMusic();
      screen = SCREEN_TITLE;
      menuFlow = createMenuFlow(true);
      stageTitle(world);
      announce('Emberwild. Click or press Enter to begin.');
      return;
    case 'howto':
    case 'settings':
    case 'back':
      menuAction(menuFlow, action);
      return;
    case 'volume':
      // The Volume button steps +10% (wrapping to 0); the slider below
      // it sets an exact value. Both persist immediately.
      settings.volume = settings.volume >= 0.95 ? 0 : Math.min(1, settings.volume + 0.1);
      applySettings();
      return;
    case 'mute':
      settings.muted = !settings.muted;
      applySettings();
      return;
    case 'shake':
      settings.shake = !settings.shake;
      applySettings();
      return;
    default:
      return;
  }
}

/** One frame of menu input: mouse clicks (buttons first, then the volume
 * slider) and the edge-triggered keyboard queue. */
function handleMenuInput() {
  if (input.clicked) {
    const x = input.mouseX;
    const y = input.mouseY;
    input.clicked = false;
    const slider = volumeSliderRect(menuFlow);
    if (slider && x >= slider.x && x <= slider.x + slider.w && y >= slider.y && y <= slider.y + slider.h) {
      settings.volume = volumeFromClick(slider, x);
      applySettings();
      return;
    }
    const id = menuButtonAt(menuFlow, x, y);
    if (id) executeMenuAction(id);
    return;
  }
  for (const key of consumeMenuKeys(input)) {
    executeMenuAction(menuKey(menuFlow, key));
  }
}

function drawFrame() {
  const camera = cameraFor(world, settings);
  drawWorld(ctx, world, camera);
  if (screen === SCREEN_TITLE) {
    drawMenu(ctx, menuFlow, settings);
  } else if (screen === SCREEN_PAUSE) {
    // The frozen world and its HUD sit behind the pause overlay.
    drawHud(ctx, world, screen);
    drawMenu(ctx, menuFlow, settings);
  } else {
    drawHud(ctx, world, screen);
    if (screen === SCREEN_OVER) drawGameOver(ctx, world);
    else if (screen === SCREEN_WIN) drawVictory(ctx, world);
  }
}

function tick(time) {
  requestAnimationFrame(tick);
  if (lastTime === 0) lastTime = time;
  let dt = (time - lastTime) / 1000;
  lastTime = time;
  if (dt > 0.25) dt = 0.25;

  if (screen === SCREEN_TITLE) {
    handleMenuInput();
    // The title scene idles the simulation behind the menu (the starter
    // campfire burns fuel, so a New Game always starts from a fresh
    // reset — see executeMenuAction 'new').
    accumulator += dt;
    while (accumulator >= STEP) {
      stepWorld(world, STEP, { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, aimX: world.player.x, aimY: world.player.y, dodge: false }, DAY_LENGTH_SECONDS);
      accumulator -= STEP;
    }
  } else if (screen === SCREEN_PLAY) {
    // Esc pauses: the world freezes under the overlay, the music stops,
    // and any queued menu keys from play are discarded (arrows move the
    // player here, they must not scroll the pause menu).
    consumeMenuKeys(input);
    if (escapePressed(input)) {
      menuFlow = createMenuFlow(!!loadSave(store));
      menuFlow.screen = MENU_PAUSE;
      menuFlow.selected = 0;
      screen = SCREEN_PAUSE;
      sound.stopMusic();
      announce('Paused.');
      drawFrame();
      return;
    }
    // Any key or click dismisses the active tutorial hint.
    if (input.clicked || consumeAnyKey(input)) dismissTutorial(world);
    const frameInput = pollWorldInput(input, cameraFor(world, settings), world);
    // v15: graded hit-stop — presentation only. A hit posted a
    // request (world.hitstopRequest, ms) during the last steps; this
    // frame draws but does not step until the freeze expires, and the
    // dropped time never enters the accumulator, the sim, or the
    // replay hash. The rAF timestamp and performance.now() share one
    // clock, so the comparison is direct. The request is consumed
    // here, so one hit freezes once.
    if (world.hitstopRequest) { hitstopUntil = time + world.hitstopRequest; world.hitstopRequest = 0; }
    if (time < hitstopUntil) { drawFrame(); return; }
    accumulator += dt;
    let guard = 0;
    let consumed = false;
    let frameEvents = 0;
    while (accumulator >= STEP && guard < 8) {
      frameEvents |= stepWorld(world, STEP, frameInput, DAY_LENGTH_SECONDS);
      accumulator -= STEP;
      guard += 1;
      if (!consumed) {
        // One-shot requests act exactly once: the first simulation step eats
        // them, so later steps in this frame cannot repeat them, and a frame
        // that runs zero steps leaves them queued for the next frame.
        if (frameInput.craft && craftTorch(world) && world.sound) world.sound.play('build', world.time);
        frameInput.build = null;
        frameInput.eat = false;
        frameInput.cook = false;
        frameInput.eatMeal = false;
        frameInput.refuel = false;
        frameInput.reinforce = false;
        frameInput.shelter = false;
        frameInput.beacon = false;
        frameInput.repair = false;
        frameInput.craftRod = false;
        frameInput.fish = false;
        frameInput.cookFish = false;
        frameInput.dodge = false;
        frameInput.craft = false;
        frameInput.upgradeBench = false;
        frameInput.craftAxe = false;
        frameInput.craftArmor = false;
        frameInput.buildWatchtower = false;
        frameInput.buildTrap = false;
        frameInput.farm = false;
        // v11 one-shots.
        frameInput.drink = false;
        frameInput.sleep = false;
        frameInput.bandage = false;
        frameInput.medicine = false;
        frameInput.deposit = false;
        frameInput.withdraw = false;
        consumeOneShots(input);
        consumed = true;
      }
    }
    // v15: duck the ambient music -6dB while the night hunt or the
    // boss is on (opengame game-audio) — the warning moments get
    // sonic room. setDuck is a no-op when the level is unchanged, so
    // calling it every frame costs nothing.
    sound.setDuck((isNight(world) && world.wolves.length > 0) || world.boss ? 0.5 : 1);
    // Autosave at each dawn: the save is always the last living morning.
    // v13: a siege run never autosaves — it must not overwrite the
    // classic save.
    if ((frameEvents & EVENT_DAY_PASSED) && world.mode !== 'siege') storeSave(store, world, settings);
    if (world.gameOver) {
      // Death ends the run: the save is deleted, so Continue cannot
      // resurrect a dead wanderer. Retry starts fresh.
      // v13: a siege death must NEVER delete the classic save.
      if (world.mode !== 'siege') clearSave(store);
      sound.stopMusic();
      screen = SCREEN_OVER;
      announce('Game over. Press R to try again.');
    } else if (world.victory) {
      // Death on the dawn tick itself still counts as a loss: gameOver wins.
      screen = SCREEN_WIN;
      announce('The signal was seen! Press Enter to keep surviving.');
    }
  } else if (screen === SCREEN_PAUSE) {
    // The world is frozen: no stepping, no input polling — only the menu.
    handleMenuInput();
  } else if (screen === SCREEN_WIN) {
    // Continue Surviving: the win is banked, endless mode carries on.
    // Esc saves and quits to the menu instead.
    if (escapePressed(input)) {
      // v13: a siege victory never saves over the classic save.
      if (world.mode !== 'siege') storeSave(store, world, settings);
      sound.stopMusic();
      screen = SCREEN_TITLE;
      menuFlow = createMenuFlow(true);
      stageTitle(world);
      announce('Emberwild. Click or press Enter to begin.');
    } else if (input.clicked || consumeAnyKey(input)) {
      // Any click or key (Enter included) continues — the v11 behaviour.
      input.clicked = false;
      consumeMenuKeys(input);
      world.victory = false;
      screen = SCREEN_PLAY;
      announce('Endless mode — the wild goes on.');
    }
  } else if (screen === SCREEN_OVER) {
    // R retries immediately; Esc goes to the menu.
    if (restartPressed(input)) {
      // v13: a siege death retries the SIEGE (same staged start), not a
      // classic Day 1 run. stageQuickSiege resets the world itself.
      const wasSiege = world.mode === 'siege';
      if (wasSiege) stageQuickSiege(world);
      else resetWorld(world);
      hitstopUntil = 0;
      screen = SCREEN_PLAY;
      sound.startMusic();
      announce(wasSiege
        ? 'Quick Siege — Day 3 dusk. Light the beacon (V) and hold the signal 25s.'
        : 'Playing Emberwild. Gather by day, survive the night.');
    } else if (escapePressed(input)) {
      screen = SCREEN_TITLE;
      menuFlow = createMenuFlow(!!loadSave(store));
      stageTitle(world);
      announce('Emberwild. Click or press Enter to begin.');
    }
  }
  drawFrame();
}

if (shotName) {
  // Screenshot mode: stage one deterministic scene and draw it once.
  const staged = stageShot(shotName, world);
  if (staged.world) {
    world = staged.world;
    world.sound = sound;
  }
  if (staged.flow) menuFlow = staged.flow;
  screen = staged.screen;
  drawFrame();
  window.__emberwildReady = true;
  window.__emberwildReplay = staged.replay || null;
} else {
  stageTitle(world);
  screen = SCREEN_TITLE;
  announce('Emberwild. Click or press Enter to begin.');
  // Debug hook for the browser playtest pilot: it reads live game state
  // and plays with real keys. Harmless in normal play.
  window.__emberwildWorld = world;
  window.__emberwildInput = input;
  requestAnimationFrame(tick);
}
