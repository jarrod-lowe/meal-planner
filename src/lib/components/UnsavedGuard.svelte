<!--
  @component
  Asks "Leave without saving?" before the user goes somewhere else (a link,
  Back, Forward) while `unsaved`, and lets the browser ask on a reload or tab
  close. Render it while an editor, sheet or form is open; call `allowLeave()`
  before the owner's own ways out (after a create or delete, say) so they don't
  ask. `confirmLeave(then)` asks the same question for a way out the page
  doesn't see as a navigation (Android's Back closing a sheet), and runs `then`
  on *Leave*.

  Guards can be nested (an ingredient form inside a sheet), so they share
  what's going on: one question per navigation, and *Leave* lets them all
  through. A component with its own way out (a sheet) can find the guards
  rendered inside it with `collectGuards()` (`unsaved-guards.ts`), and ask
  through one that's unsaved.
-->
<script lang="ts" module>
  /** Guards rendered now: when none is left, nothing is let through. */
  let mounted = 0;
  /** The guard asking now, or about to: the others block without asking. */
  let asker: object | undefined;
  /** *Leave* was chosen: every guard lets the next navigation go. */
  let passing = false;
</script>

<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { on } from 'svelte/events';
  import { beforeNavigate, goto, type BeforeNavigate } from '$app/navigation';
  import { t } from '#lib/i18n/en.js';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import { joinCollected } from './unsaved-guards.js';

  let {
    unsaved,
    message
  }: {
    /** Whether leaving now would lose edits. */
    unsaved: boolean;
    /** What would be lost, already translated. */
    message: string;
  } = $props();

  /** This guard, for `asker`. */
  const self = {};
  mounted++;

  /** Set on the owner's own ways out and on *Leave*: then navigating doesn't ask. */
  let leaving = false;
  /** Asking whether to leave with unsaved changes. */
  let confirming = $state(false);
  /** Where the user was headed, with the history step for a Back or Forward. */
  let headed: { url: URL; delta: number | undefined } | undefined;
  /** What *Leave* does when asked by `confirmLeave` rather than a navigation. */
  let then: (() => void) | undefined;
  /** What had focus when asked, for *Stay* to return to. */
  let opener: HTMLElement | undefined;

  /** Lets the next navigation go without asking: for the owner's own ways out. */
  export function allowLeave() {
    leaving = true;
  }

  /**
   * Asks "Leave without saving?" for a way out that isn't a navigation, and
   * runs `onleave` on *Leave*. *Stay* gives focus back, as for a link.
   */
  export function confirmLeave(onleave: () => void) {
    headed = undefined;
    then = onleave;
    ask();
  }

  // Seen by the nearest component collecting the guards inside it (a sheet).
  onDestroy(
    joinCollected({
      get unsaved() {
        return unsaved;
      },
      confirmLeave
    })
  );

  function ask() {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    confirming = true;
  }

  beforeNavigate((navigation: BeforeNavigate) => {
    const { from, to } = navigation;
    if (passing) {
      // Every guard is called for this navigation before the flag goes.
      queueMicrotask(() => (passing = false));
      return;
    }
    if (leaving || !unsaved || !to) return;
    // A tab close, reload or another site: the beforeunload handler asks.
    if (navigation.willUnload) return;
    // The same page keeps its editor, and its draft (as when it drops a returned recipe from its URL).
    if (from && to.url.pathname === from.url.pathname) return;
    navigation.cancel();
    // Another guard is already asking.
    if (asker && asker !== self) return;
    asker = self;
    then = undefined;
    const delta = navigation.type === 'popstate' ? navigation.delta : undefined;
    headed = { url: to.url, delta };
    if (!delta) return ask();
    // A cancelled Back or Forward: SvelteKit steps the history back to this
    // entry. Chromium closes, by itself, a modal opened before that step has
    // settled: even a frame after its popstate. So ask a moment after.
    on(window, 'popstate', () => (asking = setTimeout(ask, SETTLE_MS)), { once: true });
  });
  /** How long the history takes to settle after a cancelled Back or Forward. */
  const SETTLE_MS = 100;
  let asking: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => {
    clearTimeout(asking);
    if (asker === self) asker = undefined;
    if (--mounted === 0) passing = false;
  });

  function leave() {
    if (then) {
      const onleave = then;
      then = undefined;
      return onleave();
    }
    if (!headed) return;
    leaving = true;
    passing = true;
    // Back or Forward again, so the history stays as the browser had it.
    if (headed.delta) history.go(headed.delta);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- a destination SvelteKit already resolved
    else void goto(headed.url);
  }

  /** The dialog opening or closing: on *Stay*, focus goes back to where it was. */
  function setConfirming(open: boolean) {
    confirming = open;
    if (open) return;
    if (asker === self) asker = undefined;
    // *Leave* closes the dialog just before it runs `leave`.
    void tick().then(() => {
      if (!leaving && opener?.isConnected) opener.focus();
    });
  }

  // The browser's own prompt on a tab close or reload, only while there are edits to lose.
  $effect(() => {
    if (unsaved) return on(window, 'beforeunload', (event) => event.preventDefault());
  });
</script>

<ConfirmDialog
  bind:open={() => confirming, setConfirming}
  heading={t('unsaved.heading')}
  {message}
  confirmLabel={t('unsaved.confirm')}
  cancelLabel={t('unsaved.stay')}
  onconfirm={leave}
/>
