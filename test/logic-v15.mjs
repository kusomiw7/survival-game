// Emberwild v15 logic tests: the noise / threat-memory perception
// system, and the v12 HUD nit (the tutorial hint bar sat on the
// "stone · ore · cold" Ridge zone label).
//
// A. Radii: every action's noise radius is a boundary — a wolf one
//    pixel inside investigates, one pixel outside does not.
// B. Wiring: walking, dodging, chopping, mining, a combat swing and a
//    fishing cast each emit a ring of the right radius and kind.
// C. Investigate: ~6s toward the source, arrive and wait, then resume
//    the interrupted state with its remaining time (burrowers stay
//    underground while they investigate).
// D. Not interrupted: out-of-radius wolves, wolves mid-windup /
//    mid-flee / mid-warning, and the Ashlord boss never investigate.
// E. Visible: the ring is drawn (an expanding gold arc) and the
//    investigating wolf carries a gold "?" mark.
// F. Determinism: the same inputs give the same hash, and noise
//    changes the hash (noiseSeq and the investigating state are hashed).
// G. HUD: the tutorial hint bar never overlaps a world-space zone
//    label or any other HUD rect, at any camera position.
// H. Guards: the noise visuals use only frozen palette colours, and
//    the hard balance numbers are unchanged.
// I. Gates: idle must lose, weak must struggle and lose.
// J. Night light: the darkness canvas is cached, the fire holes
//    breathe, and lit torches get a warm glow.
// K. Sound: the pickup combo pitch-up and the -6dB music duck.
// L. I-frames: a dodge grants 0.4s, a hit grants 1.0s, damage inside
//    the frames is refused entirely, and the body flickers.
// Usage: node test/logic-v15.mjs  (exit 0 = all pass)
import { ASHFANG, ASHLORD, BURROWER, COMBAT, DAY_LENGTH_SECONDS, ELITE, EQUIPMENT, NIGHT_START, SPITTER, STEP, WOLF } from '../game/src/config.js';
import { createWorld, resetWorld, stepWorld, gameplayHash, isNight } from '../game/src/world.js';
import { NOISE, NOISE_RING_COLOUR, INVESTIGATE_MARK_COLOUR, emitNoise, isInterruptible, investigatingCount } from '../game/src/noise.js';
import { C } from '../game/src/palette.js';
import { drawWorld, hudLayout, zoneLabelRects, rectsOverlap, cameraFor, lightFlicker } from '../game/src/render.js';
import { createSound } from '../game/src/sound.js';
import { statsFor } from '../game/src/enemies.js';
import { startDodge } from '../game/src/combat.js';
import { damagePlayer } from '../game/src/equipment.js';
import { DODGE_IFRAME_SECONDS, POST_HIT_IFRAME_SECONDS, playerInvulnerable } from '../game/src/iframes.js';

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

function runTicks(world, n, inputFn) {
  for (let i = 0; i < n; i += 1) {
    stepWorld(world, STEP, inputFn ? inputFn(world, i) : idleInput(world), DAY_LENGTH_SECONDS);
  }
}

function placeWolf(world, x, y, state = 'stalk', stateTime = 2.5, variant = 'wolf', attackDir = Math.PI) {
  const stats = statsFor({ variant });
  const wolf = {
    x, y, health: stats.maxHealth, maxHealth: stats.maxHealth,
    state, stateTime, attackCooldown: 0, projectileCooldown: 0, flash: 0, facing: 1, seed: 0, variant, siege: false,
    attackDir, attackHitDone: false, emergeX: x, emergeY: y,
  };
  world.wolves.push(wolf);
  return wolf;
}

// A recording canvas: every call and every style assignment is kept,
// so the tests can assert what was drawn without a real canvas.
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

// The night light builds a real canvas via document — stub it with a
// recording canvas, as logic-v14 does, so night frames draw headless.
globalThis.document = {
  createElement() {
    const rec = recordingCtx();
    return { width: 0, height: 0, getContext: () => rec.ctx };
  },
};

// ---------------------------------------------------------------- A. radii
console.log('v15 noise: radii are boundaries');
{
  const kinds = [['walk', NOISE.walk], ['dodge', NOISE.dodge], ['chop', NOISE.chop], ['mine', NOISE.mine], ['combat', NOISE.combat], ['fish', NOISE.fish]];
  for (const [kind, radius] of kinds) {
    const world = freshWorld();
    // The player is far away, so no wolf can find the player mid-test.
    world.player.x = 1300;
    world.player.y = 700;
    const sx = 1500;
    const sy = 980;
    const inner = placeWolf(world, sx + radius - 1, sy, 'stalk', 2.5);
    const outer = placeWolf(world, sx + radius + 1, sy, 'stalk', 2.5);
    const before = world.noiseSeq;
    emitNoise(world, sx, sy, radius, kind);
    check(`noise: ${kind} radius ${radius}px — wolf at ${radius - 1}px investigates`, inner.state === 'investigate' && inner.prevState === 'stalk' && inner.stateTime === NOISE.investigateSeconds, `state=${inner.state}`);
    check(`noise: ${kind} radius ${radius}px — wolf at ${radius + 1}px does not`, outer.state === 'stalk', `state=${outer.state}`);
    check(`noise: ${kind} emits one ring of radius ${radius}`, world.noiseRings.length === 1 && world.noiseRings[0].radius === radius && world.noiseRings[0].kind === kind, JSON.stringify(world.noiseRings));
    check(`noise: ${kind} bumps the sequence counter once`, world.noiseSeq === before + 1, `seq ${before} -> ${world.noiseSeq}`);
  }
  check('noise: the radii are the tuned values (walk 20, combat 110 — see noise.js)', NOISE.walk === 20 && NOISE.dodge === 90 && NOISE.chop === 160 && NOISE.mine === 220 && NOISE.combat === 110 && NOISE.fish === 20, JSON.stringify(NOISE));
  check('noise: investigate lasts ~6s', NOISE.investigateSeconds === 6);
}

