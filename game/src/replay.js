// The genuine replay: a deterministic pilot that plays Emberwild from a
// fresh reset with only legitimate gameplay inputs — walk, chop, build, cook,
// fight, light and repair the beacon — and wins. No injected resources, no
// teleports, no staged wolves: every structure is built by walking to the
// spot and pressing the key, every wolf comes from the real night spawns.
// The same seed replays identically (the world is fully seeded in v7), so
// the recorded seed + action log reproduces the run exactly.
//
// v10: the pilot can also play the FULL campaign — beacon victory on
// Night 3, then an ore expedition to Frost Ridge, bench upgrades, axe and
// armor crafting, traps and farms, and the Night 5 Ashlord boss fight.
// The campaign option ('beacon' vs 'full') and the equipment/trap/farm
// options pick the strategy; the pilot is the same legitimate-input
// machine, extended with zone routing (waypoints through the gates) and a
// boss pilot that reads only the boss's windup telegraphs.
import { STEP, DAY_LENGTH_SECONDS, PLAYER, BEACON, CRAFT, DODGE, WORLD_HEIGHT, WORLD_WIDTH, ASHLORD, STORAGE, SHELTER } from './config.js';
import { resetWorld, stepWorld, isNight, stormActive } from './world.js';
import { isFireLit } from './build.js';
import { routeWaypoints, nearestOre, nearestHerb, campPosition, inHazard, inCold, isNearShore } from './zones.js';

// Camp layout, absolute coordinates. Spawn is (1300, 940); the starter
// campfire sits at (1390, 880). The walls sit in a cluster east/south of the
// workbench so the player can stand within 78px of each wall AND within
// 130px of the bench at the same time (reinforce needs both), while the
// beacon stays >=56px from every wall and within 130px of the bench.
const CAMP = {
  bench: { x: 1540, y: 960 },
  beaconSpot: { x: 1420, y: 960 }, // player stands here, facing east: beacon lands at (1466, 990)
  walls: [
    { x: 1640, y: 900 },
    { x: 1640, y: 1020 },
    { x: 1540, y: 1080 },
  ],
  fire: { x: 1390, y: 880 },
};

// The Wildwater Expedition's fishing spot: 30px outside the pond's south
// shore (pond centre 2028,432; south shore y 525), well inside the 48px
// shoreline band, approached from the south so the walk never crosses the
// water.
const POND_SHORE = { x: 2028, y: 555 };

// Deterministic obstacle recovery for the pilot: every 0.75s of sim time,
// if the pilot intended to move for at least half the window but the player
// made less than 12px of progress, steer at an alternative angle
// (±45°/±90°/±135°, cycling) for 0.5s. No teleports, no collision changes,
// no coordinate assignment — the player still walks through the real
// simulation, just in a different direction for half a second.
const STUCK_CHECK_SECONDS = 0.75;
const STUCK_MIN_MOVE = 12;
const STUCK_RECOVER_SECONDS = 0.5;
const STUCK_ANGLES = [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, (3 * Math.PI) / 4, -(3 * Math.PI) / 4];

function applyStuckRecovery(world, state, input) {
  const nav = state.nav;
  const now = world.time;
  const intends = input.mx !== 0 || input.my !== 0;
  nav.windowTicks += 1;
  if (intends) nav.intendedTicks += 1;
  // Recovery in progress: rotate the intended direction.
  if (now < nav.recoveringUntil && intends) {
    const cos = Math.cos(nav.recoverAngle);
    const sin = Math.sin(nav.recoverAngle);
    return { ...input, mx: input.mx * cos - input.my * sin, my: input.mx * sin + input.my * cos };
  }
  if (now - nav.lastCheck >= STUCK_CHECK_SECONDS) {
    const moved = Math.hypot(world.player.x - nav.lastX, world.player.y - nav.lastY);
    if (nav.intendedTicks >= nav.windowTicks / 2 && moved < STUCK_MIN_MOVE) {
      nav.recoverAngle = STUCK_ANGLES[nav.recoverCount % STUCK_ANGLES.length];
      nav.recoverCount += 1;
      nav.recoveringUntil = now + STUCK_RECOVER_SECONDS;
    }
    nav.lastCheck = now;
    nav.lastX = world.player.x;
    nav.lastY = world.player.y;
    nav.windowTicks = 0;
    nav.intendedTicks = 0;
  }
  return input;
}

function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

/** Movement toward a point: unit axes, or zeros when already there. */
function moveToward(px, py, tx, ty) {
  const dx = tx - px;
  const dy = ty - py;
  const len = Math.hypot(dx, dy);
  if (len < 14) return { mx: 0, my: 0, arrived: true };
  return { mx: dx / len, my: dy / len, arrived: false };
}

function nearestNode(world, kinds) {
  const p = world.player;
  let best = null;
  let bestDist = Infinity;
  const lists = kinds.includes('tree') ? world.trees : [];
  const rocks = kinds.includes('rock') ? world.rocks : [];
  const bushes = kinds.includes('bush') ? world.bushes : [];
  for (const node of [...lists, ...rocks, ...bushes]) {
    if (node.hitsLeft <= 0) continue;
    // Emberwood only (v10): nodes in the Mire fog or the Ridge cold are
    // hazards, not gather targets. A node in a hazard is skipped, so the
    // pilot waits for an Emberwood node to regrow instead of walking
    // into the fog and coming back mauled.
    if (inHazard(node.x, node.y)) continue;
    const d = dist(p.x, p.y, node.x, node.y);
    if (d < bestDist) { bestDist = d; best = node; }
  }
  return best ? { node: best, d: bestDist } : null;
}

function baseInput(world, extra = {}) {
  const p = world.player;
  return {
    mx: 0, my: 0, gather: false, attack: false, build: null,
    eat: false, cook: false, eatMeal: false, refuel: false,
    reinforce: false, shelter: false, beacon: false, repair: false,
    craftRod: false, fish: false, cookFish: false, dodge: false,
    dodgeX: 0, dodgeY: 0,
    // v10: equipment and base upgrades.
    upgradeBench: false, craftAxe: false, craftArmor: false,
    buildWatchtower: false, buildTrap: false, farm: false,
    // v11: T drink, N sleep, I bandage, M medicine, L warehouse
    // (build: 'warehouse'), Y deposit, P withdraw.
    drink: false, sleep: false, bandage: false, medicine: false,
    deposit: false, withdraw: false,
    aimX: p.x, aimY: p.y, ...extra,
  };
}

/** Navigate to (tx, ty) through the zone gates: the route is the
 * deterministic waypoint list (gate, then target); the pilot walks to the
 * first waypoint it has not reached yet. Returns a movement input, or null
 * when already there. The stuck-recovery wrapper still applies on top. */
function navigateTo(world, tx, ty) {
  const p = world.player;
  const route = routeWaypoints(p.x, p.y, tx, ty);
  for (const point of route) {
    const d = dist(p.x, p.y, point.x, point.y);
    if (d > 30) {
      const mv = moveToward(p.x, p.y, point.x, point.y);
      return baseInput(world, { mx: mv.mx, my: mv.my, aimX: point.x, aimY: point.y });
    }
  }
  return null;
}

/** Walk to the nearest ore deposit and mine it. Returns an input while
 * travelling/mining, or null when no living ore is left. */
function gatherOreStep(world, state) {
  const p = world.player;
  const found = nearestOre(world, p.x, p.y);
  if (!found) return null;
  const { node, d } = found;
  if (d < PLAYER.gatherRange) {
    return baseInput(world, { gather: true, aimX: node.x, aimY: node.y });
  }
  return navigateTo(world, node.x, node.y) || baseInput(world);
}

/** Walk to the nearest herb bush and gather it. Same shape as ore. */
function gatherHerbStep(world, state) {
  const p = world.player;
  const found = nearestHerb(world, p.x, p.y);
  if (!found) return null;
  const { node, d } = found;
  if (d < PLAYER.gatherRange) {
    return baseInput(world, { gather: true, aimX: node.x, aimY: node.y });
  }
  return navigateTo(world, node.x, node.y) || baseInput(world);
}

// ---------------------------------------------------------------- v11 pilot
// helpers: thirst, safe herbs, warming fires, sleep, first aid.

/** The nearest SAFE herb: outside the poison fog (x < 2100) and within
 * maxDist of the player. Herbs deeper in the Mire are never worth the
 * fog — the pilot gathers bandage material only where it is safe. */
function safeHerbNear(world, maxDist) {
  const p = world.player;
  let best = null;
  let bestDist = maxDist;
  for (const herb of world.herbs || []) {
    if (herb.hitsLeft <= 0) continue;
    if (herb.x >= 2100) continue; // poison fog starts at x = 2100
    const d = dist(p.x, p.y, herb.x, herb.y);
    if (d < bestDist) { bestDist = d; best = herb; }
  }
  return best ? { node: best, d: bestDist } : null;
}

