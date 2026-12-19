<!--
  @component
  A choice between two options, drawn as one pill (TRIP_VIEW.md, "The
  selectors"). A `fieldset` named by a visually hidden `legend`, holding two
  native radios, so arrow keys move between them and screen readers name
  them. The chosen half is filled, and the fill slides between halves except
  under reduced motion. It fills its container's width, halves equal.
-->
<script lang="ts">
  type Option = { value: string; label: string };

  let {
    legend,
    options,
    value = $bindable()
  }: {
    /** Names the group for assistive technology; not shown. */
    legend: string;
    /** Exactly two options, in the order they're drawn. */
    options: [Option, Option];
    /** The chosen option's value. */
    value: string;
  } = $props();

  const name = $props.id();
  const second = $derived(value === options[1].value);
</script>

<fieldset class="segmented-choice">
  <legend class="visually-hidden">{legend}</legend>
  <div class="track">
    <span class={['fill', { second }]} aria-hidden="true"></span>
    {#each options as option (option.value)}
      <label class={['option', { chosen: value === option.value }]}>
        <input
          class="visually-hidden"
          type="radio"
          {name}
          value={option.value}
          bind:group={value}
        />
        <span>{option.label}</span>
      </label>
    {/each}
  </div>
</fieldset>

<style>
  .segmented-choice {
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .track {
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1fr;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: var(--color-surface-shaded);
  }

  .fill {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    inline-size: 50%;
    border-radius: var(--radius-full);
    background: var(--color-primary);
    transition: transform 150ms ease-out;
  }

  .fill.second {
    transform: translateX(100%);
  }

  /* At least 44px to tap. */
  .option {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-block-size: 2.75rem;
    /* Narrow sides, so two choices fit side by side on a 360 px phone. */
    padding: var(--space-1);
    border-radius: var(--radius-full);
    color: var(--color-text);
    text-align: center;
    cursor: pointer;
    /* No colour fade: mid-fade, the text would fall below 4.5:1 on the fill. */
  }

  .option.chosen {
    color: var(--color-primary-text);
    font-weight: var(--font-weight-bold);
  }

  .option:has(input:focus-visible) {
    outline: var(--focus-ring-width) solid var(--color-focus-ring);
    outline-offset: var(--focus-ring-offset);
  }

  /* Hidden but focusable, so the radios keep native keyboard behaviour. */
  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  @media (prefers-reduced-motion: reduce) {
    .fill {
      transition: none;
    }
  }
</style>