// ---------------------------------------------------------------- B. wiring
console.log('v15 noise: every action emits its ring');
{
  // Walking: 1s east at 200px/s is 200px, so 3 footsteps (every 60px).
  const walk = freshWorld();
  const walkSeq = walk.noiseSeq;
  runTicks(walk, 60, (w) => ({ ...idleInput(w), mx: 1, my: 0 }));
  check('noise: walking 200px emits 3 footstep noises', walk.noiseSeq === walkSeq + 3, `seq ${walkSeq} -> ${walk.noiseSeq}`);
  check('noise: the footstep ring is 20px, kind walk', walk.noiseRings.some((r) => r.radius === NOISE.walk && r.kind === 'walk'), JSON.stringify(walk.noiseRings.map((r) => [r.radius, r.kind])));
}
{
  // Dodging: a wolf 80px behind the player hears it (90px); one 100px
  // behind does not. The dodge is 95px over 12 ticks, so after one
  // tick the player is still close to both wolves — and the near one
  // winds up on the player (both are inside the 140px hunt windup
  // range, so it found the player at the dodge point). Only the near
  // one's investigate fields are set, the far one's are not.
  const dodge = freshWorld();
  const px = dodge.player.x;
  const py = dodge.player.y;
  const near = placeWolf(dodge, px - 80, py, 'stalk', 2.5);
  const far = placeWolf(dodge, px - 100, py, 'stalk', 2.5);
  runTicks(dodge, 1, (w) => ({ ...idleInput(w), dodge: true, dodgeX: 1, dodgeY: 0 }));
  check('noise: a dodge emits a 90px ring', dodge.noiseRings.some((r) => r.radius === NOISE.dodge && r.kind === 'dodge'), JSON.stringify(dodge.noiseRings.map((r) => [r.radius, r.kind])));
  check('noise: a wolf 80px from the dodge heard it (investigate fields set)', near.prevState === 'stalk' && near.investigateX === px && near.investigateY === py, `prev=${near.prevState} ix=${near.investigateX} iy=${near.investigateY}`);
  check('noise: a wolf 100px from the dodge did not hear it', far.prevState === undefined && (far.investigateX === undefined || far.investigateX === 0), `prev=${far.prevState} ix=${far.investigateX}`);
}
{
  // Chopping: the player chops the first tree from 60px (gather range
  // is 78px); a wolf 150px from the tree investigates, one 170px away
  // does not. The player is 210px+ from both wolves, so neither winds
  // up on the player mid-test.
  const chop = freshWorld();
  const tree = chop.trees[0];
  chop.player.x = tree.x - 60;
  chop.player.y = tree.y;
  const near = placeWolf(chop, tree.x + 150, tree.y, 'stalk', 2.5);
  const far = placeWolf(chop, tree.x + 170, tree.y, 'stalk', 2.5);
  const seq = chop.noiseSeq;
  runTicks(chop, 12, (w) => ({ ...idleInput(w), gather: true, aimX: tree.x, aimY: tree.y }));
  check('noise: chopping emits a 160px ring at the tree', chop.noiseRings.some((r) => r.radius === NOISE.chop && r.kind === 'chop' && r.x === tree.x && r.y === tree.y), JSON.stringify(chop.noiseRings.map((r) => [r.radius, r.kind, r.x, r.y])));
  check('noise: chopping bumps the sequence counter', chop.noiseSeq > seq, `seq ${seq} -> ${chop.noiseSeq}`);
  check('noise: a wolf 150px from the chopped tree investigates', near.state === 'investigate' && near.investigateX === tree.x, `state=${near.state} ix=${near.investigateX}`);
  check('noise: a wolf 170px from the chopped tree does not', far.state === 'stalk', `state=${far.state}`);
}
{
  // Mining: the same geometry on the first rock (220px radius).
  const mine = freshWorld();
  const rock = mine.rocks[0];
  mine.player.x = rock.x - 60;
  mine.player.y = rock.y;
  const near = placeWolf(mine, rock.x + 210, rock.y, 'stalk', 2.5);
  const far = placeWolf(mine, rock.x + 230, rock.y, 'stalk', 2.5);
  runTicks(mine, 12, (w) => ({ ...idleInput(w), gather: true, aimX: rock.x, aimY: rock.y }));
  check('noise: mining emits a 220px ring at the rock', mine.noiseRings.some((r) => r.radius === NOISE.mine && r.kind === 'mine' && r.x === rock.x && r.y === rock.y), JSON.stringify(mine.noiseRings.map((r) => [r.radius, r.kind])));
  check('noise: a wolf 210px from the mined rock investigates', near.state === 'investigate', `state=${near.state}`);
  check('noise: a wolf 230px from the mined rock does not', far.state === 'stalk', `state=${far.state}`);
}
{
  // Combat: a wolf 50px east is a swing target, so the swing is a
  // combat swing — the 110px whoosh fires on the swing, and the wolf
  // hears it (prevState/investigateX) before it winds up on the player
  // (50px is inside the 140px hunt windup range, so it attacks).
  const combat = freshWorld();
  const wolf = placeWolf(combat, combat.player.x + 50, combat.player.y, 'stalk', 2.5);
  const seq = combat.noiseSeq;
  runTicks(combat, 1, (w) => ({ ...idleInput(w), attack: true, aimX: w.player.x + 100, aimY: w.player.y }));
  check('noise: a combat swing emits a 110px ring', combat.noiseRings.some((r) => r.radius === NOISE.combat && r.kind === 'combat'), JSON.stringify(combat.noiseRings.map((r) => [r.radius, r.kind])));
  check('noise: the combat swing bumps the sequence counter', combat.noiseSeq === seq + 1, `seq ${seq} -> ${combat.noiseSeq}`);
  check('noise: the wolf heard the swing before it attacked', wolf.prevState === 'stalk' && wolf.investigateX === combat.player.x, `prev=${wolf.prevState} ix=${wolf.investigateX}`);
}
{
  // Fishing: the cast's splash is a 20px ring at the shore.
  const fish = freshWorld();
  fish.player.hasRod = true;
  fish.player.x = fish.pond.x + fish.pond.radius + 20;
  fish.player.y = fish.pond.y;
  const seq = fish.noiseSeq;
  runTicks(fish, 1, (w) => ({ ...idleInput(w), fish: true }));
  check('noise: casting emits a 20px ring', fish.noiseRings.some((r) => r.radius === NOISE.fish && r.kind === 'fish'), JSON.stringify(fish.noiseRings.map((r) => [r.radius, r.kind])));
  check('noise: the cast bumps the sequence counter', fish.noiseSeq === seq + 1, `seq ${seq} -> ${fish.noiseSeq}`);
  // A bush or herb pick is quiet: no noise at all.
  const quiet = freshWorld();
  const bush = quiet.bushes[0];
  quiet.player.x = bush.x - 60;
  quiet.player.y = bush.y;
  const qseq = quiet.noiseSeq;
  runTicks(quiet, 12, (w) => ({ ...idleInput(w), gather: true, aimX: bush.x, aimY: bush.y }));
  check('noise: picking berries is silent (no ring, no sequence bump)', quiet.noiseRings.length === 0 && quiet.noiseSeq === qseq, `rings=${quiet.noiseRings.length} seq ${qseq} -> ${quiet.noiseSeq}`);
}