/** Walk to a safe herb and gather it. Returns an input while travelling /
 * gathering, or null when no safe herb is in range. */
function gatherSafeHerbStep(world, state, maxDist = 400) {
  const p = world.player;
  const found = safeHerbNear(world, maxDist);
  if (!found) return null;
  const { node, d } = found;
  if (d < PLAYER.gatherRange) {
    return baseInput(world, { gather: true, aimX: node.x, aimY: node.y });
  }
  return navigateTo(world, node.x, node.y) || baseInput(world);
}

/** Drink at the pond: walk to the shore, press T, then stand still for
 * the 2s channel. Returns an input while the detour is running. */
function drinkStep(world, state) {
  const p = world.player;
  // Mid-channel: stand still — any movement cancels the drink.
  if (world.drinking && world.drinking.active) return baseInput(world);
  if (isNearShore(world, p.x, p.y)) {
    noteAction(state, world, 'drink');
    return baseInput(world, { drink: true });
  }
  return navigateTo(world, POND_SHORE.x, POND_SHORE.y) || baseInput(world, { drink: true });
}

/** First aid, highest priority in every pilot: use a bandage the moment
 * the pilot is bleeding (and has one), take medicine when sick. Returns
 * an input, or null when no first aid is needed. */
function firstAidStep(world, state) {
  const p = world.player;
  if (p.bleeding && (p.bandages || 0) > 0) {
    noteAction(state, world, 'use-bandage');
    return baseInput(world, { bandage: true });
  }
  if (p.sick && (p.medicine || 0) > 0) {
    noteAction(state, world, 'use-medicine');
    return baseInput(world, { medicine: true });
  }
  return null;
}

/**
 * A wolf winding up on the player: the most dangerous one, if the player
 * stands inside its committed strike corridor. The corridor is what the
 * red telegraph wedge shows — observable state only, no hidden info: the
 * pilot never sees a future attack, only the windup in front of it.
 */
function windupThreat(world) {
  const p = world.player;
  let best = null;
  let bestDist = Infinity;
  for (const wolf of world.wolves) {
    if (wolf.state !== 'windup') continue;
    const d = dist(p.x, p.y, wolf.x, wolf.y);
    if (d > 170) continue;
    const toPlayer = Math.atan2(p.y - wolf.y, p.x - wolf.x);
    let diff = toPlayer - (wolf.attackDir || 0);
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) > 0.6) continue; // the player is already off the line
    if (d < bestDist) { bestDist = d; best = wolf; }
  }
  return best;
}

/** True when dodging 95px from (x, y) along (dx, dy) stays clear of walls,
 * the beacon, and the world edge. */
function dodgePathClear(world, x, y, dx, dy) {
  const ex = x + dx * DODGE.distance;
  const ey = y + dy * DODGE.distance;
  for (const wall of world.walls) {
    if (Math.hypot(ex - wall.x, ey - wall.y) < CRAFT.wallBlockRadius + PLAYER.radius + 6) return false;
  }
  if (world.beacon && Math.hypot(ex - world.beacon.x, ey - world.beacon.y) < BEACON.blockRadius + PLAYER.radius + 6) return false;
  return ex >= 24 && ex <= WORLD_WIDTH - 24 && ey >= 24 && ey <= WORLD_HEIGHT - 24;
}

/**
 * The pilot's dodge decision. Returns a dodge input, or null.
 * - tactical: dodge a real windup threat, perpendicular to the committed
 *   line (both sides tried, then straight away as a last resort).
 * - excessive: dodge on cooldown whenever a wolf is near, windup or not —
 *   the food-wasting strategy.
 * - spam: never dodge.
 */
function maybeDodge(world, state) {
  const mode = state.combatMode;
  if (mode === 'spam') return null;
  const p = world.player;
  if (p.dodgeTimer > 0 || p.dodgeCooldown > 0) return null;
  if (p.hunger < DODGE.hungerCost) return null;
  if (mode === 'tactical') {
    const threat = windupThreat(world);
    if (!threat) return null;
    const dir = threat.attackDir || 0;
    const candidates = [
      { x: -Math.sin(dir), y: Math.cos(dir) },
      { x: Math.sin(dir), y: -Math.cos(dir) },
      { x: -Math.cos(dir), y: -Math.sin(dir) },
    ];
    for (const c of candidates) {
      if (dodgePathClear(world, p.x, p.y, c.x, c.y)) {
        return baseInput(world, { dodge: true, dodgeX: c.x, dodgeY: c.y });
      }
    }
    return null;
  }
  // excessive: any wolf within 220px is an excuse to dodge.
  let near = null;
  let nearDist = 220;
  for (const wolf of world.wolves) {
    const d = dist(p.x, p.y, wolf.x, wolf.y);
    if (d < nearDist) { nearDist = d; near = wolf; }
  }
  if (!near) return null;
  const away = Math.atan2(p.y - near.y, p.x - near.x);
  const dir = away + Math.PI / 2; // sideways, whether or not an attack is coming
  return baseInput(world, { dodge: true, dodgeX: Math.cos(dir), dodgeY: Math.sin(dir) });
}

/** The wolf to fight: in tactical mode a wolf in its recovery window
 * first (the counterattack), else the nearest wolf. */
function fightTarget(world, state) {
  const p = world.player;
  if (state.combatMode === 'tactical') {
    let best = null;
    let bestDist = Infinity;
    for (const wolf of world.wolves) {
      if (wolf.state !== 'recovery') continue;
      const d = dist(p.x, p.y, wolf.x, wolf.y);
      if (d < 260 && d < bestDist) { bestDist = d; best = wolf; }
    }
    if (best) return best;
  }
  let nearest = null;
  let nearestDist = Infinity;
  for (const wolf of world.wolves) {
    const d = dist(p.x, p.y, wolf.x, wolf.y);
    if (d < nearestDist) { nearestDist = d; nearest = wolf; }
  }
  return nearest;
}

/** The Ashlord boss pilot (Night 5). Reads only the boss's telegraphs —
 * the same observable state the renderer draws:
 * - heavy windup (0.8s): dodge perpendicular to the committed line, like a
 *   wolf windup, before the lunge.
 * - slam windup (1.0s): walk out of the 130px ground circle at (slamX,
 *   slamY) — the circle is drawn, so the escape direction is visible.
 * - recovery (0.8-1.2s): close in and strike — the counter window.
 * - otherwise: close in and fight; eat a meal when hurt.
 * The boss does not fear fire, so there is no campfire to hide behind;
 * the pilot fights it in the open, at the camp. */
function bossPilot(world, state) {
  const p = world.player;
  const boss = world.boss;
  if (!boss) return nightPilot(world, state);
  // v11: bleed first — a bandage now is worth more than a swing.
  const aid = firstAidStep(world, state);
  if (aid) return aid;
  // Eat when hurt and a meal is on hand — before anything else.
  if (p.health < 50 && p.meals > 0) return baseInput(world, { eatMeal: true });
  if (p.health < 35 && p.berries > 0) return baseInput(world, { eat: true });
  // The pack still hunts on Night 5: dodge a wolf windup first, like any
  // other night — the boss is the priority, but a wolf bite is still a bite.
  const wolfDodge = maybeDodge(world, state);
  if (wolfDodge) return wolfDodge;
  // Heavy windup: dodge perpendicular to the committed line.
  if (boss.state === 'windup' && boss.attackPattern === 'heavy' && p.dodgeTimer <= 0 && p.dodgeCooldown <= 0 && p.hunger >= DODGE.hungerCost) {
    const d = dist(p.x, p.y, boss.x, boss.y);
    if (d < 200) {
      const toPlayer = Math.atan2(p.y - boss.y, p.x - boss.x);
      let diff = toPlayer - (boss.attackDir || 0);
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.6) {
        const dir = boss.attackDir || 0;
        const candidates = [
          { x: -Math.sin(dir), y: Math.cos(dir) },
          { x: Math.sin(dir), y: -Math.cos(dir) },
          { x: -Math.cos(dir), y: -Math.sin(dir) },
        ];
        for (const c of candidates) {
          if (dodgePathClear(world, p.x, p.y, c.x, c.y)) {
            return baseInput(world, { dodge: true, dodgeX: c.x, dodgeY: c.y });
          }
        }
      }
    }
  }
  // Slam windup: leave the circle. The slam target is fixed at windup
  // start, so the escape direction is the line away from its centre.
  if (boss.state === 'windup' && boss.attackPattern === 'slam') {
    const dCentre = dist(p.x, p.y, boss.slamX, boss.slamY);
    if (dCentre < ASHLORD.slamRadius + 30) {
      const away = Math.atan2(p.y - boss.slamY, p.x - boss.slamX);
      const tx = boss.slamX + Math.cos(away) * (ASHLORD.slamRadius + 60);
      const ty = boss.slamY + Math.sin(away) * (ASHLORD.slamRadius + 60);
      const mv = moveToward(p.x, p.y, tx, ty);
      return baseInput(world, { mx: mv.mx, my: mv.my, aimX: tx, aimY: ty });
    }
    // Already clear: hold position and watch for the recovery.
    return baseInput(world);
  }
  // Recovery: close in and strike — the counter window.
  // Any other state: close in and fight; the axe out-ranges the boss's
  // 44px attack range when the player strikes from 84px.
  const dBoss = dist(p.x, p.y, boss.x, boss.y);
  const mv = moveToward(p.x, p.y, boss.x, boss.y);
  return baseInput(world, { mx: mv.mx, my: mv.my, attack: dBoss < 110, aimX: boss.x, aimY: boss.y });
}

