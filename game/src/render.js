// All drawing for Emberwild: the world, its creatures and structures, the
// day-night light, the HUD, and the title and game-over screens.
import { ASHSTORM, BEACON, BUILD_COST, CRAFT, PLAYER, REINFORCE, SHELTER, VIEW_HEIGHT, VIEW_WIDTH, WORLD_HEIGHT, WORLD_WIDTH } from './config.js';
import { isFireLit, isFireSheltered, isTorchLit } from './build.js';
import { darknessLevel, isNight, playerShelteredFromStorm, stormActive, stormWarningSeconds } from './world.js';
import { inventorySlots, playerScore, playerStatus } from './player.js';
import { beaconStatusLine, isBeaconLit } from './beacon.js';
import { makeSeededRandom } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';

const GRASS_BASE = '#5d8a48';
const GRASS_DARK = '#4c7439';
const GRASS_LIGHT = '#6f9c55';

/** The camera follows the player, clamped so it never shows past the edge. */
export function cameraFor(world) {
  const player = world.player;
  const shakeX = world.shake > 0 ? (Math.random() - 0.5) * world.shake * 8 : 0;
  const shakeY = world.shake > 0 ? (Math.random() - 0.5) * world.shake * 8 : 0;
  return {
    x: Math.max(0, Math.min(WORLD_WIDTH - VIEW_WIDTH, player.x - VIEW_WIDTH / 2 + shakeX)),
    y: Math.max(0, Math.min(WORLD_HEIGHT - VIEW_HEIGHT, player.y - VIEW_HEIGHT / 2 + shakeY)),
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
  for (const bench of world.workbenches) drawables.push({ y: bench.y, draw: () => drawWorkbench(ctx, bench, camera) });
  for (const wall of world.walls) drawables.push({ y: wall.y, draw: () => drawWall(ctx, wall, camera) });
  for (const fire of world.fires) drawables.push({ y: fire.y, draw: () => drawCampfire(ctx, fire, camera, world.time) });
  for (const torch of world.torches) drawables.push({ y: torch.y, draw: () => drawTorch(ctx, torch, camera, world.time) });
  if (world.beacon) drawables.push({ y: world.beacon.y, draw: () => drawBeacon(ctx, world.beacon, camera, world.time) });
  for (const wolf of world.wolves) drawables.push({ y: wolf.y, draw: () => drawWolf(ctx, wolf, camera, world) });
  drawables.push({ y: world.player.y, draw: () => drawPlayer(ctx, world, camera) });
  drawables.sort((a, b) => a.y - b.y);
  for (const item of drawables) item.draw();
  drawParticles(ctx, world, camera);
  drawFloaters(ctx, world, camera);
  drawNightLight(ctx, world, camera);
  if (stormActive(world)) drawRain(ctx, world, camera);
  ctx.restore();
}

/** Ashstorm rain: diagonal streaks across the whole view, animated by time. */
function drawRain(ctx, world, camera) {
  ctx.save();
  ctx.strokeStyle = 'rgba(157, 184, 214, 0.42)';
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
  ctx.fillStyle = GRASS_BASE;
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  const random = makeSeededRandom(world.seed * 31 + 5);
  for (let i = 0; i < 90; i += 1) {
    const x = random() * WORLD_WIDTH;
    const y = random() * WORLD_HEIGHT;
    if (x < camera.x - 60 || x > camera.x + VIEW_WIDTH + 60) continue;
    if (y < camera.y - 60 || y > camera.y + VIEW_HEIGHT + 60) continue;
    ctx.fillStyle = random() > 0.5 ? GRASS_DARK : GRASS_LIGHT;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(x - camera.x, y - camera.y, 26 + random() * 40, 16 + random() * 22, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Grass tufts, seeded so they never jump around.
  const tuftRandom = makeSeededRandom(world.seed * 7 + 11);
  ctx.strokeStyle = '#3f6330';
  ctx.lineWidth = 2;
  for (let i = 0; i < 140; i += 1) {
    const x = tuftRandom() * WORLD_WIDTH;
    const y = tuftRandom() * WORLD_HEIGHT;
    if (x < camera.x - 10 || x > camera.x + VIEW_WIDTH + 10) continue;
    if (y < camera.y - 10 || y > camera.y + VIEW_HEIGHT + 10) continue;
    const sx = x - camera.x;
    const sy = y - camera.y;
    ctx.beginPath();
    ctx.moveTo(sx - 4, sy);
    ctx.lineTo(sx - 5, sy - 8);
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx, sy - 10);
    ctx.moveTo(sx + 4, sy);
    ctx.lineTo(sx + 5, sy - 8);
    ctx.stroke();
  }
}

function drawPond(ctx, world, camera) {
  const pond = world.pond;
  const x = pond.x - camera.x;
  const y = pond.y - camera.y;
  ctx.fillStyle = '#3f7fae';
  ctx.beginPath();
  ctx.ellipse(x, y, pond.radius, pond.radius * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5a9bc4';
  ctx.beginPath();
  ctx.ellipse(x - 18, y - 8, pond.radius * 0.7, pond.radius * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#dcefff';
  ctx.font = 'bold 15px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('POND — drink, fish later', x, y + pond.radius * 0.62 + 20);
}

function drawTree(ctx, tree, camera, time) {
  if (tree.hitsLeft <= 0) {
    // A felled tree leaves a stump until it regrows.
    ctx.fillStyle = '#6b4a26';
    ctx.beginPath();
    ctx.arc(tree.x - camera.x, tree.y - camera.y, 10, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const x = tree.x - camera.x;
  const y = tree.y - camera.y;
  const sway = Math.sin(time * 1.2 + tree.sway) * 3;
  ctx.fillStyle = '#6b4a26';
  ctx.fillRect(x - 5, y - 6, 10, 22);
  ctx.fillStyle = '#2f6b2a';
  ctx.beginPath();
  ctx.arc(x + sway, y - 26, tree.size, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3d8a35';
  ctx.beginPath();
  ctx.arc(x + sway - 10, y - 34, tree.size * 0.62, 0, Math.PI * 2);
  ctx.arc(x + sway + 10, y - 34, tree.size * 0.62, 0, Math.PI * 2);
  ctx.fill();
  if (tree.hitsLeft < tree.maxHits) {
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${tree.hitsLeft}/${tree.maxHits}`, x, y - 52);
  }
}

function drawRock(ctx, rock, camera) {
  if (rock.hitsLeft <= 0) return;
  const x = rock.x - camera.x;
  const y = rock.y - camera.y;
  ctx.fillStyle = '#8d9aa5';
  ctx.beginPath();
  ctx.moveTo(x - rock.size, y + 8);
  ctx.lineTo(x - rock.size * 0.6, y - rock.size * 0.9);
  ctx.lineTo(x + rock.size * 0.5, y - rock.size);
  ctx.lineTo(x + rock.size, y + 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#b7c2c9';
  ctx.beginPath();
  ctx.moveTo(x - rock.size * 0.6, y - rock.size * 0.9);
  ctx.lineTo(x + rock.size * 0.5, y - rock.size);
  ctx.lineTo(x + rock.size * 0.2, y - rock.size * 0.4);
  ctx.closePath();
  ctx.fill();
}

function drawBush(ctx, bush, camera) {
  if (bush.hitsLeft <= 0) return;
  const x = bush.x - camera.x;
  const y = bush.y - camera.y;
  ctx.fillStyle = '#2c6e33';
  ctx.beginPath();
  ctx.arc(x, y, bush.size + 6, 0, Math.PI * 2);
  ctx.arc(x - 10, y + 4, bush.size * 0.6, 0, Math.PI * 2);
  ctx.arc(x + 10, y + 4, bush.size * 0.6, 0, Math.PI * 2);
  ctx.fill();
  if (bush.berries > 0) {
    ctx.fillStyle = '#ff5b7f';
    for (let i = 0; i < bush.berries * 2; i += 1) {
      const angle = (i / (bush.berries * 2)) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(angle) * (bush.size * 0.55), y + Math.sin(angle) * (bush.size * 0.4) - 2, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawWorkbench(ctx, bench, camera) {
  const x = bench.x - camera.x;
  const y = bench.y - camera.y;
  ctx.fillStyle = '#7a5230';
  ctx.fillRect(x - 26, y - 8, 52, 12);
  ctx.fillStyle = '#9c6b3f';
  ctx.fillRect(x - 26, y - 12, 52, 8);
  ctx.fillStyle = '#5d3d22';
  ctx.fillRect(x - 22, y + 4, 6, 14);
  ctx.fillRect(x + 16, y + 4, 6, 14);
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(x + 14, y - 16, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('WORKBENCH', x, y + 34);
}

function drawWall(ctx, wall, camera) {
  const x = wall.x - camera.x;
  const y = wall.y - camera.y;
  ctx.fillStyle = '#8a5a2b';
  ctx.fillRect(x - 24, y - 22, 48, 34);
  ctx.fillStyle = '#a9743c';
  for (let i = 0; i < 4; i += 1) ctx.fillRect(x - 24 + i * 12, y - 22, 3, 34);
  if (wall.reinforced) {
    // Stone-bound timber: a grey cap and iron straps, so a reinforced wall
    // reads at a glance even in the dark.
    ctx.fillStyle = '#8d9299';
    ctx.fillRect(x - 24, y - 22, 48, 5);
    ctx.fillStyle = '#6e7681';
    ctx.fillRect(x - 16, y - 22, 4, 34);
    ctx.fillRect(x + 12, y - 22, 4, 34);
  } else {
    ctx.fillStyle = '#5d3d22';
    ctx.fillRect(x - 24, y - 22, 48, 5);
  }
  const ratio = wall.health / wall.maxHealth;
  ctx.fillStyle = '#333';
  ctx.fillRect(x - 24, y - 30, 48, 5);
  ctx.fillStyle = wall.reinforced ? '#7db8ff' : (ratio > 0.5 ? '#7ddb6a' : '#ff9f43');
  ctx.fillRect(x - 24, y - 30, 48 * ratio, 5);
  if (wall.flash > 0) {
    // Hit flash: the wall blinks white for a beat while a wolf chews it.
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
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
    beam.addColorStop(0, 'rgba(255, 230, 109, 0.55)');
    beam.addColorStop(1, 'rgba(255, 230, 109, 0)');
    ctx.fillStyle = beam;
    ctx.fillRect(x - 7, y - 320, 14, 262);
  }
  // Stone ring at the base.
  ctx.fillStyle = '#6e6e6e';
  for (let i = 0; i < 7; i += 1) {
    const angle = (i / 7) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * 24, y + Math.sin(angle) * 15, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Wooden tripod legs.
  ctx.strokeStyle = '#7a5230';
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
  ctx.fillStyle = '#3d3d3d';
  ctx.beginPath();
  ctx.arc(x, y - 44, 15, 0, Math.PI);
  ctx.fill();
  ctx.fillRect(x - 15, y - 46, 30, 4);
  if (lit) {
    // A tall signal flame, brighter than a campfire.
    ctx.fillStyle = '#ff9f1c';
    ctx.beginPath();
    ctx.moveTo(x - 13, y - 44);
    ctx.quadraticCurveTo(x - 8, y - 74 - flicker, x, y - 80 - flicker);
    ctx.quadraticCurveTo(x + 8, y - 74 - flicker, x + 13, y - 44);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe66d';
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 44);
    ctx.quadraticCurveTo(x - 4, y - 62 - flicker, x, y - 66 - flicker);
    ctx.quadraticCurveTo(x + 4, y - 62 - flicker, x + 7, y - 44);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.strokeStyle = 'rgba(200,200,200,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 48);
    ctx.quadraticCurveTo(x + 4, y - 60, x - 2, y - 70);
    ctx.stroke();
  }
  // Structure bar (top), fuel bar (middle, while lit), signal bar (bottom).
  const hpRatio = beacon.health / beacon.maxHealth;
  ctx.fillStyle = '#333';
  ctx.fillRect(x - 26, y - 96, 52, 5);
  ctx.fillStyle = hpRatio > 0.5 ? '#7ddb6a' : '#ff9f43';
  ctx.fillRect(x - 26, y - 96, 52 * hpRatio, 5);
  if (lit) {
    const fuelRatio = Math.max(0, beacon.fuel / beacon.maxFuel);
    ctx.fillStyle = '#333';
    ctx.fillRect(x - 26, y - 89, 52, 5);
    ctx.fillStyle = fuelRatio > 0.35 ? '#ffb347' : '#ff5a3c';
    ctx.fillRect(x - 26, y - 89, 52 * fuelRatio, 5);
    const sigRatio = Math.min(1, beacon.signal / BEACON.signalSeconds);
    ctx.fillStyle = '#333';
    ctx.fillRect(x - 26, y - 82, 52, 5);
    ctx.fillStyle = beacon.signalDone ? '#ffe66d' : '#7db8ff';
    ctx.fillRect(x - 26, y - 82, 52 * sigRatio, 5);
  }
  if (beacon.flash > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillRect(x - 26, y - 58, 52, 70);
  }
  ctx.fillStyle = beacon.signalDone ? '#ffe66d' : (lit ? '#fff' : '#999');
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(beacon.signalDone ? 'BEACON — SIGNAL SENT!' : (lit ? 'BEACON' : 'BEACON (UNLIT)'), x, y + 34);
}

function drawCampfire(ctx, fire, camera, time) {
  const x = fire.x - camera.x;
  const y = fire.y - camera.y;
  const lit = isFireLit(fire);
  const flicker = lit ? Math.sin(time * 9 + fire.x) * 2 + Math.sin(time * 13) * 1.5 : 0;
  ctx.fillStyle = '#6e6e6e';
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * 15, y + Math.sin(angle) * 10, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  if (lit) {
    ctx.fillStyle = '#ff9f1c';
    ctx.beginPath();
    ctx.moveTo(x - 11, y + 4);
    ctx.quadraticCurveTo(x - 6, y - 22 - flicker, x, y - 26 - flicker);
    ctx.quadraticCurveTo(x + 6, y - 22 - flicker, x + 11, y + 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe66d';
    ctx.beginPath();
    ctx.moveTo(x - 6, y + 4);
    ctx.quadraticCurveTo(x - 3, y - 12 - flicker, x, y - 15 - flicker);
    ctx.quadraticCurveTo(x + 3, y - 12 - flicker, x + 6, y + 4);
    ctx.closePath();
    ctx.fill();
  } else {
    // Burned out: cold stones and a thin wisp of smoke, no flame.
    ctx.strokeStyle = 'rgba(200,200,200,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.quadraticCurveTo(x + 4, y - 16, x - 2, y - 26);
    ctx.stroke();
  }
  if (isFireSheltered(fire)) {
    // Storm shelter: a lean-to roof over the fire — two poles and a tarp,
    // so a sheltered fire reads at a glance even in the dark.
    ctx.strokeStyle = '#5d3d22';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 34, y + 12);
    ctx.lineTo(x, y - 40);
    ctx.lineTo(x + 34, y + 12);
    ctx.stroke();
    ctx.fillStyle = '#7a6a4f';
    ctx.beginPath();
    ctx.moveTo(x - 36, y - 34);
    ctx.lineTo(x, y - 46);
    ctx.lineTo(x + 36, y - 34);
    ctx.lineTo(x + 30, y - 26);
    ctx.lineTo(x, y - 36);
    ctx.lineTo(x - 30, y - 26);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SHELTER', x, y - 52);
  }
  // Fuel bar above the fire, so a dying fire reads at a glance.
  const fuelRatio = Math.max(0, fire.fuel / fire.maxFuel);
  ctx.fillStyle = '#333';
  ctx.fillRect(x - 24, y - 44, 48, 5);
  ctx.fillStyle = fuelRatio > 0.35 ? '#ffb347' : '#ff5a3c';
  ctx.fillRect(x - 24, y - 44, 48 * fuelRatio, 5);
  ctx.fillStyle = lit ? '#fff' : '#999';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(lit ? 'CAMPFIRE' : 'CAMPFIRE OUT', x, y + 32);
}

function drawTorch(ctx, torch, camera, time) {
  if (!isTorchLit(torch)) return; // A spent torch is removed by the world; never draw a dead one.
  const x = torch.x - camera.x;
  const y = torch.y - camera.y;
  ctx.fillStyle = '#6b4a26';
  ctx.fillRect(x - 2, y - 14, 4, 22);
  const flicker = Math.sin(time * 11 + torch.x) * 2;
  ctx.fillStyle = '#ff9f1c';
  ctx.beginPath();
  ctx.arc(x, y - 18 - flicker * 0.4, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe66d';
  ctx.beginPath();
  ctx.arc(x, y - 18 - flicker * 0.4, 3.6, 0, Math.PI * 2);
  ctx.fill();
}

function drawWolf(ctx, wolf, camera, world) {
  const x = wolf.x - camera.x;
  const y = wolf.y - camera.y;
  const night = isNight(world);
  const isAsh = wolf.variant === 'ashfang';
  const scale = isAsh ? 1.4 : 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(wolf.facing * scale, scale);
  // An Ashfang is charcoal-dark with ember eyes; an ordinary wolf is grey.
  ctx.fillStyle = wolf.flash > 0 ? '#ff8a8a' : (isAsh ? '#2e2823' : '#7d7468');
  ctx.beginPath();
  ctx.ellipse(0, 0, 22, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(18, -4);
  ctx.lineTo(30, -12);
  ctx.lineTo(32, 2);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(24, -10);
  ctx.lineTo(28, -20);
  ctx.lineTo(33, -11);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-18, -2);
  ctx.lineTo(-30, -8);
  ctx.lineTo(-28, 4);
  ctx.closePath();
  ctx.fill();
  if (isAsh) {
    // Ember glow behind the eye, so the big one reads in the dark.
    ctx.fillStyle = 'rgba(255,122,26,0.35)';
    ctx.beginPath();
    ctx.arc(26, -6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff7a1a';
    ctx.beginPath();
    ctx.arc(26, -6, 3.6, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = night ? '#ff3b30' : '#ffd166';
    ctx.beginPath();
    ctx.arc(26, -6, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (isAsh) {
    ctx.fillStyle = '#ff7a1a';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ASHFANG', x, y - 46);
  }
  if (wolf.state === 'stalk') {
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', x, y - 26);
  }
  if (wolf.health < wolf.maxHealth) {
    const ratio = Math.max(0, wolf.health / wolf.maxHealth);
    ctx.fillStyle = '#222';
    ctx.fillRect(x - 20, y - 34, 40, 5);
    ctx.fillStyle = isAsh ? '#ff7a1a' : '#ff6b6b';
    ctx.fillRect(x - 20, y - 34, 40 * ratio, 5);
  }
}

function drawPlayer(ctx, world, camera) {
  const player = world.player;
  const x = player.x - camera.x;
  const y = player.y - camera.y;
  const hurt = player.hurtFlash > 0;
  const bob = player.moving ? Math.sin(world.time * 12) * 2 : 0;
  ctx.save();
  ctx.translate(x, y + bob * 0.3);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 12, 16, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  // Cloak and hood.
  ctx.fillStyle = hurt ? '#ff8a8a' : '#3a6ea5';
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.quadraticCurveTo(15, -14, 14, 10);
  ctx.lineTo(-14, 10);
  ctx.quadraticCurveTo(-15, -14, 0, -26);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = hurt ? '#ff8a8a' : '#2c5682';
  ctx.beginPath();
  ctx.arc(0, -16, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd9b3';
  ctx.beginPath();
  ctx.arc(player.facing * 3, -15, 6.5, 0, Math.PI * 2);
  ctx.fill();
  // Axe, raised while swinging.
  const swingAngle = player.swing > 0 ? -1.2 + (0.22 - player.swing) * 9 : 0.5;
  ctx.save();
  ctx.translate(player.facing * 12, -2);
  ctx.rotate(player.facing * swingAngle);
  ctx.strokeStyle = '#7a5230';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(player.facing * 16, -14);
  ctx.stroke();
  ctx.fillStyle = '#cfd8dc';
  ctx.beginPath();
  ctx.moveTo(player.facing * 16, -14);
  ctx.lineTo(player.facing * 26, -20);
  ctx.lineTo(player.facing * 26, -8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.restore();
  if (player.gatherFlash > 0) {
    ctx.fillStyle = '#fff7d6';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CHOP!', x, y - 34);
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

/** Night darkness with warm holes of light around fires, torches and the player. */
function drawNightLight(ctx, world, camera) {
  const dark = darknessLevel(world);
  if (dark <= 0.01) return;
  const light = document.createElement('canvas');
  light.width = VIEW_WIDTH;
  light.height = VIEW_HEIGHT;
  const lctx = light.getContext('2d');
  lctx.fillStyle = `rgba(4, 8, 28, ${dark})`;
  lctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  lctx.globalCompositeOperation = 'destination-out';
  const holes = [];
  for (const fire of world.fires) {
    if (isFireLit(fire)) holes.push({ x: fire.x - camera.x, y: fire.y - camera.y, r: fire.radius });
  }
  for (const torch of world.torches) {
    if (isTorchLit(torch)) holes.push({ x: torch.x - camera.x, y: torch.y - camera.y, r: torch.radius });
  }
  // A lit beacon is the brightest thing in the night: a wide hole of light.
  if (world.beacon && isBeaconLit(world.beacon)) {
    holes.push({ x: world.beacon.x - camera.x, y: world.beacon.y - camera.y, r: 320 });
  }
  holes.push({ x: world.player.x - camera.x, y: world.player.y - camera.y, r: 110 });
  for (const hole of holes) {
    const gradient = lctx.createRadialGradient(hole.x, hole.y, 10, hole.x, hole.y, hole.r);
    gradient.addColorStop(0, 'rgba(0,0,0,0.95)');
    gradient.addColorStop(0.6, 'rgba(0,0,0,0.55)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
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
    gradient.addColorStop(0, 'rgba(255, 160, 60, 0.20)');
    gradient.addColorStop(1, 'rgba(255, 160, 60, 0)');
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
    bgradient.addColorStop(0, 'rgba(255, 220, 100, 0.30)');
    bgradient.addColorStop(1, 'rgba(255, 220, 100, 0)');
    ctx.fillStyle = bgradient;
    ctx.beginPath();
    ctx.arc(bx, by, 260, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** The full HUD: bars, day clock, inventory, build menu, log and warnings. */
export function drawHud(ctx, world, screen) {
  const player = world.player;
  const night = isNight(world);
  ctx.save();
  // Top-left panel: day, clock, health, hunger.
  drawPanel(ctx, 12, 12, 300, 108);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`DAY ${world.day}`, 26, 38);
  ctx.font = '16px sans-serif';
  ctx.fillText(night ? '🌙 NIGHT — wolves hunt' : '☀️ DAYTIME — gather!', 108, 38);
  drawBar(ctx, 26, 50, 272, 16, player.health / PLAYER.maxHealth, '#e74c3c', '❤ HP');
  drawBar(ctx, 26, 74, 272, 16, player.hunger / PLAYER.maxHunger, '#f39c12', '🍖 FOOD');
  // Objective line: the Beacon of Dawn, always one line under the bars.
  ctx.fillStyle = '#ffe66d';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(beaconStatusLine(world), 26, 106);
  // Day progress dial, top centre.
  const dialX = VIEW_WIDTH / 2;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.arc(dialX, 34, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(dialX, 34, 24, -Math.PI / 2, -Math.PI / 2 + world.clock * Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffe66d';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(night ? '🌙' : '☀️', dialX, 40);
  ctx.fillStyle = '#fff';
  ctx.font = '12px sans-serif';
  ctx.fillText(`${Math.floor(world.clock * 24)}:00`, dialX, 74);
  // Score, top right.
  drawPanel(ctx, VIEW_WIDTH - 212, 12, 200, 52);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`SCORE ${playerScore(world)}`, VIEW_WIDTH - 26, 34);
  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`🐺 ${player.wolvesSlain} driven off`, VIEW_WIDTH - 26, 54);
  // Status line under the top bar.
  ctx.textAlign = 'center';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillStyle = night ? '#ffb3b3' : '#fff7d6';
  ctx.fillText(playerStatus(world), VIEW_WIDTH / 2, 100);
  // Ashstorm status: sheltered or exposed, while the rain falls. It sits
  // below the storm banner (y 146-176) so it never collides with the night
  // banner (y 112-142).
  if (stormActive(world)) {
    const sheltered = playerShelteredFromStorm(world);
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = sheltered ? '#9dff8a' : '#ffb347';
    ctx.fillText(sheltered
      ? 'SHELTERED ✓ — fire burns 1x, hunger drains normally'
      : `EXPOSED — fire burns ${ASHSTORM.fuelMultiplier}x, hunger drains ${ASHSTORM.hungerMultiplier}x`, VIEW_WIDTH / 2, 192);
  }
  // Inventory bar, bottom centre.
  const slots = inventorySlots(world);
  const slotWidth = 92;
  const barWidth = slots.length * slotWidth + 16;
  const barX = (VIEW_WIDTH - barWidth) / 2;
  const barY = VIEW_HEIGHT - 64;
  drawPanel(ctx, barX, barY, barWidth, 52);
  slots.forEach((slot, i) => {
    const x = barX + 8 + i * slotWidth;
    ctx.fillStyle = slot.colour;
    ctx.beginPath();
    ctx.arc(x + 16, barY + 26, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(slot.label, x + 32, barY + 22);
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(`× ${slot.count}`, x + 32, barY + 42);
  });
  // Build menu, bottom left.
  drawPanel(ctx, 12, VIEW_HEIGHT - 254, 268, 242);
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('BUILD  (stand near, press key)', 24, VIEW_HEIGHT - 232);
  ctx.fillStyle = '#fff';
  ctx.font = '13px sans-serif';
  ctx.fillText(`[1] Campfire — ${BUILD_COST.campfire.wood} wood ${BUILD_COST.campfire.stone} stone`, 24, VIEW_HEIGHT - 212);
  ctx.fillText(`[2] Wall — ${BUILD_COST.wall.wood} wood`, 24, VIEW_HEIGHT - 192);
  ctx.fillText(`[3] Workbench — ${BUILD_COST.workbench.wood} wood ${BUILD_COST.workbench.stone} stone`, 24, VIEW_HEIGHT - 172);
  ctx.fillText('[4] Craft torch (at bench)   [5] Plant torch', 24, VIEW_HEIGHT - 152);
  ctx.fillText('[C] Cook meal (2 berries, at fire)   [G] Eat meal', 24, VIEW_HEIGHT - 132);
  ctx.fillText(`[X] Stoke fire (${CRAFT.refuelWoodCost} wood, +${CRAFT.refuelSeconds}s)`, 24, VIEW_HEIGHT - 112);
  ctx.fillText(`[Z] Reinforce wall (${REINFORCE.stoneCost} stone → ${REINFORCE.health} HP)`, 24, VIEW_HEIGHT - 92);
  ctx.fillText(`[B] Storm shelter (${SHELTER.woodCost} wood ${SHELTER.stoneCost} stone)`, 24, VIEW_HEIGHT - 72);
  ctx.fillText(`[V] Beacon — build / light / stoke (Day ${BEACON.unlockDay}+)`, 24, VIEW_HEIGHT - 52);
  ctx.fillText('[E] Gather / attack   [F] Eat berries', 24, VIEW_HEIGHT - 32);
  // Log, bottom right.
  ctx.textAlign = 'right';
  ctx.font = '13px sans-serif';
  world.log.forEach((line, i) => {
    ctx.globalAlpha = 1 - i * 0.22;
    ctx.fillStyle = '#fff';
    ctx.fillText(line, VIEW_WIDTH - 16, VIEW_HEIGHT - 84 + i * 18);
  });
  ctx.globalAlpha = 1;
  // Night warning banner.
  if (night && world.wolves.length > 0) {
    const hasAshfang = world.wolves.some((w) => w.variant === 'ashfang');
    ctx.fillStyle = hasAshfang ? 'rgba(140, 10, 10, 0.85)' : 'rgba(120, 10, 10, 0.75)';
    ctx.fillRect(VIEW_WIDTH / 2 - 190, 112, 380, 30);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(hasAshfang
      ? `⚠ ASHFANG SIEGE — ${world.wolves.length} WOLVES IN THE DARK ⚠`
      : `⚠ ${world.wolves.length} WOLF${world.wolves.length > 1 ? 'VES' : ''} IN THE DARK ⚠`, VIEW_WIDTH / 2, 133);
  }
  // Ashstorm warning: 12s before nightfall on a storm night.
  const warnIn = stormWarningSeconds(world);
  if (warnIn !== null) {
    ctx.fillStyle = 'rgba(30, 60, 110, 0.85)';
    ctx.fillRect(VIEW_WIDTH / 2 - 210, 112, 420, 30);
    ctx.fillStyle = '#cfe3ff';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⚠ ASHSTORM IN ${Math.ceil(warnIn)}s — shelter a campfire (B)! ⚠`, VIEW_WIDTH / 2, 133);
  }
  // Ashstorm banner while the rain falls.
  if (stormActive(world)) {
    ctx.fillStyle = 'rgba(30, 60, 110, 0.85)';
    ctx.fillRect(VIEW_WIDTH / 2 - 190, 146, 380, 30);
    ctx.fillStyle = '#cfe3ff';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚠ ASHSTORM — cold rain! ⚠', VIEW_WIDTH / 2, 167);
  }
  ctx.restore();
}

function drawPanel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(10, 14, 20, 0.62)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawBar(ctx, x, y, w, h, ratio, colour, label) {
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w * Math.min(1, ratio)), h, 6);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, x + 6, y + h - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.ceil(ratio * 100)}`, x + w - 6, y + h - 4);
}

/** Title screen over a live world backdrop. */
export function drawTitle(ctx, world) {
  ctx.save();
  ctx.fillStyle = 'rgba(8, 12, 8, 0.55)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe66d';
  ctx.font = 'bold 84px Georgia, serif';
  ctx.fillText('EMBERWILD', VIEW_WIDTH / 2, 210);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('Gather by day. Survive the night.', VIEW_WIDTH / 2, 258);
  ctx.font = '17px sans-serif';
  ctx.fillStyle = '#e8f5d6';
  ctx.fillText('Chop wood · Mine stone · Pick berries · Build a campfire · Drive off the wolves', VIEW_WIDTH / 2, 300);
  ctx.fillStyle = '#fff';
  ctx.font = '16px sans-serif';
  ctx.fillText('WASD / arrows — move      Mouse / E — gather & fight', VIEW_WIDTH / 2, 360);
  ctx.fillText('1 campfire · 2 wall · 3 workbench · 4 craft torch · 5 plant torch · C cook · G eat meal · F eat · X stoke fire · Z reinforce wall · B storm shelter · V beacon', VIEW_WIDTH / 2, 388);
  ctx.fillStyle = '#ffe66d';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('Click or press Enter to begin', VIEW_WIDTH / 2, 452);
  ctx.font = '14px sans-serif';
  ctx.fillStyle = '#cfe3c0';
  ctx.fillText('An original survival game — no network, no borrowed art, all drawn in code.', VIEW_WIDTH / 2, 500);
  ctx.restore();
}

/** Victory screen: the signal was seen at dawn. The run's numbers, and the
 * offer to keep surviving in endless mode. */
export function drawVictory(ctx, world) {
  ctx.save();
  ctx.fillStyle = 'rgba(8, 20, 8, 0.72)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe66d';
  ctx.font = 'bold 64px Georgia, serif';
  ctx.fillText('DAWN BREAKS — THE SIGNAL WAS SEEN', VIEW_WIDTH / 2, 240);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(`You lit the beacon on Night ${world.wonDay} and survived until dawn`, VIEW_WIDTH / 2, 300);
  ctx.font = '18px sans-serif';
  ctx.fillText(`Score ${playerScore(world)}  ·  Wood ${world.player.woodGathered}  ·  Stone ${world.player.stoneGathered}  ·  Berries ${world.player.berriesGathered}  ·  Wolves driven off ${world.player.wolvesSlain}  ·  Built ${world.player.builtCount}`, VIEW_WIDTH / 2, 344);
  ctx.fillStyle = '#9dff8a';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('Press Enter to keep surviving — the wild goes on', VIEW_WIDTH / 2, 410);
  ctx.restore();
}

/** Game-over screen with the run's numbers. */
export function drawGameOver(ctx, world) {
  ctx.save();
  ctx.fillStyle = 'rgba(20, 4, 4, 0.72)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff6b6b';
  ctx.font = 'bold 64px Georgia, serif';
  ctx.fillText('THE WILD TOOK YOU', VIEW_WIDTH / 2, 240);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(`You survived ${world.day - 1} night${world.day - 1 === 1 ? '' : 's'} on Day ${world.day}`, VIEW_WIDTH / 2, 300);
  ctx.font = '18px sans-serif';
  ctx.fillText(`Score ${playerScore(world)}  ·  Wood ${world.player.woodGathered}  ·  Stone ${world.player.stoneGathered}  ·  Berries ${world.player.berriesGathered}  ·  Wolves driven off ${world.player.wolvesSlain}  ·  Built ${world.player.builtCount}`, VIEW_WIDTH / 2, 344);
  ctx.fillStyle = '#ffe66d';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('Press R to try again', VIEW_WIDTH / 2, 410);
  ctx.restore();
}