// ---------------------------------------------------------------- C. investigate
console.log('v15 noise: investigate ~6s, then resume');
{
  const world = freshWorld();
  world.player.x = 1300;
  world.player.y = 700;
  const wolf = placeWolf(world, 1400, 980, 'stalk', 2.5);
  emitNoise(world, 1500, 980, NOISE.chop, 'chop');
  check('investigate: the wolf leaves its stalk for the noise', wolf.state === 'investigate' && wolf.prevState === 'stalk' && wolf.prevStateTime === 2.5, `state=${wolf.state} prev=${wolf.prevState}/${wolf.prevStateTime}`);
  runTicks(world, 180, () => idleInput(world));
  const distMid = Math.hypot(wolf.x - 1500, wolf.y - 980);
  check('investigate: after 3s the wolf is still investigating', wolf.state === 'investigate', `state=${wolf.state}`);
  check('investigate: after 3s the wolf has arrived at the source', distMid <= NOISE.arrivePx, `dist=${distMid.toFixed(1)} x=${wolf.x.toFixed(0)}`);
  check('investigate: the wolf moved toward the source, not away', wolf.x > 1400, `x=${wolf.x.toFixed(0)}`);
  runTicks(world, 200, () => idleInput(world));
  check('investigate: after ~6.3s the wolf resumes its stalk', wolf.state === 'stalk', `state=${wolf.state}`);
  check('investigate: the resumed stalk keeps its remaining time', wolf.stateTime > 1.5 && wolf.stateTime <= 2.5, `stateTime=${wolf.stateTime.toFixed(2)}`);
  check('investigate: the source is forgotten on resume', wolf.investigateX === 0 && wolf.investigateY === 0 && wolf.prevState === null, `ix=${wolf.investigateX} prev=${wolf.prevState}`);
  check('investigate: the counter agrees while one wolf investigates', investigatingCount(world) === 0, `${investigatingCount(world)}`);
}
{
  // A burrower that was underground investigates underground (it moves
  // toward the vibration) and resumes its burrow afterwards.
  const world = freshWorld();
  world.player.x = 1300;
  world.player.y = 700;
  const burrower = placeWolf(world, 1400, 1100, 'burrow', 99, 'burrower');
  emitNoise(world, 1500, 1100, NOISE.chop, 'chop');
  check('investigate: a burrowed burrower investigates', burrower.state === 'investigate' && burrower.prevState === 'burrow', `state=${burrower.state} prev=${burrower.prevState}`);
  runTicks(world, 180, () => idleInput(world));
  check('investigate: the burrower moved underground toward the source', burrower.x > 1400 && burrower.state === 'investigate', `x=${burrower.x.toFixed(0)} state=${burrower.state}`);
  runTicks(world, 220, () => idleInput(world));
  check('investigate: the burrower resumes its burrow', burrower.state === 'burrow', `state=${burrower.state}`);
  check('investigate: the resumed burrow keeps its long timer', burrower.stateTime >= 90, `stateTime=${burrower.stateTime.toFixed(1)}`);
}

{
  // The windup range: an investigating wolf attacks like a hunting
  // wolf — at the hunt windup range (140px), not a shorter find range.
  // A wolf 150px from the player looks and leaves (it walks to a
  // source north of it, away from the player, so it never closes in);
  // a wolf 100px away attacks. A 60px find range and a 0.55x approach
  // were measured and rejected (see NOISE): they make the prepared
  // pilots win too much (S3 and Siege 12/12).
  const world = freshWorld();
  world.player.x = 1300;
  world.player.y = 980;
  const far = placeWolf(world, 1450, 980, 'stalk', 2.5);
  emitNoise(world, 1450, 900, NOISE.chop, 'chop');
  runTicks(world, 5, () => idleInput(world));
  check('investigate: a wolf 150px from the player looks, does not attack', far.state === 'investigate', `state=${far.state}`);
  const near = placeWolf(world, 1400, 980, 'stalk', 2.5);
  emitNoise(world, 1400, 900, NOISE.chop, 'chop');
  runTicks(world, 1, () => idleInput(world));
  check('investigate: a wolf 100px from the player attacks', near.state === 'windup', `state=${near.state}`);
  check('investigate: the windup range is the hunt windup range', COMBAT.windupRange === 140);
}