/** One pilot step: read the world, return this tick's legitimate input.
 * The result passes through the stuck-recovery wrapper, which may rotate
 * a blocked movement direction — never a teleport, never a coordinate set. */
export function replayPilot(world, state) {
  const night = isNight(world);
  let input;
  // v11: a sleeping pilot stands still — no pilot (day, night, siege, or
  // boss) may move it, or the sleep is lost to its own input (a farm
  // harvest or a drink detour mid-sleep wakes the sleeper).
  if (world.player.sleeping) return applyStuckRecovery(world, state, baseInput(world));
  // v13: a Quick Siege run plays the siege pilot from the staged dusk —
  // the dusk hold, then the existing siege defence once night falls.
  // The classic dispatch below is untouched.
  if (state.mode === 'siege') return siegeRunPilot(world, state);
  // Night 5: Ashlord is active — the boss pilot runs the fight. The boss
  // is stepped after the pack, so the pilot's killing blow resolves first.
  if (world.boss) input = bossPilot(world, state);
  else if (world.day >= 3 && night) input = siegePilot(world, state);
  else if (night) input = nightPilot(world, state);
  else input = dayPilot(world, state);
  return applyStuckRecovery(world, state, input);
}

/** Quick Siege (v13): the staged Day 3 dusk run. Before night, hold by
 * the starter fire and stay warm — no beacon press (activateBeacon
 * refuses before nightfall, and spamming it would only fill the log).
 * Once night falls, the existing siege defence takes over: light the
 * beacon, repair and stoke it, fight the wolves off it. */
function siegeRunPilot(world, state) {
  if (!isNight(world)) {
    const dodge = maybeDodge(world, state);
    if (dodge) return dodge;
    const aid = firstAidStep(world, state);
    if (aid) return aid;
    const p = world.player;
    const fire = world.fires[0];
    if (!fire) return baseInput(world);
    const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
  }
  return siegePilot(world, state);
}

function siegePilot(world, state) {
  const dodge = maybeDodge(world, state);
  if (dodge) return dodge;
  // v11: bleed first — a bandage now is worth more than a swing.
  const aid = firstAidStep(world, state);
  if (aid) return aid;
  const p = world.player;
  const beacon = world.beacon;
  const fire = world.fires[0];
  // Late fishing (experiment strategy C only): after the signal is banked,
  // leave the camp, fish the pond, and come back to cook. The beacon keeps
  // taking damage while the pilot is away — that is the measured cost.
  if (state.fishMode === 'late' && !state.lateFished && beacon && beacon.signalDone) {
    const late = lateFishingStep(world, state);
    if (late) return late;
  }
  // Light the beacon at nightfall.
  if (beacon && !beacon.lit && p.wood >= 4) {
    noteAction(state, world, 'light-beacon');
    return baseInput(world, { beacon: true });
  }
  // Repair when hurt and wood is on hand — but fight first: never stand at
  // the beacon repairing while a wolf is close enough to chew it.
  const wolfNearBeacon = beacon && beacon.lit
    ? world.wolves.some((w) => dist(w.x, w.y, beacon.x, beacon.y) < 150)
    : false;
  if (beacon && beacon.lit && beacon.health < beacon.maxHealth - 5 && p.wood >= 2 && !wolfNearBeacon) {
    const d = dist(p.x, p.y, beacon.x, beacon.y);
    if (d < 78) {
      noteAction(state, world, 'repair-beacon');
      state.repairs += 1;
      return baseInput(world, { repair: true });
    }
    const mv = moveToward(p.x, p.y, beacon.x, beacon.y);
    if (!mv.arrived) return baseInput(world, { mx: mv.mx, my: mv.my, aimX: beacon.x, aimY: beacon.y });
  }
  // Stoke the beacon before it burns out, stoke the fire too. Both need the
  // player in range: walk there first instead of spamming a failing key.
  if (beacon && beacon.lit && beacon.fuel < 20 && p.wood >= 2) {
    if (dist(p.x, p.y, beacon.x, beacon.y) < 170) {
      noteAction(state, world, 'stoke-beacon');
      return baseInput(world, { beacon: true });
    }
    const mv = moveToward(p.x, p.y, beacon.x, beacon.y);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: beacon.x, aimY: beacon.y });
  }
  if (fire && isFireLit(fire) && fire.fuel < 25 && p.wood >= 2) {
    if (dist(p.x, p.y, fire.x, fire.y) < 120) {
      noteAction(state, world, 'stoke-fire');
      return baseInput(world, { refuel: true });
    }
    const mv = moveToward(p.x, p.y, fire.x + 40, fire.y + 40);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
  }
  // Hurt: eat a meal for the HP, even when hunger is fine. A meal restores
  // both — after the boss dies, this is what keeps the pilot alive to dawn.
  if (p.health < 50 && p.meals > 0) return baseInput(world, { eatMeal: true });
  if (p.hunger < 45 && p.meals > 0) return baseInput(world, { eatMeal: true });
  if (p.hunger < 45 && p.berries > 0) return baseInput(world, { eat: true });
  // Defend: the nearest wolf to the beacon, else the nearest to the player.
  // The chase radius is deliberately short: wolves close enough to the
  // beacon get one or two chews in before the pilot reaches them, so the
  // siege genuinely threatens the beacon instead of being swatted at range.
  let target = null;
  let targetDist = Infinity;
  if (beacon) {
    for (const wolf of world.wolves) {
      const d = dist(wolf.x, wolf.y, beacon.x, beacon.y);
      if (d < 200 && d < targetDist) { targetDist = d; target = wolf; }
    }
  }
  let toPlayer = null;
  let toPlayerDist = Infinity;
  for (const wolf of world.wolves) {
    const d = dist(wolf.x, wolf.y, p.x, p.y);
    if (d < toPlayerDist) { toPlayerDist = d; toPlayer = wolf; }
  }
  const chase = target || (state.combatMode === 'tactical' ? fightTarget(world, state) : null) || toPlayer;
  const chaseDist = chase ? dist(chase.x, chase.y, p.x, p.y) : Infinity;
  if (chase && chaseDist < 220) {
    const mv = moveToward(p.x, p.y, chase.x, chase.y);
    return baseInput(world, { mx: mv.mx, my: mv.my, gather: false, attack: chaseDist < 110, aimX: chase.x, aimY: chase.y });
  }
  // Nothing close: hold by the beacon, inside the fire's warmth.
  const hx = beacon ? beacon.x + 60 : fire.x;
  const hy = beacon ? beacon.y + 40 : fire.y;
  const mv = moveToward(p.x, p.y, hx, hy);
  return baseInput(world, { mx: mv.mx, my: mv.my, aimX: p.x, aimY: p.y });
}

/** Strategy C's late fishing: walk to the pond, cast, bring the fish home
 * and cook it. Returns an input while the expedition is running, or null
 * when it is done (or given up) so the siege defence resumes. */
function lateFishingStep(world, state) {
  const p = world.player;
  const fire = world.fires[0];
  // Mid-cast: stand still.
  if (world.fishing && world.fishing.active) return baseInput(world);
  // Fish in hand: return to the fire and cook it.
  if (p.fish >= 1) {
    // The catch is only visible here (the fish is already in the
    // inventory), so note it once — otherwise the expedition's catch
    // never appears in the action log and fishCaught undercounts.
    if (!state.lateCatchNoted) {
      state.lateCatchNoted = true;
      noteAction(state, world, 'catch-fish');
    }
    if (fire && isFireLit(fire) && dist(p.x, p.y, fire.x, fire.y) < 170) {
      state.lateFished = true;
      noteAction(state, world, 'cook-fish-meal');
      return baseInput(world, { cookFish: true });
    }
    if (!fire || !isFireLit(fire)) { state.lateFished = true; return null; }
    const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
  }
  // At the shore: cast.
  if (isNearShore(world, p.x, p.y)) {
    if (world.pond.fishStock > 0) return baseInput(world, { fish: true });
    state.lateFished = true; // pond empty: give up, defend
    return null;
  }
  // Walk to the shore.
  const mv = moveToward(p.x, p.y, POND_SHORE.x, POND_SHORE.y);
  return baseInput(world, { mx: mv.mx, my: mv.my, aimX: POND_SHORE.x, aimY: POND_SHORE.y });
}

