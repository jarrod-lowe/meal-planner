<script lang="ts">
  import PlanPage from '#lib/components/PlanPage.svelte';
  import { t } from '#lib/i18n/en.js';
  import { catalogue } from '#lib/stores/catalogue.svelte.js';
  import { holiday } from '#lib/stores/holiday.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';

  // The layout renders this page only once the holiday and the catalogue are loaded.
  const facts = $derived(holiday.facts);
  const shortfalls = $derived(planStore.plan?.shortfalls ?? []);
</script>

<svelte:head>
  <title>{t('plan.title', { name: facts?.holiday.name ?? '' })}</title>
</svelte:head>

{#if facts}
  <PlanPage holidayId={facts.holiday.id} {facts} recipes={catalogue.recipes} {shortfalls} />
{/if}
