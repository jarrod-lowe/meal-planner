import { fireEvent, render, screen } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { t } from '#lib/i18n/en.js';
import { Highlight, highlightContext } from './highlight.svelte.js';
import PersonIcon from './PersonIcon.svelte';
import PersonIconOverflow from './PersonIconOverflow.svelte';

const ID = '0190a0b0-0000-7000-8000-0000000000a1';
const OTHER = '0190a0b0-0000-7000-8000-0000000000a2';

describe('PersonIcon', () => {
  it('shows the initials, hidden from assistive technology', () => {
    render(PersonIcon, { attendee: { id: ID, name: 'Jarrod Lowe' }, index: 0 });

    const icon = screen.getByRole('img', { name: 'Jarrod Lowe' });
    expect(icon.textContent?.trim()).toBe('JL');
    const letters = icon.querySelector('[aria-hidden="true"]');
    expect(letters?.textContent).toBe('JL');
  });

  it('shows custom initials in upper case', () => {
    render(PersonIcon, { attendee: { id: ID, name: 'Jarrod Lowe', initials: 'jo' }, index: 0 });

    expect(screen.getByRole('img', { name: 'Jarrod Lowe' }).textContent?.trim()).toBe('JO');
  });

  it('has the full name as its accessible name and title', () => {
    render(PersonIcon, { attendee: { id: ID, name: 'Anne Marie Smith' }, index: 2 });

    const icon = screen.getByRole('img', { name: 'Anne Marie Smith' });
    expect(icon.getAttribute('aria-label')).toBe('Anne Marie Smith');
    expect(icon.title).toBe('Anne Marie Smith');
  });

  it.each([
    [0, 'person-1'],
    [7, 'person-8'],
    [8, 'person-1'],
    [10, 'person-3']
  ])('takes its colour from index %i (%s)', (index, colourClass) => {
    render(PersonIcon, { attendee: { id: ID, name: 'Mum' }, index });

    const icon = screen.getByRole('img', { name: 'Mum' });
    expect(icon.classList).toContain(colourClass);
    expect([...icon.classList].filter((c) => c.startsWith('person-'))).toEqual([colourClass]);
  });

  describe('decorative', () => {
    it('is hidden from assistive technology, with no role, accessible name or title', () => {
      const { container } = render(PersonIcon, {
        attendee: { id: ID, name: 'Jarrod Lowe' },
        index: 0,
        decorative: true
      });

      expect(screen.queryByRole('img')).toBeNull();
      expect(screen.queryByLabelText('Jarrod Lowe')).toBeNull();
      expect(screen.queryByTitle('Jarrod Lowe')).toBeNull();
      const icon = container.querySelector('.person-1');
      expect(icon).not.toBeNull();
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
      expect(icon?.hasAttribute('role')).toBe(false);
      expect(icon?.hasAttribute('aria-label')).toBe(false);
      expect(icon?.hasAttribute('title')).toBe(false);
    });

    it('still shows the initials and the colour', () => {
      const { container } = render(PersonIcon, {
        attendee: { id: ID, name: 'Jarrod Lowe', initials: 'jo' },
        index: 10,
        decorative: true
      });

      const icon = container.querySelector('[aria-hidden="true"]');
      expect(icon?.textContent?.trim()).toBe('JO');
      expect([...(icon?.classList ?? [])].filter((c) => c.startsWith('person-'))).toEqual([
        'person-3'
      ]);
    });
  });
});

describe('PersonIconOverflow', () => {
  const remaining = ['Ann', 'Bob', 'Cy', 'Di'].map((name, n) => ({
    id: `0190a0b0-0000-7000-8000-0000000000b${n}`,
    name
  }));

  it('shows +N for the remaining attendees, hidden from assistive technology', () => {
    render(PersonIconOverflow, { attendees: remaining });

    const icon = screen.getByRole('img', {
      name: t('people.icon.overflow', { names: 'Ann, Bob, Cy, Di' })
    });
    expect(icon.textContent?.trim()).toBe(t('people.icon.overflowCount', { count: 4 }));
    expect(icon.textContent?.trim()).toBe('+4');
    expect(icon.querySelector('[aria-hidden="true"]')?.textContent).toBe('+4');
  });

  it('lists the remaining names as its accessible name and title', () => {
    render(PersonIconOverflow, { attendees: remaining });

    const label = 'Also: Ann, Bob, Cy, Di';
    const icon = screen.getByRole('img', { name: label });
    expect(icon.title).toBe(label);
    expect([...icon.classList].some((c) => c.startsWith('person-'))).toBe(false);
  });
});