function nightPilot(world, state) {
  const dodge = maybeDodge(world, state);
  if (dodge) return dodge;
  // v11: bleed first — a bandage now is worth more than a swing.
  const aid = firstAidStep(world, state);
  if (aid) return aid;
  const p = world.player;
  const fire = world.fires[0];
  if (fire && isFireLit(fire) && fire.fuel < 25 && p.wood >= 2) {
    if (dist(p.x, p.y, fire.x, fire.y) < 120) {
      noteAction(state, world, 'stoke-fire');
      return baseInput(world, { refuel: true });
    }
    const mv = moveToward(p.x, p.y, fire.x + 40, fire.y + 40);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
  }
  // Hurt: eat a meal for the HP, even when hunger is fine.
  if (p.health < 50 && p.meals > 0) return baseInput(world, { eatMeal: true });
  if (p.hunger < 45 && p.meals > 0) return baseInput(world, { eatMeal: true });
  if (p.hunger < 45 && p.berries > 0) return baseInput(world, { eat: true });
  // At the campfire: a recovery wolf first (counterattack), else the
  // nearest wolf, and swing at it.
  const target = fightTarget(world, state);
  const targetDist = target ? dist(target.x, target.y, p.x, p.y) : Infinity;
  if (target && targetDist < 260) {
    const mv = moveToward(p.x, p.y, target.x, target.y);
    return baseInput(world, { mx: mv.mx, my: mv.my, attack: targetDist < 110, aimX: target.x, aimY: target.y });
  }
  if (fire) {
    const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: p.x, aimY: p.y });
  }
  return baseInput(world);
}

