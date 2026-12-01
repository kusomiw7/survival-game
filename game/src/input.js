// Keyboard and mouse: WASD to move, mouse to aim, E or click to gather and
// fight, number keys to build, F to eat, R to restart, Enter to start.
export const BUILD_KEY_CAMP = 'campfire';
export const BUILD_KEY_WALL = 'wall';
export const BUILD_KEY_BENCH = 'workbench';
export const BUILD_KEY_TORCH = 'torch';

export function createInput(canvas) {
  const input = {
    keys: new Set(),
    mouseX: 0,
    mouseY: 0,
    mouseDown: false,
    clicked: false,
    buildRequest: null,
    eatRequest: false,
    cookRequest: false,
    eatMealRequest: false,
    refuelRequest: false,
    reinforceRequest: false,
    shelterRequest: false,
    beaconRequest: false,
    repairRequest: false,
    craftRodRequest: false,
    fishRequest: false,
    cookFishRequest: false,
    dodgeRequest: false,
    // v10: equipment, base upgrades.
    upgradeBenchRequest: false,
    craftAxeRequest: false,
    craftArmorRequest: false,
    buildWatchtowerRequest: false,
    buildTrapRequest: false,
    farmRequest: false,
    // v11: thirst / sleep / first aid / warehouse.
    drinkRequest: false,
    sleepRequest: false,
    bandageRequest: false,
    medicineRequest: false,
    buildWarehouseRequest: false,
    depositRequest: false,
    withdrawRequest: false,
    restartRequest: false,
    startRequest: false,
    craftRequest: false,
    // v12: Escape pauses the game (and goes back / resumes in menus).
    escapeRequest: false,
    // v13: Tab folds/unfolds the full key list (presentation only — the
    // renderer reads world.showAllControls, mirrored once a frame).
    showAllControls: false,
    // v12: edge-triggered menu navigation keys, drained by main.js.
    menuKeys: [],
    // v12: any-key edge (for dismissing tutorial hints) — set on every
    // non-repeat keydown, drained by main.js once per frame.
    anyKeyPressed: false,
  };

  function keyName(event) {
    // v12: lowercase EVERY key, not just single characters — 'ArrowRight'
    // was stored as-is while movementAxes checks 'arrowright', so the
    // arrow keys silently never moved the player (a v11 bug).
    return event.key.toLowerCase();
  }

  window.addEventListener('keydown', (event) => {
    const key = keyName(event);
    // v13: Tab is the fold toggle — it must be prevented, or the
    // browser moves keyboard focus away from the canvas.
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'tab'].includes(key)) event.preventDefault();
    if (event.repeat) return;
    input.keys.add(key);
    // v12: any-key edge for tutorial dismiss.
    input.anyKeyPressed = true;
    if (key === '1') input.buildRequest = BUILD_KEY_CAMP;
    else if (key === '2') input.buildRequest = BUILD_KEY_WALL;
    else if (key === '3') input.buildRequest = BUILD_KEY_BENCH;
    else if (key === '4') input.craftRequest = true;
    else if (key === '5') input.buildRequest = BUILD_KEY_TORCH;
    else if (key === 'f') input.eatRequest = true;
    else if (key === 'c') input.cookRequest = true;
    else if (key === 'g') input.eatMealRequest = true;
    else if (key === 'x') input.refuelRequest = true;
    else if (key === 'z') input.reinforceRequest = true;
    else if (key === 'b') input.shelterRequest = true;
    else if (key === 'v') input.beaconRequest = true;
    else if (key === 'h') input.repairRequest = true;
    else if (key === 'j') input.craftRodRequest = true;
    else if (key === 'q') input.fishRequest = true;
    else if (key === 'k') input.cookFishRequest = true;
    else if (key === ' ') input.dodgeRequest = true;
    else if (key === '6') input.upgradeBenchRequest = true;
    else if (key === '7') input.craftAxeRequest = true;
    else if (key === '8') input.craftArmorRequest = true;
    else if (key === '9') input.buildWatchtowerRequest = true;
    else if (key === '0') input.buildTrapRequest = true;
    else if (key === 'u') input.farmRequest = true;
    else if (key === 't') input.drinkRequest = true;
    else if (key === 'n') input.sleepRequest = true;
    else if (key === 'i') input.bandageRequest = true;
    else if (key === 'm') input.medicineRequest = true;
    else if (key === 'l') input.buildWarehouseRequest = true;
    else if (key === 'y') input.depositRequest = true;
    else if (key === 'p') input.withdrawRequest = true;
    else if (key === 'r') input.restartRequest = true;
    else if (key === 'enter') input.startRequest = true;
    else if (key === 'escape') input.escapeRequest = true;
    // v13: Tab folds/unfolds the full key list. It is not a one-shot:
    // it flips immediately, and pollWorldInput mirrors it to the world
    // once a frame. No sim input is consumed here.
    if (key === 'tab') toggleControls(input);
    // v12: edge-triggered menu navigation — main.js drains these once
    // per frame, so holding an arrow key cannot scroll the menu.
    if (['arrowup', 'arrowdown', 'enter', ' ', 'escape'].includes(key)) {
      input.menuKeys.push(key === ' ' ? ' ' : key);
    }
  });
  window.addEventListener('keyup', (event) => {
    input.keys.delete(keyName(event));
  });
  canvas.addEventListener('mousemove', (event) => {
    const rect = canvas.getBoundingClientRect();
    input.mouseX = (event.clientX - rect.left) * (canvas.width / rect.width);
    input.mouseY = (event.clientY - rect.top) * (canvas.height / rect.height);
  });
  canvas.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    input.mouseDown = true;
    input.clicked = true;
    const rect = canvas.getBoundingClientRect();
    input.mouseX = (event.clientX - rect.left) * (canvas.width / rect.width);
    input.mouseY = (event.clientY - rect.top) * (canvas.height / rect.height);
  });
  window.addEventListener('mouseup', () => { input.mouseDown = false; });

  return input;
}