// ---------------------------------------------------------------- D. not interrupted
console.log('v15 noise: what noise cannot interrupt');
{
  const world = freshWorld();
  world.player.x = 1300;
  world.player.y = 700;
  const far = placeWolf(world, 1800, 980, 'stalk', 2.5);
  const windup = placeWolf(world, 1550, 980, 'windup', 0.1);
  const flee = placeWolf(world, 1560, 980, 'flee', 2);
  const warning = placeWolf(world, 1570, 980, 'warning', 2, 'burrower');
  const surfacing = placeWolf(world, 1580, 980, 'surface', 0.5, 'burrower');
  emitNoise(world, 1500, 980, NOISE.chop, 'chop');
  check('noise: a wolf 300px from a chop does not investigate', far.state === 'stalk', `state=${far.state}`);
  check('noise: a wolf mid-windup does not drop its attack', windup.state === 'windup', `state=${windup.state}`);
  check('noise: a fleeing wolf does not turn back', flee.state === 'flee', `state=${flee.state}`);
  check('noise: a burrower mid-warning does not investigate', warning.state === 'warning', `state=${warning.state}`);
  check('noise: a surfacing burrower DOES investigate (it is interruptible)', surfacing.state === 'investigate', `state=${surfacing.state}`);
  check('noise: isInterruptible agrees with the states', isInterruptible({ state: 'stalk' }) && isInterruptible({ state: 'hunt' }) && isInterruptible({ state: 'burrow' }) && isInterruptible({ state: 'surface' }) && !isInterruptible({ state: 'windup' }) && !isInterruptible({ state: 'strike' }) && !isInterruptible({ state: 'recovery' }) && !isInterruptible({ state: 'flee' }) && !isInterruptible({ state: 'warning' }) && !isInterruptible({ state: 'emerge' }));
  // The Ashlord boss is never a noise listener: it already hunts the
  // player at full speed, and it is not in world.wolves.
  world.boss = { x: 1500, y: 980, health: 500, maxHealth: 500, state: 'stalk', stateTime: 5, attackCooldown: 0, attackDir: 0, attackPattern: null, attackCount: 0, attackHitDone: false };
  emitNoise(world, 1500, 980, NOISE.mine, 'mine');
  check('noise: the Ashlord boss is untouched by noise', world.boss.state === 'stalk' && world.boss.prevState === undefined, `state=${world.boss.state}`);
}

// ---------------------------------------------------------------- E. visible
console.log('v15 noise: the ring and the "?" mark are drawn');
{
  const world = dayWorld();
  const camera = cameraFor(world, null);
  // A fresh chop ring: at life 0.6 of 0.6 the radius is 0.2 x 160 = 32.
  emitNoise(world, world.player.x + 200, world.player.y, NOISE.chop, 'chop');
  const rec = recordingCtx();
  drawWorld(rec.ctx, world, camera);
  const ringArc = rec.calls.some((c) => c.name === 'arc' && c.args[2] === 32);
  check('noise: a fresh chop ring is drawn as a 32px arc (0.2 x 160)', ringArc, `arcs: ${rec.calls.filter((c) => c.name === 'arc').map((c) => c.args[2]).join(',')}`);
  check('noise: the ring is stroked gold (frozen palette)', rec.strokes.includes(C.GOLD), `strokes: ${[...new Set(rec.strokes)].join(',')}`);
  // A fresh mine ring (220px) draws at 44px.
  const world2 = dayWorld();
  emitNoise(world2, world2.player.x + 200, world2.player.y, NOISE.mine, 'mine');
  const rec2 = recordingCtx();
  drawWorld(rec2.ctx, world2, cameraFor(world2, null));
  check('noise: a fresh mine ring is drawn as a 44px arc (0.2 x 220)', rec2.calls.some((c) => c.name === 'arc' && c.args[2] === 44));
  // The ring fades: after 0.7s of sim it is gone from the world.
  runTicks(world, 42, () => idleInput(world));
  check('noise: the ring is gone after its 0.6s life', world.noiseRings.length === 0, `rings=${world.noiseRings.length}`);
  // An investigating wolf carries a gold "?" above its head.
  const world3 = freshWorld();
  const wolf = placeWolf(world3, world3.player.x + 100, world3.player.y, 'investigate', 5);
  wolf.prevState = 'stalk';
  wolf.prevStateTime = 2.5;
  wolf.investigateX = world3.player.x + 200;
  wolf.investigateY = world3.player.y;
  const rec3 = recordingCtx();
  drawWorld(rec3.ctx, world3, cameraFor(world3, null));
  check('noise: an investigating wolf is drawn with a "?" mark', rec3.calls.some((c) => c.name === 'fillText' && c.args[0] === '?'), `fillTexts: ${rec3.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]).join('|')}`);
}

// ---------------------------------------------------------------- F. determinism
console.log('v15 noise: deterministic, and noise enters the hash');
{
  function scriptedRun() {
    const world = freshWorld();
    const hashes = [];
    for (let s = 0; s < 10; s += 1) {
      runTicks(world, 60, (w, i) => {
        if (s < 3) return { ...idleInput(w), mx: 1, my: 0 };
        if (s < 5) return { ...idleInput(w), gather: true, aimX: w.trees[0].x, aimY: w.trees[0].y };
        return idleInput(w);
      });
      hashes.push(gameplayHash(world));
    }
    return { world, hashes };
  }
  const a = scriptedRun();
  const b = scriptedRun();
  check('noise: the same scripted inputs give the same hash every step', JSON.stringify(a.hashes) === JSON.stringify(b.hashes), `a=${a.hashes.join(',')} b=${b.hashes.join(',')}`);
  check('noise: the scripted run made noise', a.world.noiseSeq > 0, `noiseSeq=${a.world.noiseSeq}`);
  const idle = freshWorld();
  runTicks(idle, 600, () => idleInput(idle));
  const walking = freshWorld();
  runTicks(walking, 600, (w) => ({ ...idleInput(w), mx: 1, my: 0 }));
  check('noise: a walking run hashes differently from an idling run', gameplayHash(idle) !== gameplayHash(walking), `idle=${gameplayHash(idle)} walk=${gameplayHash(walking)}`);
  check('noise: the idling run made no noise at all', idle.noiseSeq === 0, `noiseSeq=${idle.noiseSeq}`);
  check('noise: the walking run made noise', walking.noiseSeq > 0, `noiseSeq=${walking.noiseSeq}`);
}