function dayPilot(world, state) {
  const p = world.player;
  const fire = world.fires[0];
  const task = state.task;

  // v11: daytime defence — the day pilot never dodged or fought back, so
  // a wolf could bite it repeatedly while it tried to drink (seed 7:
  // 15 drink presses, 1 completed, and the pilot entered Night 5
  // bleeding with 0 bandages and died in the boss fight after killing
  // Ashlord). Dodge a windup first, then fight a wolf inside 130px
  // instead of ignoring it. Distant wolves are not chased — the day's
  // work comes first.
  const dodge = maybeDodge(world, state);
  if (dodge) return dodge;

  // Mid-cast: stand still. Any movement cancels the cast.
  if (world.fishing && world.fishing.active) return baseInput(world);
  // Late-fishing return (strategy C): a fish caught at night gets cooked
  // at dawn if the siege pilot did not finish the job.
  if (state.fishMode === 'late' && !state.lateFished && p.fish >= 1) {
    if (fire && isFireLit(fire) && dist(p.x, p.y, fire.x, fire.y) < 170) {
      state.lateFished = true;
      noteAction(state, world, 'cook-fish-meal');
      return baseInput(world, { cookFish: true });
    }
    if (!fire || !isFireLit(fire)) { state.lateFished = true; }
    else {
      const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
      return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
    }
  }

  // v11: first aid first — a bleeding pilot uses a bandage immediately.
  const aid = firstAidStep(world, state);
  if (aid) return aid;
  // v11: craft bandages to 2 when standing at the bench with a herb and
  // a hide on hand (the bench press crafts when not bleeding).
  const bench = world.workbenches[0];
  if (bench && (p.bandages || 0) < 2 && (p.herbs || 0) >= 1 && (p.hides || 0) >= 1
      && dist(p.x, p.y, bench.x, bench.y) < 130) {
    noteAction(state, world, 'craft-bandage');
    return baseInput(world, { bandage: true });
  }
  // v11: bleeding with no bandage and no herb — go get a safe herb now,
  // wherever the nearest one is. Bleeding out costs more than the walk.
  if (p.bleeding && (p.bandages || 0) === 0 && (p.herbs || 0) < 1) {
    const herbStep = gatherSafeHerbStep(world, state, 1e9);
    if (herbStep) return herbStep;
  }
  // v11: fight a wolf that is already on the pilot — inside 130px it is
  // about to bite, and the drink channel (or a gather swing) cancels on
  // any damage. Move to it and swing in range; do not chase further.
  const nearWolf = world.wolves.find((w) => dist(w.x, w.y, p.x, p.y) < 130);
  if (nearWolf) {
    const d = dist(nearWolf.x, nearWolf.y, p.x, p.y);
    const mv = moveToward(p.x, p.y, nearWolf.x, nearWolf.y);
    return baseInput(world, { mx: mv.mx, my: mv.my, attack: d < 110, aimX: nearWolf.x, aimY: nearWolf.y });
  }
  // v11: thirst — detour to the pond when thirst drops below 50 (below
  // 30 on the Ridge expedition, where the walk back is long). One drink
  // (+40) from below 50 leaves thirst at 85+, so the detour ends there.
  const drinkAt = state.task === 'ore-expedition' ? 30 : 50;
  if (state.drinking || p.thirst < drinkAt) {
    if (p.thirst >= 85) state.drinking = false;
    else {
      state.drinking = true;
      return drinkStep(world, state);
    }
  }

  // v11: harvest a ripe farm when passing near it — a player does not let
  // a ripe plot sit while they walk past. (Before this, the pilot only
  // harvested in prep-night5 when meals >= 2 and wood >= 20, so a
  // farming pilot harvested 0.4 plots/run and the farm strategy won
  // despite its farms, not because of them. The 250px gate keeps an
  // expedition pilot from walking home mid-ore-run to pick berries.)
  const readyFarm = (world.farms || []).find((f) => f.ready);
  if (readyFarm && dist(p.x, p.y, readyFarm.x, readyFarm.y) < 250) {
    const mv = moveToward(p.x, p.y, readyFarm.x, readyFarm.y);
    if (mv.arrived || dist(p.x, p.y, readyFarm.x, readyFarm.y) < 60) {
      noteAction(state, world, 'harvest-farm');
      return baseInput(world, { farm: true });
    }
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: readyFarm.x, aimY: readyFarm.y });
  }

  // Eat when hungry, cook when berries are on hand and a fire is near.
  if (p.hunger < 40 && p.meals > 0) return baseInput(world, { eatMeal: true });
  if (p.hunger < 40 && p.berries > 0) return baseInput(world, { eat: true });
  // v11: keep a meal stock. A cooked meal heals +30 HP; a raw berry only
  // feeds hunger. The pilot used to cook only once (Day 1) and again in
  // prep-night5, so a farming pilot entered Night 5 with 0 meals and 52
  // HP and died in the boss fight (adversarial-v11: S4 0/12). A player
  // cooks whenever they have the berries and a lit fire — so does the
  // pilot now, whenever the stock drops below 2. The cook spends 2
  // berries first and only falls back to herbs when berries < 2, so the
  // guard matches that order: cook from berries only when the planting
  // reserve (1 berry per unplanted farm plot) survives the spend, and
  // from herbs only when berries are already below 2.
  if (p.meals < 2 && fire && isFireLit(fire) && dist(p.x, p.y, fire.x, fire.y) < 170) {
    const farmNeed = (world.farms || []).filter((f) => !f.planted).length;
    const canCookBerries = p.berries >= farmNeed + 2;
    const canCookHerbs = p.berries < 2 && p.herbs >= 2;
    if (canCookBerries || canCookHerbs) {
      noteAction(state, world, 'cook-meal');
      return baseInput(world, { cook: true });
    }
  }

  // v10 full campaign: after the beacon victory (Day 4+), the beacon task
  // machine hands off to the preparation chain. The ore expedition runs
  // first; the chain advances task by task through bench upgrades, axe
  // and armor crafting, traps, farms, watchtowers, and the Night 5 prep.
  // Ore needed by plan: 'max' (steel axe + iron armor) 20, 'mixed' (iron
  // axe + leather armor) 4, 'v8' 0 — one node gives 6 ore (3 hits x 2).
  if (state.campaign === 'full' && world.progress.beaconCompleted && world.day >= 4 && !state.v10Started) {
    state.v10Started = true;
    state.oreNeeded = state.equipment === 'max' ? 20 : state.equipment === 'mixed' ? 4 : 0;
    state.task = 'ore-expedition';
    return dayPilot(world, state);
  }

  // Task machine: each task returns an input, or advances to the next task.
  if (task === 'ore-expedition') {
    // v11: the Ridge is cold — warmth drains 2/s here. Below 40, light a
    // warming fire on the spot and stand by it until warmth recovers to
    // 80; the fire costs 5 wood + 3 stone, and the pilot carries both.
    // (The warming state persists until 80 so the pilot does not
    // yo-yo between the fire and the ore.)
    if (inCold(p.x, p.y) && p.warmth < 80 && (state.warming || p.warmth < 40)) {
      state.warming = true;
      const lit = world.fires.find((f) => isFireLit(f) && dist(p.x, p.y, f.x, f.y) < 170);
      if (lit) {
        const mv = moveToward(p.x, p.y, lit.x, lit.y);
        if (mv.arrived || dist(p.x, p.y, lit.x, lit.y) < 100) return baseInput(world);
        return baseInput(world, { mx: mv.mx, my: mv.my, aimX: lit.x, aimY: lit.y });
      }
      if (p.wood >= 5 && p.stone >= 3) {
        noteAction(state, world, 'build-warming-fire');
        return buildStep(world, state, 'campfire', p.x, p.y);
      }
      // No materials for a fire: keep mining — warmth recovers at camp.
      state.warming = false;
    } else if (p.warmth >= 80) state.warming = false;
    if (p.ore >= state.oreNeeded || state.oreNeeded === 0) {
      noteAction(state, world, 'ore-expedition-done');
      state.oreExpeditionDone = true;
      state.task = 'upgrade-bench';
      return dayPilot(world, state);
    }
    // Mine the nearest ore. The route goes through the Ridge gate; the
    // stuck recovery handles the local obstacles on the way.
    const step = gatherOreStep(world, state);
    if (step) return step;
    // No living ore left and still short: the expedition is done anyway
    // (the plan falls back to what it has).
    state.oreExpeditionDone = true;
    state.task = 'upgrade-bench';
    return dayPilot(world, state);
  }
  if (task === 'upgrade-bench') {
    const bench = world.workbenches[0];
    const targetTier = state.equipment === 'max' ? 3 : state.equipment === 'mixed' ? 2 : 1;
    if (!bench || (bench.tier || 1) >= targetTier) { state.task = 'craft-axe'; return dayPilot(world, state); }
    const tier = bench.tier || 1;
    const needWood = tier === 1 ? 6 : 8;
    const needStone = tier === 1 ? 4 : 0;
    const needOre = tier === 1 ? 0 : 4;
    if (p.wood < needWood) return gatherStep(world, state, ['tree']);
    if (p.stone < needStone) return gatherStep(world, state, ['rock']);
    if (p.ore < needOre) {
      const step = gatherOreStep(world, state);
      if (step) return step;
      state.task = 'craft-axe'; return dayPilot(world, state);
    }
    if (dist(p.x, p.y, bench.x, bench.y) < 130) {
      noteAction(state, world, 'upgrade-bench');
      return baseInput(world, { upgradeBench: true });
    }
    const mv = moveToward(p.x, p.y, bench.x, bench.y);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: bench.x, aimY: bench.y });
  }
  if (task === 'craft-axe') {
    const bench = world.workbenches[0];
    const target = state.equipment === 'max' ? 'steel' : state.equipment === 'mixed' ? 'iron' : 'stone';
    if (!bench || (p.axeTier || 'stone') === target) { state.task = 'craft-armor'; return dayPilot(world, state); }
    const wantIron = (p.axeTier || 'stone') === 'stone';
    const needOre = wantIron ? 4 : 6;
    const needWood = wantIron ? 3 : 4;
    if (p.ore < needOre) {
      const step = gatherOreStep(world, state);
      if (step) return step;
      state.task = 'craft-armor'; return dayPilot(world, state);
    }
    if (p.wood < needWood) return gatherStep(world, state, ['tree']);
    if (dist(p.x, p.y, bench.x, bench.y) < 130) {
      noteAction(state, world, wantIron ? 'craft-iron-axe' : 'craft-steel-axe');
      return baseInput(world, { craftAxe: true });
    }
    const mv = moveToward(p.x, p.y, bench.x, bench.y);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: bench.x, aimY: bench.y });
  }
  if (task === 'craft-armor') {
    const bench = world.workbenches[0];
    const target = state.equipment === 'max' ? 'iron' : state.equipment === 'mixed' ? 'leather' : 'none';
    if (!bench || (p.armorTier || 'none') === target) { state.task = 'build-traps'; return dayPilot(world, state); }
    const wantLeather = (p.armorTier || 'none') === 'none';
    if (wantLeather) {
      if (p.hides < 3 || p.wood < 2) {
        // No hides on hand (too few wolves slain): skip armor, the plan
        // falls back to the axe it has.
        state.task = 'build-traps'; return dayPilot(world, state);
      }
    } else if (p.ore < 6) {
      const step = gatherOreStep(world, state);
      if (step) return step;
      state.task = 'build-traps'; return dayPilot(world, state);
    }
    if (dist(p.x, p.y, bench.x, bench.y) < 130) {
      noteAction(state, world, wantLeather ? 'craft-leather-armor' : 'craft-iron-armor');
      return baseInput(world, { craftArmor: true });
    }
    const mv = moveToward(p.x, p.y, bench.x, bench.y);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: bench.x, aimY: bench.y });
  }
  if (task === 'build-traps') {
    const target = state.trapMode === 'heavy' ? 3 : state.trapMode === 'some' ? 1 : 0;
    if ((world.traps || []).length >= target) { state.task = 'build-farms'; return dayPilot(world, state); }
    if (p.wood < 4 || p.stone < 2) return gatherStep(world, state, p.stone < 2 ? ['rock'] : ['tree']);
    // Trap spots: just outside the wall line, so a wolf steps on one
    // before it reaches the walls.
    const spots = [{ x: 1700, y: 850 }, { x: 1700, y: 1080 }, { x: 1580, y: 1150 }];
    const spot = spots[(world.traps || []).length % spots.length];
    const mv = moveToward(p.x, p.y, spot.x, spot.y);
    if (mv.arrived) {
      noteAction(state, world, 'build-trap');
      return baseInput(world, { buildTrap: true });
    }
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: spot.x, aimY: spot.y });
  }
  if (task === 'build-farms') {
    const target = (state.farmMode === 'some' || state.farmMode === 'heavy') ? 2 : 0;
    const farms = world.farms || [];
    if (farms.length >= target) {
      // All plots built: plant any that are empty, then move on.
      const empty = farms.find((f) => !f.planted);
      if (!empty) { state.task = 'build-watchtower'; return dayPilot(world, state); }
      if (p.berries < 1) { state.task = 'build-watchtower'; return dayPilot(world, state); }
      const mv = moveToward(p.x, p.y, empty.x, empty.y);
      if (mv.arrived || dist(p.x, p.y, empty.x, empty.y) < 60) {
        noteAction(state, world, 'plant-farm');
        return baseInput(world, { farm: true });
      }
      return baseInput(world, { mx: mv.mx, my: mv.my, aimX: empty.x, aimY: empty.y });
    }
    if (p.wood < 4 || p.stone < 2) return gatherStep(world, state, p.stone < 2 ? ['rock'] : ['tree']);
    // Farm spots, 120px apart: a new plot must clear the 60px gap from
    // any existing structure, so spots closer than that fail the build
    // forever and the pilot presses the key in a loop.
    const spots = [{ x: 1420, y: 1100 }, { x: 1540, y: 1100 }];
    const spot = spots[farms.length % spots.length];
    const mv = moveToward(p.x, p.y, spot.x, spot.y);
    if (mv.arrived) {
      noteAction(state, world, 'build-farm');
      return baseInput(world, { farm: true });
    }
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: spot.x, aimY: spot.y });
  }
  if (task === 'build-watchtower') {
    const target = state.watchtowerMode === 'heavy' ? 2 : state.watchtowerMode === 'some' ? 1 : 0;
    if ((world.watchtowers || []).length >= target) { state.task = 'build-warehouse'; return dayPilot(world, state); }
    if (p.wood < 6 || p.stone < 4) return gatherStep(world, state, p.stone < 4 ? ['rock'] : ['tree']);
    const spots = [{ x: 1500, y: 850 }, { x: 1650, y: 950 }];
    const spot = spots[(world.watchtowers || []).length % spots.length];
    const mv = moveToward(p.x, p.y, spot.x, spot.y);
    if (mv.arrived) {
      noteAction(state, world, 'build-watchtower');
      return baseInput(world, { buildWatchtower: true });
    }
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: spot.x, aimY: spot.y });
  }
  if (task === 'build-warehouse') {
    // v11: one warehouse on Day 4, after the refine chain — at (1300,
    // 1080), south-west of the camp, clear of every structure (the
    // (1420, 1080) spot first considered sits 20px from farm 1 and fails
    // the 56px gap check). Then deposit once and move on to Night 5 prep.
    if ((world.warehouses || []).length >= 1) {
      if (!state.warehouseDeposited) {
        const wh = world.warehouses[0];
        if (dist(p.x, p.y, wh.x, wh.y) < 130) {
          noteAction(state, world, 'deposit-warehouse');
          state.warehouseDeposited = true;
          return baseInput(world, { deposit: true });
        }
        const mv = moveToward(p.x, p.y, wh.x, wh.y);
        return baseInput(world, { mx: mv.mx, my: mv.my, aimX: wh.x, aimY: wh.y });
      }
      state.task = 'prep-night5';
      return dayPilot(world, state);
    }
    if (p.wood < 6 || p.stone < 4) return gatherStep(world, state, p.stone < 4 ? ['rock'] : ['tree']);
    return buildStep(world, state, 'warehouse', 1300 - 46, 1080 - 30);
  }
  if (task === 'prep-night5') {
    // Final prep for Night 5: stock food and wood, keep the fire stoked,
    // harvest any ready farm, then hold by the fire until nightfall.
    // First, the fire must be lit — a dead fire means no cooking, and
    // the pilot would otherwise gather berries forever with 0 meals.
    if (fire && (!isFireLit(fire) || fire.fuel < 20)) {
      if (p.wood < 2) return gatherStep(world, state, ['tree']);
      if (dist(p.x, p.y, fire.x, fire.y) < 120) {
        noteAction(state, world, 'stoke-fire');
        return baseInput(world, { refuel: true });
      }
      const mv = moveToward(p.x, p.y, fire.x + 40, fire.y + 40);
      return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
    }
    if (p.meals >= 2 && p.wood >= 20) {
      const ready = (world.farms || []).find((f) => f.ready);
      if (ready) {
        const mv = moveToward(p.x, p.y, ready.x, ready.y);
        if (mv.arrived || dist(p.x, p.y, ready.x, ready.y) < 60) {
          noteAction(state, world, 'harvest-farm');
          return baseInput(world, { farm: true });
        }
        return baseInput(world, { mx: mv.mx, my: mv.my, aimX: ready.x, aimY: ready.y });
      }
      if (fire && isFireLit(fire) && fire.fuel < 40 && p.wood >= 2) {
        if (dist(p.x, p.y, fire.x, fire.y) < 120) return baseInput(world, { refuel: true });
        const mv = moveToward(p.x, p.y, fire.x + 40, fire.y + 40);
        return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
      }
      // v11: sleep while holding for Night 5 — same terms as wait-night
      // (tired, sheltered, 35s+ of daylight, no wolves near, and already
      // standing under the roof — pressing from far away fails in a loop).
      if (world.player.sleeping) return baseInput(world);
      if (fire && fire.shelter && (p.fatigue || 0) >= 50 && world.clock < 0.58
          && (0.58 - world.clock) * DAY_LENGTH_SECONDS >= 35
          && dist(p.x, p.y, fire.x, fire.y) < SHELTER.radius
          && !world.wolves.some((w) => dist(w.x, w.y, p.x, p.y) < 300)) {
        noteAction(state, world, 'sleep');
        return baseInput(world, { sleep: true });
      }
      if (fire) {
        const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
        return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
      }
      return baseInput(world);
    }
    if (p.meals < 2) {
      if (p.berries >= 2 && fire && isFireLit(fire)) {
        const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
        if (mv.arrived || dist(p.x, p.y, fire.x, fire.y) < 170) return baseInput(world, { cook: true });
        return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
      }
      return gatherStep(world, state, ['bush']);
    }
    return gatherStep(world, state, ['tree']);
  }
  if (task === 'gather-wood-1') {
    if (p.wood >= 24 && p.stone >= 4) { state.task = 'build-bench'; return dayPilot(world, state); }
    if (p.wood >= 24) return gatherStep(world, state, ['rock']);
    return gatherStep(world, state, ['tree']);
  }
  if (task === 'build-bench') {
    if (world.workbenches.length >= 1) {
      noteAction(state, world, 'build-workbench');
      state.task = 'fish-expedition';
      return dayPilot(world, state);
    }
    return buildStep(world, state, 'workbench', CAMP.bench.x - 46, CAMP.bench.y - 30);
  }
  if (task === 'fish-expedition') {
    if (state.fishMode === 'none') { state.task = 'gather-2'; return dayPilot(world, state); }
    return fishExpeditionStep(world, state);
  }
  if (task === 'gather-2') {
    if (p.wood >= 42 && p.stone >= 12) {
      state.task = 'build-walls';
      state.wallIndex = 0;
      state.wallsBefore = world.walls.length;
      return dayPilot(world, state);
    }
    if (p.stone < 12) return gatherStep(world, state, ['rock']);
    return gatherStep(world, state, ['tree']);
  }
  if (task === 'build-walls') {
    // The wall lands in stepWorld AFTER this input returns, so a wall built
    // since the last call means the current spot is done.
    if (world.walls.length > state.wallsBefore + state.wallIndex) {
      noteAction(state, world, 'build-wall');
      state.wallIndex += 1;
    }
    if (state.wallIndex >= CAMP.walls.length) { state.task = 'gather-3'; return dayPilot(world, state); }
    const spot = CAMP.walls[state.wallIndex];
    return buildStep(world, state, 'wall', spot.x - 46, spot.y - 30);
  }
  if (task === 'gather-3') {
    if (p.wood >= 58 && p.stone >= 28 && p.berries >= 6) { state.task = 'shelter'; return dayPilot(world, state); }
    if (p.stone < 28) return gatherStep(world, state, ['rock']);
    if (p.berries < 6) return gatherStep(world, state, ['bush']);
    return gatherStep(world, state, ['tree']);
  }
  if (task === 'shelter') {
    if (fire && fire.shelter) {
      noteAction(state, world, 'build-shelter');
      state.task = 'reinforce';
      state.wallIndex = 0;
      return dayPilot(world, state);
    }
    if (!fire) { state.task = 'reinforce'; state.wallIndex = 0; return dayPilot(world, state); }
    const mv = moveToward(p.x, p.y, fire.x + 40, fire.y + 40);
    if (mv.arrived) {
      if (p.wood >= 6 && p.stone >= 3) {
        return baseInput(world, { shelter: true });
      }
      state.task = 'gather-3';
      return dayPilot(world, state);
    }
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
  }
  if (task === 'reinforce') {
    if (state.wallIndex >= world.walls.length) { state.task = 'cook'; return dayPilot(world, state); }
    const wall = world.walls[state.wallIndex];
    if (!wall || wall.reinforced) {
      if (wall && wall.reinforced) noteAction(state, world, 'reinforce-wall');
      state.wallIndex += 1;
      return dayPilot(world, state);
    }
    if (p.stone < 3) { state.task = 'cook'; return dayPilot(world, state); }
    // Walk close before pressing: the reinforce key targets the NEAREST
    // wall, so at the 78px key range an already-reinforced wall can be
    // nearer than the target and the press fails forever. At under 50px
    // the target (walls sit ~120px apart) is always the nearest.
    const mv = moveToward(p.x, p.y, wall.x, wall.y);
    if (mv.arrived || dist(p.x, p.y, wall.x, wall.y) < 50) {
      return baseInput(world, { reinforce: true });
    }
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: wall.x, aimY: wall.y });
  }
  if (task === 'cook') {
    if (p.mealsCooked >= 1) {
      noteAction(state, world, 'cook-meal');
      state.task = 'top-up';
      return dayPilot(world, state);
    }
    if (p.berries < 2) { state.task = 'top-up'; return dayPilot(world, state); }
    if (!fire || !isFireLit(fire)) { state.task = 'top-up'; return dayPilot(world, state); }
    const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
    if (mv.arrived || dist(p.x, p.y, fire.x, fire.y) < 170) {
      return baseInput(world, { cook: true });
    }
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
  }
  if (task === 'top-up') {
    // Day 3: build the beacon in daylight. Before that, stock extra wood
    // for stokes and repairs, and keep the fire stoked.
    if (world.day >= 3) { state.task = 'build-beacon'; return dayPilot(world, state); }
    if (p.wood < 62) return gatherStep(world, state, ['tree']);
    if (fire && isFireLit(fire) && fire.fuel < 40 && p.wood >= 2) {
      if (dist(p.x, p.y, fire.x, fire.y) < 120) return baseInput(world, { refuel: true });
      const mv = moveToward(p.x, p.y, fire.x + 40, fire.y + 40);
      return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
    }
    // v11: at the wood cap further swings yield nothing — hold by the
    // fire instead of wasting them (measured: 84 wasted swings and 91s
    // pinned at the cap on seed 7 before this guard).
    if (p.wood >= STORAGE.personalCaps.wood) {
      if (fire) {
        const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
        return baseInput(world, { mx: mv.mx, my: mv.my, aimX: p.x, aimY: p.y });
      }
      return baseInput(world);
    }
    return gatherStep(world, state, ['tree']);
  }
  if (task === 'build-beacon') {
    if (world.beacon) {
      noteAction(state, world, 'build-beacon');
      state.task = 'wait-night';
      return dayPilot(world, state);
    }
    // Stage west of the spot first, then walk east into it: the beacon lands
    // 46px east of the player, so the approach must face east or the tower
    // lands out of the workbench's 130px range.
    const stage = { x: CAMP.beaconSpot.x - 60, y: CAMP.beaconSpot.y };
    if (p.x > CAMP.beaconSpot.x - 20 && p.facing !== 1) {
      const mv = moveToward(p.x, p.y, stage.x, stage.y);
      if (!mv.arrived) return baseInput(world, { mx: mv.mx, my: mv.my, aimX: stage.x, aimY: stage.y });
    }
    const mv = moveToward(p.x, p.y, CAMP.beaconSpot.x, CAMP.beaconSpot.y);
    if (mv.arrived && p.facing === 1) {
      return baseInput(world, { beacon: true });
    }
    if (mv.arrived) return baseInput(world, { mx: 1, my: 0, aimX: p.x + 50, aimY: p.y });
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: CAMP.beaconSpot.x, aimY: CAMP.beaconSpot.y });
  }
  // wait-night: hold by the fire until nightfall, then the siege pilot runs.
  // v11: sleep here when tired, the shelter is built, and at least 35s of
  // daylight remain — a 30s sleep, zero cost, under the shelter roof.
  // (The threshold is 50, not 70: measured fatigue at wait-night entry is
  // 52-56 across seeds, so 70 never fires and the pilot never sleeps.
  // Sleeping at 50 still removes 70 fatigue and heals 20 HP.)
  // The pilot must already stand under the roof (120px) before pressing:
  // pressing from 566px away just fails in a loop and never walks to the
  // fire. While asleep the pilot stands still; any damage wakes it.
  if (world.player.sleeping) return baseInput(world);
  if (fire && fire.shelter && (p.fatigue || 0) >= 50 && world.clock < 0.58
      && (0.58 - world.clock) * DAY_LENGTH_SECONDS >= 35
      && dist(p.x, p.y, fire.x, fire.y) < SHELTER.radius
      && !world.wolves.some((w) => dist(w.x, w.y, p.x, p.y) < 300)) {
    noteAction(state, world, 'sleep');
    return baseInput(world, { sleep: true });
  }
  if (fire) {
    const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: p.x, aimY: p.y });
  }
  return baseInput(world);
}

