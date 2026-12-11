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

// A component schema's block in openapi.yaml: its lines indented under it.
function openapiSchema(name: string): string {
  const spec = readFileSync('terraform/module/meal-planner/openapi.yaml', 'utf8');
  const block = new RegExp(`^ {4}${name}:\\n((?:^(?: {6}.*)?\\n)+)`, 'm').exec(spec);
  if (!block?.[1]) throw new Error(`${name} not found in openapi.yaml`);
  return block[1];
}

function schemaNumber(block: string, key: string): number {
  const m = new RegExp(`^\\s*${key}:\\s*(\\d+)\\s*$`, 'm').exec(block);
  if (!m?.[1]) throw new Error(`${key} not found`);
  return Number(m[1]);
}

// A schema's `required: [...]` list.
function schemaRequired(block: string): string[] {
  const m = /^ {6}required:\s*\n?\s*\[([^\]]*)\]/m.exec(block);
  if (!m?.[1]) throw new Error('required not found');
  return m[1].split(',').map((s) => s.trim());
}

// Whether a schema's property refers to another component.
function propertyRef(block: string, property: string): string | undefined {
  const m = new RegExp(`^ {8}${property}:\\n {10}\\$ref: '#/components/schemas/(\\w+)'`, 'm').exec(
    block
  );
  return m?.[1];
}

describe('openapi.yaml recipe tags', () => {
  it.each(['Recipe', 'RecipeInput'])('%s requires tags, as RecipeTags', (name) => {
    const block = openapiSchema(name);
    expect(schemaRequired(block)).toContain('tags');
    expect(propertyRef(block, 'tags')).toBe('RecipeTags');
  });

  it('limits RecipeTags to 10 strings of 1 to 30 characters', () => {
    const tags = openapiSchema('RecipeTags');
    expect(tags).toMatch(/^ {6}type: array$/m);
    expect(schemaNumber(tags, 'maxItems')).toBe(10);
    const items = /^ {6}items:\n((?:^ {8}.*\n)+)/m.exec(tags)?.[1] ?? '';
    expect(items).toMatch(/^ {8}type: string$/m);
    expect(schemaNumber(items, 'minLength')).toBe(1);
    expect(schemaNumber(items, 'maxLength')).toBe(30);
  });
});

describe('openapi.yaml attendee note', () => {
  // An attendee input without `note` fails: both schemas require it.
  it.each(['Attendee', 'AttendeeInput'])('%s requires note, as AttendeeNote', (name) => {
    const block = openapiSchema(name);
    expect(schemaRequired(block)).toContain('note');
    expect(propertyRef(block, 'note')).toBe('AttendeeNote');
  });

  // "" and 500 characters pass; 501 fails.
  it('limits AttendeeNote to a string of 0 to 500 characters', () => {
    const note = openapiSchema('AttendeeNote');
    expect(note).toMatch(/^ {6}type: string$/m);
    expect(note).not.toMatch(/^\s*minLength:/m);
    expect(schemaNumber(note, 'maxLength')).toBe(500);
  });
});

describe('openapi.yaml mealtime cooks', () => {
  // A mealtime without `cookIds` fails: Mealtime requires it.
  it('Mealtime requires cookIds', () => {
    expect(schemaRequired(openapiSchema('Mealtime'))).toContain('cookIds');
  });

  // [] and two UUIDs pass; a non-UUID and 101 entries fail.
  it('limits cookIds to at most 100 UUIDs', () => {
    const block = openapiSchema('Mealtime');
    const cooks = /^ {8}cookIds:\n((?:^ {10}.*\n)+)/m.exec(block)?.[1] ?? '';
    expect(cooks).toMatch(/^ {10}type: array$/m);
    expect(cooks).not.toMatch(/^\s*minItems:/m);
    expect(schemaNumber(cooks, 'maxItems')).toBe(100);
    expect(cooks).toMatch(/^ {10}items:\n {12}\$ref: '#\/components\/schemas\/Uuid'$/m);
  });
});

describe('openapi.yaml mealtime help yourself', () => {
  // A mealtime without `helpYourself` fails: Mealtime requires it.
  it('Mealtime requires helpYourself', () => {
    expect(schemaRequired(openapiSchema('Mealtime'))).toContain('helpYourself');
  });

  it('makes helpYourself a boolean', () => {
    const block = openapiSchema('Mealtime');
    const help = /^ {8}helpYourself:\n((?:^ {10}.*\n)+)/m.exec(block)?.[1] ?? '';
    expect(help).toMatch(/^ {10}type: boolean$/m);
  });
});