// ---------------------------------------------------------------- G. HUD
console.log('v15 HUD: the tutorial hint bar never overlaps a zone label');
{
  function hintAt(world, x, y) {
    world.player.x = x;
    world.player.y = y;
    world.tutorial.active = { id: 'gather', text: 'Press E (or click) to gather wood from the tree beside you.' };
    return hudLayout(world);
  }
  // The reported v12 nit, exactly: the player at spawn puts the Ridge
  // label ("stone · ore · cold") at screen y 610, where the old hint
  // bar (y 600) sat on top of it.
  const spawn = dayWorld();
  const spawnLayout = hintAt(spawn, 1300, 980);
  const spawnCamera = cameraFor(spawn, null);
  const spawnLabels = zoneLabelRects(spawn, spawnCamera);
  check('hud: the Ridge label is on screen at spawn (the nit case)', spawnLabels.length > 0, `labels=${JSON.stringify(spawnLabels)}`);
  check('hud: at spawn the hint has moved off the old y=600 seat', spawnLayout.tutorialHint.y !== 600, `hint y=${spawnLayout.tutorialHint.y}`);
  check('hud: at spawn the hint does not overlap the Ridge label', spawnLabels.every((l) => !rectsOverlap(spawnLayout.tutorialHint, l)), `hint=${JSON.stringify(spawnLayout.tutorialHint)} labels=${JSON.stringify(spawnLabels)}`);
  // Sweep the whole world: at every camera position the hint must
  // clear every visible zone label and every other HUD rect, and stay
  // inside the frame.
  let worst = 0;
  let bad = '';
  const sweep = dayWorld();
  for (let x = 24; x <= 2576; x += 256) {
    for (let y = 24; y <= 1776; y += 192) {
      const L = hintAt(sweep, x, y);
      const camera = cameraFor(sweep, null);
      const labels = zoneLabelRects(sweep, camera);
      const hint = L.tutorialHint;
      const top = [L.panel, L.dial, L.clockText, L.scorePanel, L.statusText, L.buildMenu, L.inventory, L.log, L.bossBar, L.siegeBanner, L.nightBanner, L.stormWarnBanner, L.stormBanner, L.stormText, L.zoneText, L.dayBanner].filter(Boolean);
      if (!hint) { bad = `no hint at (${x},${y})`; worst += 1; continue; }
      if (hint.x < 0 || hint.y < 0 || hint.x + hint.w > 1280 || hint.y + hint.h > 720) { bad = `hint out of bounds at (${x},${y}): ${JSON.stringify(hint)}`; worst += 1; }
      for (const l of labels) {
        if (rectsOverlap(hint, l)) { bad = `hint overlaps a zone label at (${x},${y}): hint=${JSON.stringify(hint)} label=${JSON.stringify(l)}`; worst += 1; }
      }
      for (const r of top) {
        if (rectsOverlap(hint, r)) { bad = `hint overlaps a HUD rect at (${x},${y}): hint=${JSON.stringify(hint)} rect=${JSON.stringify(r)}`; worst += 1; }
      }
    }
  }
  check('hud: the hint clears every zone label and HUD rect on a full-world sweep', worst === 0, bad);
  // The two zone labels exist where the brief says they do.
  const labelsAt = (x, y) => {
    const w = dayWorld();
    w.player.x = x;
    w.player.y = y;
    return zoneLabelRects(w, cameraFor(w, null));
  };
  check('hud: the Mire label exists (east, y 120)', labelsAt(2125, 470).length > 0, JSON.stringify(labelsAt(2125, 470)));
  check('hud: the Ridge label exists (north, y 1210)', labelsAt(1300, 1210).length > 0, JSON.stringify(labelsAt(1300, 1210)));
  check('hud: no zone label is reported off-screen', labelsAt(24, 24).length === 0, JSON.stringify(labelsAt(24, 24)));
}

// ---------------------------------------------------------------- H. guards
console.log('v15 guards: frozen palette only, balance numbers untouched');
{
  check('guard: the ring colour is the frozen gold, no new colour', NOISE_RING_COLOUR === C.GOLD, `${NOISE_RING_COLOUR}`);
  check('guard: the "?" mark colour is the frozen gold, no new colour', INVESTIGATE_MARK_COLOUR === C.GOLD, `${INVESTIGATE_MARK_COLOUR}`);
  check('guard: config Day is still 96s', DAY_LENGTH_SECONDS === 96, `${DAY_LENGTH_SECONDS}`);
  check('guard: wolf is still 55 HP', WOLF.maxHealth === 55, `${WOLF.maxHealth}`);
  check('guard: Ashfang is still 90 HP', ASHFANG.maxHealth === 90, `${ASHFANG.maxHealth}`);
  check('guard: elite is still 75 HP', ELITE.maxHealth === 75, `${ELITE.maxHealth}`);
  check('guard: spitter is still 45 HP', SPITTER.maxHealth === 45, `${SPITTER.maxHealth}`);
  check('guard: burrower is still 65 HP', BURROWER.maxHealth === 65, `${BURROWER.maxHealth}`);
  check('guard: Ashlord is still 500 HP', ASHLORD.maxHealth === 500, `${ASHLORD.maxHealth}`);
  check('guard: stone axe is still 34 damage', EQUIPMENT.axe.stone.damage === 34, `${EQUIPMENT.axe.stone.damage}`);
  check('guard: the counter is still 1.5x', COMBAT.counterattackMultiplier === 1.5, `${COMBAT.counterattackMultiplier}`);
  check('guard: the player is still at night in the fresh world', isNight(freshWorld()), `clock=${freshWorld().clock}`);
}

