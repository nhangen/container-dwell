/**
 * Deterministic Park-Miller LCG PRNG matching the prototype's `rnd`.
 */
export function createRng(initialSeed = 7) {
  let seed = ((initialSeed % 2147483647) + 2147483647) % 2147483647;
  if (seed === 0) seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