/** The Wildwater Expedition (v8): craft a rod at the bench, walk to the
 * pond, cast for 3s, and bring the fish home to cook. Day 1, in daylight,
 * back at camp before dusk. Strategy C only needs the rod on Day 1 — its
 * pond trip waits for the Night 3 siege (see lateFishingStep). */
function fishExpeditionStep(world, state) {
  const p = world.player;
  const fire = world.fires[0];
  const step = state.fishStep || 'rod';
  // Mid-cast: stand still (the cast cancels on any movement).
  if (world.fishing && world.fishing.active) return baseInput(world);
  if (step === 'rod') {
    if (!p.hasRod) {
      if (p.wood < 4) return gatherStep(world, state, ['tree']);
      if (p.stone < 2) return gatherStep(world, state, ['rock']);
      const bench = world.workbenches[0];
      if (bench && dist(p.x, p.y, bench.x, bench.y) < 130) {
        noteAction(state, world, 'craft-rod');
        return baseInput(world, { craftRod: true });
      }
      if (!bench) { state.task = 'gather-2'; return dayPilot(world, state); }
      const mv = moveToward(p.x, p.y, bench.x, bench.y);
      return baseInput(world, { mx: mv.mx, my: mv.my, aimX: bench.x, aimY: bench.y });
    }
    // Strategy C: rod in hand is enough on Day 1 — the pond trip is late.
    if (state.fishMode === 'late') { state.task = 'gather-2'; return dayPilot(world, state); }
    state.fishStep = 'shore';
    return fishExpeditionStep(world, state);
  }
  if (step === 'shore') {
    if (isNearShore(world, p.x, p.y)) {
      state.fishStep = 'cast';
      return fishExpeditionStep(world, state);
    }
    const mv = moveToward(p.x, p.y, POND_SHORE.x, POND_SHORE.y);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: POND_SHORE.x, aimY: POND_SHORE.y });
  }
  if (step === 'cast') {
    if (p.fish >= 1) {
      noteAction(state, world, 'catch-fish');
      state.fishStep = 'return';
      return fishExpeditionStep(world, state);
    }
    if (world.pond.fishStock <= 0) { state.fishStep = 'return'; return fishExpeditionStep(world, state); }
    return baseInput(world, { fish: true });
  }
  // 'return': walk home and cook the fish at the starter fire.
  // v11: on the way home, pick safe herbs (x < 2100, outside the poison
  // fog) within 400px, up to 4 herbs — bandage material for the bench.
  if (p.fish >= 1 && (p.herbs || 0) < 4) {
    const herbStep = gatherSafeHerbStep(world, state, 400);
    if (herbStep) return herbStep;
  }
  if (p.fish >= 1) {
    if (fire && isFireLit(fire) && dist(p.x, p.y, fire.x, fire.y) < 170) {
      state.fishStep = 'done';
      state.task = 'gather-2';
      noteAction(state, world, 'cook-fish-meal');
      return baseInput(world, { cookFish: true });
    }
    if (!fire || !isFireLit(fire)) { state.task = 'gather-2'; return dayPilot(world, state); }
    const mv = moveToward(p.x, p.y, fire.x + 50, fire.y + 40);
    return baseInput(world, { mx: mv.mx, my: mv.my, aimX: fire.x, aimY: fire.y });
  }
  state.task = 'gather-2';
  return dayPilot(world, state);
}

