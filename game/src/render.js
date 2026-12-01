// All drawing for Emberwild: the world, its creatures and structures, the
// day-night light, the HUD, and the title and game-over screens.
import { ASHLORD, ASHSTORM, BEACON, BUILD_COST, BURROWER, COMBAT, COOK, CRAFT, DODGE, ELITE, FARM, FISHING, PLAYER, REINFORCE, REPAIR, SHELTER, SPITTER, STORAGE, TRAP, VIEW_HEIGHT, VIEW_WIDTH, WATCHTOWER, WORLD_HEIGHT, WORLD_WIDTH, ZONES } from './config.js';
import { isFireLit, isFireSheltered, isTorchLit } from './build.js';
import { darknessLevel, deathCauseText, isNight, playerShelteredFromStorm, stormActive, stormWarningSeconds } from './world.js';
import { dodgeStatusLine, inventorySlots, playerScore, playerStatus } from './player.js';
import { beaconStatusLine, beaconUnderAttack, isBeaconLit } from './beacon.js';
import { fishingPrompt } from './fishing.js';
import { makeSeededRandom } from './random.js';
import { zoneAt, ZONE_MIRE, ZONE_RIDGE, inPoisonFog, isNearShore } from './zones.js';
import { bossHealthRatio } from './boss.js';
import { equipmentStatusLine } from './equipment.js';
import { exertionStatusLine, isTired } from './exertion.js';
import { effectiveExertion, fatigueMoraleLine, skillsStatusLine, survivalConditionsLine, survivalStatusLine } from './survival.js';
import { watchtowerRevealed } from './base.js';
import { menuButtons, volumeSliderRect, MENU_HOWTO, MENU_PAUSE, MENU_PAUSE_SETTINGS, MENU_SETTINGS, MENU_TITLE } from './menu.js';
import { activeHint } from './tutorial.js';
import { C, rgba } from './palette.js';
import { INVESTIGATE_MARK_COLOUR, NOISE_RING_COLOUR } from './noise.js';
import { playerInvulnerable } from './iframes.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';
export const SCREEN_PAUSE = 'pause';

/** The camera follows the player, clamped so it never shows past the edge.
 * v12: the settings object is optional — when the player turns screen
 * shake off, the camera is perfectly steady even while the world shakes. */
export function cameraFor(world, settings) {
  const player = world.player;
  const shakeOn = !settings || settings.shake !== false;
  // Shake is derived from simulation time, never from Math.random: the same
  // game state always draws the same frame.
  const shakeX = world.shake > 0 && shakeOn ? Math.sin(world.time * 47) * world.shake * 4 : 0;
  const shakeY = world.shake > 0 && shakeOn ? Math.cos(world.time * 39) * world.shake * 4 : 0;
  return {
    x: Math.max(0, Math.min(WORLD_WIDTH - VIEW_WIDTH, player.x - VIEW_WIDTH / 2 + shakeX)),
    y: Math.max(0, Math.min(WORLD_HEIGHT - VIEW_HEIGHT, player.y - VIEW_HEIGHT / 2 + shakeY)),
  };
}

// ---------------------------------------------------------------- v12 HUD layout
//
// The v11 HUD's known defect: the top-left panel crowded — its status
// lines ran past the 300px panel edge, the pond label (drawn in world
// space) could land on the score box, the day dial sat on top of the
// boss bar, and the build menu's top edge crossed the status panel's
// bottom edge. hudLayout is the single source of truth for every HUD
// rect: drawHud draws exactly these rects, and the logic tests assert
// pairwise non-overlap across day/night/boss/storm/fishing states, so a
// layout regression fails a test instead of shipping a screenshot.

/** Conservative text-width estimate (px) for headless layout math: bold
 * sans averages ~0.55x the font size per glyph, emoji ~1.1x; 0.62x for
 * text and 1.15x for emoji leaves margin over both. Real drawing uses
 * ctx.measureText through fitLine, so the estimate only ever overstates. */
/** Headless width estimate for one line at `px` font size, calibrated to
 * bold sans-serif: narrow glyphs (space, ·) 0.35x, lowercase 0.52x,
 * uppercase/digits 0.55–0.58x, emoji and wide glyphs 1.0x, variation
 * selectors and zero-width joiners 0 (they ride on the previous glyph).
 * Conservative for ordinary text — a line that passes this fits on the
 * real canvas — but not so coarse that it fails lines that plainly fit.
 * The screenshots are the final proof; this is the headless tripwire. */
export function estimateTextWidth(text, px) {
  let w = 0;
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if (cp === 0xFE0F || cp === 0x200D) continue; // variation selector / ZWJ
    if (cp === 0x20 || cp === 0xB7) { w += px * 0.35; continue; } // space, ·
    if (cp === 0x2014) { w += px * 0.9; continue; } // em dash
    if (cp > 0x2000) { w += px * 1.0; continue; } // emoji, ✓, wide glyphs
    if (cp >= 0x41 && cp <= 0x5A) { w += px * 0.58; continue; } // A–Z
    if (cp >= 0x30 && cp <= 0x39) { w += px * 0.55; continue; } // 0–9
    if (cp >= 0x61 && cp <= 0x7A) { w += px * 0.52; continue; } // a–z
    w += px * 0.45; // punctuation and the rest
  }
  return w;
}

/** Truncate a line with '…' until it fits maxWidth. Uses ctx.measureText
 * when the context has it (browser/Playwright); a headless caller passes
 * a fake ctx and the estimate above applies. Never returns an empty
 * string for a non-empty input. */
export function fitLine(ctx, text, maxWidth) {
  const measure = (t) => {
    if (ctx && typeof ctx.measureText === 'function') return ctx.measureText(t).width;
    return estimateTextWidth(t, 13);
  };
  if (measure(text) <= maxWidth) return text;
  let cut = text.length;
  while (cut > 1 && measure(`${text.slice(0, cut)}…`) > maxWidth) cut -= 1;
  return `${text.slice(0, cut)}…`;
}

/** Every HUD rect at 1280x720, derived from the live world so the test can
 * assert the exact frame the player sees: panel, bars, status lines, dial
 * (shifted right while the boss bar is up), score box, banners that are
 * actually showing, build menu, inventory bar and log. Text rects use
 * their estimated widths, so the overlap test is conservative. */
export function hudLayout(world) {
  const player = world.player;
  const night = isNight(world);
  const bossActive = !!world.boss;
  const dialX = bossActive ? 980 : VIEW_WIDTH / 2;
  const rects = {
    panel: { x: 12, y: 12, w: 320, h: 280 },
    // Title + day/night subtitle share one line (baseline 38): one rect
    // covers both, from the panel edge to the end of the subtitle.
    dayText: { x: 26, y: 38 - 20, w: 82 + estimateTextWidth(night ? '🌙 NIGHT — wolves hunt' : '☀️ DAYTIME — gather!', 16), h: 23 },
    bars: [
      { x: 26, y: 50, w: 292, h: 16 },
      { x: 26, y: 74, w: 292, h: 16 },
      { x: 26, y: 98, w: 292, h: 14 },
      { x: 26, y: 122, w: 292, h: 14 },
      { x: 26, y: 146, w: 292, h: 14 },
    ],
    // Six status lines, 18px pitch, baselines 190–280: the last bar ends
    // at y=160 and the first line's glyphs start at 177, so the lines
    // never sit on a bar; the last line's glyphs end at 283, inside the
    // 292px panel bottom. (The first draft used 172 and overlapped the
    // EXERT bar by a pixel — the layout test caught it.)
    statusLines: [190, 208, 226, 244, 262, 280].map((y) => ({ x: 26, y: y - 13, w: 292, h: 16 })),
    dial: { x: dialX - 24, y: 34 - 24, w: 48, h: 48 },
    clockText: { x: dialX - 20, y: 77 - 13, w: 40, h: 16 },
    scorePanel: { x: VIEW_WIDTH - 212, y: 12, w: 200, h: 52 },
    statusText: { x: VIEW_WIDTH / 2 - 300, y: 100 - 15, w: 600, h: 18 },
    // v13: the key list is folded by default — the panel shrinks to the
    // folded height (136px, 160px with a contextual line). Tab expands
    // it to the full v12 412px panel. The pitch inside is the 24px
    // scale; the folded panel never overlaps the inventory bar below it.
    buildMenu: { x: 12, y: 300, w: 268, h: world.showAllControls ? 412 : (contextualPrompt(world) ? 160 : 136) },
    inventory: null,
    log: null,
    bossBar: null,
    siegeBanner: null,
    nightBanner: null,
    stormWarnBanner: null,
    stormBanner: null,
    stormText: null,
    zoneText: null,
    dayBanner: null,
    tutorialHint: null,
  };
  // Inventory bar, bottom strip, right of the build menu: 11 slots at
  // 92px centred would start at x=126 and sit on the build menu (the
  // v11 defect — the Wood slot hid behind the menu panel). At 86px a
  // slot, parked 16px right of the menu, the bar clears it by 16px.
  const slots = inventorySlots(world);
  const invX = 12 + 268 + 16;
  const barWidth = slots.length * 86 + 16;
  rects.inventory = { x: invX, y: VIEW_HEIGHT - 64, w: barWidth, h: 52 };
  // Log, bottom right — moved up to end at y=590 so its lines never sit
  // on the inventory bar (v11 had two of the four lines on the bar).
  rects.log = { x: VIEW_WIDTH - 16 - 420, y: VIEW_HEIGHT - 184 - 13, w: 420, h: 70 };
  if (bossActive) rects.bossBar = { x: VIEW_WIDTH / 2 - 260, y: 44, w: 520, h: 30 };
  const siegeWarning = world.time < (world.siegeWarnUntil || 0);
  if (siegeWarning) rects.siegeBanner = { x: VIEW_WIDTH / 2 - 230, y: 112, w: 460, h: 30 };
  if (!siegeWarning && night && world.wolves.length > 0) {
    rects.nightBanner = { x: VIEW_WIDTH / 2 - 190, y: 112, w: 380, h: 30 };
  }
  const warnIn = stormWarningSeconds(world);
  if (warnIn !== null) rects.stormWarnBanner = { x: VIEW_WIDTH / 2 - 210, y: 112, w: 420, h: 30 };
  if (stormActive(world)) {
    rects.stormBanner = { x: VIEW_WIDTH / 2 - 190, y: 146, w: 380, h: 30 };
    rects.stormText = { x: VIEW_WIDTH / 2 - 300, y: 192 - 14, w: 600, h: 17 };
  }
  if (inPoisonFog(player.x, player.y) || zoneAt(player.x, player.y) === ZONE_RIDGE) {
    rects.zoneText = { x: VIEW_WIDTH / 2 - 300, y: 212 - 14, w: 600, h: 17 };
  }
  if (world.dayBanner && world.time < world.dayBanner.until) {
    rects.dayBanner = { x: VIEW_WIDTH / 2 - 200, y: 250, w: 400, h: 60 };
  }
  if (activeHint(world)) {
    // v15: the hint bar dodges the world-space zone labels (the v12
    // nit: it sat on the "stone · ore · cold" Ridge label). The default
    // seat is the bottom centre; when a zone label would overlap it,
    // the bar moves to sit just above that label, and if that seat is
    // itself taken (the event log lives bottom-right) it moves above
    // the log instead. The candidates are tried in order and the first
    // seat clear of every label and every other HUD rect wins — so the
    // bar never overlaps a zone label or any HUD rect, at any camera.
    const camera = cameraFor(world, null);
    const labels = zoneLabelRects(world, camera);
    const base = { x: VIEW_WIDTH / 2 - 320, y: VIEW_HEIGHT - 120, w: 640, h: 34 };
    const others = Object.values(rects).filter(Boolean);
    const blockers = [...labels, ...others];
    const candidates = [base.y];
    for (const l of labels) candidates.push(l.y - base.h - 6);
    candidates.push(483, 84);
    // Fallback seat: y=483 is always clear of every HUD rect (the log
    // starts at 523, the build menu ends at x=280, the day banner ends
    // at 310) and of any zone label (a label that would sit at 483
    // never triggers the dodge in the first place, so the two cannot
    // coincide). The loop above normally picks an earlier seat.
    rects.tutorialHint = { ...base, y: 483 };
    for (const y of candidates) {
      const r = { ...base, y };
      if (!blockers.some((b) => rectsOverlap(r, b))) { rects.tutorialHint = r; break; }
    }
  }
  return rects;
}

/** Two screen rects overlap (a shared edge is not an overlap). Shared
 * with hudLayout and with the tests, so the dodge and the checks agree. */
