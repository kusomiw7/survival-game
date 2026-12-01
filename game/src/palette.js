// Emberwild v14 — the frozen palette.
//
// Extracted from the user-approved reference image
// (REFERENCE-campfire-dusk.webp — dusk campfire: warm ember key light
// against cool blue night ambient) with pixel-art-studio palette.py,
// then quantized to 5 bits per the art-synthesis discipline
// (q = Math.round(c / 8) * 8, clamped to 255). Quantization collapsed
// three near-identical deep-night blues, so the frozen set is 45 unique
// colours (48 extracted). Every ramp keeps hue rotation >= 30 degrees
// (FIRE 41.6, NIGHT 50.0, GROUND 60.0, SURVIVOR 54.0).
//
// Lighting story (color-and-palettes Step 0): "Dusk campfire — warm ember
// key light from the fire, cool blue night ambient." Warm light, cool
// shadow, held across the whole game. Saturation is zoned: backgrounds
// muted (NIGHT / GROUND / SURVIVOR), high saturation reserved for the
// fire, the player, pickups and effects. There is deliberately no pure
// red or bright green in the set — danger, health and warnings speak in
// ember orange (FIRE), cold/thirst/exertion in steel blue (SURVIVOR),
// foliage/poison/healthy in olive (GROUND). Text is warm cream, the
// lightest FIRE step; sprite outlines are the darkest NIGHT step.
//
// Palette budget note: the extraction itself yields 48 colours (45 after
// quantization), over the <=32 discipline budget — the NIGHT ramp's deep
// steps are the ambient gradient the night overlay and dark terrain are
// built from, so they are kept and documented rather than silently cut.
//
// EVERY render colour in the game comes from this module: hex literals
// and numeric rgba() tuples exist nowhere else (logic-v14 asserts it).
// Use rgba(hex, alpha) for any translucent colour — never a literal
// 'rgba(r, g, b, a)' string outside this file.

/** Quantize one channel to 5 bits (art-synthesis discipline). */
export function quantizeChannel(c) {
  return Math.min(255, Math.round(Math.max(0, Math.min(255, c)) / 8) * 8);
}

/** Quantize a #rrggbb hex to 5 bits per channel. */
export function quantizeHex(hex) {
  const p = (i) => quantizeChannel(parseInt(hex.slice(i, i + 2), 16));
  return `#${[p(1), p(3), p(5)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Build an 'rgba(r, g, b, a)' string from a palette hex and an alpha. */
export function rgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** The frozen ramps (quantized, in ramp order light -> dark for FIRE,
 *  bright -> deep for NIGHT, light -> dark for GROUND / SURVIVOR). */
export const PALETTE = {
  // FIRE — warm key light, the focal point, brightest thing on screen.
  FIRE: ['#ffe8b8', '#ffd880', '#f09048', '#d88848', '#d07838', '#a86838', '#884820', '#884028', '#402828', '#301818'],
  // NIGHT — cool ambient, terrain, background (19 unique after quantization).
  NIGHT: ['#386078', '#385058', '#305060', '#305058', '#304850', '#284050', '#204850', '#204050', '#183848', '#183048', '#102840', '#102030', '#082840', '#081830', '#081020', '#001828', '#001020', '#000818', '#000008'],
  // GROUND — muted midtones: foliage, timber, dirt, stone.
  GROUND: ['#907850', '#887050', '#906840', '#807048', '#786840', '#786858', '#686050', '#606048', '#585848', '#505848'],
  // SURVIVOR — mid value, reads over dark ground: player, stone, water.
  SURVIVOR: ['#506060', '#506878', '#405868', '#485850', '#385050', '#284850'],
};

/** Every unique frozen colour, in the order above (45 total). */
export const ALL_COLOURS = [...PALETTE.FIRE, ...PALETTE.NIGHT, ...PALETTE.GROUND, ...PALETTE.SURVIVOR];

/** Semantic roles — the names render code uses. Each points at one
 *  frozen colour, so a role change is one line here, never a hunt. */
export const C = {
  // Light / text
  CREAM: '#ffe8b8', // warm cream — all text, flash-white, lightest highlight
  GOLD: '#ffd880', // gold — COUNTER!, score accents, ore, torch flame
  EMBER: '#f09048', // ember orange — fire, danger, health, berries, warmth
  EMBER_DEEP: '#d88848',
  BURNT: '#d07838', // burnt orange — HP bar, low-fuel, windup red body
  RUST: '#a86838',
  UMBER: '#884820',
  MAROON: '#884028', // dark maroon — blood, deep shadow warmth
  DARK_MAROON: '#402828', // banner backgrounds, dark timber
  BLOOD_DARK: '#301818', // darkest warm — night banner, game-over wash
  // Night / ambient
  STEEL: '#386078', // lightest night blue — ridge tint, water light
  SLATE: '#385058',
  DEEP_NIGHT: '#305060', // pond water, cold daylight ground
  NIGHT_MID: '#304850',
  NIGHT_LOW: '#204050',
  NIGHT_DEEP: '#102840', // storm banners, disabled buttons
  PANEL_DEEP: '#081020', // HUD panels, menu buttons, night overlay base
  OUTLINE: '#000008', // darkest frozen colour — every sprite outline
  // Ground / foliage / timber
  TAN: '#907850', // dry grass, dust, dirt patches
  SAND: '#887050',
  OCHRE: '#906840', // wood items, burrower label
  OLIVE: '#807048', // healthy green, sprouts, poison, spitter
  TIMBER: '#786840', // timber, trunks, traps, selected buttons
  MOSS: '#786858',
  GREY: '#506060', // stone, steel, rock faces
  DARK_OLIVE: '#606048', // day ground base
  FOLIAGE: '#585848', // bush foliage, canopy dark
  DEEP_FOLIAGE: '#505848', // darkest foliage, mire tint
  // Survivor / stone / water
  STEEL_BLUE: '#506878', // cold blue — thirst, exert, spitter, fish
  DEEP_BLUE: '#405868',
  SAGE: '#485850',
  DARK_TEAL: '#385050', // cloak shadow, dark water
};