// ---------------------------------------------------------------- I. gates
// opengame game-gates: reference / weak / idle — idle must lose, weak
// must struggle and lose. The opengame bound is "<2500 ticks", which
// ports to Emberwild only from nightfall: Day 1's daylight (56s) is
// safe gathering time by design, so an idle player from a fresh reset
// cannot die inside 2500 ticks — it dies on Night 1 instead (measured
// tick 4341, Day 1, cause wolf). The faithful gate is therefore idle
// FROM NIGHTFALL: it must die within 2500 ticks of nightfall
// (measured 2083 ticks, cause wolf). The weak wanderer (a slow
// deterministic circle, never attacking or gathering) must struggle
// past the first night and still lose (measured: dies Day 2, cause
// starve, tick 8600). If either ever stops losing, that is a v16
// balance input — never a reason to hard-fix numbers in v15.
console.log('v15 gates: idle must lose, weak must struggle and lose');
{
  const nightfall = createWorld(7);
  resetWorld(nightfall);
  nightfall.clock = NIGHT_START;
  nightfall.nightStartTime = nightfall.time;
  // Spawns live here (freshWorld's lastSpawn = 1e9 would suppress
  // them): resetWorld leaves lastSpawn at 0, so the night pack comes.
  let diedAt = null;
  for (let i = 0; i < 2500; i += 1) {
    stepWorld(nightfall, STEP, idleInput(nightfall), DAY_LENGTH_SECONDS);
    if (nightfall.gameOver) { diedAt = i; break; }
  }
  check('gates: an idle player dies within 2500 ticks of nightfall', diedAt !== null && diedAt < 2500, diedAt === null ? 'still alive after 2500 ticks' : `died at tick ${diedAt}`);
  check('gates: the idle player dies to a wolf, not to the clock', nightfall.deathCause === 'wolf', `cause=${nightfall.deathCause}`);
}
{
  const fresh = createWorld(7);
  resetWorld(fresh);
  let diedAt = null;
  let diedDay = null;
  for (let i = 0; i < 5760; i += 1) {
    stepWorld(fresh, STEP, idleInput(fresh), DAY_LENGTH_SECONDS);
    if (fresh.gameOver) { diedAt = i; diedDay = fresh.day; break; }
  }
  check('gates: an idle player from a fresh reset dies on Night 1 (before dawn Day 2)', diedAt !== null && diedDay === 1, diedAt === null ? 'still alive after Day 1' : `died tick ${diedAt} day ${diedDay}`);
}
{
  // Weak: a slow deterministic circle, never attacking or gathering.
  const weak = createWorld(7);
  resetWorld(weak);
  let diedAt = null;
  let diedDay = null;
  for (let i = 0; i < 4 * 96 * 60; i += 1) {
    const a = (i / 600) * Math.PI * 2;
    stepWorld(weak, STEP, { ...idleInput(weak), mx: Math.cos(a), my: Math.sin(a) }, DAY_LENGTH_SECONDS);
    if (weak.gameOver) { diedAt = i; diedDay = weak.day; break; }
  }
  check('gates: a weak wanderer loses within 4 days', diedAt !== null && diedAt < 4 * 96 * 60, diedAt === null ? 'still alive after 4 days' : `died tick ${diedAt} day ${diedDay}`);
  check('gates: the weak wanderer struggles first (survives Night 1, dies Day 2+)', diedDay !== null && diedDay >= 2, `died day ${diedDay}`);
  check('gates: the weak wanderer dies of exposure, not a stall', weak.gameOver === true && weak.deathCause !== undefined, `cause=${weak.deathCause}`);
}

// ---------------------------------------------------------------- J. night light
// opengame last-light, Emberwild form: the darkness canvas is built
// once and reused (no per-frame allocation), the fire holes breathe
// with time, and lit torches get their own warm glow — all in the
// frozen palette, all presentation only.
console.log('v15 night: the firelight is cached, breathing, and warm');
{
  // The flicker is a pure function of time and position: it must stay
  // inside ±8% and it must actually vary.
  const w0 = freshWorld();
  const f0 = lightFlicker(w0, 100, 100);
  w0.time = 0.37;
  const f1 = lightFlicker(w0, 100, 100);
  w0.time = 0.83;
  const f2 = lightFlicker(w0, 100, 100);
  check('night: the light flicker stays within ±8%', Math.abs(f0 - 1) <= 0.08 && Math.abs(f1 - 1) <= 0.08 && Math.abs(f2 - 1) <= 0.08, `f=${f0.toFixed(3)},${f1.toFixed(3)},${f2.toFixed(3)}`);
  check('night: the light flicker actually varies with time', f0 !== f1 || f1 !== f2, `f=${f0.toFixed(3)},${f1.toFixed(3)},${f2.toFixed(3)}`);
  // Two fires at different positions never pulse in lockstep.
  w0.time = 0.5;
  check('night: the flicker is phased by position', lightFlicker(w0, 100, 100) !== lightFlicker(w0, 900, 700), '');
  // The darkness canvas: two consecutive night draws build at most one
  // canvas between them — the second draw reuses the first.
  let created = 0;
  const origCreate = globalThis.document.createElement;
  globalThis.document.createElement = (...args) => { created += 1; return origCreate(...args); };
  const world = freshWorld(); // night, starter campfire lit
  world.torches.push({ x: world.player.x + 80, y: world.player.y, life: 100, radius: 90 });
  const cam = cameraFor(world, null);
  const before = created;
  const rec1 = recordingCtx();
  drawWorld(rec1.ctx, world, cam);
  const afterFirst = created;
  const rec2 = recordingCtx();
  drawWorld(rec2.ctx, world, cam);
  const afterSecond = created;
  globalThis.document.createElement = origCreate;
  check('night: the darkness canvas is built once, reused every frame', afterSecond - afterFirst === 0, `built ${afterFirst - before} on the first draw, ${afterSecond - afterFirst} on the second`);
  // The torch warm tint: a 120px radial glow on the main canvas.
  check('night: a lit torch gets a 120px warm glow', rec1.calls.some((c) => c.name === 'createRadialGradient' && c.args[5] === 120), `radial gradients: ${rec1.calls.filter((c) => c.name === 'createRadialGradient').map((c) => c.args[5]).join(',')}`);
  // The night pass still draws the campfire's 150px warm glow.
  check('night: the campfire keeps its 150px warm glow', rec1.calls.some((c) => c.name === 'createRadialGradient' && c.args[5] === 150));
}

