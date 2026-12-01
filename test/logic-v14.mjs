// Emberwild v14 logic tests: the palette module and the redesign's
// visual-only contract. Nothing here touches the simulation — the sim
// hashes are pinned by replay-v14 / adversarial-v14 — but everything
// the eye sees is pinned here:
// A. Palette frozen: every colour 5-bit quantized, the exact 45-colour
//    list asserted, hue rotation >= 30 on every ramp, roles in-palette.
// B. No stray colours: no hex literal and no numeric rgba()/rgb() tuple
//    in any game/src file except palette.js.
// C. Render audit (recording canvas): a day frame, a night frame, the
//    siege frame, HUD, menu, victory and defeat screens are all drawn
//    headless and every recorded colour must resolve to the frozen
//    palette; the day ground base, the night overlay and the fire glow
//    must be the reference-look colours.
// D. Footprints (visual-only rule): the redrawn player shadow, wolf
//    body and boss body occupy the same game footprint as before.
// Usage: node test/logic-v14.mjs  (exit 0 = all pass)
import { readFileSync, readdirSync } from 'node:fs';
import { PALETTE, ALL_COLOURS, C, rgba, quantizeHex, quantizeChannel } from '../game/src/palette.js';
import { NIGHT_START } from '../game/src/config.js';
import { createWorld, resetWorld, stageQuickSiege, isNight, darknessLevel } from '../game/src/world.js';
import { drawWorld, drawHud, drawMenu, drawVictory, drawGameOver, drawTitle, cameraFor } from '../game/src/render.js';
import { createMenuFlow, MENU_TITLE } from '../game/src/menu.js';

let passed = 0;
let failed = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`  PASS ${name}`); }
  else { failed += 1; failures.push(name); console.log(`  FAIL ${name} ${detail}`); }
}

function hueOf(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (d === 0) return 0;
  let h = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  h *= 60;
  if (h < 0) h += 360;
  return h;
}
function hueRotation(ramp) {
  const hues = ramp.map(hueOf);
  return Math.max(...hues) - Math.min(...hues);
}

