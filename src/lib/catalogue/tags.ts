// Recipe tags (RECIPE_SEARCH "Decisions for PR 2"): the tags in use, and the
// cleaning both the app and the MCP server apply before saving. Pure
// TypeScript: no Svelte or DOM.
import type { components } from '#lib/api/types.js';

type Recipe = components['schemas']['Recipe'];

/** The most tags a recipe can have (the API's `maxItems`). */
export const MAX_RECIPE_TAGS = 10;

/** The most characters a tag can have after trimming (the API's `maxLength`). */
export const MAX_TAG_LENGTH = 30;

export interface TagsInUseOptions {
  /** Include tags from hidden (`deleted`) recipes. Off by default. */
  includeHidden?: boolean;
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

const normalise = (tag: string) => tag.trim().toLowerCase();

/**
 * Trimmed, non-blank tags without repeats ignoring case, keeping the first
 * spelling of each, in the order given.
 */
function distinct(tags: Iterable<string>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim();
    const key = normalise(tag);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    result.push(tag);
  }
  return result;
}

/**
 * The tags `recipes` use, sorted, without repeats ignoring case. Where
 * spellings differ, the first met wins: recipes in the order given, each
 * recipe's tags in its order. Hidden (`deleted`) recipes are left out unless
 * `includeHidden` is on.
 */
export function tagsInUse(
  recipes: readonly Pick<Recipe, 'tags' | 'deleted'>[],
  { includeHidden }: TagsInUseOptions = {}
): string[] {
  const shown = recipes.filter((recipe) => includeHidden === true || !recipe.deleted);
  return distinct(shown.flatMap((recipe) => recipe.tags)).sort(collator.compare);
}

/**
 * `tags` as they should be saved: each trimmed, blanks dropped, repeats
 * ignoring case dropped (the first kept, in the order given), and a tag that
 * matches one in `inUse` ignoring case takes that spelling, so "bbq" becomes
 * "BBQ" once any recipe has "BBQ".
 *
 * It doesn't truncate long tags or drop tags past {@link MAX_RECIPE_TAGS}:
 * checking {@link MAX_TAG_LENGTH} and {@link MAX_RECIPE_TAGS} is validation's
 * job, so the user sees the error rather than losing text.
 */
export function cleanTags(tags: readonly string[], inUse: readonly string[]): string[] {
  const spellings = new Map<string, string>();
  for (const tag of distinct(inUse)) spellings.set(normalise(tag), tag);
  return distinct(tags).map((tag) => spellings.get(normalise(tag)) ?? tag);
}
