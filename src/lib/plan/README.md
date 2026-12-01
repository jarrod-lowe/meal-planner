# Plan views

Pure views of the derived plan that the app and the MCP server both show:
what a meal is called (`meal-label.ts`, DESIGN §7.4) and a trip's shopping
list (`shopping-list.ts`). They read text through `t()` from
`src/lib/i18n/en.ts`, which is why they live here and not in
`src/lib/model/`, which the engine imports. No Svelte, DOM, stores or API
client, so the MCP bundle can import them.