/** Walk to the nearest node of the given kinds and chop it. The pilot
 * gathers in the Emberwood only: the v10 world has hazards, and a
 * gatherer that chases the nearest node anywhere on the map walks into
 * the poison fog (or the Ridge cold) and comes back mauled. Ore and
 * herbs have their own steps (gatherOreStep / gatherHerbStep) that
 * knowingly enter the hazard zones for a purpose. */
function gatherStep(world, state, kinds) {
  const p = world.player;
  const found = nearestNode(world, kinds);
  if (!found) return baseInput(world);
  const { node, d } = found;
  if (d < PLAYER.gatherRange) {
    return baseInput(world, { gather: true, aimX: node.x, aimY: node.y });
  }
  const mv = moveToward(p.x, p.y, node.x, node.y);
  return baseInput(world, { mx: mv.mx, my: mv.my, aimX: node.x, aimY: node.y });
}

/** Walk to a build spot (player faces east on arrival) and press the key.
 * The approach stages 40px west of the spot and walks east into it, so the
 * player faces east on arrival: the structure lands 46px east of the
 * player, clear of the workbench. A west-facing build can land on the bench
 * and fail the 44px gap check forever — on seed 29 the pilot pressed build
 * for 10s at one spot because the wall kept landing 43px from the bench.
 *
 * Two guards against oscillation on the 14px arrival boundary: the stage
 * is a one-way gate in x (once east of it, the pilot never walks back to
 * it), and a facing step sets faceEastFor, which presses the build on the
 * very next call at the same spot instead of re-approaching. */
function buildStep(world, state, kind, px, py) {
  const p = world.player;
  // A build pressed right after the facing step, at the same spot, lands
  // where the pilot means it to — retry the build without re-approaching.
  // The guard (same spot, facing east, within 30px) makes a stale flag
  // from an interrupted night harmless: it simply does not fire.
  if (state.faceEastFor && state.faceEastFor.kind === kind
      && Math.abs(state.faceEastFor.px - px) < 1 && Math.abs(state.faceEastFor.py - py) < 1
      && p.facing === 1 && Math.hypot(p.x - px, p.y - py) < 30) {
    state.faceEastFor = null;
    return baseInput(world, { build: kind });
  }
  state.faceEastFor = null;
  const stage = { x: px - 40, y: py };
  if (p.x < stage.x - 4) {
    const toStage = moveToward(p.x, p.y, stage.x, stage.y);
    // Arrived at the stage (within 14px) means the pilot is already west
    // of the spot and facing east — fall through to the spot instead of
    // standing still on a zero moveToward vector.
    if (!toStage.arrived) {
      return baseInput(world, { mx: toStage.mx, my: toStage.my, aimX: stage.x, aimY: stage.y });
    }
  }
  const mv = moveToward(p.x, p.y, px, py);
  if (mv.arrived) {
    if (p.facing === 1) return baseInput(world, { build: kind });
    state.faceEastFor = { kind, px, py };
    return baseInput(world, { mx: 1, my: 0, aimX: p.x + 50, aimY: p.y });
  }
  return baseInput(world, { mx: mv.mx, my: mv.my, aimX: px, aimY: py });
}

function noteAction(state, world, action) {
  // One note per action per 2s of sim time: a failing key issued every step
  // (out of range, on cooldown) must not flood the recorded input sequence.
  const last = state.lastNote?.[action] ?? -99;
  if (world.time - last < 2) return;
  (state.lastNote ??= {})[action] = world.time;
  state.actions.push({
    t: Math.round(world.time * 10) / 10,
    day: world.day,
    clock: Math.round(world.clock * 100) / 100,
    action,
    wood: world.player.wood,
    stone: world.player.stone,
    hp: Math.round(world.player.health),
  });
}

