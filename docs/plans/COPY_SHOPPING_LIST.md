# Copy a shopping list as text

**Goal:** send a trip's shopping list to someone without a login (e.g. the
family group chat) when they're doing the shop.

You can:

- on a planned trip with something left to buy, press **Share list** (or
  **Copy list** where there's no share sheet) on the trip page, or the icon
  button beside **Edit** on the trip's row in the trips list
- on a phone, pick an app from the system share sheet; on a browser without
  one, paste the list from the clipboard
- get plain text with the trip's name and time, then each shop section as a
  heading with one `- Milk, 2 l` line per item still to buy
- see a partly bought line with what's left ("Chickpeas, 2 can"), and no
  lines already got or bought off the list
- hear "List copied" (or "List copied: Shopping trip") and see a ✓ on the
  button for a moment; hear and see "Couldn't copy the list" if the clipboard
  refuses
- see no button on done trips or trips with nothing left to buy

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`todo-copy-shopping-list`.

## Decisions

- **Share or copy:** one button. Where `navigator.share` exists it opens the
  share sheet and is labelled **Share list**; otherwise it writes to the
  clipboard and is labelled **Copy list**.
  - Dismissing the share sheet (`AbortError`) does nothing.
  - Any other share failure falls back to the clipboard.
  - A clipboard failure announces "Couldn't copy the list" and shows it
    beside the button in the theme's error colour.
- **What's in it:** only what's still to buy on the trip.
  - `unrecorded` lines with their list quantity.
  - `short` lines with `listQuantity − recordedQuantity`.
  - `got`, `extra` and `notBought` lines are left out, and so are sections
    with nothing left.
- **Format** (every string from `src/lib/i18n/en.ts`):

  ```text
  Shopping trip · Sat 2 Jan 10:00

  Dairy
  - Milk, 2 l
  - Cheddar, 0.5 kg

  Produce
  - Carrots, 1 kg
  ```

  The header uses the trip's name and the app's `trip.at` format; sections
  use their display names, in the list's order; quantities use
  `formatQuantity`. No holiday name, footer or link.
- **When it shows:** only on planned trips with at least one line left to
  buy, including a planned trip whose time has passed.
- **Where:**
  - **Trip page** (`TripPage.svelte`): a text button by the **Shopping list**
    heading, with the share or copy icon (`aria-hidden`) before its label to
    match the action.
  - **Trips list** (`TripList.svelte`): an icon-only button beside each row's
    **Edit**, a proper touch target, with a share or copy icon to match the
    action and an accessible name such as "Share list: Shopping trip, Sat 2
    Jan 10:00".
- **Feedback:** the clipboard path announces through a visually hidden live
  region, "List copied" on the trip page and "List copied: {trip}" on the
  trips list (one region for the page). On both paths the button shows a ✓
  for about two seconds. The share sheet gives its own feedback, so sharing
  isn't announced.
- **One builder:** a pure `shoppingListText(trip, groups)` in
  `src/lib/plan/shopping-list.ts` builds the text from the existing
  `ShoppingListGroup` rows. Both pages use it, so they send the same text.
- **Unchanged:** the engine, the API and the MCP server (`get_shopping_list`
  already gives agents the data).

## Checklist

### PR: copy a shopping list

- [x] **1. The text builder.** Add `shoppingListText` and a helper for "is
  there anything left to buy" to `src/lib/plan/shopping-list.ts`, with the
  strings in `en.ts`.
  - Tests first (`shopping-list.test.ts`): the header has the trip's name and
    time; sections are in list order with their display names; an
    `unrecorded` line has its list quantity; a `short` line has the
    remainder; `got` and `extra` lines are left out; a section with nothing
    left is left out; a trip with nothing left has nothing to send.
- [x] **2. The share-or-copy action.** A small module (e.g.
  `src/lib/components/share-list.ts`) that takes the text and the browser's
  `navigator`, shares or copies, and reports `shared`, `copied`, `cancelled`
  or `failed`.
  - Tests first (`share-list.test.ts`, with a fake `navigator`): shares when
    `share` exists; a share `AbortError` is `cancelled`; another share error
    falls back to the clipboard; no `share` copies; a clipboard rejection is
    `failed`.
- [x] **3. A `ShareListButton` component.** Text and icon-only variants, the
  Share/Copy label, the ✓ for about two seconds, the live-region
  announcement and the visible error.
  - Tests first (`ShareListButton.svelte.test.ts`): the label follows
    whether `share` exists; the icon variant's accessible name includes the
    trip; copying announces "List copied"; a failure announces and shows
    "Couldn't copy the list"; the ✓ appears and goes; it works from the
    keyboard.
- [x] **4. The trip page.** `TripPage.svelte` shows the text button by the
  **Shopping list** heading when the trip is planned and has something left.
  - Tests first (`TripPage.svelte.test.ts`): shown on a planned trip with
    lines left; hidden on a done trip and when everything's got; pressing it
    copies the built text.
- [x] **5. The trips list.** `TripList.svelte` builds each trip's groups as
  the trip page does and shows the icon button beside **Edit** under the same
  rule, with one live region for the page.
  - Tests first (`TripList.svelte.test.ts`): shown only on qualifying rows;
    its name includes the trip; pressing it copies that trip's text and
    announces "List copied: {trip}".
- [x] **6. End-to-end.** In Playwright, on a phone-sized viewport, copy a
  trip's list from the trip page and from the trips list (clipboard
  permission granted) and check the text.
- [x] **7. Docs.**
  - DESIGN.md §7.4: add the button to Shopping mode and the Trips list.
  - TODOs.md: remove the "Copy a shopping list as text" item.
  - Check markdownlint and cSpell.
- [ ] **8. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment on desktop and a
  phone-sized viewport, in light and dark mode. Use the test environment's MCP
  tools to set up a trip with unrecorded, short and got lines.
