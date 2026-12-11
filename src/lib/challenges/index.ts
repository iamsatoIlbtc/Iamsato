import { FAMILY_BY_SLUG, type Score } from "./families";
import { rng } from "./rng";

export { FAMILIES, FAMILY_BY_SLUG, type Score } from "./families";
export const VALIDATOR_REF = "ilbtc-l1@1";
export const PRACTICE_SEED = "practice";
export const SEED_PATTERN = /^[A-Za-z0-9:_.-]{1,64}$/;

export function buildInstance(slug: string, seed: string) {
  const f = FAMILY_BY_SLUG.get(slug);
  if (!f) return null;
  const { instance, statement } = f.generate(rng(`${slug}:${seed}`));
  return { seed, statement, solution_format: f.solutionFormat, instance };
}

export function scoreSolution(
  slug: string,
  seed: string,
  solution: unknown,
): Score | null {
  const f = FAMILY_BY_SLUG.get(slug);
  if (!f) return null;
  const { instance } = f.generate(rng(`${slug}:${seed}`));
  return f.evaluate(instance as never, solution);
}
