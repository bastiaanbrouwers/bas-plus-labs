# beertastings

Registration for Bas's beer tastings, at bas.plus/beertastings.

## what it does

Every tasting is in one of four states. `src/state.ts` holds the rules.

| state | guests see | button |
| --- | --- | --- |
| concept | the tasting, maybe without date or price | register interest |
| planning | the dates Bas set, or a calendar to pick any day if he set none | register |
| live | the confirmed date. Sign-ups stay open until max people is reached, then it shows sold out | sign up |
| archived | nothing. Only Bas sees it in admin. Live tastings move here by themselves once they are over | |

Start times follow a rule of thumb: weekdays 19:30, weekends 14:00 with food. Bas can change every date.

Guests
- Log in with a magic link by email. No passwords.
- Fill in a profile once: name, phone, allergies, diet, beer preferences, Untappd username.
- See each tasting with price, brewery info and the bottle list with Untappd links.
- Offer a bottle, named or not sure yet. An approved bottle can earn a discount.
- Withdraw before the date is set. Once they're on the list, they can't cancel online.
- On the list: address, Tikkie link and an .ics calendar file, on the site and in the email.
- Delete their profile and all registrations any time.

Bas (admin, the address in ADMIN_EMAIL)
- Create and edit tastings. Tap the days that work for him in a calendar.
- Move a concept to planning, which emails everyone interested to pick dates.
- See who can make which date. Pick one, choose who's in, confirm. Confirming sends the email with date, address, Tikkie link and .ics file, and makes the tasting live.
- Set a date straight away from concept, for a fixed group.
- Add a guest by name and email. On a live tasting they go straight on the list.
- Approve or decline bottles. Add or remove guests after confirming.
- Email everyone on the list, or everyone registered.
- Subscribe to a private calendar feed in Google Calendar with every live tasting and its guest list.

## first tastings

`src/seed.ts` loads Páihálâš, Hopfengrund_, Bofkont and the premium cellar tasting into an empty database, once. After that, admin is the place to edit them.

## stack

- One Cloudflare Worker, plain TypeScript, no framework. `src/index.ts` routes, `src/guest.ts` and `src/admin.ts` hold the pages.
- Cloudflare D1 for data. Tables are created on first request (`src/db.ts`), so there are no migrations to run.
- Resend sends email (`src/email.ts`).
- Served on the route `bas.plus/beertastings*`. A route beats the `bas-plus` Worker's custom domain for that path, so the main site is untouched.
- Location is only shown to confirmed guests. Every value is escaped. POSTs must come from the same origin. Login links are single use, last 20 minutes and need a button click, so mail scanners can't burn them.

## settings

Set these in Cloudflare: Workers & Pages, bas-plus-labs, Settings, Variables and secrets. The Worker name in `wrangler.jsonc` must stay `bas-plus-labs` to match the dashboard.

| name | type | value |
| --- | --- | --- |
| ADMIN_EMAIL | text | The address Bas logs in with. Comma-separate for more than one. |
| RESEND_API_KEY | secret | From resend.com, sending access only. |
| MAIL_FROM | text, optional | Defaults to `Bas Brouwers <tastings@bas.plus>`. |
| REPLY_TO | text, optional | Where replies go. Defaults to ADMIN_EMAIL. |
| GOOGLE_CLIENT_ID | text, optional | Turns on "continue with Google". From Google Cloud, see below. |
| GOOGLE_CLIENT_SECRET | secret, optional | Goes with the client id. |

`keep_vars` in `wrangler.jsonc` stops deploys from wiping them.

## google sign-in

Optional. With both Google settings in place, the login page shows "continue with Google". New guests get their name and picture from Google. They still add their phone number and tick consent once.

1. console.cloud.google.com, new project.
2. Google Auth Platform (OAuth consent screen): External, app name, your email as support and developer contact. Scopes: openid, email, profile only.
3. Clients, create client, Web application. Authorised redirect URI: `https://bas.plus/beertastings/auth/google/callback`.
4. Copy the client id and secret into the Worker settings above.
5. Audience: publish the app (In production). With only these basic scopes Google doesn't require verification. Until published, only listed test users can sign in.

## local

```
npm install
printf 'DEV=1\nADMIN_EMAIL=you@example.com\n' > .dev.vars
npm run dev
```

Open http://localhost:8787/beertastings. To test Google sign-in locally, run a stand-in token server and set GOOGLE_TOKEN_URL in .dev.vars. It's ignored unless DEV=1. With DEV=1 and no Resend key, emails land in http://localhost:8787/beertastings/dev/outbox, login links included.

## deploys

Pushes to `main` that touch `beertastings/` build and deploy automatically through Workers Builds.