// ---------------------------------------------------------------- K. sound
// opengame arcade-2d blips, Emberwild form: the pickup combo pitch-up
// (660 + min(combo,12)*40 Hz) and the -6dB music duck. Headless, the
// log carries the computed frequency so the tests can assert it
// without an audio device.
console.log('v15 sound: pickup combo pitch-up and ducking');
{
  const s = createSound();
  s.play('pickup', 0);
  check('sound: the first pickup is 660Hz', s.log[0].freq === 660, `freq=${s.log[0].freq}`);
  s.play('pickup', 1.0);
  check('sound: a second pickup within 1.5s is 700Hz', s.log[1].freq === 700, `freq=${s.log[1].freq}`);
  s.play('pickup', 2.0);
  check('sound: the third pickup is 740Hz', s.log[2].freq === 740, `freq=${s.log[2].freq}`);
  s.play('pickup', 4.0);
  check('sound: a pickup after a 2s gap restarts at 660Hz', s.log[3].freq === 660, `freq=${s.log[3].freq}`);
  s.play('gather', 4.5);
  check('sound: gather shares the combo (520 + 1 step = 560Hz)', s.log[4].freq === 560, `freq=${s.log[4].freq}`);
  s.play('gather', 5.0);
  check('sound: gather rises 40Hz a step too', s.log[5].freq === 600, `freq=${s.log[5].freq}`);
  const sg = createSound();
  sg.play('gather', 0);
  check('sound: gather starts from its own 520Hz base', sg.log[0].freq === 520, `freq=${sg.log[0].freq}`);
  sg.play('gather', 0.5);
  check('sound: gather rises from 520 by 40Hz', sg.log[1].freq === 560, `freq=${sg.log[1].freq}`);
  const s2 = createSound();
  for (let i = 0; i < 14; i += 1) s2.play('pickup', i * 0.1);
  check('sound: the combo caps at +12 steps (1140Hz)', s2.log[12].freq === 1140 && s2.log[13].freq === 1140, `freqs=${s2.log[12].freq},${s2.log[13].freq}`);
  const s3 = createSound();
  s3.play('chop', 1);
  check('sound: chop carries no freq field', s3.log[0].freq === undefined, `freq=${s3.log[0].freq}`);
  s3.play('pickup', 2);
  check('sound: a chop does not advance the combo', s3.log[1].freq === 660, `freq=${s3.log[1].freq}`);
  const s4 = createSound();
  check('sound: duck starts at full volume (1)', s4.duckLevel === 1, `duck=${s4.duckLevel}`);
  check('sound: setDuck(0.5) stores -6dB', s4.setDuck(0.5) === 0.5 && s4.duckLevel === 0.5, `duck=${s4.duckLevel}`);
  check('sound: setDuck clamps to [0,1]', s4.setDuck(1.5) === 1 && s4.setDuck(-0.5) === 0, `duck=${s4.duckLevel}`);
  check('sound: ducking never touches mute or volume', s4.muted === false && s4.volume === 0.7, `muted=${s4.muted} volume=${s4.volume}`);
}

