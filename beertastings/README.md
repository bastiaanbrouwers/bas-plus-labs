# beertastings

Registration for Bas's beer tastings, at bas.plus/beertastings.

## what it does

Guests
- Log in with a magic link by email. No passwords.
- Fill in a profile once: name, phone, allergies, diet, beer preferences, Untappd username.
- See upcoming tastings with price, brewery info and the bottle list with Untappd links.
- Register interest, tick the dates that work, and offer a bottle (named or not sure yet). Without dates yet, they register interest and get dates later.
- Withdraw while the date is still open. Once confirmed, they can't cancel online.
- After confirmation: address, Tikkie link and an .ics calendar file, on the site and in the email.
- Delete their profile and all registrations any time.

Bas (admin, the address in ADMIN_EMAIL)
- Create and edit tastings: description, price, max people, address, brewery, possible dates, bottles.
- See who can make which date, with totals. Pick a date, choose who's in, confirm.
- Confirming sends every guest on the list an email with date, address, Tikkie link and the .ics file.
- Approve or decline bottles. The guest gets a short email either way.
- Add a guest by name and email. On a confirmed tasting they go straight on the list and get the confirmation email. On an open one they get an invite. They fill in phone, allergies and diet at first login.
- Add or remove guests after confirming. Added guests get the confirmation email.
- Give a discount to guests whose bottle you approve, with its own Tikkie link.
- Email everyone on the list, or everyone registered.
- Subscribe to a private calendar feed in Google Calendar with every confirmed tasting and its guest list.
- New registrations land in Bas's inbox.

## first tastings

`src/seed.ts` loads Páihálâš, Hopfengrund_, Bofkont and the premium cellar tasting into an empty database, once. After that, admin is the place to edit them.

## stack

- One Cloudflare Worker, plain TypeScript, no framework. `src/index.ts` routes, `src/guest.ts` and `src/admin.ts` hold the pages.
- Cloudflare D1 for data. Tables are created on first request (`src/db.ts`), so there are no migrations to run.
- Resend sends email (`src/email.ts`).
- Served on the route `bas.plus/beertastings*`. A route beats the `bas-plus` Worker's custom domain for that path, so the main site is untouched.
- Location is only shown to confirmed guests. Every value is escaped. POSTs must come from the same origin. Login links are single use, last 20 minutes and need a button click, so mail scanners can't burn them.

## settings

Set these in Cloudflare: Workers & Pages, labs-beertastings, Settings, Variables and secrets.

| name | type | value |
| --- | --- | --- |
| ADMIN_EMAIL | text | The address Bas logs in with. Comma-separate for more than one. |
| RESEND_API_KEY | secret | From resend.com, sending access only. |
| MAIL_FROM | text, optional | Defaults to `Bas Brouwers <tastings@bas.plus>`. |
| REPLY_TO | text, optional | Where replies go. Defaults to ADMIN_EMAIL. |

`keep_vars` in `wrangler.jsonc` stops deploys from wiping them.

## local

```
npm install
printf 'DEV=1\nADMIN_EMAIL=you@example.com\n' > .dev.vars
npm run dev
```

Open http://localhost:8787/beertastings. With DEV=1 and no Resend key, emails land in http://localhost:8787/beertastings/dev/outbox, login links included.
