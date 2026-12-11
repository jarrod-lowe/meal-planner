import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import NoCookIcon from './NoCookIcon.svelte';

describe('NoCookIcon', () => {
  it('is hidden from assistive technology and holds an SVG', () => {
    const { container } = render(NoCookIcon);

    const icon = container.querySelector('.no-cook-icon');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.querySelector('svg')).not.toBeNull();
  });

  it('isn’t ringed by default', () => {
    const { container } = render(NoCookIcon);

    expect(container.querySelector('.no-cook-icon')?.classList.contains('highlighted')).toBe(false);
  });

  it('is ringed when highlighted', () => {
    const { container } = render(NoCookIcon, { highlighted: true });

    expect(container.querySelector('.no-cook-icon')?.classList.contains('highlighted')).toBe(true);
  });
});