export function rectsOverlap(a, b) {
  return a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** The world-space zone labels (Mire, Ridge) as screen rects, when
 * visible — the same geometry drawGround uses, so the HUD can dodge
 * them. The box covers the 22px title and the 13px subtitle below it,
 * with margin; only labels actually on screen are returned. Pure, so
 * the tests can drive it with any camera. */
export function zoneLabelRects(world, camera) {
  const rects = [];
  const mireX = (1650 + 2600) / 2 - camera.x;
  const mireY = 120 - camera.y;
  if (mireX > 0 && mireX < VIEW_WIDTH && mireY > 0 && mireY < VIEW_HEIGHT) {
    rects.push({ x: mireX - 280, y: mireY - 26, w: 560, h: 62 });
  }
  const ridgeX = 1300 - camera.x;
  const ridgeY = 1210 - camera.y;
  if (ridgeX > 0 && ridgeX < VIEW_WIDTH && ridgeY > 0 && ridgeY < VIEW_HEIGHT) {
    rects.push({ x: ridgeX - 280, y: ridgeY - 26, w: 560, h: 62 });
  }
  return rects;
}

/** The pond label's screen rect: centered under the pond, but clamped so
 * it can never sit on the score box (top-right) or run off the frame —
 * the v11 defect. The y clamp (≥84) keeps it below the score panel
 * (which ends at y=64); the x clamp keeps it clear of both side panels.
 * Pure, so the tests can drive it with any camera. */
export function pondLabelRect(world, camera) {
  const pond = world.pond;
  const x = pond.x - camera.x;
  const y = pond.y - camera.y;
  const stock = pond.fishStock || 0;
  const text = stock > 0 ? `POND — 🐟 ${stock} fish (Q to fish)` : 'POND — fished out, restocks at dawn';
  const w = estimateTextWidth(text, 15);
  const cx = Math.min(Math.max(x, 180), 1100);
  const cy = Math.min(Math.max(y + pond.ry + 20, 84), VIEW_HEIGHT - 20);
  return nudgeLabelOutOfBannerBand({ x: Math.max(8, Math.min(cx - w / 2, VIEW_WIDTH - w - 8)), y: cy - 15, w, h: 18, cx, cy, text });
}

/** The HUD banner band (v13): the night and storm banners sit centered
 * at the top of the screen (roughly x 360-920, y 96-192) and drawHud
 * paints them after the world, so any world label whose rect lands in
 * that band would be covered — the siege shot caught the CAMPFIRE label
 * half-hidden behind the ASHFANG SIEGE banner. The nudge is
 * unconditional (it does not depend on whether a banner is showing right
 * now), so labels never pop when a banner appears or disappears. Pure,
 * so the tests can pin it. */
export const LABEL_BANNER_BAND = { x0: 360, x1: 920, y0: 96, y1: 192 };
export function nudgeLabelOutOfBannerBand(rect) {
  const b = LABEL_BANNER_BAND;
  if (rect.x < b.x1 && rect.x + rect.w > b.x0 && rect.y < b.y1 && rect.y + rect.h > b.y0) {
    const dy = (b.y1 + 4) - rect.y;
    return { ...rect, y: rect.y + dy, cy: rect.cy + dy };
  }
  return rect;
}

// ---------------------------------------------------------------- v13 HUD
//
// The v13 fold: the 22-line key wall is folded by default and only the
// three core keys show, plus one contextual line when the player stands
// near something usable, plus the weakest line of all — [Tab]. The
// helpers below are pure (world in, text/geometry out) so the logic
// tests can pin every prompt and every rect without a canvas.

/** The contextual prompt for the folded key panel: the one line that
 * matters where the player stands. Priority is beacon > campfire >
 * workbench > warehouse — the siege is the thing in front of the
 * player. Ranges are the real action ranges: REPAIR.range (78) for the
 * beacon (the V press itself has no range check, but H needs 78, so
 * the combined line only shows when both keys work), COOK.cookRange
 * (170) for stoke/cook, 130 for the bench (craftTorch / benchRange)
 * and STORAGE.interactRange (130) for the warehouse. Returns null
 * when nothing is in range. */
export function contextualPrompt(world) {
  const p = world.player;
  const d = (x, y) => Math.hypot(p.x - x, p.y - y);
  const beacon = world.beacon;
  if (beacon && d(beacon.x, beacon.y) < REPAIR.range) {
    if (beacon.lit) return '[V] Stoke beacon  [H] Repair';
    if (isNight(world)) return '[V] Light beacon';
  }
  let fire = null;
  let fireDist = Infinity;
  for (const f of world.fires) {
    const fd = d(f.x, f.y);
    if (fd < fireDist) { fireDist = fd; fire = f; }
  }
  if (fire && fireDist < COOK.cookRange) {
    return isFireLit(fire) ? '[X] Stoke  [C] Cook' : '[X] Relight fire';
  }
  const bench = (world.workbenches || []).find((b) => d(b.x, b.y) < 130);
  if (bench) return '[4] Craft torch  [J] Fishing rod';
  const wh = (world.warehouses || []).find((w) => d(w.x, w.y) < STORAGE.interactRange);
  if (wh) return '[Y] Deposit  [P] Withdraw';
  return null;
}

/** The hotkey badge on each inventory slot — the key that spends or uses
 * that item, read from the real bindings in input.js (never guessed):
 * wood is spent by [1] campfire, stone by [3] workbench, berries eaten
 * with [F], fish cooked with [K], meals eaten with [G], torches planted
 * with [5], ore forged with [7] axe, hides with [8] armor, herbs and
 * bandages with [I], medicine with [M]. */
export const SLOT_BADGES = {
  wood: '1', stone: '3', berry: 'F', fish: 'K', meal: 'G',
  torch: '5', ore: '7', hide: '8', herb: 'I', bandage: 'I', medicine: 'M',
};

/** The CAMPFIRE label's screen rect (v13: drawn last, after the night
 * light — see drawFireLabels — so no drawable and no darkness can cover
 * it; the B1 fix). The text is measured, never hard-cooked, so the
 * 'CAMPFIRE OUT' variant gets its own width. */
export function fireLabelRect(world, camera, fire) {
  const x = fire.x - camera.x;
  const y = fire.y - camera.y;
  const text = isFireLit(fire) ? 'CAMPFIRE' : 'CAMPFIRE OUT';
  const w = estimateTextWidth(text, 12);
  return nudgeLabelOutOfBannerBand({ x: x - w / 2, y: y + 32 - 12, w, h: 16, cx: x, cy: y + 32, text });
}

/** The bleeding blood-drop cycle (v13): one drop every 0.5s, three drops
 * alive at once, each living 1.5s. Returns the drops to draw (age in
 * seconds, 0 = just born). Pure in world.time, so the renderer and the
 * tests agree. Empty when the player is not bleeding. */
export function bloodDropCycle(world) {
  if (!world.player.bleeding) return [];
  const drops = [];
  for (let k = 0; k < 3; k += 1) {
    const age = (((world.time - k * 0.5) % 1.5) + 1.5) % 1.5;
    drops.push({ k, age, alpha: Math.max(0, 1 - age / 1.5) });
  }
  return drops;
}

/** The cold vignette's alpha (v13): 0 at warmth 30, up to 0.25 at
 * warmth 0. Pure, so the tests can pin it. */
export function frostVignetteAlpha(world) {
  const warmth = world.player.warmth ?? 100;
  if (warmth >= 30) return 0;
  return ((30 - warmth) / 30) * 0.25;
}

/** The title-screen scrim panel (v13: the B2 fix). A dark plate behind
 * the title, tagline, description, buttons and footer, measured from
 * the actual strings (never hard-cooked coordinates), so no world label
 * (FROST RIDGE, CAMPFIRE) can show through behind the menu. The width
 * is the widest line plus 24px a side; the height runs y=120 (16px
 * above the title's cap) to y=692 (16px below the footer's glyphs). */
export function titleScrimRect() {
  const texts = [
    { text: 'EMBERWILD', px: 84 },
    { text: 'Gather by day. Survive the night.', px: 26 },
    { text: 'Chop wood · Mine stone · Pick berries · Build a campfire · Drive off the wolves', px: 17 },
    { text: 'An original survival game — no network, no borrowed art, all drawn in code.', px: 14 },
  ];
  const half = Math.max(...texts.map(({ text, px }) => estimateTextWidth(text, px) / 2));
  const w = Math.ceil(half * 2) + 48;
  return { x: VIEW_WIDTH / 2 - w / 2, y: 120, w, h: 692 - 120 };
}

/** The run's numbers for the victory and defeat screens: days, score,
 * gathering, wolves, building, and — on a defeat — what killed the
 * player, in plain words. */
export function runStats(world) {
  const p = world.player;
  return {
    day: world.day,
    daysSurvived: p.daysSurvived || 0,
    score: playerScore(world),
    wolvesSlain: p.wolvesSlain || 0,
    woodGathered: p.woodGathered || 0,
    stoneGathered: p.stoneGathered || 0,
    berriesGathered: p.berriesGathered || 0,
    builtCount: p.builtCount || 0,
    trapsTriggered: p.trapsTriggered || 0,
    drinksTaken: p.drinksTaken || 0,
    sleepsTaken: p.sleepsTaken || 0,
    deathCause: world.deathCause || null,
    deathCauseText: world.deathCause ? deathCauseText(world.deathCause) : null,
  };
}

/** Draw one frame of the game world (no HUD) onto the canvas context. */
export function drawWorld(ctx, world, camera) {
  ctx.save();
  ctx.clearRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  drawGround(ctx, world, camera);
  drawPond(ctx, world, camera);
  const drawables = [];
  for (const tree of world.trees) drawables.push({ y: tree.y, draw: () => drawTree(ctx, tree, camera, world.time) });
  for (const rock of world.rocks) drawables.push({ y: rock.y, draw: () => drawRock(ctx, rock, camera) });
  for (const bush of world.bushes) drawables.push({ y: bush.y, draw: () => drawBush(ctx, bush, camera) });
  for (const ore of world.ores || []) drawables.push({ y: ore.y, draw: () => drawOre(ctx, ore, camera) });
  for (const herb of world.herbs || []) drawables.push({ y: herb.y, draw: () => drawHerb(ctx, herb, camera) });
  for (const bench of world.workbenches) drawables.push({ y: bench.y, draw: () => drawWorkbench(ctx, bench, camera) });
  for (const wall of world.walls) drawables.push({ y: wall.y, draw: () => drawWall(ctx, wall, camera) });
  for (const fire of world.fires) drawables.push({ y: fire.y, draw: () => drawCampfire(ctx, fire, camera, world.time) });
  for (const torch of world.torches) drawables.push({ y: torch.y, draw: () => drawTorch(ctx, torch, camera, world.time) });
  for (const tower of world.watchtowers || []) drawables.push({ y: tower.y, draw: () => drawWatchtower(ctx, tower, camera) });
  for (const trap of world.traps || []) drawables.push({ y: trap.y, draw: () => drawTrap(ctx, trap, camera) });
  for (const farm of world.farms || []) drawables.push({ y: farm.y, draw: () => drawFarm(ctx, farm, camera, world.time) });
  for (const wh of world.warehouses || []) drawables.push({ y: wh.y, draw: () => drawWarehouse(ctx, wh, camera) });
  if (world.beacon) drawables.push({ y: world.beacon.y, draw: () => drawBeacon(ctx, world.beacon, camera, world.time) });
  for (const wolf of world.wolves) drawables.push({ y: wolf.y, draw: () => drawWolf(ctx, wolf, camera, world) });
  if (world.boss) drawables.push({ y: world.boss.y, draw: () => drawBoss(ctx, world.boss, camera, world) });
  drawables.push({ y: world.player.y, draw: () => drawPlayer(ctx, world, camera) });
  drawables.sort((a, b) => a.y - b.y);
  for (const item of drawables) item.draw();
  drawProjectiles(ctx, world, camera);
  drawParticles(ctx, world, camera);
  drawFloaters(ctx, world, camera);
  drawNoiseRings(ctx, world, camera);
  drawFishingProgress(ctx, world, camera);
  drawNightLight(ctx, world, camera);
  if (stormActive(world)) drawRain(ctx, world, camera);
  // v13: the world labels (CAMPFIRE, POND) are drawn LAST — after the
  // night light and the rain — so no drawable and no darkness can cover
  // them (the B1/B3 fix). Each carries its own scrim pill.
  drawFireLabels(ctx, world, camera);
  drawPondLabel(ctx, world, camera);
  drawBeaconAttackArrow(ctx, world, camera);
  drawWatchtowerIndicators(ctx, world, camera);
  ctx.restore();
}

/** Off-screen beacon-under-attack indicator: when the beacon took damage
 * recently and sits outside the current view, a red arrow at the screen edge
 * points at it. The flag is stamped the same tick the damage lands, so the
 * warning appears within one simulation step. */
function drawBeaconAttackArrow(ctx, world, camera) {
  const beacon = world.beacon;
  if (!beacon || !beaconUnderAttack(world)) return;
  const bx = beacon.x - camera.x;
  const by = beacon.y - camera.y;
  if (bx > 40 && bx < VIEW_WIDTH - 40 && by > 40 && by < VIEW_HEIGHT - 40) return; // on screen already
  const cx = VIEW_WIDTH / 2;
  const cy = VIEW_HEIGHT / 2;
  const dx = bx - cx;
  const dy = by - cy;
  const len = Math.hypot(dx, dy) || 1;
  const ex = cx + (dx / len) * (Math.min(VIEW_WIDTH, VIEW_HEIGHT) / 2 - 60);
  const ey = cy + (dy / len) * (Math.min(VIEW_WIDTH, VIEW_HEIGHT) / 2 - 60);
  const angle = Math.atan2(dy, dx);
  ctx.save();
  ctx.translate(ex, ey);
  ctx.rotate(angle);
  ctx.fillStyle = C.EMBER;
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(-10, -12);
  ctx.lineTo(-10, 12);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = C.EMBER;
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('⚠ BEACON UNDER ATTACK', ex, ey + 34);
}

/** Ashstorm rain: diagonal streaks across the whole view, animated by time. */
function drawRain(ctx, world, camera) {
  ctx.save();
  ctx.strokeStyle = rgba(C.STEEL_BLUE, 0.42);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 80; i += 1) {
    const x = ((i * 173 + world.time * 260) % (VIEW_WIDTH + 60)) - 30;
    const y = ((i * 97 + world.time * 430) % (VIEW_HEIGHT + 60)) - 30;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 9, y + 22);
  }
  ctx.stroke();
  ctx.restore();
}

