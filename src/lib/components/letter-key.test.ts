import { describe, expect, it } from 'vitest';
import { letterKey, type LetterKeyEvent, type LetterKeyTarget } from './letter-key.js';

const offered = ['B', 'C', 'M'];

function key(k: string, extra: Partial<LetterKeyEvent> = {}): LetterKeyEvent {
  return { key: k, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, ...extra };
}

function decide(
  event: LetterKeyEvent,
  options: { dialogOpen?: boolean; target?: LetterKeyTarget | null } = {}
) {
  return letterKey(event, {
    offered,
    dialogOpen: options.dialogOpen ?? false,
    target: options.target ?? { tagName: 'BODY' }
  });
}

describe('letterKey', () => {
  it.each(['c', 'C'])('sets an offered letter typed as %j', (k) => {
    expect(decide(key(k))).toEqual({ set: 'C' });
  });

  it.each(['a', 'Z'])('does nothing for %j, which is not on offer', (k) => {
    expect(decide(key(k))).toBeNull();
  });

  it.each(['ctrlKey', 'altKey', 'metaKey'] as const)('does nothing with %s held', (modifier) => {
    expect(decide(key('c', { [modifier]: true }))).toBeNull();
    expect(decide(key('Escape', { [modifier]: true }))).toBeNull();
  });

  it.each(['1', ' ', 'é', 'Enter', 'Tab', 'ArrowDown', 'F1', 'Backspace', ''])(
    'does nothing for the non-letter key %j',
    (k) => {
      expect(
        letterKey(key(k), { offered: ['F', 'E'], dialogOpen: false, target: null })
      ).toBeNull();
    }
  );

  it('clears on Escape', () => {
    expect(decide(key('Escape'))).toEqual({ clear: true });
  });

  it('works with no target', () => {
    expect(decide(key('b'), { target: null })).toEqual({ set: 'B' });
  });

  it('does nothing while a dialog is open', () => {
    expect(decide(key('c'), { dialogOpen: true })).toBeNull();
    expect(decide(key('Escape'), { dialogOpen: true })).toBeNull();
  });

  it.each(['SELECT', 'TEXTAREA', 'select', 'textarea'])(
    'does nothing while focus is in a %s',
    (tagName) => {
      expect(decide(key('c'), { target: { tagName } })).toBeNull();
      expect(decide(key('Escape'), { target: { tagName } })).toBeNull();
    }
  );

  it.each([
    undefined,
    '',
    'text',
    'TEXT',
    'search',
    'email',
    'url',
    'tel',
    'password',
    'number',
    'date',
    'time',
    'datetime-local',
    'month',
    'week',
    'something-new'
  ])('does nothing while focus is in an input of type %j, which takes typing', (type) => {
    for (const tagName of ['INPUT', 'input']) {
      const target = type === undefined ? { tagName } : { tagName, type };
      expect(decide(key('c'), { target })).toBeNull();
      expect(decide(key('Escape'), { target })).toBeNull();
    }
  });

  it.each([
    'radio',
    'RADIO',
    'checkbox',
    'button',
    'submit',
    'reset',
    'range',
    'color',
    'file',
    'image'
  ])('still works while focus is on an input of type %j, which takes no typing', (type) => {
    const target = { tagName: 'INPUT', type };
    expect(decide(key('c'), { target })).toEqual({ set: 'C' });
    expect(decide(key('Escape'), { target })).toEqual({ clear: true });
  });

  it('does nothing while focus is in an editable element', () => {
    const target = { tagName: 'DIV', isContentEditable: true };
    expect(decide(key('c'), { target })).toBeNull();
    expect(decide(key('Escape'), { target })).toBeNull();
  });

  it('still works while focus is on a button', () => {
    expect(decide(key('c'), { target: { tagName: 'BUTTON' } })).toEqual({ set: 'C' });
  });

  it('does nothing during IME composition', () => {
    expect(decide(key('c', { isComposing: true }))).toBeNull();
    expect(decide(key('Escape', { isComposing: true }))).toBeNull();
  });
});
