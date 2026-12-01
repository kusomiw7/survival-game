// Emberwild v12 menus: the title / how-to / settings / pause state
// machine, with pure button layout. Nothing here touches the DOM or the
// canvas: layout is arithmetic on VIEW_WIDTH/VIEW_HEIGHT, hit-testing is
// a point-in-rect check, and keyboard navigation is a key name in, an
// action out. main.js owns the wiring (drawing, clicks, saving); this
// module owns the rules, so the logic tests can drive every menu path
// headless. Buttons never overlap and never leave the 1280x720 frame.
import { VIEW_HEIGHT, VIEW_WIDTH } from './config.js';

export const MENU_TITLE = 'title';
export const MENU_HOWTO = 'howto';
export const MENU_SETTINGS = 'settings';
export const MENU_PAUSE = 'pause';
export const MENU_PAUSE_SETTINGS = 'pauseSettings';

const BTN_W = 340;
const BTN_H = 52;
const BTN_GAP = 16;

export function createMenuFlow(hasSave) {
  return {
    screen: MENU_TITLE,
    selected: 0,
    hasSave: !!hasSave,
    // Where the settings screen was opened from, so Back returns there.
    settingsFrom: MENU_TITLE,
  };
}

/** The buttons for the current screen, in order, with rects. The
 * Continue button exists only when a save exists; a missing save shows
 * it greyed and disabled instead of hiding it (a commercial menu never
 * moves its buttons around). */
export function menuButtons(flow) {
  const cx = VIEW_WIDTH / 2;
  const col = (i) => ({ x: cx - BTN_W / 2, y: 300 + i * (BTN_H + BTN_GAP), w: BTN_W, h: BTN_H });
  const btn = (i, id, label, enabled = true) => ({ ...col(i), id, label, enabled });
  const settingsBtn = (y, id, label, enabled = true) => ({ x: cx - BTN_W / 2, y, w: BTN_W, h: BTN_H, id, label, enabled });
  switch (flow.screen) {
    case MENU_TITLE:
      // v13: Quick Siege sits under New Game — the staged Day 3 dusk
      // run (fixed camp, lit fire, unlit beacon, night in ~10s). It
      // pushes Continue / How to Play / Settings one row down.
      return [
        btn(0, 'new', 'New Game'),
        btn(1, 'siege', 'Quick Siege'),
        btn(2, 'continue', flow.hasSave ? 'Continue' : 'Continue — no save yet', flow.hasSave),
        btn(3, 'howto', 'How to Play'),
        btn(4, 'settings', 'Settings'),
      ];
    case MENU_HOWTO:
      // The Back button sits at the bottom (index 5) so the instruction
      // lines can run from y=200 to y=600 without crossing it.
      return [btn(5, 'back', 'Back')];
    case MENU_SETTINGS:
    case MENU_PAUSE_SETTINGS:
      // The volume slider lives in the gap between the Volume button and
      // the Mute button (slider y=360–378, Mute at y=400) — a slider
      // drawn under a button at 16px pitch would overlap it.
      return [
        settingsBtn(300, 'volume', 'Volume'),
        settingsBtn(400, 'mute', 'Mute'),
        settingsBtn(468, 'shake', 'Screen shake'),
        settingsBtn(536, 'back', 'Back'),
      ];
    case MENU_PAUSE:
      return [
        btn(0, 'resume', 'Resume'),
        btn(1, 'settings', 'Settings'),
        btn(2, 'quit', 'Save & Quit to Menu'),
      ];
    default:
      return [];
  }
}

/** The volume slider rect on a settings screen (a wide bar under the
 * Volume button row). Null on any other screen. */
export function volumeSliderRect(flow) {
  if (flow.screen !== MENU_SETTINGS && flow.screen !== MENU_PAUSE_SETTINGS) return null;
  const buttons = menuButtons(flow);
  const vol = buttons.find((b) => b.id === 'volume');
  if (!vol) return null;
  return { x: vol.x, y: vol.y + vol.h + 8, w: vol.w, h: 18 };
}

/** Hit-test: the button id at (x, y), or null. Disabled buttons never
 * hit — a click on a greyed Continue does nothing. */
export function menuButtonAt(flow, x, y) {
  for (const b of menuButtons(flow)) {
    if (!b.enabled) continue;
    if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b.id;
  }
  return null;
}

/** Volume from a click on the slider: the x position maps linearly
 * 0–1 across the bar, clamped. Pure, so the tests can assert it. */
export function volumeFromClick(rect, x) {
  if (!rect) return null;
  return Math.max(0, Math.min(1, (x - rect.x) / rect.w));
}

/** Keyboard navigation. Returns an action string ('new', 'continue',
 * 'howto', 'settings', 'back', 'resume', 'quit', 'volume', 'mute',
 * 'shake', 'noop') or null when the key does nothing here. Arrow keys
 * move the selection (wrapping, skipping disabled buttons); Enter
 * activates the selected button; Escape goes back (or resumes from
 * pause). Volume/mute/shake are settings actions the caller applies. */
export function menuKey(flow, key) {
  const buttons = menuButtons(flow);
  if (buttons.length === 0) return null;
  if (key === 'arrowup' || key === 'arrowdown') {
    const dir = key === 'arrowup' ? -1 : 1;
    let i = flow.selected;
    for (let n = 0; n < buttons.length; n += 1) {
      i = (i + dir + buttons.length) % buttons.length;
      if (buttons[i].enabled) { flow.selected = i; return 'noop'; }
    }
    return 'noop';
  }
  if (key === 'enter' || key === ' ') {
    const b = buttons[flow.selected];
    if (b && b.enabled) return b.id;
    return 'noop';
  }
  if (key === 'escape') {
    if (flow.screen === MENU_PAUSE) return 'resume';
    if (flow.screen === MENU_HOWTO || flow.screen === MENU_SETTINGS || flow.screen === MENU_PAUSE_SETTINGS) return 'back';
    return null;
  }
  return null;
}

/** Apply a menu action to the flow, returning the next screen (or the
 * same one). Actions that start or resume the game ('new', 'continue',
 * 'resume', 'quit') are returned as-is for main.js to execute — the
 * flow only moves its own screens. */
export function menuAction(flow, action) {
  switch (action) {
    case 'howto':
      flow.screen = MENU_HOWTO;
      flow.selected = 0;
      return flow.screen;
    case 'settings':
      flow.settingsFrom = flow.screen;
      flow.screen = flow.screen === MENU_PAUSE ? MENU_PAUSE_SETTINGS : MENU_SETTINGS;
      flow.selected = 0;
      return flow.screen;
    case 'back':
      flow.screen = flow.settingsFrom === MENU_PAUSE ? MENU_PAUSE : MENU_TITLE;
      flow.settingsFrom = MENU_TITLE;
      flow.selected = 0;
      return flow.screen;
    default:
      // Game actions ('new', 'continue', 'resume', 'quit') and settings
      // toggles ('volume', 'mute', 'shake') are executed by main.js —
      // the flow does not move its own screens for them.
      return flow.screen;
  }
}

/** Clamp the selection to an enabled button (after hasSave changes). */
export function fixSelection(flow) {
  const buttons = menuButtons(flow);
  if (!buttons.length) { flow.selected = 0; return; }
  if (!buttons[flow.selected] || !buttons[flow.selected].enabled) {
    const first = buttons.findIndex((b) => b.enabled);
    flow.selected = first >= 0 ? first : 0;
  }
}
