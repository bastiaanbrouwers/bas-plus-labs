# bas-plus-labs

Small projects around bas.plus. One folder per project, each its own Cloudflare Worker, so nothing here can break the main site (repo `bastiaanbrouwers/bas-plus`).

## rules

- Each folder has its own `wrangler.jsonc`. The `name` there must match the Worker's project name in the Cloudflare dashboard, or the build fails. New projects use `labs-<name>`. `beertastings` is the exception: its Worker is called `bas-plus-labs`.
- Default home is a subdomain: `<name>.bas.plus`, added as a custom domain on the Worker.
- A project can live on a path of bas.plus instead, like `bas.plus/beertastings`. It then uses a Worker route (`"routes": [{ "pattern": "bas.plus/<name>*", "zone_name": "bas.plus" }]`) and serves everything under `/<name>`. Add the path to the reserved slugs of the main site's tailored pages.
- Never change the `bas-plus` Worker, its domain, the root DNS records or the Hover email records (MX and mail TXT) from here.
- Push to `main`. Cloudflare builds only the folder whose files changed.

## one-off Cloudflare step per folder (Bas)

1. Workers & Pages, Create, Import a repository, pick `bas-plus-labs`.
2. Root directory `<name>`, deploy command `npx wrangler deploy`, build watch path `<name>/*`.
3. Subdomain projects only: Settings, Domains & Routes, add custom domain `<name>.bas.plus`. Path projects get their route from `wrangler.jsonc`.

## projects

- `beertastings`: registration for beer tastings at bas.plus/beertastings. Worker, D1, Resend. See its README.

## writing rules for all copy

- Short sentences. Use white space. Confident and direct.
- British spelling. Lowercase headings, no title case.
- No em dashes, semicolons, emojis or asterisks. No hook openers.
- Never use: Additionally, Consequently, Hence, However, Moreover, Thus, Adept, Commendable, Dynamic, Exemplary, Innovative, Invaluable, Robust, Vibrant, Aligns, Augment, Facilitate, Maximize, Utilize.
- Never use the phrases "A testament to", "In conclusion" or "It's worth noting".

## design

Follow bas.plus: black background, white text, white at 50% for body copy, green `#00ff77` accent. `beertastings` uses a light version of this: off-white page (`#f3f3ef`) with white cards, dark text, `#00843d` for green text and lines, `#00ff77` only as a fill behind black text. Its tags and buttons are filled for contrast: the main button is `#00ff77` with a black border and offset shadow, other buttons are black. Manrope for text, DM Mono 300 for labels. Section labels start with a dot, like `.about`, followed by a rule. Square outline buttons with a ↗ arrow.
