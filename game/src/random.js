// Seeded random numbers for Emberwild: one small deterministic generator so a
// screenshot scene and a fresh world always come out the same from one seed.
// The current state rides on the returned function (nextRandom.state) so
// the gameplay hash can include the RNG state: two runs that consumed the
// same draws hash identically, and a run that consumed a different draw
// does not. The visual stream's state is deliberately NOT hashed — a
// different particle count must never change the gameplay hash.
export function makeSeededRandom(seed) {
  let state = (seed >>> 0) || 1;
  function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    const out = ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    nextRandom.state = state;
    return out;
  }
  nextRandom.state = state;
  // Restore a saved stream state exactly (see save.js): a continued
  // run draws the same future the saved run would have drawn.
  nextRandom.setState = (s) => {
    state = (s >>> 0) || 1;
    nextRandom.state = state;
  };
  return nextRandom;
}

/** Pick an integer in [min, max] from a seeded generator. */
export function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

/** Derive an independent stream from a world seed: terrain, gameplay and
 * visual streams never share draws, so a cosmetic change can never steer
 * the simulation. */
export function deriveStream(seed, salt) {
  return makeSeededRandom(((seed >>> 0) * 2654435761 + salt * 40503) >>> 0 || 1);
}

/** Pick one entry from a list with a seeded generator. */
export function randomChoice(random, list) {
  return list[Math.floor(random() * list.length)];
}

/** Shuffle a copy of a list with a seeded generator (Fisher-Yates). */
export function shuffleList(random, list) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const held = copy[i];
    copy[i] = copy[j];
    copy[j] = held;
  }
  return copy;
}
