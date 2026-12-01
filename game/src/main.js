// Emberwild boot: screens, the fixed-step loop, and the ?shot= scenes that
// stage a deterministic frame for screenshots.
import { DAY_LENGTH_SECONDS, STEP, VIEW_HEIGHT, VIEW_WIDTH } from './config.js';
import { createWorld, resetWorld, stepWorld } from './world.js';
import { createInput, consumeOneShots, pollWorldInput, restartPressed, startPressed } from './input.js';
import { cameraFor, drawGameOver, drawHud, drawTitle, drawVictory, drawWorld, SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';
import { stageShot, stageTitle } from './shots.js';
import { craftTorch } from './build.js';

const canvas = document.getElementById('game');
canvas.width = VIEW_WIDTH;
canvas.height = VIEW_HEIGHT;
const ctx = canvas.getContext('2d');
const statusLine = document.getElementById('status');

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number(params.get('seed'));
const seed = Number.isFinite(seedParam) && seedParam > 0 ? Math.floor(seedParam) : 7;

const world = createWorld(seed);
const input = createInput(canvas);
let screen = SCREEN_TITLE;
let accumulator = 0;
let lastTime = 0;

function announce(text) {
  if (statusLine) statusLine.textContent = text;
}

function drawFrame() {
  const camera = cameraFor(world);
  drawWorld(ctx, world, camera);
  if (screen === SCREEN_TITLE) drawTitle(ctx, world);
  else {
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
    if (startPressed(input)) {
      // Start from a fresh world: the title scene idles the simulation (and
      // burns the starter campfire's fuel), so it must not become the game.
      // Clear any queued one-shots too: a Space pressed on the title screen
      // must not dodge on the very first gameplay frame.
      consumeOneShots(input);
      resetWorld(world);
      screen = SCREEN_PLAY;
      announce('Playing Emberwild. Gather by day, survive the night.');
    }
    accumulator += dt;
    while (accumulator >= STEP) {
      stepWorld(world, STEP, { mx: 0, my: 0, gather: false, attack: false, build: null, eat: false, cook: false, eatMeal: false, refuel: false, reinforce: false, shelter: false, aimX: world.player.x, aimY: world.player.y, dodge: false }, DAY_LENGTH_SECONDS);
      accumulator -= STEP;
    }
  } else if (screen === SCREEN_PLAY) {
    const frameInput = pollWorldInput(input, cameraFor(world), world);
    accumulator += dt;
    let guard = 0;
    let consumed = false;
    while (accumulator >= STEP && guard < 8) {
      stepWorld(world, STEP, frameInput, DAY_LENGTH_SECONDS);
      accumulator -= STEP;
      guard += 1;
      if (!consumed) {
        // One-shot requests act exactly once: the first simulation step eats
        // them, so later steps in this frame cannot repeat them, and a frame
        // that runs zero steps leaves them queued for the next frame.
        if (frameInput.craft) craftTorch(world);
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
    if (world.gameOver) {
      screen = SCREEN_OVER;
      announce('Game over. Press R to try again.');
    } else if (world.victory) {
      // Death on the dawn tick itself still counts as a loss: gameOver wins.
      screen = SCREEN_WIN;
      announce('The signal was seen! Press Enter to keep surviving.');
    }
  } else if (screen === SCREEN_WIN) {
    // Continue Surviving: the win is banked, endless mode carries on.
    if (startPressed(input)) {
      world.victory = false;
      screen = SCREEN_PLAY;
      announce('Endless mode — the wild goes on.');
    }
  } else if (screen === SCREEN_OVER) {
    if (restartPressed(input)) {
      resetWorld(world);
      screen = SCREEN_TITLE;
      stageTitle(world);
      announce('Emberwild. Click or press Enter to begin.');
    }
  }
  drawFrame();
}

if (shotName) {
  // Screenshot mode: stage one deterministic scene and draw it once.
  const staged = stageShot(shotName, world);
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
