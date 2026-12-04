<!--
  @component
  A recipe's suitability as a row of small muted symbols (DESIGN §7.4, Recipe
  editor): a `DietIcon` per set dietary need, in `DIETARY_NEEDS` order. Suits
  is the icon alone, adaptable adds a `*`, doesn't suit strikes it through.
  Each symbol's meaning ("Vegetarian: suits") is visually hidden text and its
  `title`. Renders nothing when no need is set.
-->
<script lang="ts">
  import { t } from '#lib/i18n/en.js';
  import { DIETARY_NEEDS, type RecipeSuitability } from '#lib/model/diet.js';
  import DietIcon from './DietIcon.svelte';

  let { suitability }: { suitability: RecipeSuitability } = $props();

  const symbols = $derived(
    DIETARY_NEEDS.flatMap((need) => {
      const value = suitability[need];
      return value
        ? [
            {
              need,
              suitability: value,
              label: t('recipes.suitabilityBadge', {
                need: t(`dietaryNeeds.${need}`),
                suitability: t(`recipes.suitability.${value}`)
              })
            }
          ]
        : [];
    })
  );
</script>

{#if symbols.length > 0}
  <span class="diet">
    {#each symbols as symbol (symbol.need)}
      <span
        class="symbol"
        title={symbol.label}
        data-need={symbol.need}
        data-suitability={symbol.suitability}
      >
        <DietIcon
          need={symbol.need}
          struck={symbol.suitability === 'unsuitable'}
          adaptable={symbol.suitability === 'adaptable'}
        />
        <span class="visually-hidden">{symbol.label}</span>
      </span>
    {/each}
  </span>
{/if}

<style>
  .diet {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--color-text-muted);
  }

  .symbol {
    position: relative;
    display: inline-flex;
  }

  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
