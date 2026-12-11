import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { t } from '#lib/i18n/en.js';
import WideViewToggle from './WideViewToggle.svelte';

function setup(wide = false) {
  const props = $state({ wide });
  render(WideViewToggle, { props });
  return { props, button: () => screen.getByRole('button', { name: t('plan.wideView') }) };
}

describe('WideViewToggle', () => {
  it('is a button named "Wide view" by its visible text, with a matching title', () => {
    const { button } = setup();

    expect(t('plan.wideView')).toBe('Wide view');
    expect(button().getAttribute('type')).toBe('button');
    expect(button().textContent?.trim()).toBe('Wide view');
    expect(button().getAttribute('title')).toBe('Wide view');
  });

  it('is pressed when wide, and not when not', () => {
    expect(setup(false).button().getAttribute('aria-pressed')).toBe('false');
    document.body.innerHTML = '';
    expect(setup(true).button().getAttribute('aria-pressed')).toBe('true');
  });

  it('toggles wide when clicked', async () => {
    const user = userEvent.setup();
    const { props, button } = setup();

    await user.click(button());
    expect(props.wide).toBe(true);
    expect(button().getAttribute('aria-pressed')).toBe('true');

    await user.click(button());
    expect(props.wide).toBe(false);
    expect(button().getAttribute('aria-pressed')).toBe('false');
  });

  it('toggles wide with Enter and Space', async () => {
    const user = userEvent.setup();
    const { props, button } = setup();

    button().focus();
    await user.keyboard('{Enter}');
    expect(props.wide).toBe(true);

    await user.keyboard(' ');
    expect(props.wide).toBe(false);
  });

  it('shows outward arrows when off and inward when on, hidden from assistive technology', async () => {
    const user = userEvent.setup();
    const { button } = setup();

    const icon = () => button().querySelector('svg');
    expect(icon()?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(icon()?.getAttribute('focusable')).toBe('false');
    expect(button().querySelector('.wide-view-icon')?.classList).toContain('expand');

    await user.click(button());
    expect(button().querySelector('.wide-view-icon')?.classList).toContain('collapse');
    expect(icon()?.closest('[aria-hidden="true"]')).not.toBeNull();
  });
});