export function createReplayState(options = {}) {
  return {
    task: 'gather-wood-1', wallIndex: 0, wallsBefore: 0, repairs: 0, actions: [],
    // v13: the run type the pilot plays — 'classic' (the full 5-day
    // campaign) or 'siege' (the staged Quick Siege: dusk hold, then the
    // existing siege defence). The classic pilot never sees this field.
    mode: options.mode || 'classic',
    // Food strategy: 'day' (the v8 default — fish on Day 1, home before
    // dusk), 'none' (berries only, no rod, no fishing) or 'late' (rod on
    // Day 1, fish during the Night 3 siege after the signal is banked).
    fishMode: options.fishMode || 'day',
    // Combat strategy: 'tactical' (dodge windups, counter recovery),
    // 'spam' (never dodge), or 'excessive' (dodge on cooldown).
    combatMode: options.combatMode || 'tactical',
    // Campaign: 'beacon' (stop at the Night 3-4 beacon victory, ~280s) or
    // 'full' (keep going after it — ore expedition, upgrades, traps,
    // farms, the Night 5 Ashlord fight, full victory at dawn Day 6).
    campaign: options.campaign || 'beacon',
    // Equipment plan (v10): 'v8' (stone axe, no armor — the baseline),
    // 'mixed' (iron axe + leather armor), or 'max' (steel axe + iron
    // armor). The plan decides how much ore the Day 4 expedition mines
    // and which bench/axe/armor steps the task machine runs.
    equipment: options.equipment || 'v8',
    // Base upgrades (v10): 'none' (no traps/farms/watchtower), 'some'
    // (1 trap, 1 farm, 1 watchtower), or 'heavy' (3 traps, 2 farms,
    // 2 watchtowers).
    trapMode: options.trapMode || 'none',
    farmMode: options.farmMode || 'none',
    watchtowerMode: options.watchtowerMode || 'none',
    // v10 expedition state: how much ore the plan needs, and whether the
    // expedition has run.
    oreNeeded: 0,
    oreExpeditionDone: false,
    v10Started: false,
    // v11 pilot state: drinking detour, Ridge warming, warehouse deposit.
    drinking: false,
    warming: false,
    warehouseDeposited: false,
    fishStep: 'rod',
    lateFished: false,
    lateCatchNoted: false,
    faceEastFor: null,
    // Stuck-recovery navigation state (see applyStuckRecovery).
    nav: {
      lastCheck: 0, lastX: 0, lastY: 0,
      windowTicks: 0, intendedTicks: 0,
      recoveringUntil: 0, recoverAngle: 0, recoverCount: 0,
    },
  };
}

/**
 * Run the replay from the world's current state until stopFn(world) is true,
 * victory, game over, or maxSeconds. `options` picks the food strategy
 * (see createReplayState). Returns the run record: seed, steps, the action
 * log (the reproducible input sequence), and the final state. A run that
 * hits maxSeconds without victory or game over is a stall, not a death —
 * the pilot never finished, which is a navigation failure, not a combat
 * loss; the record keeps them separate.
 */
export function runReplay(world, stopFn, maxSeconds = 400, options = {}) {
  const state = createReplayState(options);
  const campaign = state.campaign;
  const maxSteps = Math.floor(maxSeconds / STEP);
  let steps = 0;
  let timeAway = 0; // seconds the player spends > 300px from the starter fire
  const fire = world.fires[0];
  // v10: the boss fight's measured time-to-kill — active fight time only
  // (seconds the boss is actually present), and the damage taken while
  // it is present. A retreated boss that returns on a later night does
  // not inflate the TTK with the day in between.
  let bossActiveTime = 0;
  let bossSlain = false;
  let bossDamageTaken = 0;
  let lastHp = world.player.health;
  for (; steps < maxSteps; steps += 1) {
    if (stopFn && stopFn(world)) break;
    // Beacon campaign: stop at the first victory, as before. Full
    // campaign: the beacon victory is a milestone, not the end — clear
    // the flag (the "Continue surviving" press) and keep playing until
    // the full victory or death. The banked milestone is
    // progress.beaconCompleted, which is never cleared.
    if (world.victory) {
      if (campaign === 'full') world.victory = false;
      else break;
    }
    if (world.fullVictory || world.gameOver) break;
    if (world.boss) bossActiveTime += STEP;
    if (world.progress.ashlordDefeated) bossSlain = true;
    const input = replayPilot(world, state);
    stepWorld(world, STEP, input, DAY_LENGTH_SECONDS);
    // Damage taken while the boss is present (wolf bites during the fight
    // count — the fight is the whole Night 5, not just the boss's hits).
    if (world.boss && world.player.health < lastHp) bossDamageTaken += lastHp - world.player.health;
    lastHp = world.player.health;
    if (fire && Math.hypot(world.player.x - fire.x, world.player.y - fire.y) > 300) timeAway += STEP;
  }
  return {
    seed: world.seed,
    steps,
    seconds: Math.round(steps * STEP * 10) / 10,
    timeAway: Math.round(timeAway * 10) / 10,
    victory: world.victory === true || world.fullVictory === true,
    fullVictory: world.fullVictory === true,
    beaconCompleted: world.progress.beaconCompleted === true,
    ashlordDefeated: world.progress.ashlordDefeated === true,
    gameOver: world.gameOver === true,
    stalled: !world.victory && !world.fullVictory && !world.gameOver && steps >= maxSteps,
    day: world.day,
    clock: Math.round(world.clock * 100) / 100,
    repairs: state.repairs,
    recoveries: state.nav.recoverCount,
    fishMode: state.fishMode,
    combatMode: state.combatMode,
    campaign: state.campaign,
    equipment: state.equipment,
    trapMode: state.trapMode,
    farmMode: state.farmMode,
    watchtowerMode: state.watchtowerMode,
    // Combat counters (v9): what the decisive experiment compares.
    dodges: world.player.dodges,
    counterattacks: world.player.counterattacks,
    bitesTaken: world.player.bitesTaken,
    biteDamage: world.player.biteDamage,
    dodgeHungerSpent: world.player.dodgeHungerSpent,
    // v10: boss fight measurement (active fight time in sim seconds, only
    // when the boss actually spawned and died).
    bossTtk: bossSlain ? Math.round(bossActiveTime * 10) / 10 : null,
    bossDamageTaken: Math.round(bossDamageTaken),
    fishCaught: state.actions.some((a) => a.action === 'catch-fish'),
    fishMealsCooked: state.actions.filter((a) => a.action === 'cook-fish-meal').length,
    actions: state.actions,
    player: {
      hp: Math.round(world.player.health),
      hunger: Math.round(world.player.hunger),
      wood: world.player.wood,
      stone: world.player.stone,
      berries: world.player.berries,
      fish: world.player.fish,
      hasRod: world.player.hasRod,
      meals: world.player.meals,
      wolvesSlain: world.player.wolvesSlain,
      // v10: equipment and resources.
      axeTier: world.player.axeTier,
      armorTier: world.player.armorTier,
      ore: world.player.ore,
      hides: world.player.hides,
      herbs: world.player.herbs,
      exertion: Math.round(world.player.exertion || 0),
      oreGathered: world.player.oreGathered || 0,
      herbsGathered: world.player.herbsGathered || 0,
      trapsTriggered: world.player.trapsTriggered || 0,
      farmHarvests: world.player.farmHarvests || 0,
      // v11: survival state at the end of the run.
      thirst: Math.round(world.player.thirst ?? 100),
      warmth: Math.round(world.player.warmth ?? 100),
      fatigue: Math.round(world.player.fatigue || 0),
      morale: Math.round(world.player.morale ?? 70),
      bleeding: world.player.bleeding === true,
      sick: world.player.sick === true,
      bandages: world.player.bandages || 0,
      medicine: world.player.medicine || 0,
      skillXp: { ...(world.player.skillXp || { woodcutting: 0, fishing: 0, combat: 0 }) },
      capsHit: world.player.capsHit || 0,
      drinksTaken: world.player.drinksTaken || 0,
      sleepsTaken: world.player.sleepsTaken || 0,
    },
    beacon: world.beacon ? {
      hp: Math.round(world.beacon.health),
      fuel: Math.round(world.beacon.fuel),
      signal: Math.round(world.beacon.signal * 10) / 10,
      lit: world.beacon.lit,
      signalDone: world.beacon.signalDone,
    } : null,
    walls: world.walls.length,
    wallHp: world.walls.reduce((a, w) => a + w.health, 0),
    watchtowers: (world.watchtowers || []).length,
    traps: (world.traps || []).length,
    farms: (world.farms || []).length,
    // v11: warehouses built, and what they hold.
    warehouses: (world.warehouses || []).length,
    warehouseStock: (world.warehouses || []).map((wh) => ({
      wood: wh.wood, stone: wh.stone, berries: wh.berries, ore: wh.ore, hides: wh.hides,
    })),
    benchTier: world.workbenches[0] ? (world.workbenches[0].tier || 1) : 0,
  };
}