describe('PersonIcon highlight', () => {
  function setup(highlight?: Highlight, decorative = false) {
    const { container } = render(PersonIcon, {
      props: { attendee: { id: ID, name: 'Ann' }, index: 0, decorative },
      ...(highlight ? { context: highlightContext(highlight) } : {})
    });
    const icon = container.querySelector<HTMLElement>('.icon');
    if (!icon) throw new Error('no icon');
    return icon;
  }

  it('sets its attendee on mouse enter, and clears it on mouse leave', async () => {
    const highlight = new Highlight();
    const icon = setup(highlight);

    await fireEvent.pointerEnter(icon, { pointerType: 'mouse' });
    expect(highlight.id).toBe(ID);

    await fireEvent.pointerLeave(icon, { pointerType: 'mouse' });
    expect(highlight.id).toBeNull();
  });

  it('shows its attendee over a selection on mouse enter, and the selection again on mouse leave', async () => {
    const highlight = new Highlight();
    highlight.select(OTHER);
    const icon = setup(highlight);

    await fireEvent.pointerEnter(icon, { pointerType: 'mouse' });
    expect(highlight.id).toBe(ID);
    expect(highlight.selected).toBe(OTHER);

    await fireEvent.pointerLeave(icon, { pointerType: 'mouse' });
    expect(highlight.id).toBe(OTHER);
  });

  it.each(['touch', 'pen'])('does nothing for a %s pointer', async (pointerType) => {
    const highlight = new Highlight();
    const icon = setup(highlight);

    await fireEvent.pointerEnter(icon, { pointerType });
    expect(highlight.id).toBeNull();

    highlight.select(OTHER);
    await fireEvent.pointerEnter(icon, { pointerType });
    expect(highlight.id).toBe(OTHER);
    await fireEvent.pointerLeave(icon, { pointerType });
    expect(highlight.id).toBe(OTHER);
  });

  it('does nothing, and doesn’t throw, outside a highlight', async () => {
    const icon = setup();

    await fireEvent.pointerEnter(icon, { pointerType: 'mouse' });
    await fireEvent.pointerLeave(icon, { pointerType: 'mouse' });
    expect(icon.classList).not.toContain('highlighted');
  });

  it.each([false, true])(
    'is ringed while its attendee is highlighted, and not otherwise (decorative %s)',
    (decorative) => {
      const highlight = new Highlight();
      const icon = setup(highlight, decorative);
      expect(icon.classList).not.toContain('highlighted');

      highlight.select(OTHER);
      flushSync();
      expect(icon.classList).not.toContain('highlighted');

      highlight.select(ID);
      flushSync();
      expect(icon.classList).toContain('highlighted');

      highlight.clearSelection();
      flushSync();
      expect(icon.classList).not.toContain('highlighted');
    }
  );

  describe('when removed', () => {
    function mount(highlight: Highlight, id = ID) {
      const { container, unmount } = render(PersonIcon, {
        props: { attendee: { id, name: 'Ann' }, index: 0 },
        context: highlightContext(highlight)
      });
      const icon = container.querySelector<HTMLElement>('.icon');
      if (!icon) throw new Error('no icon');
      return { icon, unmount };
    }

    it('clears the highlight if it was hovered', async () => {
      const highlight = new Highlight();
      const { icon, unmount } = mount(highlight);

      await fireEvent.pointerEnter(icon, { pointerType: 'mouse' });
      expect(highlight.id).toBe(ID);

      unmount();
      expect(highlight.id).toBeNull();
    });

    it('keeps the selection if it was hovered', async () => {
      const highlight = new Highlight();
      highlight.select(OTHER);
      const { icon, unmount } = mount(highlight);

      await fireEvent.pointerEnter(icon, { pointerType: 'mouse' });
      expect(highlight.id).toBe(ID);

      unmount();
      expect(highlight.hovered).toBeNull();
      expect(highlight.id).toBe(OTHER);
    });

    it('keeps the highlight when another icon of the same attendee is removed', async () => {
      const highlight = new Highlight();
      const hovered = mount(highlight);
      const other = mount(highlight);

      await fireEvent.pointerEnter(hovered.icon, { pointerType: 'mouse' });
      other.unmount();
      expect(highlight.id).toBe(ID);
    });

    it('changes nothing if it was never hovered', () => {
      const highlight = new Highlight();
      highlight.select(OTHER);
      const { unmount } = mount(highlight);

      unmount();
      expect(highlight.id).toBe(OTHER);
    });

    it('changes nothing once the mouse has left it', async () => {
      const highlight = new Highlight();
      const { icon, unmount } = mount(highlight);

      await fireEvent.pointerEnter(icon, { pointerType: 'mouse' });
      await fireEvent.pointerLeave(icon, { pointerType: 'mouse' });
      highlight.select(OTHER);
      unmount();
      expect(highlight.id).toBe(OTHER);
    });
  });
});

describe('PersonIconOverflow highlight', () => {
  const hidden = [
    { id: ID, name: 'Ann' },
    { id: '0190a0b0-0000-7000-8000-0000000000a3', name: 'Cy' }
  ];

  function setup(highlight: Highlight) {
    render(PersonIconOverflow, {
      props: { attendees: hidden },
      context: highlightContext(highlight)
    });
    return screen.getByRole('img');
  }

  it('is ringed while one of its attendees is highlighted, and not otherwise', () => {
    const highlight = new Highlight();
    const overflow = setup(highlight);
    expect(overflow.classList).not.toContain('highlighted');

    highlight.select(OTHER);
    flushSync();
    expect(overflow.classList).not.toContain('highlighted');

    highlight.select(ID);
    flushSync();
    expect(overflow.classList).toContain('highlighted');
  });

  it('doesn’t set the highlight when hovered', async () => {
    const highlight = new Highlight();
    const overflow = setup(highlight);

    await fireEvent.pointerEnter(overflow, { pointerType: 'mouse' });
    expect(highlight.id).toBeNull();
  });
});
