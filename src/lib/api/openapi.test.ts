import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Every `pattern:` value in openapi.yaml, as written.
function openapiPatterns(): string[] {
  const spec = readFileSync('terraform/module/meal-planner/openapi.yaml', 'utf8');
  return [...spec.matchAll(/^\s*pattern:\s*(.*)$/gm)].map((m) => m[1] ?? '');
}

describe('openapi.yaml patterns', () => {
  it('finds the patterns', () => {
    expect(openapiPatterns().length).toBeGreaterThan(0);
  });

  // API Gateway's request validator doesn't support Unicode property escapes
  // (\p{L}, \p{N}, ...): a schema pattern using one rejects every request
  // body with 400 "Invalid request body". Leave such checks to the Lambda.
  it('uses no Unicode property escapes', () => {
    expect(openapiPatterns().filter((p) => /\\[pP]\{/.test(p))).toEqual([]);
  });
});