// ---------------------------------------------------------------- A. frozen
const EXPECTED = [
  '#ffe8b8', '#ffd880', '#f09048', '#d88848', '#d07838', '#a86838', '#884820', '#884028', '#402828', '#301818',
  '#386078', '#385058', '#305060', '#305058', '#304850', '#284050', '#204850', '#204050', '#183848', '#183048',
  '#102840', '#102030', '#082840', '#081830', '#081020', '#001828', '#001020', '#000818', '#000008',
  '#907850', '#887050', '#906840', '#807048', '#786840', '#786858', '#686050', '#606048', '#585848', '#505848',
  '#506060', '#506878', '#405868', '#485850', '#385050', '#284850',
];
console.log('v14 palette: frozen + quantized');
check('palette: exactly 45 unique frozen colours', ALL_COLOURS.length === 45, `got ${ALL_COLOURS.length}`);
check('palette: frozen list is exact (order + values)', JSON.stringify(ALL_COLOURS) === JSON.stringify(EXPECTED));
check('palette: FIRE ramp has 10 steps', PALETTE.FIRE.length === 10);
check('palette: NIGHT ramp has 19 unique steps', PALETTE.NIGHT.length === 19);
check('palette: GROUND ramp has 10 steps', PALETTE.GROUND.length === 10);
check('palette: SURVIVOR ramp has 6 steps', PALETTE.SURVIVOR.length === 6);
for (const hex of ALL_COLOURS) {
  if (!/^#[0-9a-f]{6}$/.test(hex) || quantizeHex(hex) !== hex) {
    check(`palette: ${hex} is a valid 5-bit-quantized hex`, false, `quantizeHex -> ${quantizeHex(hex)}`);
  }
}
check('palette: every colour is a valid 5-bit-quantized hex', ALL_COLOURS.every((h) => /^#[0-9a-f]{6}$/.test(h) && quantizeHex(h) === h));
check('palette: FIRE hue rotation >= 30', hueRotation(PALETTE.FIRE) >= 30, `${hueRotation(PALETTE.FIRE).toFixed(1)}deg`);
check('palette: NIGHT hue rotation >= 30', hueRotation(PALETTE.NIGHT) >= 30, `${hueRotation(PALETTE.NIGHT).toFixed(1)}deg`);
check('palette: GROUND hue rotation >= 30', hueRotation(PALETTE.GROUND) >= 30, `${hueRotation(PALETTE.GROUND).toFixed(1)}deg`);
check('palette: SURVIVOR hue rotation >= 30', hueRotation(PALETTE.SURVIVOR) >= 30, `${hueRotation(PALETTE.SURVIVOR).toFixed(1)}deg`);
check('palette: quantizeHex maps the extraction to the frozen set',
  quantizeHex('#fee8b6') === '#ffe8b8' && quantizeHex('#ffdb7f') === '#ffd880' && quantizeHex('#3b6174') === '#386078'
  && quantizeHex('#ec8c44') === '#f09048' && quantizeHex('#917750') === '#907850' && quantizeHex('#516161') === '#506060');
check('palette: quantizeChannel clamps and rounds to 5 bits',
  quantizeChannel(254) === 255 && quantizeChannel(219) === 216 && quantizeChannel(0) === 0
  && quantizeChannel(255) === 255 && quantizeChannel(140) === 144);
check('palette: rgba() builds the string from a palette hex',
  rgba('#ffe8b8', 0.5) === 'rgba(255, 232, 184, 0.5)' && rgba('#000008', 0.3) === 'rgba(0, 0, 8, 0.3)');
const roleNames = Object.keys(C);
check('palette: every semantic role points at a frozen colour',
  roleNames.length > 0 && roleNames.every((k) => ALL_COLOURS.includes(C[k])),
  roleNames.filter((k) => !ALL_COLOURS.includes(C[k])).join(','));
check('palette: cream is the lightest FIRE step, outline the darkest NIGHT step',
  C.CREAM === PALETTE.FIRE[0] && C.OUTLINE === PALETTE.NIGHT[PALETTE.NIGHT.length - 1]);

// ---------------------------------------------------------------- B. no strays
console.log('v14 palette: no stray colours');
const srcDir = new URL('../game/src/', import.meta.url);
const srcFiles = readdirSync(srcDir).filter((f) => f.endsWith('.js') && f !== 'palette.js');
let strayHex = [];
let strayRgba = [];
for (const f of srcFiles) {
  const text = readFileSync(new URL(f, srcDir), 'utf8');
  const hexes = text.match(/#[0-9a-fA-F]{3,6}\b/g) || [];
  if (hexes.length) strayHex.push(`${f}: ${hexes.slice(0, 3).join(' ')}`);
  const rgbas = text.match(/rgba?\(\s*\d/g) || [];
  if (rgbas.length) strayRgba.push(`${f}: ${rgbas.length} numeric rgba/rgb`);
}
check('palette: no hex literal outside palette.js', strayHex.length === 0, strayHex.join('; '));
check('palette: no numeric rgba()/rgb() tuple outside palette.js', strayRgba.length === 0, strayRgba.join('; '));

// ---------------------------------------------------------------- C. render audit
console.log('v14 render: recording-canvas audit');
// A recording canvas: every method call logs, every fill/stroke records.
function recordingCtx() {
  const fills = [];
  const strokes = [];
  const calls = [];
  const grad = { addColorStop() {} };
  const handler = {
    get(target, prop) {
      if (prop === 'measureText') return () => ({ width: 100 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return (...args) => { calls.push({ name: prop, args }); return grad; };
      }
      if (typeof prop === 'string') return (...args) => { calls.push({ name: prop, args }); };
      return undefined;
    },
    set(target, prop, value) {
      if (prop === 'fillStyle') fills.push(value);
      if (prop === 'strokeStyle') strokes.push(value);
      target[prop] = value;
      return true;
    },
  };
  return { ctx: new Proxy({}, handler), fills, strokes, calls };
}
const lightCanvases = [];
globalThis.document = {
  createElement() {
    const rec = recordingCtx();
    lightCanvases.push(rec);
    return { width: 0, height: 0, getContext: () => rec.ctx };
  },
};
const RGB = {};
for (const hex of ALL_COLOURS) {
  RGB[`${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)}`] = hex;
}
function resolvesToPalette(value) {
  if (typeof value !== 'string') return true; // gradient object
  if (value.startsWith('#')) return ALL_COLOURS.includes(value);
  const m = /^rgba\((\d+), (\d+), (\d+),/.exec(value);
  if (m) return `${m[1]},${m[2]},${m[3]}` in RGB;
  return false;
}
function auditColours(rec, label) {
  const bad = [...rec.fills, ...rec.strokes].filter((v) => !resolvesToPalette(v));
  check(`render: every colour in the ${label} frame resolves to the frozen palette`, bad.length === 0, bad.slice(0, 3).join(', '));
}

// Day frame: a fresh Day 1 world at clock 0.3, camera on the player.
const dayWorld = createWorld(7);
resetWorld(dayWorld);
dayWorld.clock = 0.3;
const dayRec = recordingCtx();
drawWorld(dayRec.ctx, dayWorld, cameraFor(dayWorld, null));
check('render: day frame draws without error (smoke)', true);
check('render: day ground base is the deep olive floor', dayRec.fills[0] === C.DEEP_FOLIAGE, `first fill ${dayRec.fills[0]}`);
check('render: no night overlay in the day frame (no light canvas created)',
  lightCanvases.length === 0, `${lightCanvases.length} light canvases created`);
auditColours(dayRec, 'day');

// Night frame: the siege world at night, lit fire, beacon, wolves.
const nightWorld = createWorld(7);
stageQuickSiege(nightWorld);
nightWorld.clock = NIGHT_START + 0.1;
nightWorld.wolves.push(
  { x: 1500, y: 1000, health: 40, maxHealth: 60, state: 'stalk', variant: 'normal', facing: -1, flash: 0, attackDir: 0, attackCooldown: 0, attackHitDone: false },
  { x: 1420, y: 940, health: 120, maxHealth: 120, state: 'stalk', variant: 'ashfang', facing: 1, flash: 0, attackDir: 0, attackCooldown: 0, attackHitDone: false },
);
nightWorld.boss = {
  x: 1500, y: 900, health: 500, maxHealth: 500, state: 'stalk', stateTime: 3, attackCooldown: 0,
  flash: 0, facing: 1, seed: 0, variant: 'boss', attackDir: 0, attackHitDone: false,
  attackPattern: null, attackCount: 0, slamX: 0, slamY: 0,
};
check('render: the staged night is actually night', isNight(nightWorld) && darknessLevel(nightWorld) > 0.5, `dark=${darknessLevel(nightWorld).toFixed(2)}`);
const nightRec = recordingCtx();
drawWorld(nightRec.ctx, nightWorld, cameraFor(nightWorld, null));
check('render: night frame draws without error (smoke)', true);
const overlay = lightCanvases.flatMap((r) => r.fills).find((v) => typeof v === 'string' && v.startsWith('rgba(8, 16, 32,'));
check('render: night overlay is the deep night blue at night darkness', !!overlay && parseFloat(overlay.split(',')[3]) > 0.5, String(overlay));
check('render: warm fire glow over the night (ember, not cut-out dark)',
  nightRec.fills.some((v) => typeof v === 'string' && v.startsWith('rgba(240, 144, 72,')));
check('render: the campfire burns in three layers (ember, gold, cream)',
  nightRec.fills.includes(C.EMBER) && nightRec.fills.includes(C.GOLD) && nightRec.fills.includes(C.CREAM));
auditColours(nightRec, 'night');
for (const rec of lightCanvases) auditColours(rec, 'night-light canvas');

// HUD + menu + end screens on the same worlds.
const hudRec = recordingCtx();
drawHud(hudRec.ctx, dayWorld, 'play');
auditColours(hudRec, 'HUD');
const menuRec = recordingCtx();
drawMenu(menuRec.ctx, createMenuFlow(false), { volume: 0.5, muted: false, shake: true });
auditColours(menuRec, 'menu');
const winWorld = createWorld(7);
resetWorld(winWorld);
winWorld.fullVictory = true;
winWorld.wonDay = 5;
const winRec = recordingCtx();
drawVictory(winRec.ctx, winWorld);
auditColours(winRec, 'victory');
const overRec = recordingCtx();
drawGameOver(overRec.ctx, winWorld);
auditColours(overRec, 'defeat');
const titleRec = recordingCtx();
drawTitle(titleRec.ctx, dayWorld);
auditColours(titleRec, 'title');

// ---------------------------------------------------------------- D. footprints
console.log('v14 sprites: same game footprint as before');
function hasEllipse(rec, rx, ry) {
  return rec.calls.some((c) => c.name === 'ellipse' && c.args[2] === rx && c.args[3] === ry);
}
check('sprites: player shadow is the same 16x6 ellipse', hasEllipse(dayRec, 16, 6));
check('sprites: wolf body is the same 22x12 ellipse', hasEllipse(nightRec, 22, 12));
check('sprites: wolf shadow is the same 20x5 ellipse (x1.0 scale)', hasEllipse(nightRec, 20, 5));
check('sprites: Ashfang shadow scales with the 1.4x body', hasEllipse(nightRec, 28, 7));
check('sprites: Ashlord body is the same 42x26 ellipse', hasEllipse(nightRec, 42, 26));

console.log(`\nlogic-v14: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('failures:', failures.join(', '));
  process.exit(1);
}
