<!--
  @component
  Test only: optionally provides the planner's highlight context, then reads
  it, as a planner chip or icon would, and hands what it read to `onread`.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import {
    provideHighlight,
    readHighlight,
    type Highlight
  } from '#lib/components/highlight.svelte.js';

  let {
    provide,
    onread
  }: { provide: boolean; onread: (highlight: Highlight | undefined) => void } = $props();

  // Once, at setup, as context must be.
  untrack(() => {
    if (provide) provideHighlight();
    onread(readHighlight());
  });
</script>