function drawGround(ctx, world, camera) {
  // v14: dusk forest floor — deep olive base with three seeded variants
  // (art-synthesis: low interior contrast, detail at 2x2 scale, light
  // upper-left). Variant patches cluster via low-frequency seeded
  // placement, never a checkerboard; small tan specks read as worn dirt.
  ctx.fillStyle = C.DEEP_FOLIAGE;
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  // Zone tints (v10): the Mire is murky olive-brown, Frost Ridge is cold
  // grey-blue, the deep Mire carries the poison fog's green haze. The
  // tints are rectangles in world space, so they never move.
  const mireX = ZONES.mireMinX - camera.x;
  const mireY = -camera.y;
  ctx.fillStyle = rgba(C.DEEP_FOLIAGE, 0.55);
  ctx.fillRect(mireX, mireY, WORLD_WIDTH - ZONES.mireMinX, ZONES.mireMaxY);
  ctx.fillStyle = rgba(C.STEEL, 0.55);
  ctx.fillRect(-camera.x, ZONES.ridgeMinY - camera.y, WORLD_WIDTH, WORLD_HEIGHT - ZONES.ridgeMinY);
  ctx.fillStyle = rgba(C.OLIVE, 0.28);
  ctx.fillRect(ZONES.poisonMinX - camera.x, -camera.y, WORLD_WIDTH - ZONES.poisonMinX, ZONES.mireMaxY);
  // Zone labels, drawn where the zone reads on screen.
  ctx.fillStyle = rgba(C.CREAM, 0.75);
  ctx.font = 'bold 22px Georgia, serif';
  ctx.textAlign = 'center';
  const mireLabelX = (ZONES.mireMinX + WORLD_WIDTH) / 2 - camera.x;
  const mireLabelY = 120 - camera.y;
  if (mireLabelX > 0 && mireLabelX < VIEW_WIDTH && mireLabelY > 0 && mireLabelY < VIEW_HEIGHT) {
    ctx.fillText('— THE MIRE —', mireLabelX, mireLabelY);
    ctx.font = '13px sans-serif';
    ctx.fillText('fish · herbs · poison fog in the deep east', mireLabelX, mireLabelY + 20);
    ctx.font = 'bold 22px Georgia, serif';
  }
  const ridgeLabelX = WORLD_WIDTH / 2 - camera.x;
  const ridgeLabelY = ZONES.ridgeMinY + 60 - camera.y;
  if (ridgeLabelX > 0 && ridgeLabelX < VIEW_WIDTH && ridgeLabelY > 0 && ridgeLabelY < VIEW_HEIGHT) {
    ctx.fillText('— FROST RIDGE —', ridgeLabelX, ridgeLabelY);
    ctx.font = '13px sans-serif';
    ctx.fillText('stone · ore · cold', ridgeLabelX, ridgeLabelY + 20);
    ctx.font = 'bold 22px Georgia, serif';
  }
  // Ground variants: three muted patches, seeded so they never jump
  // around. Low-frequency clusters, never a checkerboard. Small tan
  // specks are worn dirt, not flat blobs.
  const variants = [C.FOLIAGE, C.DARK_OLIVE, C.MOSS];
  const random = makeSeededRandom(world.seed * 31 + 5);
  for (let i = 0; i < 90; i += 1) {
    const x = random() * WORLD_WIDTH;
    const y = random() * WORLD_HEIGHT;
    if (x < camera.x - 60 || x > camera.x + VIEW_WIDTH + 60) continue;
    if (y < camera.y - 60 || y > camera.y + VIEW_HEIGHT + 60) continue;
    ctx.fillStyle = variants[Math.floor(random() * variants.length)];
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.ellipse(x - camera.x, y - camera.y, 12 + random() * 16, 8 + random() * 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const dirtRandom = makeSeededRandom(world.seed * 31 + 6);
  for (let i = 0; i < 40; i += 1) {
    const x = dirtRandom() * WORLD_WIDTH;
    const y = dirtRandom() * WORLD_HEIGHT;
    if (x < camera.x - 60 || x > camera.x + VIEW_WIDTH + 60) continue;
    if (y < camera.y - 60 || y > camera.y + VIEW_HEIGHT + 60) continue;
    ctx.fillStyle = C.TAN;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.ellipse(x - camera.x, y - camera.y, 5 + dirtRandom() * 6, 4 + dirtRandom() * 3, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Grass tufts, seeded so they never jump around.
  const tuftRandom = makeSeededRandom(world.seed * 7 + 11);
  ctx.strokeStyle = C.MOSS;
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 140; i += 1) {
    const x = tuftRandom() * WORLD_WIDTH;
    const y = tuftRandom() * WORLD_HEIGHT;
    if (x < camera.x - 10 || x > camera.x + VIEW_WIDTH + 10) continue;
    if (y < camera.y - 10 || y > camera.y + VIEW_HEIGHT + 10) continue;
    const sx = x - camera.x;
    const sy = y - camera.y;
    // v13: the tufts sway with sin(time) — a pure function of world
    // time and the tuft's x, so the sway is deterministic frame to frame.
    const sway = Math.sin(world.time * 1.2 + x * 0.05) * 2;
    ctx.beginPath();
    ctx.moveTo(sx - 4, sy);
    ctx.lineTo(sx - 5 + sway, sy - 6);
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + sway, sy - 8);
    ctx.moveTo(sx + 4, sy);
    ctx.lineTo(sx + 5 + sway, sy - 6);
    ctx.stroke();
  }
}


function drawPond(ctx, world, camera) {
  const pond = world.pond;
  const x = pond.x - camera.x;
  const y = pond.y - camera.y;
  const ry = pond.ry;
  ctx.fillStyle = C.DEEP_NIGHT;
  ctx.beginPath();
  ctx.ellipse(x, y, pond.radius, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.STEEL_BLUE;
  ctx.beginPath();
  ctx.ellipse(x - 18, y - 8, pond.radius * 0.7, ry * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  // v14: a pale rim so the water's edge reads against the dark floor.
  ctx.strokeStyle = C.STEEL_BLUE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y, pond.radius, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  // Fish in the pond: one silhouette per fish in stock, drifting on
  // deterministic time-based paths — visual only, never gameplay.
  const stock = pond.fishStock || 0;
  ctx.fillStyle = C.CREAM;
  for (let i = 0; i < stock; i += 1) {
    const t = world.time * 0.25 + i * 2.1;
    const fx = x + Math.cos(t) * pond.radius * 0.55;
    const fy = y + Math.sin(t * 1.3) * ry * 0.5;
    ctx.beginPath();
    ctx.ellipse(fx, fy, 9, 4, Math.sin(t) * 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx - 8, fy);
    ctx.lineTo(fx - 14, fy - 4);
    ctx.lineTo(fx - 14, fy + 4);
    ctx.closePath();
    ctx.fill();
  }
  // The shoreline interaction zone: a bright dashed ring while the player
  // stands close enough to fish, so the 48px band reads at a glance.
  if (isNearShore(world, world.player.x, world.player.y)) {
    ctx.strokeStyle = C.GOLD;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.ellipse(x, y, pond.radius, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // v13: the label moved out — drawPondLabel draws it last (after the
  // night light), so the dark and the drawables can no longer cover it
  // (the B3 fix). The rect itself is unchanged (pondLabelRect).
}

/** The POND label, drawn last (v13, the B3 fix): a scrim pill behind the
 * text, measured from the text, so it reads at night and no rock or tree
 * shadow can cover its tail. */
function drawPondLabel(ctx, world, camera) {
  const label = pondLabelRect(world, camera);
  ctx.fillStyle = rgba(C.PANEL_DEEP, 0.55);
  ctx.beginPath();
  ctx.roundRect(label.x - 6, label.y - 2, label.w + 12, label.h + 4, 6);
  ctx.fill();
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 15px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label.text, label.cx, label.cy);
}

/** The CAMPFIRE labels, drawn last (v13, the B1 fix): one scrim pill per
 * fire, measured from the text, so a bush drawn after the fire can no
 * longer eat the tail of the word. The fuel bar stays in drawCampfire. */
function drawFireLabels(ctx, world, camera) {
  for (const fire of world.fires) {
    const label = fireLabelRect(world, camera, fire);
    ctx.fillStyle = rgba(C.PANEL_DEEP, 0.55);
    ctx.beginPath();
    ctx.roundRect(label.x - 6, label.y - 2, label.w + 12, label.h + 4, 6);
    ctx.fill();
    ctx.fillStyle = isFireLit(fire) ? C.CREAM : C.STEEL_BLUE;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label.text, label.cx, label.cy);
  }
}

/** The fishing cast progress: a bar over the player while a cast runs. */
function drawFishingProgress(ctx, world, camera) {
  const fishing = world.fishing;
  if (!fishing || !fishing.active) return;
  const p = world.player;
  const x = p.x - camera.x;
  const y = p.y - camera.y;
  const ratio = Math.min(1, fishing.elapsed / FISHING.castSeconds);
  ctx.fillStyle = C.OUTLINE;
  ctx.fillRect(x - 30, y - 52, 60, 7);
  ctx.fillStyle = C.STEEL_BLUE;
  ctx.fillRect(x - 30, y - 52, 60 * ratio, 7);
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`🎣 ${fishing.elapsed.toFixed(1)}s / ${FISHING.castSeconds}s`, x, y - 58);
}

/** v13: the gather hit flash, 0..1 — flash is set to 0.15 on a hit and
 * decays in regrowNodes (the hash reads hitsLeft, never flash). The
 * caller pops the node by 1 + 0.12*flash and whites it out at peak. */
function nodeHitFlash(node) {
  return Math.max(0, node.flash || 0) / 0.15;
}

/** v13: the hit flash overlay — a white bloom over the node while its
 * flash is up, fading with it. */
function drawHitFlash(ctx, x, y, rx, ry, flash) {
  if (flash <= 0) return;
  ctx.fillStyle = rgba(C.CREAM, Math.min(0.85, flash));
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawTree(ctx, tree, camera, time) {
  if (tree.hitsLeft <= 0) {
    // A felled tree leaves a stump until it regrows.
    ctx.fillStyle = C.TIMBER;
    ctx.beginPath();
    ctx.arc(tree.x - camera.x, tree.y - camera.y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.DARK_OLIVE;
    ctx.beginPath();
    ctx.arc(tree.x - camera.x, tree.y - camera.y, 6, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const x = tree.x - camera.x;
  const y = tree.y - camera.y;
  const sway = Math.sin(time * 1.2 + tree.sway) * 3;
  // v13: the gather hit flash — a scale pop around the trunk base plus
  // a white bloom over the canopy at peak.
  const flash = nodeHitFlash(tree);
  const pop = 1 + 0.12 * flash;
  const s = tree.size;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.translate(-x, -y);
  // v14: a pine, not a lollipop — three stacked tiers, darkest at the
  // bottom, a light edge catching the upper-left of each tier. Same
  // footprint as the old canopy (trunk + canopy radius ~size).
  const tier = (apexY, baseY, halfW, colour) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(x + sway, apexY);
    ctx.lineTo(x + sway + halfW, baseY);
    ctx.lineTo(x + sway - halfW, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.OUTLINE;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.strokeStyle = C.OLIVE;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + sway, apexY);
    ctx.lineTo(x + sway - halfW, baseY);
    ctx.stroke();
  };
  ctx.fillStyle = C.UMBER;
  ctx.fillRect(x - 5, y - 6, 10, 22);
  tier(y - 10 - s, y - 4, s * 1.1, C.DEEP_FOLIAGE);
  tier(y - 14 - s * 1.35, y - 8 - s * 0.55, s * 0.85, C.FOLIAGE);
  tier(y - 18 - s * 1.7, y - 12 - s * 0.9, s * 0.6, C.MOSS);
  ctx.restore();
  drawHitFlash(ctx, x + sway, y - 26, s + 4, s, flash);
  if (tree.hitsLeft < tree.maxHits) {
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${tree.hitsLeft}/${tree.maxHits}`, x, y - 52);
  }
}


function drawRock(ctx, rock, camera) {
  if (rock.hitsLeft <= 0) return;
  const x = rock.x - camera.x;
  const y = rock.y - camera.y;
  // v13: the gather hit flash (see drawTree).
  const flash = nodeHitFlash(rock);
  const pop = 1 + 0.12 * flash;
  // v14: a ground shadow, then the faceted rock with a dark outline.
  // The body is dark teal, the lit facet small and upper-left only, so
  // the rock reads as a rock and not a tent.
  ctx.fillStyle = rgba(C.OUTLINE, 0.3);
  ctx.beginPath();
  ctx.ellipse(x, y + 8, rock.size, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.translate(-x, -y);
  ctx.fillStyle = C.DARK_TEAL;
  ctx.beginPath();
  ctx.moveTo(x - rock.size, y + 8);
  ctx.lineTo(x - rock.size * 0.6, y - rock.size * 0.9);
  ctx.lineTo(x + rock.size * 0.5, y - rock.size);
  ctx.lineTo(x + rock.size, y + 6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = C.GREY;
  ctx.beginPath();
  ctx.moveTo(x - rock.size * 0.6, y - rock.size * 0.9);
  ctx.lineTo(x + rock.size * 0.1, y - rock.size);
  ctx.lineTo(x - rock.size * 0.1, y - rock.size * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  drawHitFlash(ctx, x, y - rock.size * 0.4, rock.size, rock.size * 0.7, flash);
}

function drawBush(ctx, bush, camera) {
  if (bush.hitsLeft <= 0) return;
  const x = bush.x - camera.x;
  const y = bush.y - camera.y;
  // v13: the gather hit flash (see drawTree).
  const flash = nodeHitFlash(bush);
  const pop = 1 + 0.12 * flash;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.translate(-x, -y);
  // v14: side puffs first (darker), then the main crown with its
  // outline — the stroke must not cross the side puffs.
  ctx.fillStyle = C.DEEP_FOLIAGE;
  ctx.beginPath();
  ctx.arc(x - 10, y + 4, bush.size * 0.6, 0, Math.PI * 2);
  ctx.arc(x + 10, y + 4, bush.size * 0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.FOLIAGE;
  ctx.beginPath();
  ctx.arc(x, y, bush.size + 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (bush.berries > 0) {
    ctx.fillStyle = C.EMBER;
    for (let i = 0; i < bush.berries * 2; i += 1) {
      const angle = (i / (bush.berries * 2)) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(angle) * (bush.size * 0.55), y + Math.sin(angle) * (bush.size * 0.4) - 2, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  drawHitFlash(ctx, x, y, bush.size + 6, bush.size * 0.8, flash);
}

/** An ore deposit (Frost Ridge): a gold-veined rock. Mined with any axe. */
function drawOre(ctx, ore, camera) {
  if (ore.hitsLeft <= 0) return;
  const x = ore.x - camera.x;
  const y = ore.y - camera.y;
  // v13: the gather hit flash (see drawTree).
  const flash = nodeHitFlash(ore);
  const pop = 1 + 0.12 * flash;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.translate(-x, -y);
  ctx.fillStyle = C.GREY;
  ctx.beginPath();
  ctx.moveTo(x - ore.size, y + 8);
  ctx.lineTo(x - ore.size * 0.6, y - ore.size * 0.9);
  ctx.lineTo(x + ore.size * 0.5, y - ore.size);
  ctx.lineTo(x + ore.size, y + 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = C.GOLD;
  ctx.beginPath();
  ctx.arc(x - 4, y - ore.size * 0.4, 3, 0, Math.PI * 2);
  ctx.arc(x + 6, y - ore.size * 0.2, 2.4, 0, Math.PI * 2);
  ctx.arc(x + 1, y - ore.size * 0.7, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.GOLD;
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ORE', x, y - ore.size - 6);
  ctx.restore();
  drawHitFlash(ctx, x, y - ore.size * 0.4, ore.size, ore.size * 0.7, flash);
}

/** A herb bush (the Mire): small green fronds with pale flowers. */
function drawHerb(ctx, herb, camera) {
  if (herb.hitsLeft <= 0) return;
  const x = herb.x - camera.x;
  const y = herb.y - camera.y;
  // v13: the gather hit flash (see drawTree).
  const flash = nodeHitFlash(herb);
  const pop = 1 + 0.12 * flash;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.translate(-x, -y);
  ctx.strokeStyle = C.OLIVE;
  ctx.lineWidth = 2;
  for (let i = -1; i <= 1; i += 1) {
    ctx.beginPath();
    ctx.moveTo(x + i * 8, y + 6);
    ctx.lineTo(x + i * 10, y - herb.size);
    ctx.stroke();
  }
  ctx.fillStyle = C.CREAM;
  ctx.beginPath();
  ctx.arc(x - 8, y - herb.size + 2, 3, 0, Math.PI * 2);
  ctx.arc(x + 8, y - herb.size + 2, 3, 0, Math.PI * 2);
  ctx.arc(x, y - herb.size - 2, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  drawHitFlash(ctx, x, y - herb.size / 2, 12, herb.size * 0.7, flash);
}

/** A watchtower: a tall timber post with a platform and a brazier. */
function drawWatchtower(ctx, tower, camera) {
  const x = tower.x - camera.x;
  const y = tower.y - camera.y;
  ctx.fillStyle = C.TIMBER;
  ctx.fillRect(x - 4, y - 44, 8, 44);
  ctx.fillStyle = C.TIMBER;
  ctx.fillRect(x - 18, y - 50, 36, 8);
  ctx.fillStyle = C.TIMBER;
  ctx.fillRect(x - 14, y - 58, 28, 8);
  ctx.fillStyle = C.GOLD;
  ctx.beginPath();
  ctx.arc(x, y - 62, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('WATCHTOWER', x, y + 16);
}

/** A trap: an armed trap shows iron spikes; a spent one is a bare pit. */
function drawTrap(ctx, trap, camera) {
  const x = trap.x - camera.x;
  const y = trap.y - camera.y;
  ctx.fillStyle = C.DARK_MAROON;
  ctx.beginPath();
  ctx.ellipse(x, y, 18, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  if (trap.armed) {
    ctx.strokeStyle = C.GREY;
    ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(x + i * 10, y + 4);
      ctx.lineTo(x + i * 10, y - 8);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = C.GREY;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SPENT — press 0 to rearm', x, y - 12);
  }
}

/** A warehouse: a timber storehouse with a plank roof and a crate. */
function drawWarehouse(ctx, wh, camera) {
  const x = wh.x - camera.x;
  const y = wh.y - camera.y;
  ctx.fillStyle = C.TIMBER;
  ctx.fillRect(x - 26, y - 26, 52, 30);
  ctx.fillStyle = C.DARK_OLIVE;
  ctx.beginPath();
  ctx.moveTo(x - 30, y - 26);
  ctx.lineTo(x, y - 44);
  ctx.lineTo(x + 30, y - 26);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = C.TIMBER;
  ctx.fillRect(x - 8, y - 14, 16, 18);
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('WAREHOUSE', x, y + 18);
}

/** A farm plot: tilled soil, sprouts while growing, red berries when ready. */
function drawFarm(ctx, farm, camera, time) {
  const x = farm.x - camera.x;
  const y = farm.y - camera.y;
  ctx.fillStyle = C.DARK_OLIVE;
  ctx.fillRect(x - 24, y - 10, 48, 20);
  ctx.fillStyle = C.TIMBER;
  for (let i = 0; i < 3; i += 1) ctx.fillRect(x - 24, y - 8 + i * 7, 48, 2);
  if (farm.planted && !farm.ready) {
    ctx.strokeStyle = C.OLIVE;
    ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(x + i * 12, y);
      ctx.lineTo(x + i * 12, y - 10);
      ctx.stroke();
    }
  } else if (farm.ready) {
    ctx.fillStyle = C.EMBER;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.arc(x + i * 12, y - 6, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('READY — press U', x, y - 16);
  } else {
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('EMPTY — press U to plant', x, y - 16);
  }
}

function drawWorkbench(ctx, bench, camera) {
  const x = bench.x - camera.x;
  const y = bench.y - camera.y;
  ctx.fillStyle = C.TIMBER;
  ctx.fillRect(x - 26, y - 8, 52, 12);
  ctx.fillStyle = C.TIMBER;
  ctx.fillRect(x - 26, y - 12, 52, 8);
  ctx.fillStyle = C.DARK_OLIVE;
  ctx.fillRect(x - 22, y + 4, 6, 14);
  ctx.fillRect(x + 16, y + 4, 6, 14);
  ctx.fillStyle = C.GOLD;
  ctx.beginPath();
  ctx.arc(x + 14, y - 16, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  // v10: the bench tier reads on the bench (T1 / T2 / T3).
  ctx.fillText(`WORKBENCH T${bench.tier || 1}`, x, y + 34);
}

function drawWall(ctx, wall, camera) {
  const x = wall.x - camera.x;
  const y = wall.y - camera.y;
  ctx.fillStyle = C.TIMBER;
  ctx.fillRect(x - 24, y - 22, 48, 34);
  ctx.fillStyle = C.TIMBER;
  for (let i = 0; i < 4; i += 1) ctx.fillRect(x - 24 + i * 12, y - 22, 3, 34);
  if (wall.reinforced) {
    // Stone-bound timber: a grey cap and iron straps, so a reinforced wall
    // reads at a glance even in the dark.
    ctx.fillStyle = C.GREY;
    ctx.fillRect(x - 24, y - 22, 48, 5);
    ctx.fillStyle = C.GREY;
    ctx.fillRect(x - 16, y - 22, 4, 34);
    ctx.fillRect(x + 12, y - 22, 4, 34);
  } else {
    ctx.fillStyle = C.DARK_OLIVE;
    ctx.fillRect(x - 24, y - 22, 48, 5);
  }
  const ratio = wall.health / wall.maxHealth;
  ctx.fillStyle = C.OUTLINE;
  ctx.fillRect(x - 24, y - 30, 48, 5);
  ctx.fillStyle = wall.reinforced ? C.STEEL_BLUE : (ratio > 0.5 ? C.OLIVE : C.EMBER);
  ctx.fillRect(x - 24, y - 30, 48 * ratio, 5);
  if (wall.flash > 0) {
    // Hit flash: the wall blinks white for a beat while a wolf chews it.
    ctx.fillStyle = rgba(C.CREAM, 0.65);
    ctx.fillRect(x - 24, y - 22, 48, 34);
  }
}

/** The signal beacon: a stone-ringed tripod tower with a brazier. When lit it
 * burns tall and bright; when the signal completes, a beam of light climbs
 * into the sky. Fuel, structure and signal progress all read as bars. */
function drawBeacon(ctx, beacon, camera, time) {
  const x = beacon.x - camera.x;
  const y = beacon.y - camera.y;
  const lit = isBeaconLit(beacon);
  const flicker = lit ? Math.sin(time * 9 + beacon.x) * 2.5 + Math.sin(time * 13) * 2 : 0;
  if (beacon.signalDone) {
    // The signal: a beam of light climbing out of the dark.
    const beam = ctx.createLinearGradient(x, y - 58, x, y - 320);
    beam.addColorStop(0, rgba(C.GOLD, 0.55));
    beam.addColorStop(1, rgba(C.GOLD, 0));
    ctx.fillStyle = beam;
    ctx.fillRect(x - 7, y - 320, 14, 262);
  }
  // Stone ring at the base.
  ctx.fillStyle = C.GREY;
  for (let i = 0; i < 7; i += 1) {
    const angle = (i / 7) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * 24, y + Math.sin(angle) * 15, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Wooden tripod legs.
  ctx.strokeStyle = C.TIMBER;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x - 22, y + 10);
  ctx.lineTo(x, y - 44);
  ctx.moveTo(x + 22, y + 10);
  ctx.lineTo(x, y - 44);
  ctx.moveTo(x, y + 12);
  ctx.lineTo(x, y - 44);
  ctx.stroke();
  // Brazier bowl.
  ctx.fillStyle = C.PANEL_DEEP;
  ctx.beginPath();
  ctx.arc(x, y - 44, 15, 0, Math.PI);
  ctx.fill();
  ctx.fillRect(x - 15, y - 46, 30, 4);
  if (lit) {
    // A tall signal flame, brighter than a campfire.
    ctx.fillStyle = C.EMBER;
    ctx.beginPath();
    ctx.moveTo(x - 13, y - 44);
    ctx.quadraticCurveTo(x - 8, y - 74 - flicker, x, y - 80 - flicker);
    ctx.quadraticCurveTo(x + 8, y - 74 - flicker, x + 13, y - 44);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.GOLD;
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 44);
    ctx.quadraticCurveTo(x - 4, y - 62 - flicker, x, y - 66 - flicker);
    ctx.quadraticCurveTo(x + 4, y - 62 - flicker, x + 7, y - 44);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.strokeStyle = rgba(C.GREY, 0.5);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 48);
    ctx.quadraticCurveTo(x + 4, y - 60, x - 2, y - 70);
    ctx.stroke();
  }
  // Structure bar (top), fuel bar (middle, while lit), signal bar (bottom).
  const hpRatio = beacon.health / beacon.maxHealth;
  ctx.fillStyle = C.OUTLINE;
  ctx.fillRect(x - 26, y - 96, 52, 5);
  ctx.fillStyle = hpRatio > 0.5 ? C.OLIVE : C.EMBER;
  ctx.fillRect(x - 26, y - 96, 52 * hpRatio, 5);
  if (lit) {
    const fuelRatio = Math.max(0, beacon.fuel / beacon.maxFuel);
    ctx.fillStyle = C.OUTLINE;
    ctx.fillRect(x - 26, y - 89, 52, 5);
    ctx.fillStyle = fuelRatio > 0.35 ? C.GOLD : C.BURNT;
    ctx.fillRect(x - 26, y - 89, 52 * fuelRatio, 5);
    const sigRatio = Math.min(1, beacon.signal / BEACON.signalSeconds);
    ctx.fillStyle = C.OUTLINE;
    ctx.fillRect(x - 26, y - 82, 52, 5);
    ctx.fillStyle = beacon.signalDone ? C.GOLD : C.STEEL_BLUE;
    ctx.fillRect(x - 26, y - 82, 52 * sigRatio, 5);
  }
  if (beacon.flash > 0) {
    ctx.fillStyle = rgba(C.CREAM, 0.65);
    ctx.fillRect(x - 26, y - 58, 52, 70);
  }
  ctx.fillStyle = beacon.signalDone ? C.GOLD : (lit ? C.CREAM : C.STEEL_BLUE);
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(beacon.signalDone ? 'BEACON — SIGNAL SENT!' : (lit ? 'BEACON' : 'BEACON (UNLIT)'), x, y + 34);
}

function drawCampfire(ctx, fire, camera, time) {
  const x = fire.x - camera.x;
  const y = fire.y - camera.y;
  const lit = isFireLit(fire);
  const flicker = lit ? Math.sin(time * 9 + fire.x) * 2 + Math.sin(time * 13) * 1.5 : 0;
  ctx.fillStyle = C.GREY;
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * 15, y + Math.sin(angle) * 10, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.OUTLINE;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // v14: crossed logs under the flame.
  ctx.strokeStyle = C.TIMBER;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x - 10, y + 4);
  ctx.lineTo(x + 10, y - 2);
  ctx.moveTo(x + 10, y + 4);
  ctx.lineTo(x - 10, y - 2);
  ctx.stroke();
  if (lit) {
    ctx.fillStyle = C.EMBER;
    ctx.beginPath();
    ctx.moveTo(x - 11, y + 4);
    ctx.quadraticCurveTo(x - 6, y - 22 - flicker, x, y - 26 - flicker);
    ctx.quadraticCurveTo(x + 6, y - 22 - flicker, x + 11, y + 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.GOLD;
    ctx.beginPath();
    ctx.moveTo(x - 6, y + 4);
    ctx.quadraticCurveTo(x - 3, y - 12 - flicker, x, y - 15 - flicker);
    ctx.quadraticCurveTo(x + 3, y - 12 - flicker, x + 6, y + 4);
    ctx.closePath();
    ctx.fill();
    // v14: the cream core — the brightest thing on screen.
    ctx.fillStyle = C.CREAM;
    ctx.beginPath();
    ctx.moveTo(x - 3, y + 4);
    ctx.quadraticCurveTo(x - 1.5, y - 6 - flicker, x, y - 8 - flicker);
    ctx.quadraticCurveTo(x + 1.5, y - 6 - flicker, x + 3, y + 4);
    ctx.closePath();
    ctx.fill();
  } else {
    // Burned out: cold stones and a thin wisp of smoke, no flame.
    ctx.strokeStyle = rgba(C.GREY, 0.5);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.quadraticCurveTo(x + 4, y - 16, x - 2, y - 26);
    ctx.stroke();
  }
  if (isFireSheltered(fire)) {
    // Storm shelter: a lean-to roof over the fire — two poles and a tarp,
    // so a sheltered fire reads at a glance even in the dark.
    ctx.strokeStyle = C.DARK_OLIVE;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 34, y + 12);
    ctx.lineTo(x, y - 40);
    ctx.lineTo(x + 34, y + 12);
    ctx.stroke();
    ctx.fillStyle = C.TIMBER;
    ctx.beginPath();
    ctx.moveTo(x - 36, y - 34);
    ctx.lineTo(x, y - 46);
    ctx.lineTo(x + 36, y - 34);
    ctx.lineTo(x + 30, y - 26);
    ctx.lineTo(x, y - 36);
    ctx.lineTo(x - 30, y - 26);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SHELTER', x, y - 52);
  }
  // Fuel bar above the fire, so a dying fire reads at a glance.
  const fuelRatio = Math.max(0, fire.fuel / fire.maxFuel);
  ctx.fillStyle = C.OUTLINE;
  ctx.fillRect(x - 24, y - 44, 48, 5);
  ctx.fillStyle = fuelRatio > 0.35 ? C.GOLD : C.BURNT;
  ctx.fillRect(x - 24, y - 44, 48 * fuelRatio, 5);
  // v13: the label moved out — drawFireLabels draws it last (after the
  // night light), so a bush can no longer eat the tail of the word
  // (the B1 fix). The embers below are render-side and deterministic:
  // 5 orange sparks on a fixed cycle, always visible in a screenshot.
  if (lit) {
    for (let i = 0; i < 5; i += 1) {
      const cycle = (time * 0.5 + i * 0.2) % 1;
      const ex = x + Math.sin(time * 2 + i * 2.1) * 6;
      const ey = y - 6 - cycle * 36;
      ctx.fillStyle = rgba(C.EMBER, 1 - cycle);
      ctx.beginPath();
      ctx.arc(ex, ey, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawTorch(ctx, torch, camera, time) {
  if (!isTorchLit(torch)) return; // A spent torch is removed by the world; never draw a dead one.
  const x = torch.x - camera.x;
  const y = torch.y - camera.y;
  ctx.fillStyle = C.TIMBER;
  ctx.fillRect(x - 2, y - 14, 4, 22);
  const flicker = Math.sin(time * 11 + torch.x) * 2;
  ctx.fillStyle = C.EMBER;
  ctx.beginPath();
  ctx.arc(x, y - 18 - flicker * 0.4, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.GOLD;
  ctx.beginPath();
  ctx.arc(x, y - 18 - flicker * 0.4, 3.6, 0, Math.PI * 2);
  ctx.fill();
}

function drawWolf(ctx, wolf, camera, world) {
  const x = wolf.x - camera.x;
  const y = wolf.y - camera.y;
  const night = isNight(world);
  const isAsh = wolf.variant === 'ashfang';
  const isElite = wolf.variant === 'elite';
  const isSpitter = wolf.variant === 'spitter';
  const isBurrower = wolf.variant === 'burrower';
  const scale = isAsh ? 1.4 : isElite ? 1.2 : 1;
  // v15: an investigating wolf carries a gold "?" — it heard something
  // and is looking for it. Drawn first so the mark is never hidden by
  // the body, and drawn for burrowers too (above their dirt trail).
  if (wolf.state === 'investigate') {
    ctx.save();
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = INVESTIGATE_MARK_COLOUR;
    ctx.fillText('?', x, y - 30);
    ctx.restore();
  }
  // A burrowed burrower is underground: only a faint dirt trail shows.
  // The warning mound is drawn at the EMERGENCE point, not on the wolf.
  if (isBurrower && wolf.state === 'burrow') {
    ctx.fillStyle = rgba(C.TIMBER, 0.55);
    ctx.beginPath();
    ctx.ellipse(x, y, 14, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (isBurrower && wolf.state === 'warning') {
    const ex = wolf.emergeX - camera.x;
    const ey = wolf.emergeY - camera.y;
    const pulse = 0.35 + 0.25 * Math.sin(world.time * 16);
    ctx.fillStyle = rgba(C.EMBER, pulse);
    ctx.beginPath();
    ctx.arc(ex, ey, BURROWER.emergenceRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(C.EMBER, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = C.EMBER;
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', ex, ey - BURROWER.emergenceRadius - 6);
    // The burrower itself is still underground, under the mound.
    ctx.fillStyle = rgba(C.TIMBER, 0.8);
    ctx.beginPath();
    ctx.ellipse(ex, ey, 12, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // The windup telegraph (v9): a pulsing red wedge along the committed
  // attack direction, so the strike reads before it lands. The wedge is
  // the attack itself — same direction, same 140px reach — not decoration.
  // A spitter's windup is a LINE, not a wedge: the projectile flies
  // straight, and the line is the shot.
  if (wolf.state === 'windup') {
    const pulse = 0.30 + 0.22 * Math.sin(world.time * 14);
    if (isSpitter) {
      ctx.strokeStyle = rgba(C.OLIVE, pulse + 0.3);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(wolf.attackDir || 0) * SPITTER.range, y + Math.sin(wolf.attackDir || 0) * SPITTER.range);
      ctx.stroke();
    } else {
      ctx.fillStyle = rgba(C.EMBER, pulse);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, 140, (wolf.attackDir || 0) - 0.42, (wolf.attackDir || 0) + 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(C.EMBER, 0.9);
      ctx.lineWidth = 2;
      ctx.stroke();
      // v13: a dashed ground line along the committed lunge direction —
      // the same 140px reach as the wedge, with an arrowhead at the end.
      const dir = wolf.attackDir || 0;
      const lx = x + Math.cos(dir) * 140;
      const ly = y + Math.sin(dir) * 140;
      ctx.strokeStyle = rgba(C.EMBER, 0.85);
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(lx, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = rgba(C.EMBER, 0.85);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx - Math.cos(dir - 0.5) * 10, ly - Math.sin(dir - 0.5) * 10);
      ctx.lineTo(lx - Math.cos(dir + 0.5) * 10, ly - Math.sin(dir + 0.5) * 10);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = C.EMBER;
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', x, y - 52);
  }
  // The strike: speed lines behind the lunge, along the committed line.
  if (wolf.state === 'strike') {
    ctx.strokeStyle = rgba(C.CREAM, 0.7);
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i += 1) {
      const off = (i - 1) * 10;
      const bx = x - Math.cos(wolf.attackDir || 0) * (26 + i * 8);
      const by = y - Math.sin(wolf.attackDir || 0) * (26 + i * 8) + off;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - Math.cos(wolf.attackDir || 0) * 14, by - Math.sin(wolf.attackDir || 0) * 14);
      ctx.stroke();
    }
  }
  // The recovery: three dizzy stars — the counterattack window, readable
  // at a glance.
  if (wolf.state === 'recovery') {
    ctx.fillStyle = C.GOLD;
    for (let i = 0; i < 3; i += 1) {
      const angle = -Math.PI / 2 + (i - 1) * 0.7;
      ctx.beginPath();
      ctx.arc(x + Math.cos(angle) * 16, y - 30 + Math.sin(angle) * 6, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // v14: shadow as a separate ellipse (art-synthesis), before the body.
  ctx.fillStyle = rgba(C.OUTLINE, 0.3);
  ctx.beginPath();
  ctx.ellipse(x, y + 10, 20 * scale, 5 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  // v13: the hit flash — white at the peak (the first ~2 frames) plus a
  // slight scale pop. The windup body pulses red on the same sin as the
  // wedge, so the telegraph reads on the wolf itself too.
  const hitFlash = Math.max(0, wolf.flash || 0) / 0.2;
  const pop = 1 + 0.12 * hitFlash;
  const windupRed = wolf.state === 'windup' && !isSpitter && Math.sin(world.time * 14) > 0;
  ctx.scale(wolf.facing * scale * pop, scale * pop);
  // v14 body: four legs, a ridged back, an angular head with ears and a
  // tail — one 1px dark outline all sides, light upper-left. Ordinary
  // wolf steel-grey; Ashfang dark maroon with ember eyes (near-black
  // vanished against the night floor); elite dark maroon; spitter olive
  // with a sac; burrower timber. Same footprint as before (body 44x24,
  // head to +32, ears to -20).
  const bodyColour = hitFlash > 0.8 ? C.CREAM
    : windupRed ? C.BURNT
    : wolf.flash > 0 ? C.EMBER : (isAsh ? C.DARK_MAROON : isElite ? C.DARK_MAROON : isSpitter ? C.DEEP_FOLIAGE : isBurrower ? C.TIMBER : C.GREY);
  const ridgeColour = isAsh ? C.MAROON : isElite ? C.BLOOD_DARK : isSpitter ? C.FOLIAGE : isBurrower ? C.DARK_OLIVE : C.DARK_TEAL;
  // Legs (drawn first so the body overlaps their tops). Long enough to
  // stick out below the body, so the animal reads as standing, not
  // floating.
  ctx.fillStyle = C.OUTLINE;
  for (const lx of [-14, -5, 5, 14]) {
    ctx.fillRect(lx - 2, 2, 4, 16);
  }
  // Body.
  ctx.fillStyle = bodyColour;
  ctx.beginPath();
  ctx.ellipse(0, 0, 22, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Belly — a lighter patch low on the body, so the oval keeps its
  // internal structure even in the hit-flash frame.
  const bellyColour = isAsh ? C.MAROON : isElite ? C.MAROON : isSpitter ? C.FOLIAGE : isBurrower ? C.OCHRE : C.SLATE;
  ctx.fillStyle = bellyColour;
  ctx.beginPath();
  ctx.ellipse(1, 5, 13, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Back ridge — a darker stripe along the top.
  ctx.strokeStyle = ridgeColour;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-16, -7);
  ctx.quadraticCurveTo(0, -12, 16, -7);
  ctx.stroke();
  // Head: angular snout, ears, tail — each outlined.
  ctx.fillStyle = bodyColour;
  ctx.beginPath();
  ctx.moveTo(17, -3);
  ctx.lineTo(31, -11);
  ctx.lineTo(33, 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(22, -9);
  ctx.lineTo(26, -21);
  ctx.lineTo(32, -9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-18, -2);
  ctx.lineTo(-26, -9);
  ctx.lineTo(-24, 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (isAsh) {
    // Ember glow behind the eye, so the big one reads in the dark.
    ctx.fillStyle = rgba(C.EMBER, 0.35);
    ctx.beginPath();
    ctx.arc(26, -6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.EMBER;
    ctx.beginPath();
    ctx.arc(26, -6, 3.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (isSpitter) {
    // A swollen green sac: the glob it spits.
    ctx.fillStyle = C.OLIVE;
    ctx.beginPath();
    ctx.arc(10, -10, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.OUTLINE;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = night ? C.EMBER : C.GOLD;
    ctx.beginPath();
    ctx.arc(26, -6, 2.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (isElite) {
    ctx.fillStyle = C.EMBER;
    ctx.beginPath();
    ctx.arc(26, -6, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = night ? C.EMBER : C.GOLD;
    ctx.beginPath();
    ctx.arc(26, -6, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (isAsh) {
    ctx.fillStyle = C.EMBER;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ASHFANG', x, y - 46);
  } else if (isElite) {
    ctx.fillStyle = C.EMBER;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ELITE', x, y - 44);
  } else if (isSpitter) {
    ctx.fillStyle = C.OLIVE;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SPITTER', x, y - 44);
  } else if (isBurrower) {
    ctx.fillStyle = C.OCHRE;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BURROWER', x, y - 44);
  }
  if (wolf.state === 'stalk') {
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', x, y - 26);
  }
  if (wolf.health < wolf.maxHealth) {
    const ratio = Math.max(0, wolf.health / wolf.maxHealth);
    ctx.fillStyle = C.OUTLINE;
    ctx.fillRect(x - 20, y - 34, 40, 5);
    ctx.fillStyle = isAsh ? C.EMBER : C.GOLD;
    ctx.fillRect(x - 20, y - 34, 40 * ratio, 5);
  }
}


/** Ashlord, the Ashen King: a huge ember-crowned figure, twice a wolf's
 * bulk. The heavy windup shows the red wedge; the slam windup shows the
 * 130px ground circle the player must leave; recovery shows dizzy stars. */
function drawBoss(ctx, boss, camera, world) {
  const x = boss.x - camera.x;
  const y = boss.y - camera.y;
  if (boss.state === 'windup' && boss.attackPattern === 'slam') {
    const pulse = 0.30 + 0.22 * Math.sin(world.time * 14);
    const cx = boss.slamX - camera.x;
    const cy = boss.slamY - camera.y;
    ctx.fillStyle = rgba(C.EMBER, pulse);
    ctx.beginPath();
    ctx.arc(cx, cy, ASHLORD.slamRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(C.EMBER, 0.9);
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = C.EMBER;
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', cx, cy - ASHLORD.slamRadius - 8);
  } else if (boss.state === 'windup' && boss.attackPattern === 'heavy') {
    const pulse = 0.30 + 0.22 * Math.sin(world.time * 14);
    ctx.fillStyle = rgba(C.EMBER, pulse);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, 160, (boss.attackDir || 0) - 0.42, (boss.attackDir || 0) + 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(C.EMBER, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    // v13: the dashed ground line along the committed lunge direction —
    // the same 160px reach as the wedge (see drawWolf).
    const dir = boss.attackDir || 0;
    const lx = x + Math.cos(dir) * 160;
    const ly = y + Math.sin(dir) * 160;
    ctx.strokeStyle = rgba(C.EMBER, 0.85);
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(lx, ly);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = rgba(C.EMBER, 0.85);
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx - Math.cos(dir - 0.5) * 10, ly - Math.sin(dir - 0.5) * 10);
    ctx.lineTo(lx - Math.cos(dir + 0.5) * 10, ly - Math.sin(dir + 0.5) * 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.EMBER;
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', x, y - 78);
  }
  if (boss.state === 'strike') {
    ctx.strokeStyle = rgba(C.CREAM, 0.7);
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i += 1) {
      const off = (i - 1) * 14;
      const bx = x - Math.cos(boss.attackDir || 0) * (40 + i * 10);
      const by = y - Math.sin(boss.attackDir || 0) * (40 + i * 10) + off;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - Math.cos(boss.attackDir || 0) * 20, by - Math.sin(boss.attackDir || 0) * 20);
      ctx.stroke();
    }
  }
  if (boss.state === 'recovery') {
    ctx.fillStyle = C.GOLD;
    for (let i = 0; i < 3; i += 1) {
      const angle = -Math.PI / 2 + (i - 1) * 0.7;
      ctx.beginPath();
      ctx.arc(x + Math.cos(angle) * 26, y - 52 + Math.sin(angle) * 8, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // v14: shadow as a separate ellipse (art-synthesis), before the body.
  ctx.fillStyle = rgba(C.OUTLINE, 0.35);
  ctx.beginPath();
  ctx.ellipse(x, y + 16, 40, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  // v13: the hit flash — white at the peak plus a slight scale pop (see
  // drawWolf). The heavy-windup body pulses red on the wedge's sin.
  const hitFlash = Math.max(0, boss.flash || 0) / 0.2;
  const pop = 1 + 0.12 * hitFlash;
  const windupRed = boss.state === 'windup' && boss.attackPattern === 'heavy' && Math.sin(world.time * 14) > 0;
  ctx.scale(boss.facing * pop, pop);
  // v14 body: a hulking ember figure — broad shoulders, bone horns with
  // ember tips, a reaching maw, molten cracks, ember eyes. Dark body with
  // a maroon ember rim; one 1px dark outline all sides. Same footprint
  // as before (body 84x52, maw to +60, horns to -48).
  const bodyColour = hitFlash > 0.8 ? C.CREAM
    : windupRed ? C.BURNT
    : boss.flash > 0 ? C.EMBER : C.DARK_MAROON;
  ctx.fillStyle = bodyColour;
  ctx.beginPath();
  ctx.ellipse(0, 0, 42, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = C.MAROON;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Shoulder plates.
  ctx.fillStyle = bodyColour;
  ctx.beginPath();
  ctx.ellipse(-26, -16, 14, 9, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(26, -16, 14, 9, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Maw / snout.
  ctx.fillStyle = bodyColour;
  ctx.beginPath();
  ctx.moveTo(34, -8);
  ctx.lineTo(58, -24);
  ctx.lineTo(60, 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Horns: bone, curving up from the head.
  ctx.fillStyle = C.TAN;
  ctx.beginPath();
  ctx.moveTo(44, -20);
  ctx.quadraticCurveTo(56, -44, 62, -46);
  ctx.quadraticCurveTo(58, -28, 52, -18);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = C.TAN;
  ctx.beginPath();
  ctx.moveTo(30, -22);
  ctx.quadraticCurveTo(38, -44, 46, -48);
  ctx.quadraticCurveTo(42, -30, 38, -20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Back arm.
  ctx.fillStyle = bodyColour;
  ctx.beginPath();
  ctx.moveTo(-34, -4);
  ctx.lineTo(-56, -14);
  ctx.lineTo(-52, 8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Molten cracks.
  ctx.strokeStyle = C.EMBER;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-20, -8);
  ctx.lineTo(-4, 2);
  ctx.lineTo(12, -6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-8, -18);
  ctx.lineTo(6, -12);
  ctx.lineTo(20, -18);
  ctx.stroke();
  // Ember eyes.
  ctx.fillStyle = rgba(C.EMBER, 0.4);
  ctx.beginPath();
  ctx.arc(48, -12, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.EMBER;
  ctx.beginPath();
  ctx.arc(48, -12, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = C.EMBER;
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ASHLORD', x, y - 72);
  if (boss.health < boss.maxHealth) {
    const ratio = Math.max(0, boss.health / boss.maxHealth);
    ctx.fillStyle = C.OUTLINE;
    ctx.fillRect(x - 40, y - 64, 80, 7);
    ctx.fillStyle = C.EMBER;
    ctx.fillRect(x - 40, y - 64, 80 * ratio, 7);
  }
}


/** Spitter projectiles: green globs in flight. */
function drawProjectiles(ctx, world, camera) {
  for (const pr of world.projectiles || []) {
    const x = pr.x - camera.x;
    const y = pr.y - camera.y;
    ctx.fillStyle = C.OLIVE;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.CREAM;
    ctx.beginPath();
    ctx.arc(x - 2, y - 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Watchtower reveal: off-screen enemies within 650px of a watchtower
 * get a red edge indicator pointing at them. Positions only — never a
 * future decision, and never a weapon-range change. */
function drawWatchtowerIndicators(ctx, world, camera) {
  const revealed = watchtowerRevealed(world);
  if (revealed.length === 0) return;
  const cx = VIEW_WIDTH / 2;
  const cy = VIEW_HEIGHT / 2;
  for (const enemy of revealed) {
    const bx = enemy.x - camera.x;
    const by = enemy.y - camera.y;
    if (bx > 40 && bx < VIEW_WIDTH - 40 && by > 40 && by < VIEW_HEIGHT - 40) continue; // on screen already
    const dx = bx - cx;
    const dy = by - cy;
    const len = Math.hypot(dx, dy) || 1;
    const ex = cx + (dx / len) * (Math.min(VIEW_WIDTH, VIEW_HEIGHT) / 2 - 50);
    const ey = cy + (dy / len) * (Math.min(VIEW_WIDTH, VIEW_HEIGHT) / 2 - 50);
    const angle = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(angle);
    ctx.fillStyle = enemy.variant === 'boss' ? C.GOLD : C.EMBER;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-8, -9);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = enemy.variant === 'boss' ? C.GOLD : C.EMBER;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(enemy.variant === 'boss' ? 'ASHLORD' : 'WOLF', ex, ey + 26);
  }
}

function drawPlayer(ctx, world, camera) {
  const player = world.player;
  const x = player.x - camera.x;
  const y = player.y - camera.y;
  const hurt = player.hurtFlash > 0;
  const bob = player.moving ? Math.sin(world.time * 12) * 2 : 0;
  // v15: i-frame flicker (iframes.js) — while the player is
  // invulnerable the body blinks off every other 4-tick block
  // ((tick >> 2) % 2), pure in world time so a replay draws the same
  // frames. The shadow, the swing arc, the dodge trail and the step
  // dust stay visible: the shadow anchors the position, the arc is
  // information, and the trail only exists inside the 0.4s dodge
  // window — gating it would hide it half the time.
  const tick = Math.floor(world.time * 60);
  const blinkOff = playerInvulnerable(world) && ((tick >> 2) % 2 === 0);
  ctx.save();
  ctx.translate(x, y + bob * 0.3);
  // Shadow (separate ellipse, art-synthesis).
  ctx.fillStyle = rgba(C.OUTLINE, 0.3);
  ctx.beginPath();
  ctx.ellipse(0, 12, 16, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  // v15: the body flickers while invulnerable (blinkOff above).
  if (!blinkOff) {
  // v14: the hooded survivor from the reference — steel-blue cloak with
  // a 1px dark outline, shadowed face with ember eye glints, timber
  // backpack and boots under the hem. Same footprint as before.
  // Backpack (behind, opposite the facing — drawn first so the cloak
  // covers its inner edge). It sticks out past the cloak's edge, with a
  // bedroll on top, so the survivor reads as packed for the wild.
  const packX = -player.facing * 17 - 6;
  ctx.fillStyle = C.TIMBER;
  ctx.beginPath();
  ctx.roundRect(packX, -16, 12, 18, 3);
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = C.TAN;
  ctx.fillRect(packX, -21, 12, 5);
  ctx.strokeStyle = C.DARK_OLIVE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(packX, -10);
  ctx.lineTo(packX + 12, -10);
  ctx.moveTo(packX, -4);
  ctx.lineTo(packX + 12, -4);
  ctx.stroke();
  // Cloak.
  ctx.fillStyle = hurt ? C.EMBER : C.STEEL_BLUE;
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.quadraticCurveTo(15, -14, 14, 10);
  ctx.lineTo(-14, 10);
  ctx.quadraticCurveTo(-15, -14, 0, -26);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Cloak fold and belt.
  ctx.strokeStyle = C.DARK_TEAL;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.lineTo(0, 8);
  ctx.stroke();
  ctx.strokeStyle = C.DARK_OLIVE;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-13, 2);
  ctx.lineTo(13, 2);
  ctx.stroke();
  // Boots under the hem.
  ctx.fillStyle = C.OUTLINE;
  ctx.fillRect(-9, 8, 7, 4);
  ctx.fillRect(2, 8, 7, 4);
  // Hood and shadowed face with ember eye glints.
  ctx.fillStyle = hurt ? C.BURNT : C.DARK_TEAL;
  ctx.beginPath();
  ctx.arc(0, -16, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = C.OUTLINE;
  ctx.beginPath();
  ctx.ellipse(player.facing * 3, -15, 5, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.GOLD;
  ctx.beginPath();
  ctx.arc(player.facing * 3 - 2, -16, 1.5, 0, Math.PI * 2);
  ctx.arc(player.facing * 3 + 2, -16, 1.5, 0, Math.PI * 2);
  ctx.fill();
  } // blinkOff: the body ends here; arc, trail and dust stay visible.
  // The swing arc (v9): while the windup runs, a translucent wedge shows
  // the 120-degree arc the hit will cover, so the player sees what the
  // swing will and will not reach. Drawn in world space, before the axe.
  if (player.attackPhase === 'windup') {
    ctx.fillStyle = rgba(C.GOLD, 0.28);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, PLAYER.attackRange, player.attackDir - (COMBAT.attackArcDegrees / 2) * Math.PI / 180, player.attackDir + (COMBAT.attackArcDegrees / 2) * Math.PI / 180);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(C.GOLD, 0.7);
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  // The dodge trail (v9): fading afterimages along the dodge direction
  // while a dodge runs.
  if (player.dodgeTimer > 0) {
    for (let i = 1; i <= 3; i += 1) {
      ctx.fillStyle = rgba(C.STEEL_BLUE, 0.35 - i * 0.09);
      ctx.beginPath();
      ctx.arc(-player.dodgeDirX * i * 12, -player.dodgeDirY * i * 12 - 8, 10 - i * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Axe, raised while swinging. A combat swing winds back during the
  // 0.10s windup and follows through during the 0.28s recovery; a gather
  // swing keeps the old 0.22s animation.
  // v15: the axe flickers with the body while invulnerable.
  if (!blinkOff) {
  let swingAngle = 0.5;
  if (player.attackPhase === 'windup') {
    const t = 1 - player.attackTimer / COMBAT.windupSeconds;
    swingAngle = 0.5 - 1.7 * Math.min(1, Math.max(0, t));
  } else if (player.attackPhase === 'recover') {
    const t = 1 - player.attackTimer / COMBAT.recoverySeconds;
    swingAngle = -1.2 + 1.7 * Math.min(1, Math.max(0, t));
  } else if (player.swing > 0) {
    swingAngle = -1.2 + (0.22 - player.swing) * 9;
  }
  ctx.save();
  ctx.translate(player.facing * 12, -2);
  ctx.rotate(player.facing * swingAngle);
  ctx.strokeStyle = C.TAN;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(player.facing * 16, -14);
  ctx.stroke();
  ctx.fillStyle = C.GREY;
  ctx.beginPath();
  ctx.moveTo(player.facing * 16, -14);
  ctx.lineTo(player.facing * 28, -22);
  ctx.lineTo(player.facing * 28, -6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.OUTLINE;
  ctx.lineWidth = 1;
  ctx.stroke();
  // Cutting edge, pale so the blade reads against the dark ground.
  ctx.strokeStyle = C.CREAM;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(player.facing * 28, -22);
  ctx.lineTo(player.facing * 28, -6);
  ctx.stroke();
  ctx.restore();
  } // blinkOff: the axe ends here.
  ctx.restore();
  if (player.gatherFlash > 0) {
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CHOP!', x, y - 34);
  }
  // v13: step dust — two puffs behind the feet while moving, pure in
  // world time (a fixed cycle), so the dust is deterministic.
  if (player.moving) {
    for (let i = 0; i < 2; i += 1) {
      const cycle = (world.time * 2 + i * 0.5) % 1;
      const dx = x - player.facing * (8 + cycle * 14);
      const dy = y + 10 - cycle * 4;
      ctx.fillStyle = rgba(C.TAN, 0.5 * (1 - cycle));
      ctx.beginPath();
      ctx.arc(dx, dy, 2 + cycle * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // v13: bleeding — a blood drop at the feet every 0.5s (see
  // bloodDropCycle), plus the red corner pulse in drawHud.
  for (const drop of bloodDropCycle(world)) {
    const offsets = [[-8, 10], [6, 12], [0, 14]];
    const [ox, oy] = offsets[drop.k];
    ctx.fillStyle = rgba(C.MAROON, drop.alpha);
    ctx.beginPath();
    ctx.arc(x + ox, y + oy, 2.5 + drop.age * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
}


function drawParticles(ctx, world, camera) {
  for (const p of world.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.colour;
    ctx.beginPath();
    ctx.arc(p.x - camera.x, p.y - camera.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawFloaters(ctx, world, camera) {
  ctx.textAlign = 'center';
  ctx.font = 'bold 15px sans-serif';
  for (const f of world.floaters) {
    ctx.globalAlpha = Math.min(1, f.life);
    ctx.fillStyle = f.colour;
    ctx.fillText(f.text, f.x - camera.x, f.y - camera.y);
  }
  ctx.globalAlpha = 1;
}

/** v15: noise rings — a brief expanding gold ring at the noise source,
 * so every sound the player makes is visible (loud = dangerous is
 * learned by playing, not by reading). The ring grows from 0.2x to
 * full radius over its 0.6s life and fades as it grows. Presentation
 * only: the rings never steer the simulation and never enter the hash. */
function drawNoiseRings(ctx, world, camera) {
  for (const ring of world.noiseRings || []) {
    const sx = ring.x - camera.x;
    const sy = ring.y - camera.y;
    if (sx < -ring.radius || sx > VIEW_WIDTH + ring.radius || sy < -ring.radius || sy > VIEW_HEIGHT + ring.radius) continue;
    const t = 1 - ring.life / ring.maxLife; // 0 -> 1 over the ring's life
    const radius = ring.radius * (0.2 + 0.8 * t);
    ctx.save();
    ctx.globalAlpha = Math.max(0, 0.85 * (1 - t));
    ctx.strokeStyle = NOISE_RING_COLOUR;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sx, sy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

// v15: the night canvas is created once and reused — the old code
// built a fresh canvas every frame, the one per-frame allocation in
// the renderer (VfxKit's fixed-pool rule: never allocate per frame).
// It is a scratch surface, cleared and repainted every frame, so
// reusing it changes nothing visible. Lazy (not module-load) so Node
// test imports of render.js never touch `document`.
let nightCanvas = null;
let nightCtx = null;

/** The breathing of one light: a deterministic flicker in world.time
 * (pure — the same time always draws the same frame), ±5% on a slow
 * sine and ±3% on a faster one, phased by position so two fires never
 * pulse in lockstep. Exported for the v15 tests. */
export function lightFlicker(world, x, y) {
  return 1 + 0.05 * Math.sin(world.time * 9 + x * 0.01) + 0.03 * Math.sin(world.time * 13 + y * 0.01);
}

/** Night darkness with warm holes of light around fires, torches and the player. */
function drawNightLight(ctx, world, camera) {
  const dark = darknessLevel(world);
  if (dark <= 0.01) return;
  if (typeof document === 'undefined') return;
  if (!nightCanvas) {
    nightCanvas = document.createElement('canvas');
    nightCanvas.width = VIEW_WIDTH;
    nightCanvas.height = VIEW_HEIGHT;
    nightCtx = nightCanvas.getContext('2d');
  }
  const light = nightCanvas;
  const lctx = nightCtx;
  lctx.clearRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  lctx.globalCompositeOperation = 'source-over';
  lctx.fillStyle = rgba(C.PANEL_DEEP, dark);
  lctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  lctx.globalCompositeOperation = 'destination-out';
  const holes = [];
  for (const fire of world.fires) {
    // v15: a lit fire's hole breathes with the flame (lightFlicker).
    if (isFireLit(fire)) holes.push({ x: fire.x - camera.x, y: fire.y - camera.y, r: fire.radius * lightFlicker(world, fire.x, fire.y) });
  }
  for (const torch of world.torches) {
    if (isTorchLit(torch)) holes.push({ x: torch.x - camera.x, y: torch.y - camera.y, r: torch.radius * lightFlicker(world, torch.x, torch.y) });
  }
  // A lit beacon is the brightest thing in the night: a wide hole of light.
  if (world.beacon && isBeaconLit(world.beacon)) {
    holes.push({ x: world.beacon.x - camera.x, y: world.beacon.y - camera.y, r: 320 * lightFlicker(world, world.beacon.x, world.beacon.y) });
  }
  holes.push({ x: world.player.x - camera.x, y: world.player.y - camera.y, r: 110 * lightFlicker(world, world.player.x, world.player.y) });
  for (const hole of holes) {
    const gradient = lctx.createRadialGradient(hole.x, hole.y, 10, hole.x, hole.y, hole.r);
    gradient.addColorStop(0, rgba(C.OUTLINE, 0.95));
    gradient.addColorStop(0.6, rgba(C.OUTLINE, 0.55));
    gradient.addColorStop(1, rgba(C.OUTLINE, 0));
    lctx.fillStyle = gradient;
    lctx.beginPath();
    lctx.arc(hole.x, hole.y, hole.r, 0, Math.PI * 2);
    lctx.fill();
  }
  ctx.drawImage(light, 0, 0);
  // Warm tint over the fire light so the night feels lit, not just cut.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const fire of world.fires) {
    if (!isFireLit(fire)) continue;
    const x = fire.x - camera.x;
    const y = fire.y - camera.y;
    const gradient = ctx.createRadialGradient(x, y, 8, x, y, 150);
    gradient.addColorStop(0, rgba(C.EMBER, 0.20));
    gradient.addColorStop(1, rgba(C.EMBER, 0));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, 150, 0, Math.PI * 2);
    ctx.fill();
  }
  // The beacon's gold glow, wider and brighter than any campfire.
  if (world.beacon && isBeaconLit(world.beacon)) {
    const bx = world.beacon.x - camera.x;
    const by = world.beacon.y - camera.y;
    const bgradient = ctx.createRadialGradient(bx, by, 8, bx, by, 260);
    bgradient.addColorStop(0, rgba(C.GOLD, 0.30));
    bgradient.addColorStop(1, rgba(C.GOLD, 0));
    ctx.fillStyle = bgradient;
    ctx.beginPath();
    ctx.arc(bx, by, 260, 0, Math.PI * 2);
    ctx.fill();
  }
  // v15: torches get their own small warm glow too (they already cut a
  // hole above; the glow is the warm half of the same light).
  for (const torch of world.torches) {
    if (!isTorchLit(torch)) continue;
    const x = torch.x - camera.x;
    const y = torch.y - camera.y;
    const gradient = ctx.createRadialGradient(x, y, 4, x, y, 120);
    gradient.addColorStop(0, rgba(C.EMBER, 0.12));
    gradient.addColorStop(1, rgba(C.EMBER, 0));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, 120, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** The full HUD: bars, day clock, inventory, build menu, log and warnings. */
export function drawHud(ctx, world, screen) {
  const player = world.player;
  const night = isNight(world);
  const layout = hudLayout(world);
  ctx.save();
  // Top-left panel (v12: 320 wide, 280 tall, six status lines at 18px
  // pitch — every line is fitLine-truncated to 292px, so no line can
  // run past the panel edge or crowd the next one).
  const L = layout;
  drawPanel(ctx, L.panel.x, L.panel.y, L.panel.w, L.panel.h);
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`DAY ${world.day}`, 26, 38);
  ctx.font = '16px sans-serif';
  ctx.fillText(night ? '🌙 NIGHT — wolves hunt' : '☀️ DAYTIME — gather!', 108, 38);
  drawBar(ctx, 26, 50, 292, 16, player.health / PLAYER.maxHealth, C.BURNT, '❤ HP');
  drawBar(ctx, 26, 74, 292, 16, player.hunger / PLAYER.maxHunger, C.GOLD, '🍖 FOOD');
  drawBar(ctx, 26, 98, 292, 14, (player.thirst ?? 100) / 100, C.STEEL_BLUE, '💧 THIRST');
  drawBar(ctx, 26, 122, 292, 14, (player.warmth ?? 100) / 100, C.EMBER, '🔥 WARMTH');
  drawBar(ctx, 26, 146, 292, 14, effectiveExertion(world) / 100, isTired(world) ? C.BURNT : C.STEEL_BLUE, '⚡ EXERT');
  // Six status lines, one fact each: beacon, equipment, dodge,
  // conditions (or Healthy), fatigue/morale, skills.
  const statusLines = [
    [C.GOLD, beaconStatusLine(world)],
    [C.GOLD, equipmentStatusLine(world)],
    [C.STEEL_BLUE, dodgeStatusLine(world)],
    [C.GOLD, survivalConditionsLine(world)],
    [C.GOLD, fatigueMoraleLine(world)],
    [C.OLIVE, skillsStatusLine(world)],
  ];
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'left';
  statusLines.forEach(([colour, text], i) => {
    ctx.fillStyle = colour;
    ctx.fillText(fitLine(ctx, text, 292), 26, 190 + i * 18);
  });
  // Day progress dial, top centre — shifted to x=980 while the boss bar
  // is up, so the dial never sits on Ashlord's HP bar.
  const dialX = L.dial.x + L.dial.w / 2;
  ctx.fillStyle = rgba(C.OUTLINE, 0.55);
  ctx.beginPath();
  ctx.arc(dialX, 34, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = C.CREAM;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(dialX, 34, 24, -Math.PI / 2, -Math.PI / 2 + world.clock * Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = C.GOLD;
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(night ? '🌙' : '☀️', dialX, 40);
  ctx.fillStyle = C.CREAM;
  ctx.font = '12px sans-serif';
  ctx.fillText(`${Math.floor(world.clock * 24)}:00`, dialX, 74);
  // Score, top right.
  drawPanel(ctx, VIEW_WIDTH - 212, 12, 200, 52);
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`SCORE ${playerScore(world)}`, VIEW_WIDTH - 26, 34);
  ctx.font = '13px sans-serif';
  ctx.fillStyle = C.GOLD;
  ctx.fillText(`🐺 ${player.wolvesSlain} driven off`, VIEW_WIDTH - 26, 54);
  // Status line under the top bar. When fishing is the thing in front of
  // the player (casting, or standing at the shore), the fishing prompt
  // replaces the generic status — one line, so it never collides with the
  // night or siege banners below it.
  const fishPrompt = fishingPrompt(world);
  ctx.textAlign = 'center';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillStyle = fishPrompt ? C.STEEL_BLUE : (night ? C.GOLD : C.CREAM);
  ctx.fillText(fishPrompt || playerStatus(world), VIEW_WIDTH / 2, 100);
  // Ashstorm status: sheltered or exposed, while the rain falls. It sits
  // below the storm banner (y 146-176) so it never collides with the night
  // banner (y 112-142).
  if (stormActive(world)) {
    const sheltered = playerShelteredFromStorm(world);
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = sheltered ? C.OLIVE : C.GOLD;
    ctx.fillText(sheltered
      ? 'SHELTERED ✓ — fire burns 1x, hunger drains normally'
      : `EXPOSED — fire burns ${ASHSTORM.fuelMultiplier}x, hunger drains ${ASHSTORM.hungerMultiplier}x`, VIEW_WIDTH / 2, 192);
  }
  // Zone hazard warnings (v10): the player is standing in poison fog or
  // in the cold — say so, and say what it costs.
  const zone = zoneAt(player.x, player.y);
  if (inPoisonFog(player.x, player.y)) {
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = C.OLIVE;
    ctx.textAlign = 'center';
    ctx.fillText('POISON FOG — 1 HP/s — leave the deep Mire!', VIEW_WIDTH / 2, 212);
  } else if (zone === ZONE_RIDGE) {
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = C.STEEL_BLUE;
    ctx.textAlign = 'center';
    ctx.fillText('FROST RIDGE — cold: hunger drains 1.5x', VIEW_WIDTH / 2, 212);
  }
  // Inventory bar, bottom strip, right of the build menu (see hudLayout:
  // 86px slots, parked 16px right of the menu — the centred 92px bar
  // sat on the menu and hid the Wood slot behind it in v11).
  const slots = inventorySlots(world);
  const slotWidth = 86;
  const barWidth = slots.length * slotWidth + 16;
  const barX = 12 + 268 + 16;
  const barY = VIEW_HEIGHT - 64;
  drawPanel(ctx, barX, barY, barWidth, 52);
  slots.forEach((slot, i) => {
    const x = barX + 8 + i * slotWidth;
    ctx.fillStyle = slot.colour;
    ctx.beginPath();
    ctx.arc(x + 14, barY + 26, 10, 0, Math.PI * 2);
    ctx.fill();
    // v13: the hotkey badge — a small keycap under the icon, the key
    // that spends or uses the item (SLOT_BADGES, from the real bindings
    // in input.js). It sits in the free strip below the icon, so it
    // never touches the label or the count, and never moves the slot.
    const badge = SLOT_BADGES[slot.key];
    if (badge) {
      ctx.fillStyle = rgba(C.PANEL_DEEP, 0.85);
      ctx.beginPath();
      ctx.roundRect(x + 6, barY + 36, 16, 12, 3);
      ctx.fill();
      ctx.strokeStyle = rgba(C.CREAM, 0.6);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = C.CREAM;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(badge, x + 14, barY + 45);
    }
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(slot.label, x + 28, barY + 22);
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`× ${slot.count}`, x + 28, barY + 42);
  });
  // Build menu, bottom left. v13: folded by default — the 22-line wall
  // is one Tab away. The folded panel shows the three core keys, the
  // contextual line when one applies, and the weakest line of all,
  // [Tab]. Expanded, the panel is the untouched v12 wall (same rect,
  // same 22 lines at 17px pitch), retitled so the fold is discoverable.
  // Pitch is the 24px scale; the title is 14px bold gold, the core
  // lines 14px, the Tab line 12px regular muted — the hierarchy reads
  // in greyscale, not just in colour.
  const buildRect = L.buildMenu;
  drawPanel(ctx, buildRect.x, buildRect.y, buildRect.w, buildRect.h);
  if (world.showAllControls) {
    ctx.fillStyle = C.GOLD;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('BUILD — Tab to fold', 24, 320);
    ctx.fillStyle = C.CREAM;
    ctx.font = '13px sans-serif';
    const buildLines = [
      `[1] Campfire — ${BUILD_COST.campfire.wood} wood ${BUILD_COST.campfire.stone} stone`,
      `[2] Wall — ${BUILD_COST.wall.wood} wood`,
      `[3] Workbench — ${BUILD_COST.workbench.wood} wood ${BUILD_COST.workbench.stone} stone`,
      '[4] Craft torch   [5] Plant torch',
      '[C] Cook meal   [G] Eat meal',
      `[X] Stoke fire (${CRAFT.refuelWoodCost} wood, +${CRAFT.refuelSeconds}s)`,
      `[Z] Reinforce wall (${REINFORCE.stoneCost} stone)`,
      `[B] Storm shelter (${SHELTER.woodCost} wood ${SHELTER.stoneCost} stone)`,
      '[V] Beacon — build / light / stoke',
      `[H] Repair beacon (${REPAIR.woodCost} wood → +${REPAIR.heal} HP)`,
      '[J] Rod (4w+2s)   [Q] Fish at shore (3s)',
      '[K] Cook fish meal (1 fish 1 wood)',
      '[6] Bench up   [7] Axe   [8] Armor',
      '[9] Watchtower (6w+4s, max 2)',
      '[0] Trap (4w+2s, max 3; rearm 1w)',
      '[U] Farm (4w+2s, max 2)',
      '[T] Drink (2s)   [N] Sleep (30s)',
      '[I] Bandage   [M] Medicine',
      '[L] Warehouse (6w+4s)',
      '[Y] Deposit   [P] Withdraw',
      '[E] Gather / attack   [F] Eat berries',
      `[Space] Dodge — ${DODGE.distance}px, ${DODGE.hungerCost} hunger`,
    ];
    buildLines.forEach((line, i) => {
      ctx.fillText(fitLine(ctx, line, 244), 24, 336 + i * 17);
    });
  } else {
    const prompt = contextualPrompt(world);
    ctx.fillStyle = C.GOLD;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('CONTROLS', 24, 324);
    ctx.fillStyle = C.CREAM;
    ctx.font = '14px sans-serif';
    ctx.fillText('[E] Gather / Attack', 24, 348);
    ctx.fillText('[Space] Dodge', 24, 372);
    ctx.fillText('[1] Campfire', 24, 396);
    if (prompt) {
      ctx.fillStyle = C.OLIVE;
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(fitLine(ctx, prompt, 244), 24, 420);
    }
    ctx.fillStyle = C.STEEL_BLUE;
    ctx.font = '12px sans-serif';
    ctx.fillText('[Tab] All Controls & Craft', 24, prompt ? 444 : 420);
  }
  // Log, bottom right.
  ctx.textAlign = 'right';
  ctx.font = '13px sans-serif';
  world.log.forEach((line, i) => {
    ctx.globalAlpha = 1 - i * 0.22;
    ctx.fillStyle = C.CREAM;
    ctx.fillText(fitLine(ctx, line, 420), VIEW_WIDTH - 16, VIEW_HEIGHT - 184 + i * 18);
  });
  ctx.globalAlpha = 1;
  // Boss bar (v10): when Ashlord is active, a wide HP bar sits at the top
  // of the screen with the boss's name — the fight is always readable.
  if (world.boss) {
    const ratio = bossHealthRatio(world);
    ctx.fillStyle = rgba(C.DARK_MAROON, 0.8);
    ctx.fillRect(VIEW_WIDTH / 2 - 260, 44, 520, 30);
    ctx.fillStyle = C.EMBER;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`ASHLORD — ${Math.ceil(world.boss.health)} / ${world.boss.maxHealth} HP`, VIEW_WIDTH / 2, 63);
    ctx.fillStyle = C.OUTLINE;
    ctx.fillRect(VIEW_WIDTH / 2 - 250, 66, 500, 8);
    ctx.fillStyle = C.EMBER;
    ctx.fillRect(VIEW_WIDTH / 2 - 250, 66, 500 * ratio, 8);
  }
  // Beacon siege warning: the first 3s after ignition, the banner names the
  // threat instead of the generic night warning.
  const siegeWarning = world.time < (world.siegeWarnUntil || 0);
  if (siegeWarning) {
    ctx.fillStyle = rgba(C.DARK_MAROON, 0.88);
    ctx.fillRect(VIEW_WIDTH / 2 - 230, 112, 460, 30);
    ctx.fillStyle = C.GOLD;
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚠ BEACON SIEGE — wolves converge on the beacon! ⚠', VIEW_WIDTH / 2, 133);
  }
  // Night warning banner.
  if (!siegeWarning && night && world.wolves.length > 0) {
    const hasAshfang = world.wolves.some((w) => w.variant === 'ashfang');
    ctx.fillStyle = hasAshfang ? rgba(C.DARK_MAROON, 0.85) : rgba(C.DARK_MAROON, 0.75);
    ctx.fillRect(VIEW_WIDTH / 2 - 190, 112, 380, 30);
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(hasAshfang
      ? `⚠ ASHFANG SIEGE — ${world.wolves.length} WOLVES IN THE DARK ⚠`
      : `⚠ ${world.wolves.length} WOLF${world.wolves.length > 1 ? 'VES' : ''} IN THE DARK ⚠`, VIEW_WIDTH / 2, 133);
  }
  // Ashstorm warning: 12s before nightfall on a storm night.
  const warnIn = stormWarningSeconds(world);
  if (warnIn !== null) {
    ctx.fillStyle = rgba(C.NIGHT_DEEP, 0.85);
    ctx.fillRect(VIEW_WIDTH / 2 - 210, 112, 420, 30);
    ctx.fillStyle = C.STEEL_BLUE;
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⚠ ASHSTORM IN ${Math.ceil(warnIn)}s — shelter a campfire (B)! ⚠`, VIEW_WIDTH / 2, 133);
  }
  // Ashstorm banner while the rain falls.
  if (stormActive(world)) {
    ctx.fillStyle = rgba(C.NIGHT_DEEP, 0.85);
    ctx.fillRect(VIEW_WIDTH / 2 - 190, 146, 380, 30);
    ctx.fillStyle = C.STEEL_BLUE;
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚠ ASHSTORM — cold rain! ⚠', VIEW_WIDTH / 2, 167);
  }
  // v12: the day-transition banner — a big DAY N that fades over 3s —
  // and the tutorial hint, when one is showing. Both sit where no HUD
  // element lives (see hudLayout), so they never cover a bar or a line.
  if (world.dayBanner && world.time < world.dayBanner.until) {
    const alpha = Math.min(1, (world.dayBanner.until - world.time) / 1.5);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = C.GOLD;
    ctx.font = 'bold 44px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(`DAY ${world.dayBanner.day}`, VIEW_WIDTH / 2, 300);
    ctx.globalAlpha = 1;
  }
  const hint = activeHint(world);
  if (hint) {
    // v15: the bar sits where hudLayout put it — which dodges the
    // world-space zone labels (see hudLayout), so it never covers the
    // "stone · ore · cold" Ridge label or any other HUD rect.
    const hr = L.tutorialHint || { x: VIEW_WIDTH / 2 - 320, y: VIEW_HEIGHT - 120, w: 640, h: 34 };
    const hx = hr.x;
    const hy = hr.y;
    ctx.fillStyle = rgba(C.PANEL_DEEP, 0.82);
    ctx.beginPath();
    ctx.roundRect(hx, hy, 640, 34, 8);
    ctx.fill();
    ctx.strokeStyle = C.OLIVE;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(fitLine(ctx, `💡 ${hint}`, 620), VIEW_WIDTH / 2, hy + 22);
  }
  // v13: the counter flash — a big COUNTER! over the fight, on a scrim
  // pill, for 0.6s of sim time after a counterattack lands. 30px bold
  // is twice the 13–15px HUD body text (the 50–100% rule); the pill
  // keeps it readable over any backdrop. The shake that comes with it
  // respects the shake setting (cameraFor).
  if (world.counterFx && world.time < world.counterFx.until) {
    const text = 'COUNTER!';
    ctx.font = 'bold 30px sans-serif';
    const w = estimateTextWidth(text, 30);
    const cx = VIEW_WIDTH / 2;
    const cy = 300;
    ctx.fillStyle = rgba(C.PANEL_DEEP, 0.62);
    ctx.beginPath();
    ctx.roundRect(cx - w / 2 - 16, cy - 30, w + 32, 44, 10);
    ctx.fill();
    ctx.fillStyle = C.GOLD;
    ctx.textAlign = 'center';
    ctx.fillText(text, cx, cy);
  }
  // v13: the bleeding corner pulse — a red vignette that breathes while
  // the player bleeds — and the cold vignette — blue frost corners while
  // warmth is under 30. Both are drawn last so they read over every
  // panel, and both are pure functions of sim state (never the reverse).
  if (player.bleeding) {
    const pulse = 0.15 + 0.1 * Math.sin(world.time * 6);
    const g = ctx.createRadialGradient(VIEW_WIDTH / 2, VIEW_HEIGHT / 2, 240, VIEW_WIDTH / 2, VIEW_HEIGHT / 2, 720);
    g.addColorStop(0, rgba(C.MAROON, 0));
    g.addColorStop(1, rgba(C.MAROON, pulse));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  }
  const frost = frostVignetteAlpha(world);
  if (frost > 0) {
    const g = ctx.createRadialGradient(VIEW_WIDTH / 2, VIEW_HEIGHT / 2, 240, VIEW_WIDTH / 2, VIEW_HEIGHT / 2, 720);
    g.addColorStop(0, rgba(C.STEEL_BLUE, 0));
    g.addColorStop(1, rgba(C.STEEL_BLUE, frost));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  }
  ctx.restore();
}

function drawPanel(ctx, x, y, w, h) {
  ctx.fillStyle = rgba(C.PANEL_DEEP, 0.62);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = rgba(C.CREAM, 0.25);
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawBar(ctx, x, y, w, h, ratio, colour, label) {
  ctx.fillStyle = rgba(C.OUTLINE, 0.6);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w * Math.min(1, ratio)), h, 6);
  ctx.fill();
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, x + 6, y + h - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.ceil(ratio * 100)}`, x + w - 6, y + h - 4);
}

/** Title screen over a live world backdrop. */
export function drawTitle(ctx, world) {
  ctx.save();
  ctx.fillStyle = rgba(C.PANEL_DEEP, 0.55);
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  ctx.textAlign = 'center';
  ctx.fillStyle = C.GOLD;
  ctx.font = 'bold 84px Georgia, serif';
  ctx.fillText('EMBERWILD', VIEW_WIDTH / 2, 210);
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('Gather by day. Survive the night.', VIEW_WIDTH / 2, 258);
  ctx.font = '17px sans-serif';
  ctx.fillStyle = C.CREAM;
  ctx.fillText('Chop wood · Mine stone · Pick berries · Build a campfire · Drive off the wolves', VIEW_WIDTH / 2, 300);
  ctx.fillStyle = C.CREAM;
  ctx.font = '16px sans-serif';
  ctx.fillText('WASD / arrows — move      Mouse / E — gather & fight      Space — dodge', VIEW_WIDTH / 2, 360);
  ctx.fillText('1 campfire · 2 wall · 3 workbench · 4 craft torch · 5 plant torch · C cook · G eat meal · F eat · X stoke fire · Z reinforce wall · B storm shelter · V beacon', VIEW_WIDTH / 2, 388);
  ctx.fillText('J craft fishing rod · Q fish at the pond shore · K cook fish meal (at a lit fire) · T drink · N sleep · I bandage · M medicine · L warehouse', VIEW_WIDTH / 2, 416);
  ctx.fillStyle = C.GOLD;
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('Click or press Enter to begin', VIEW_WIDTH / 2, 452);
  ctx.font = '14px sans-serif';
  ctx.fillStyle = C.OLIVE;
  ctx.fillText('An original survival game — no network, no borrowed art, all drawn in code.', VIEW_WIDTH / 2, 500);
  ctx.restore();
}

/** Shrink a headline font until it fits maxWidth, starting at startPx.
 * Pure (takes a measure function), so the logic is unit-testable in node
 * without a canvas. Returns the font size that fits. */
export function fitFontSize(measureText, text, maxWidth, startPx) {
  let px = startPx;
  while (px > 28 && measureText(text, px) > maxWidth) px -= 2;
  return px;
}

/** Victory screen: the signal was seen at dawn. The run's numbers, and the
 * offer to keep surviving in endless mode. */
export function drawVictory(ctx, world) {
  ctx.save();
  ctx.fillStyle = rgba(C.PANEL_DEEP, 0.72);
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  ctx.textAlign = 'center';
  ctx.fillStyle = C.GOLD;
  // The headline is long: shrink it until it fits inside the frame with a
  // margin, instead of letting the edges clip at 1280px.
  // v10: a full-campaign win (Ashlord slain) gets its own headline; a
  // beacon win offers the road to Night 5.
  const victoryHeadline = world.fullVictory
    ? 'DAWN BREAKS — ASHLORD IS SLAIN'
    : 'DAWN BREAKS — THE SIGNAL WAS SEEN';
  const headlinePx = fitFontSize(
    (text, px) => { ctx.font = `bold ${px}px Georgia, serif`; return ctx.measureText(text).width; },
    victoryHeadline, VIEW_WIDTH - 80, 64,
  );
  ctx.font = `bold ${headlinePx}px Georgia, serif`;
  ctx.fillText(victoryHeadline, VIEW_WIDTH / 2, 240);
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 24px sans-serif';
  if (world.fullVictory) {
    ctx.fillText(`You slew Ashlord on Night ${world.wonDay} — the Emberwild is yours`, VIEW_WIDTH / 2, 300);
  } else {
    ctx.fillText(`You lit the beacon on Night ${world.wonDay} and survived until dawn`, VIEW_WIDTH / 2, 300);
  }
  ctx.font = '18px sans-serif';
  ctx.fillText(`Score ${playerScore(world)}  ·  Wood ${world.player.woodGathered}  ·  Stone ${world.player.stoneGathered}  ·  Berries ${world.player.berriesGathered}  ·  Wolves driven off ${world.player.wolvesSlain}  ·  Built ${world.player.builtCount}`, VIEW_WIDTH / 2, 344);
  ctx.fillStyle = C.OLIVE;
  ctx.font = 'bold 22px sans-serif';
  if (world.fullVictory) {
    ctx.fillText('Press Enter to keep surviving — the wild goes on', VIEW_WIDTH / 2, 410);
  } else {
    ctx.fillText('Press Enter to keep surviving — or prepare for Night 5: Ashlord', VIEW_WIDTH / 2, 410);
  }
  ctx.restore();
}

/** Game-over screen with the run's numbers. v12: the cause of death in
 * plain words, a second stats line, and the Esc-to-menu hint — a defeat
 * screen, not a dead end. */
export function drawGameOver(ctx, world) {
  ctx.save();
  ctx.fillStyle = rgba(C.DARK_MAROON, 0.72);
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  ctx.textAlign = 'center';
  ctx.fillStyle = C.EMBER;
  ctx.font = 'bold 64px Georgia, serif';
  ctx.fillText('THE WILD TOOK YOU', VIEW_WIDTH / 2, 220);
  const stats = runStats(world);
  ctx.fillStyle = C.CREAM;
  ctx.font = 'bold 24px sans-serif';
  if (stats.deathCauseText) {
    ctx.fillText(stats.deathCauseText, VIEW_WIDTH / 2, 280);
  }
  ctx.fillText(`You survived ${world.day - 1} night${world.day - 1 === 1 ? '' : 's'} on Day ${world.day}`, VIEW_WIDTH / 2, 320);
  ctx.font = '18px sans-serif';
  ctx.fillText(`Score ${stats.score}  ·  Wood ${stats.woodGathered}  ·  Stone ${stats.stoneGathered}  ·  Berries ${stats.berriesGathered}  ·  Wolves driven off ${stats.wolvesSlain}  ·  Built ${stats.builtCount}`, VIEW_WIDTH / 2, 360);
  ctx.fillText(`Traps sprung ${stats.trapsTriggered}  ·  Drinks ${stats.drinksTaken}  ·  Sleeps ${stats.sleepsTaken}`, VIEW_WIDTH / 2, 392);
  ctx.fillStyle = C.GOLD;
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('Press R to try again — or Esc for the menu', VIEW_WIDTH / 2, 452);
  ctx.restore();
}

// ---------------------------------------------------------------- v12 menus

/** One menu button: selected gets the gold outline, disabled gets grey. */
function drawMenuButton(ctx, b, selected, labelOverride) {
  // v13: opaque fills — the old translucent fills (0.25 selected, 0.62
  // normal) let a world label ghost through the button; the menu shot
  // caught CAMPFIRE showing through New Game even under the 0.88
  // scrim. The hues match the old rendered look, only the alpha is 1.
  ctx.fillStyle = b.enabled
    ? (selected ? C.TIMBER : C.PANEL_DEEP)
    : C.NIGHT_DEEP;
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, 8);
  ctx.fill();
  ctx.strokeStyle = selected ? C.GOLD : rgba(C.CREAM, 0.25);
  ctx.lineWidth = selected ? 2 : 1;
  ctx.stroke();
  ctx.fillStyle = b.enabled ? C.CREAM : C.STEEL_BLUE;
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(labelOverride || b.label, b.x + b.w / 2, b.y + b.h / 2 + 6);
}

/** The menu screens (title / how-to / settings / pause): one function,
 * driven by the flow's screen. Buttons come from menuButtons, so what
 * the player sees is exactly what hit-testing and keyboard nav use. */
export function drawMenu(ctx, flow, settings) {
  ctx.save();
  ctx.fillStyle = rgba(C.PANEL_DEEP, 0.55);
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  ctx.textAlign = 'center';
  const buttons = menuButtons(flow);
  const drawButtons = (overrides) => {
    buttons.forEach((b, i) => drawMenuButton(ctx, b, i === flow.selected, overrides ? overrides[b.id] : null));
  };
  if (flow.screen === MENU_TITLE) {
    // v13: the scrim plate (the B2 fix) — a dark panel behind the whole
    // title column, measured from the actual strings (titleScrimRect),
    // so no world label (FROST RIDGE, CAMPFIRE) can show through
    // behind the menu. The footer moves to y=672: 48px below the last
    // button's bottom edge (624), on the scale.
    const scrim = titleScrimRect();
    ctx.fillStyle = rgba(C.PANEL_DEEP, 0.88);
    ctx.beginPath();
    ctx.roundRect(scrim.x, scrim.y, scrim.w, scrim.h, 16);
    ctx.fill();
    ctx.fillStyle = C.GOLD;
    ctx.font = 'bold 84px Georgia, serif';
    ctx.fillText('EMBERWILD', VIEW_WIDTH / 2, 200);
    ctx.fillStyle = C.CREAM;
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('Gather by day. Survive the night.', VIEW_WIDTH / 2, 248);
    ctx.font = '17px sans-serif';
    ctx.fillStyle = C.CREAM;
    ctx.fillText('Chop wood · Mine stone · Pick berries · Build a campfire · Drive off the wolves', VIEW_WIDTH / 2, 282);
    drawButtons();
    ctx.font = '14px sans-serif';
    ctx.fillStyle = C.OLIVE;
    ctx.fillText('An original survival game — no network, no borrowed art, all drawn in code.', VIEW_WIDTH / 2, 672);
  } else if (flow.screen === MENU_HOWTO) {
    ctx.fillStyle = C.GOLD;
    ctx.font = 'bold 48px Georgia, serif';
    ctx.fillText('HOW TO PLAY', VIEW_WIDTH / 2, 150);
    ctx.fillStyle = C.CREAM;
    ctx.font = '16px sans-serif';
    const lines = [
      'WASD / arrows — move · Mouse / E — gather & fight · Space — dodge (95px, 2 hunger)',
      '1 campfire · 2 wall · 3 workbench · 5 plant torch · 4 craft torch at a bench',
      'C cook meal (2 berries, at a lit fire) · G eat meal · F eat berries · X stoke fire',
      'Z reinforce wall · B storm shelter · V beacon (unlocks Day 3) · H repair beacon',
      'J craft fishing rod · Q fish at the pond shore (3s) · K cook fish meal (at a lit fire)',
      '6 bench up · 7 axe · 8 armor · 9 watchtower · 0 trap · U farm',
      'T drink at the pond (2s) · N sleep under a shelter roof (30s)',
      'I bandage (stops bleeding) · M medicine (cures sickness) · L warehouse · Y deposit · P withdraw',
      'Goal: light the beacon at night and hold the signal 25s — or slay Ashlord on Night 5.',
      'Wolves hunt at night. Firelight keeps you warm; the Mire poisons, the Ridge freezes.',
    ];
    lines.forEach((line, i) => {
      ctx.fillText(line, VIEW_WIDTH / 2, 200 + i * 26);
    });
    drawButtons();
  } else if (flow.screen === MENU_SETTINGS || flow.screen === MENU_PAUSE_SETTINGS) {
    ctx.fillStyle = C.GOLD;
    ctx.font = 'bold 48px Georgia, serif';
    ctx.fillText('SETTINGS', VIEW_WIDTH / 2, 230);
    // The volume slider sits under the Volume button (see menu.js).
    const rect = volumeSliderRect(flow);
    if (rect) {
      ctx.fillStyle = rgba(C.OUTLINE, 0.6);
      ctx.beginPath();
      ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 6);
      ctx.fill();
      ctx.fillStyle = C.GOLD;
      ctx.beginPath();
      ctx.roundRect(rect.x, rect.y, Math.max(4, rect.w * settings.volume), rect.h, 6);
      ctx.fill();
      ctx.fillStyle = C.CREAM;
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${Math.round(settings.volume * 100)}%`, rect.x + rect.w + 10, rect.y + 14);
    }
    drawButtons({
      mute: settings.muted ? 'Mute — ON' : 'Mute — off',
      shake: settings.shake ? 'Screen shake — on' : 'Screen shake — OFF',
    });
    ctx.fillStyle = C.OLIVE;
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Settings save automatically and apply to the next run too.', VIEW_WIDTH / 2, 620);
  } else if (flow.screen === MENU_PAUSE) {
    ctx.fillStyle = C.GOLD;
    ctx.font = 'bold 64px Georgia, serif';
    ctx.fillText('PAUSED', VIEW_WIDTH / 2, 210);
    ctx.fillStyle = C.CREAM;
    ctx.font = '18px sans-serif';
    ctx.fillText('The wild waits. Take your time.', VIEW_WIDTH / 2, 252);
    drawButtons();
  }
  ctx.restore();
}
