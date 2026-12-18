# beertastings

Registration for Bas's beer tastings, at bas.plus/beertastings.

## what it does

Every tasting shows two things apart. `src/state.ts` holds the rules.

Its stage, where it stands. In the database this is `status`.

| stage | stored as | guests see | button |
| --- | --- | --- | --- |
| idea | concept | the tasting with a rough month range and a price estimate | register interest |
| picking a date | planning | the dates Bas set, or a calendar to pick any day if he set none | pick your dates |
| planned | live | the confirmed date and seats left | sign up |
| past | archived | nothing. Only Bas sees it in admin. Planned tastings move here by themselves once they are over | |

Its registration, whether you can still join.

| registration | when |
| --- | --- |
| open | the default |
| full | a planned tasting has no seats left |
| closed | Bas closed it in admin. People already registered keep their place |

The overview lists planned tastings first, then picking a date, then ideas. Within each, soonest first, by date or by the month range.

A price is fixed (one amount) or an estimate (from and to). Guests only get a payment button once it's fixed. Each tasting can show what's included: drinks, snacks, dinner.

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
- Move an idea to picking a date, which emails everyone interested to pick dates.
- See who can make which date. Pick one, choose who's in, confirm. Confirming sends the email with date, address, Tikkie link and .ics file, and makes the tasting planned.
- Set a date straight away from an idea, for a fixed group.
- Close or reopen registration at any stage.
- See every registration in order, with the time someone first registered and the time they first picked dates.
- Guests can tick dates early, optionally, when they register interest. Those carry over once date picking starts.
- While guests pick a date, see your dates ranked by how many can make them, with who in registration order.
- On confirm, the first guests who can make the date are ticked, up to the number of seats. Untick or tick anyone to make an exception.
- Change the number of seats from the tasting page. New tastings start at 10.
- Where shows to everyone and defaults to Bas' House, Utrecht. A street address is optional and only goes to guests on the list.
- Add a guest by name and email. On a planned tasting they go straight on the list.
- Approve or decline bottles. Add or remove guests after confirming.
- Email everyone on the list, or everyone registered.
- Subscribe to a private calendar feed in Google Calendar with every planned tasting and its guest list.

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