// ---------------------------------------------------------------- L. i-frames
// opengame skill-flow: a dodge is a defensive tool. A dodge grants
// 0.4s of invulnerability, a landed hit grants 1.0s, damage inside
// the frames is refused entirely (no health loss, no bite sound, no
// bleed, no log line), and the body flickers ((tick >> 2) % 2) while
// invulnerable. The frames enter the gameplay hash.
console.log('v15 i-frames: dodge grants them, hits respect them');
{
  // A dodge grants 0.4s from the moment it starts.
  const world = freshWorld();
  const t0 = world.time;
  const started = startDodge(world, { ...idleInput(world), dodgeX: 1, dodgeY: 0 });
  check('i-frames: a dodge starts', started === true, `started=${started}`);
  check('i-frames: a dodge grants 0.4s of invulnerability', Math.abs(world.player.invulnerableUntil - (t0 + DODGE_IFRAME_SECONDS)) < 1e-9, `until=${world.player.invulnerableUntil} t0=${t0}`);
  check('i-frames: the player reads invulnerable right after dodging', playerInvulnerable(world) === true);
  // A landed hit grants 1.0s after the hit.
  const world2 = freshWorld();
  const before = world2.player.health;
  const dealt = damagePlayer(world2, 9, 'A wolf bites you!', 'wolf');
  check('i-frames: a hit deals its damage', dealt === 9 && world2.player.health === before - 9, `dealt=${dealt} health=${world2.player.health}`);
  check('i-frames: a hit grants 1.0s of invulnerability', Math.abs(world2.player.invulnerableUntil - (world2.time + POST_HIT_IFRAME_SECONDS)) < 1e-9, `until=${world2.player.invulnerableUntil}`);
  // Damage inside the frames is refused entirely.
  const world3 = freshWorld();
  world3.player.invulnerableUntil = world3.time + 10;
  const h3 = world3.player.health;
  const log3 = world3.log ? world3.log.length : 0;
  const dealt3 = damagePlayer(world3, 22, "Ashlord's heavy strike mauls you!", 'boss');
  check('i-frames: damage inside the frames is 0', dealt3 === 0 && world3.player.health === h3, `dealt=${dealt3} health=${world3.player.health}`);
  check('i-frames: a blocked hit leaves no log line', (world3.log ? world3.log.length : 0) === log3, `log=${world3.log}`);
  check('i-frames: a blocked hit leaves no bite count', world3.player.bitesTaken === 0, `bites=${world3.player.bitesTaken}`);
  check('i-frames: a blocked hit does not name a cause', world3.lastDamageCause !== 'boss', `cause=${world3.lastDamageCause}`);
  check('i-frames: a blocked hit grants no new frames', world3.player.invulnerableUntil === world3.time + 10, `until=${world3.player.invulnerableUntil}`);
  // A wolf bite inside the frames: no damage, no snap, no blood.
  const world4 = freshWorld();
  world4.sound = createSound();
  world4.player.invulnerableUntil = world4.time + 10;
  const wolf = placeWolf(world4, world4.player.x + 10, world4.player.y, 'strike', 2.5);
  const h4 = world4.player.health;
  stepWorld(world4, STEP, idleInput(world4), DAY_LENGTH_SECONDS);
  check('i-frames: a wolf bite inside the frames deals no damage', world4.player.health === h4, `health=${world4.player.health}`);
  check('i-frames: a blocked bite plays no bite sound', !world4.sound.log.some((e) => e.name === 'bite'), `log=${JSON.stringify(world4.sound.log)}`);
  check('i-frames: a blocked bite leaves no blood particles', world4.particles.length === 0, `particles=${world4.particles.length}`);
  check('i-frames: the wolf still spent its lunge', wolf.attackHitDone === true && wolf.attackCooldown > 0, `hitDone=${wolf.attackHitDone} cd=${wolf.attackCooldown}`);
  // The control: the same bite with no frames lands.
  const world5 = freshWorld();
  world5.sound = createSound();
  placeWolf(world5, world5.player.x + 10, world5.player.y, 'strike', 2.5);
  const h5 = world5.player.health;
  stepWorld(world5, STEP, idleInput(world5), DAY_LENGTH_SECONDS);
  check('i-frames: the same bite with no frames lands', world5.player.health < h5 - 8 && world5.player.health > h5 - 10, `health=${world5.player.health} expected≈${h5 - WOLF.damage} (a tick of near-fire regen adds ~0.04)`);
  check('i-frames: a landed bite plays the bite sound', world5.sound.log.some((e) => e.name === 'bite'));
  // The frames expire: 0.5s after a dodge, damage lands again.
  const world6 = freshWorld();
  startDodge(world6, { ...idleInput(world6), dodgeX: 1, dodgeY: 0 });
  runTicks(world6, 30, () => idleInput(world6));
  check('i-frames: the dodge frames are gone after 0.5s', playerInvulnerable(world6) === false, `until=${world6.player.invulnerableUntil} time=${world6.time}`);
  const h6 = world6.player.health;
  damagePlayer(world6, 9, 'A wolf bites you!', 'wolf');
  check('i-frames: damage lands again once the frames expire', world6.player.health === h6 - 9, `health=${world6.player.health}`);
  // The hash: a dodge changes it, and the same dodge reproduces it.
  const ha = freshWorld();
  const hb = freshWorld();
  const hashA0 = gameplayHash(ha);
  startDodge(ha, { ...idleInput(ha), dodgeX: 1, dodgeY: 0 });
  check('i-frames: a dodge changes the gameplay hash', gameplayHash(ha) !== hashA0, '');
  startDodge(hb, { ...idleInput(hb), dodgeX: 1, dodgeY: 0 });
  runTicks(ha, 30, () => idleInput(ha));
  runTicks(hb, 30, () => idleInput(hb));
  check('i-frames: the same dodge reproduces the same hash', gameplayHash(ha) === gameplayHash(hb), '');
  // The flicker: the cloak (C.STEEL_BLUE) is drawn on ticks 4-7 and
  // hidden on ticks 0-3 and 8-11 while invulnerable — pure in time.
  // The pond also fills C.STEEL_BLUE once per frame, so the count —
  // not the presence — is the signal: 1 = pond only (cloak hidden),
  // 2 = pond + cloak.
  const world7 = freshWorld();
  world7.player.invulnerableUntil = 10;
  const cam7 = cameraFor(world7, null);
  function steelBlueFillsAt(t) {
    world7.time = t;
    const rec = recordingCtx();
    drawWorld(rec.ctx, world7, cam7);
    return rec.fills.filter((f) => f === C.STEEL_BLUE).length;
  }
  check('i-frames: the body is hidden on tick 0 while invulnerable', steelBlueFillsAt(0) === 1, `fills=${steelBlueFillsAt(0)}`);
  check('i-frames: the body is drawn on tick 4 while invulnerable', steelBlueFillsAt(4 / 60) === 2, `fills=${steelBlueFillsAt(4 / 60)}`);
  check('i-frames: the body is hidden again on tick 8', steelBlueFillsAt(8 / 60) === 1, `fills=${steelBlueFillsAt(8 / 60)}`);
  check('i-frames: the body is drawn on tick 12', steelBlueFillsAt(12 / 60) === 2, `fills=${steelBlueFillsAt(12 / 60)}`);
  const world8 = freshWorld();
  world8.player.invulnerableUntil = 0;
  const rec8 = recordingCtx();
  drawWorld(rec8.ctx, world8, cameraFor(world8, null));
  check('i-frames: a vulnerable player is always drawn', rec8.fills.filter((f) => f === C.STEEL_BLUE).length === 2, `fills=${rec8.fills.filter((f) => f === C.STEEL_BLUE).length}`);
  // The dodge trail is never gated by the flicker: it draws even on
  // a blink-off tick, at its three local positions.
  const world9 = freshWorld();
  world9.time = 0;
  world9.player.invulnerableUntil = 10;
  world9.player.dodgeTimer = 0.2;
  world9.player.dodgeDirX = 1;
  world9.player.dodgeDirY = 0;
  const rec9 = recordingCtx();
  drawWorld(rec9.ctx, world9, cameraFor(world9, null));
  const trail = rec9.calls.filter((c) => c.name === 'arc');
  check('i-frames: the dodge trail still draws on a blink-off tick', trail.some((c) => c.args[0] === -12 && c.args[1] === -8 && c.args[2] === 8) && trail.some((c) => c.args[0] === -24 && c.args[1] === -8 && c.args[2] === 6) && trail.some((c) => c.args[0] === -36 && c.args[1] === -8 && c.args[2] === 4), `arcs: ${trail.map((c) => c.args.join(',')).join(' | ')}`);
}

console.log(`\nlogic-v15: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('failures:', failures.join(', '));
  process.exit(1);
}
