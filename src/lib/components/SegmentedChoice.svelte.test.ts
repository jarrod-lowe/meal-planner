import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import SegmentedChoice from './SegmentedChoice.svelte';

const options: [{ value: string; label: string }, { value: string; label: string }] = [
  { value: 'toGet', label: 'To get' },
  { value: 'all', label: 'All' }
];

function setup(value = 'toGet') {
  const props = $state({ legend: 'Show', options, value });
  render(SegmentedChoice, { props });
  return {
    props,
    group: () => screen.getByRole('group', { name: 'Show' }),
    radio: (name: string) => screen.getByRole('radio', { name })
  };
}

describe('SegmentedChoice', () => {
  it('is a group named by its legend, with a radio for each option', () => {
    const { group } = setup();

    expect(group().tagName).toBe('FIELDSET');
    const toGet = screen.getByRole('radio', { name: 'To get' });
    const all = screen.getByRole('radio', { name: 'All' });
    expect(screen.getAllByRole('radio')).toEqual([toGet, all]);
    expect(group().contains(toGet)).toBe(true);
    expect(group().contains(all)).toBe(true);
  });

  it('gives its radios one name, unique to each choice', () => {
    setup();
    render(SegmentedChoice, { props: { legend: 'Order', options, value: 'all' } });

    const [a, b, c, d] = screen.getAllByRole<HTMLInputElement>('radio').map((radio) => radio.name);
    expect(a).not.toBe('');
    expect(a).toBe(b);
    expect(c).toBe(d);
    expect(a).not.toBe(c);
  });

  it('checks the chosen option', () => {
    const { radio } = setup('all');

    expect((radio('All') as HTMLInputElement).checked).toBe(true);
    expect((radio('To get') as HTMLInputElement).checked).toBe(false);
  });

  it('follows a change to the value', async () => {
    const { props, radio } = setup();

    props.value = 'all';
    await Promise.resolve();
    expect((radio('All') as HTMLInputElement).checked).toBe(true);
  });

  it('changes the value when a label is clicked', async () => {
    const user = userEvent.setup();
    const { props, radio } = setup();

    await user.click(screen.getByText('All'));
    expect(props.value).toBe('all');
    expect((radio('All') as HTMLInputElement).checked).toBe(true);

    await user.click(screen.getByText('To get'));
    expect(props.value).toBe('toGet');
  });

  it('changes the value with the arrow keys', async () => {
    const user = userEvent.setup();
    const { props, radio } = setup();

    radio('To get').focus();
    await user.keyboard('{ArrowRight}');
    expect(props.value).toBe('all');
    expect(document.activeElement).toBe(radio('All'));

    await user.keyboard('{ArrowLeft}');
    expect(props.value).toBe('toGet');
    expect(document.activeElement).toBe(radio('To get'));
  });
});