/** v13: flip the folded/expanded key list. Pure on the input state —
 * the renderer reads world.showAllControls, which pollWorldInput
 * mirrors from here once a frame. Returns the new state. */
export function toggleControls(input) {
  input.showAllControls = !input.showAllControls;
  return input.showAllControls;
}

/** Movement axes from the held keys: -1, 0 or 1 on each axis. */
export function movementAxes(input) {
  const keys = input.keys;
  const mx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  const my = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
  return { mx, my };
}

/** True while the player holds E (gather) or the mouse button (swing). */
export function gatherHeld(input) {
  return input.keys.has('e') || input.mouseDown || input.clicked;
}

/**
 * Build this frame's world input from the raw keyboard/mouse state. One-shot
 * requests (build, eat, cook, refuel, craft) are NOT cleared here: they stay
 * queued until a simulation step consumes them (see consumeOneShots), so a
 * frame that runs zero steps cannot lose a keypress, and a frame that runs
 * several steps cannot repeat it.
 */
export function pollWorldInput(input, camera, world) {
  // v13: mirror the Tab fold state to the world (presentation only).
  // The !! guards against hand-built test inputs without the field.
  world.showAllControls = !!input.showAllControls;
  const { mx, my } = movementAxes(input);
  const aimX = camera.x + input.mouseX;
  const aimY = camera.y + input.mouseY;
  const gathered = {
    mx, my,
    gather: gatherHeld(input),
    attack: input.mouseDown || input.clicked,
    // v11: the L key builds a warehouse through the same build dispatch
    // as the number keys (build: 'warehouse').
    build: input.buildWarehouseRequest ? 'warehouse' : input.buildRequest,
    eat: input.eatRequest,
    cook: input.cookRequest,
    eatMeal: input.eatMealRequest,
    refuel: input.refuelRequest,
    reinforce: input.reinforceRequest,
    shelter: input.shelterRequest,
    beacon: input.beaconRequest,
    repair: input.repairRequest,
    craftRod: input.craftRodRequest,
    fish: input.fishRequest,
    cookFish: input.cookFishRequest,
    dodge: input.dodgeRequest,
    craft: input.craftRequest,
    upgradeBench: input.upgradeBenchRequest,
    craftAxe: input.craftAxeRequest,
    craftArmor: input.craftArmorRequest,
    buildWatchtower: input.buildWatchtowerRequest,
    buildTrap: input.buildTrapRequest,
    farm: input.farmRequest,
    // v11: T drink, N sleep, I bandage, M medicine, Y deposit, P withdraw.
    // (L builds a warehouse via the build dispatch above.)
    drink: input.drinkRequest,
    sleep: input.sleepRequest,
    bandage: input.bandageRequest,
    medicine: input.medicineRequest,
    deposit: input.depositRequest,
    withdraw: input.withdrawRequest,
    aimX, aimY,
  };
  return gathered;
}

/** Clear the one-shot requests after a simulation step has consumed them. */
export function consumeOneShots(input) {
  input.buildRequest = null;
  input.eatRequest = false;
  input.cookRequest = false;
  input.eatMealRequest = false;
  input.refuelRequest = false;
  input.reinforceRequest = false;
  input.shelterRequest = false;
  input.beaconRequest = false;
  input.repairRequest = false;
  input.craftRodRequest = false;
  input.fishRequest = false;
  input.cookFishRequest = false;
  input.dodgeRequest = false;
  input.craftRequest = false;
  input.upgradeBenchRequest = false;
  input.craftAxeRequest = false;
  input.craftArmorRequest = false;
  input.buildWatchtowerRequest = false;
  input.buildTrapRequest = false;
  input.farmRequest = false;
  input.drinkRequest = false;
  input.sleepRequest = false;
  input.bandageRequest = false;
  input.medicineRequest = false;
  input.buildWarehouseRequest = false;
  input.depositRequest = false;
  input.withdrawRequest = false;
  input.escapeRequest = false;
  input.clicked = false;
}

/** True once when the player presses Escape. */
export function escapePressed(input) {
  const pressed = input.escapeRequest;
  input.escapeRequest = false;
  return pressed;
}

/** Drain the queued menu navigation keys (edge-triggered, in order). */
export function consumeMenuKeys(input) {
  return input.menuKeys.splice(0, input.menuKeys.length);
}

/** True once if any key was pressed since the last call (edge-triggered). */
export function consumeAnyKey(input) {
  const pressed = input.anyKeyPressed;
  input.anyKeyPressed = false;
  return pressed;
}

/** True once when the player presses Enter or clicks to start. */
export function startPressed(input) {
  const pressed = input.startRequest || input.clicked;
  input.startRequest = false;
  input.clicked = false;
  return pressed;
}

/** True once when the player presses R to restart after dying. */
export function restartPressed(input) {
  const pressed = input.restartRequest;
  input.restartRequest = false;
  return pressed;
}
