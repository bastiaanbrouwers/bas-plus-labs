// The first tastings, loaded once into an empty database. Edit them in admin afterwards.
import { getSetting, setSetting } from './db';
import { DEFAULT_SEATS } from './views';

interface SeedBottle {
  name: string;
  brewery?: string;
  style?: string;
  abv?: string;
  untappd_url?: string;
}

interface SeedTasting {
  slug: string;
  title: string;
  status: 'concept' | 'planning' | 'live';
  description: string;
  date_hint?: string;
  month_from?: string; // YYYY-MM
  month_to?: string;
  price_to_cents?: number; // set: price_cents to this is an estimate
  includes?: string;
  confirmed_at?: string; // single fixed date, Amsterdam time
  price_cents?: number;
  bottle_discount_cents?: number;
  capacity?: number;
  brewery_name?: string;
  brewery_location?: string;
  brewery_info?: string;
  brewery_url?: string;
  brewery_untappd?: string;
  image_path?: string;
  bottles: SeedBottle[];
}

const MYSTERY_DESCRIPTION =
  'Around ten of the rarest bottles in my cellar, opened in one sitting. A few are named below. The rest stay a surprise until the night.\n\nFood and snacks on the table. Bring a rare bottle of your own if you like.';

const P = 'Páihálâš';
const H = 'Hopfengrund_';
const B = 'Bofkont';

export const SEED: SeedTasting[] = [
  {
    slug: 'paihalas-arctic-wild-ales',
    title: 'Páihálâš: Arctic wild ales',
    status: 'concept',
    month_from: '2027-03',
    month_to: '2027-04',
    price_cents: 3000,
    price_to_cents: 4000,
    includes: 'drinks,snacks',
    description:
      'The full 2026 bottle club from Páihálâš. Twelve bottles of barrel-aged wild ale from Finnish Lapland.\n\nSix are in the cellar. Six more arrive in December, picked from their barrels. Register now and I send you the dates once they are set.',
    brewery_name: P,
    brewery_location: 'Sodankylä, Lapland, Finland',
    brewery_info:
      'A nano brewery in Sodankylä, far north in Finnish Lapland. They call what they make Arctic wild ales.\n\nEvery beer ages in oak. They use local groundwater, berries and wild herbs, and ferment with yeasts and bacteria from the region.',
    brewery_url: 'https://paihalas.com',
    brewery_untappd: 'https://untappd.com/PaihalasBrewery',
    image_path: '/beertastings/images/paihalas.jpg',
    bottles: [
      { name: 'Before the Rain', brewery: P, style: 'Arctic wild ale', untappd_url: 'https://untappd.com/b/paihalas-brewery-before-the-rain/6810088' },
      { name: 'Marred Moon', brewery: P, style: 'Arctic wild ale', untappd_url: 'https://untappd.com/b/paihalas-brewery-marred-moon/6810087' },
      { name: 'Cloudless Brow', brewery: P, style: 'Arctic wild ale', untappd_url: 'https://untappd.com/b/paihalas-brewery-cloudless-brow/6810090' },
      { name: 'Perforated Sky', brewery: P, style: 'Arctic wild ale', untappd_url: 'https://untappd.com/b/paihalas-brewery-perforated-sky/6646366' },
      { name: 'Handhefty', brewery: P, style: 'Arctic wild ale', untappd_url: 'https://untappd.com/b/paihalas-brewery-handhefty/6646363' },
      { name: 'Deadfire', brewery: P, style: 'Arctic wild ale', untappd_url: 'https://untappd.com/b/paihalas-brewery-deadfire/6646362' },
      { name: 'Six more from the barrels', brewery: P, style: 'announced in December 2026' },
    ],
  },
  {
    slug: 'hopfengrund',
    title: 'Hopfengrund_: wild ales from the Kremstal',
    status: 'live',
    confirmed_at: '2027-02-27T14:00',
    price_cents: 3500,
    price_to_cents: 4000,
    includes: 'drinks,snacks',
    description:
      'Two of the Hopfengrund_ collection boxes, edition A and edition C. Five shared bottles, two of each, plus both rare sixth bottles.\n\nThe Rose & Wild 2026 is one of 30 bottles made worldwide.',
    brewery_name: H,
    brewery_location: 'Krems an der Donau, Austria',
    brewery_info:
      'A nano brewery run by winemakers in Krems, in the Austrian wine region of the Kremstal. Everything is organic and spontaneously fermented.\n\nGrapes and fruit from their own region go into most of the beers, and they grow their own Aurora hops.',
    brewery_untappd: 'https://untappd.com/Hopfengrund_',
    image_path: '/beertastings/images/hopfengrund.jpg',
    bottles: [
      { name: 'Dirndl & Wild 2025', brewery: H, style: 'wild ale with Austrian heritage fruit', untappd_url: 'https://untappd.com/b/hopfengrund-dirndl-and-wild-2025/7727340' },
      { name: 'Isabella & Wild 2024', brewery: H, style: 'wild ale with Isabella grapes', untappd_url: 'https://untappd.com/b/hopfengrund-isabella-and-wild-2024/6438567' },
      { name: 'Marille & Wild 2025, late release', brewery: H, style: 'wild ale with Wachau apricots, an extra year on the lees', untappd_url: 'https://untappd.com/b/hopfengrund-marille-and-wild-2025-late-release/7666353' },
      { name: 'Hop & Wild 2025', brewery: H, style: 'wild ale with fresh Aurora hops', untappd_url: 'https://untappd.com/b/hopfengrund-hop-and-wild-2025/6961506' },
      { name: 'Elderflower & Wild 2025', brewery: H, style: 'wild ale with elderflower', untappd_url: 'https://untappd.com/b/hopfengrund-elderflower-and-wild-2025/6720126' },
      { name: 'Rose & Wild 2026', brewery: H, style: 'edition A, Rose de Resht petals, 30 bottles made' },
      { name: 'Verbena & Wild 2025', brewery: H, style: 'edition C, verbena', untappd_url: 'https://untappd.com/b/hopfengrund-verbena-and-wild-2025/7727341' },
    ],
  },
  {
    slug: 'bofkont',
    title: 'Bofkont: lambic meets Piedmont',
    status: 'concept',
    month_from: '2027-02',
    month_to: '2027-03',
    price_cents: 3000,
    price_to_cents: 4000,
    includes: 'drinks,snacks',
    description:
      'Bofkont box C, Once Wasn\'t Enough. Nine bottles from their winter release, including the fourth Piedmont vintage and a new Bourbon Rye Kriek.\n\nRegister now and I send you the dates once they are set.',
    brewery_name: B,
    brewery_location: 'Kontich, Belgium',
    brewery_info:
      'A lambic blendery in Kontich, started by Sam Hellemans in 2018. He buys lambic, blends it and ages it in oak, often with fruit or wine grapes.\n\nThe Piedmont beers are made with Nebbiolo and Barbera from La Carlina, a winery near Alba.',
    image_path: '/beertastings/images/bofkont.jpg',
    bottles: [
      { name: 'Nebbiolo 2024, white label', brewery: B, style: 'grape lambic', untappd_url: 'https://untappd.com/b/bofkont-nebbiolo-2024-white-label/7719061' },
      { name: 'Barbera 2024, white label', brewery: B, style: 'grape lambic', untappd_url: 'https://untappd.com/b/bofkont-barbera-2024-white-label/7719069' },
      { name: 'Nebbiolo 2024, blue label', brewery: B, style: 'grape lambic', untappd_url: 'https://untappd.com/b/bofkont-nebbiolo-blue-label-2024/7721968' },
      { name: 'Barbera, blue label', brewery: B, style: 'grape lambic' },
      { name: 'Olasz Rizling 2024', brewery: B, style: 'grape lambic', untappd_url: 'https://untappd.com/b/bofkont-olasz-rizling-2024/7719054' },
      { name: 'Bourbon Rye Kriek 2023', brewery: B, untappd_url: 'https://untappd.com/b/bofkont-bourbon-rye-kriek-2023/7704292' },
      { name: 'Carlina 2024', brewery: B, untappd_url: 'https://untappd.com/b/bofkont-carlina-2024/7719058' },
      { name: 'Geen Kriek wel Barrique 2024', brewery: B, untappd_url: 'https://untappd.com/b/bofkont-geen-kriek-wel-barrique-2024/7705601' },
      { name: "Once Wasn't Enough 2024, Dr. No 2019 edition", brewery: B, untappd_url: 'https://untappd.com/b/bofkont-once-wasn-t-enough-2024/7721986' },
    ],
  },
  {
    slug: 'cellar-highlights',
    title: 'Cellar highlights: a mystery tasting',
    status: 'concept',
    month_from: '2027-04',
    month_to: '2027-06',
    price_cents: 8000,
    price_to_cents: 9000,
    includes: 'drinks,snacks,dinner',
    description: MYSTERY_DESCRIPTION,
    image_path: '/beertastings/images/cellar-highlights.jpg',
    bottles: [
      { name: 'Zenne y Frontera, batch 1', brewery: '3 Fonteinen', style: 'lambic, sherry barrels', untappd_url: 'https://untappd.com/b/brouwerij-3-fonteinen-3-fonteinen-zenne-y-frontera-batch-1/1220676' },
      { name: 'Zenne y Frontera, batch 2', brewery: '3 Fonteinen', style: 'lambic, sherry barrels', untappd_url: 'https://untappd.com/b/brouwerij-3-fonteinen-3-fonteinen-zenne-y-frontera-solera-batch-2/2271599' },
      { name: 'Sensei blend 1', brewery: 'Bokke x Baghaven', untappd_url: 'https://untappd.com/b/baghaven-brewing-and-blending-sensei-blend-i/3208945' },
      { name: 'Sensei 2020', brewery: 'Bokke x Insight Cellars', untappd_url: 'https://untappd.com/b/insight-cellars-sensei-2020/5500850' },
      { name: 'Bottle to be announced', brewery: 'Floodland' },
      { name: 'Bottle to be announced', brewery: 'Hill Farmstead' },
      { name: 'Bottle to be announced', brewery: 'Wildflower' },
      { name: 'More from the cellar', style: 'revealed on the night' },
    ],
  },
];

let done = false;

/** Adds one tasting with its bottles and date in a single transaction. */
async function insertTasting(db: D1Database, t: SeedTasting) {
  const id = '(SELECT id FROM tastings WHERE slug = ?)';
  const stmts = [
    db
      .prepare(
        `INSERT INTO tastings (slug, title, status, description, date_hint, month_from, month_to, price_cents, price_to_cents, includes, bottle_discount_cents, capacity,
          brewery_name, brewery_location, brewery_info, brewery_url, brewery_untappd, image_path)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        t.slug, t.title, t.status, t.description, t.date_hint ?? null, t.month_from ?? null, t.month_to ?? null, t.price_cents ?? null, t.price_to_cents ?? null, t.includes ?? null,
        t.bottle_discount_cents ?? null, t.capacity ?? DEFAULT_SEATS,
        t.brewery_name ?? null, t.brewery_location ?? null, t.brewery_info ?? null, t.brewery_url ?? null, t.brewery_untappd ?? null, t.image_path ?? null,
      ),
    ...t.bottles.map((b, i) =>
      db
        .prepare(`INSERT INTO bottles (tasting_id, sort, name, brewery, style, abv, untappd_url) VALUES (${id}, ?, ?, ?, ?, ?, ?)`)
        .bind(t.slug, i, b.name, b.brewery ?? null, b.style ?? null, b.abv ?? null, b.untappd_url ?? null),
    ),
  ];
  if (t.confirmed_at) {
    stmts.push(
      db.prepare(`INSERT INTO tasting_dates (tasting_id, starts_at, kind) VALUES (${id}, ?, 'set')`).bind(t.slug, t.confirmed_at),
      db
        .prepare(`UPDATE tastings SET confirmed_date_id = (SELECT d.id FROM tasting_dates d WHERE d.tasting_id = ${id} AND d.kind = 'set') WHERE slug = ?`)
        .bind(t.slug, t.slug),
    );
  }
  await db.batch(stmts);
}

/**
 * Makes sure every tasting in SEED exists, once. Each one goes in on its own, so a failed or
 * interrupted first request can't leave some out for good. After this has run once, deleting a
 * tasting in admin keeps it deleted.
 */
export async function ensureSeed(db: D1Database) {
  if (done) return;
  if (await getSetting(db, 'seed_v3')) {
    await seedV4(db);
    await seedV5(db);
    await seedV6(db);
    await seedV7(db);
    done = true;
    return;
  }
  // The premium cellar tasting became the mystery tasting.
  await db
    .prepare("UPDATE tastings SET slug = 'cellar-highlights', title = 'Cellar highlights: a mystery tasting', description = ? WHERE slug = 'premium-cellar' AND updated_at IS NULL")
    .bind(MYSTERY_DESCRIPTION)
    .run();
  for (const t of SEED) {
    const row = await db.prepare('SELECT id, image_id, image_path FROM tastings WHERE slug = ?').bind(t.slug).first<{ id: number; image_id: number | null; image_path: string | null }>();
    try {
      if (!row) await insertTasting(db, t);
      else if (t.image_path && !row.image_id && !row.image_path) await db.prepare('UPDATE tastings SET image_path = ? WHERE id = ?').bind(t.image_path, row.id).run();
    } catch (e) {
      console.error(`seed ${t.slug}`, e); // another request got there first
    }
  }
  await setSetting(db, 'seed_v3', new Date().toISOString());
  await seedV4(db);
  await seedV5(db);
  await seedV6(db);
  await seedV7(db);
  done = true;
}

/**
 * Fills in photos and exact Untappd links on tastings that are already in the database.
 * Only touches empty fields, so anything Bas set in admin stays.
 */
async function seedV4(db: D1Database) {
  if (await getSetting(db, 'seed_v4')) return;
  const stmts: D1PreparedStatement[] = [];
  for (const t of SEED) {
    if (t.image_path) {
      stmts.push(db.prepare('UPDATE tastings SET image_path = ? WHERE slug = ? AND image_id IS NULL AND image_path IS NULL').bind(t.image_path, t.slug));
    }
    for (const b of t.bottles) {
      if (!b.untappd_url) continue;
      stmts.push(
        db
          .prepare('UPDATE bottles SET untappd_url = ? WHERE untappd_url IS NULL AND name = ? AND tasting_id = (SELECT id FROM tastings WHERE slug = ?)')
          .bind(b.untappd_url, b.name, t.slug),
      );
    }
  }
  await db.batch(stmts);
  await setSetting(db, 'seed_v4', new Date().toISOString());
}

// Bottles renamed in December 2026, old name to new.
const RENAMED: [string, string, string, string][] = [
  ['cellar-highlights', 'Sensei 1', 'Sensei blend 1', 'Bokke x Baghaven'],
  ['cellar-highlights', 'Sensei 2', 'Sensei 2020', 'Bokke x Insight Cellars'],
  ['bofkont', 'Nebbiolo, blue label', 'Nebbiolo 2024, blue label', 'Bofkont'],
];

/**
 * December 2026: month ranges, price estimates, what's included, and more Untappd links.
 * Like seedV4 it only fills empty fields, so anything Bas set in admin stays.
 */
async function seedV5(db: D1Database) {
  if (await getSetting(db, 'seed_v5')) return;
  const tid = '(SELECT id FROM tastings WHERE slug = ?)';
  const stmts: D1PreparedStatement[] = RENAMED.map(([slug, from, to, brewery]) =>
    db.prepare(`UPDATE bottles SET name = ?, brewery = ? WHERE name = ? AND tasting_id = ${tid}`).bind(to, brewery, from, slug),
  );
  for (const t of SEED) {
    if (t.month_from) stmts.push(db.prepare('UPDATE tastings SET month_from = ?, month_to = ? WHERE slug = ? AND month_from IS NULL').bind(t.month_from, t.month_to ?? null, t.slug));
    if (t.price_cents != null) stmts.push(db.prepare('UPDATE tastings SET price_cents = ?, price_to_cents = ? WHERE slug = ? AND price_cents IS NULL').bind(t.price_cents, t.price_to_cents ?? null, t.slug));
    if (t.includes) stmts.push(db.prepare('UPDATE tastings SET includes = ? WHERE slug = ? AND includes IS NULL').bind(t.includes, t.slug));
    for (const b of t.bottles) {
      if (!b.untappd_url) continue;
      // The old Sensei 1 link pointed at the same beer under an older name, so it gets replaced too.
      stmts.push(
        db
          .prepare(`UPDATE bottles SET untappd_url = ? WHERE (untappd_url IS NULL OR untappd_url LIKE '%/3208945') AND name = ? AND tasting_id = ${tid}`)
          .bind(b.untappd_url, b.name, t.slug),
      );
    }
  }
  await db.batch(stmts);
  await setSetting(db, 'seed_v5', new Date().toISOString());
}

/**
 * December 2026: every tasting gets 10 seats unless Bas set a number, Hopfengrund_ goes from 6 to 10,
 * and two more Untappd links.
 */
async function seedV6(db: D1Database) {
  if (await getSetting(db, 'seed_v6')) return;
  const stmts: D1PreparedStatement[] = [
    db.prepare('UPDATE tastings SET capacity = ? WHERE capacity IS NULL').bind(DEFAULT_SEATS),
    db.prepare("UPDATE tastings SET capacity = ? WHERE slug = 'hopfengrund' AND capacity = 6").bind(DEFAULT_SEATS),
  ];
  for (const t of SEED) {
    for (const b of t.bottles) {
      if (!b.untappd_url) continue;
      stmts.push(
        db
          .prepare('UPDATE bottles SET untappd_url = ? WHERE untappd_url IS NULL AND name = ? AND tasting_id = (SELECT id FROM tastings WHERE slug = ?)')
          .bind(b.untappd_url, b.name, t.slug),
      );
    }
  }
  await db.batch(stmts);
  await setSetting(db, 'seed_v6', new Date().toISOString());
}

/**
 * Bas's date options for 2027, given on 14 December 2026. Weekends (and Easter Monday) at 14:00,
 * weekday evenings at 19:30. Hopfengrund_ is on 27 February, so that day is left out.
 */
const DATES_2027 = [
  '2027-01-06T19:30', '2027-01-13T19:30', '2027-01-23T14:00', '2027-01-27T19:30', '2027-01-30T14:00', '2027-01-31T14:00',
  '2027-02-03T19:30', '2027-02-05T19:30', '2027-02-06T14:00', '2027-02-07T14:00', '2027-02-10T19:30', '2027-02-12T19:30',
  '2027-02-13T14:00', '2027-02-14T14:00', '2027-02-17T19:30', '2027-02-20T14:00', '2027-02-21T14:00', '2027-02-24T19:30',
  '2027-02-28T14:00', '2027-03-03T19:30', '2027-03-05T19:30', '2027-03-06T14:00', '2027-03-07T14:00', '2027-03-10T19:30',
  '2027-03-12T19:30', '2027-03-13T14:00', '2027-03-14T14:00', '2027-03-19T19:30', '2027-03-20T14:00', '2027-03-21T14:00',
  '2027-03-24T19:30', '2027-03-26T19:30', '2027-03-27T14:00', '2027-03-29T14:00', '2027-03-31T19:30', '2027-04-02T19:30',
  '2027-04-03T14:00', '2027-04-04T14:00', '2027-04-07T19:30', '2027-04-09T19:30', '2027-04-10T14:00', '2027-04-11T14:00',
  '2027-04-14T19:30', '2027-04-16T19:30', '2027-04-17T14:00', '2027-04-18T14:00', '2027-04-24T14:00', '2027-04-25T14:00',
  '2027-04-27T19:30', '2027-04-28T19:30', '2027-05-12T19:30', '2027-05-14T19:30', '2027-05-15T14:00', '2027-05-16T14:00',
  '2027-05-19T19:30', '2027-05-21T19:30', '2027-05-22T14:00', '2027-05-23T14:00', '2027-05-26T19:30', '2027-05-28T19:30',
  '2027-05-29T14:00', '2027-05-30T14:00',
];

/** Adds the 2027 dates to the tastings that aren't planned yet, if they have no dates of their own. */
async function seedV7(db: D1Database) {
  if (await getSetting(db, 'seed_v7')) return;
  const stmts: D1PreparedStatement[] = [];
  for (const slug of ['bofkont', 'paihalas-arctic-wild-ales', 'cellar-highlights']) {
    const t = await db
      .prepare("SELECT id FROM tastings WHERE slug = ? AND status IN ('concept','planning') AND NOT EXISTS (SELECT 1 FROM tasting_dates d WHERE d.tasting_id = tastings.id AND d.kind = 'host')")
      .bind(slug)
      .first<{ id: number }>();
    if (!t) continue;
    for (const at of DATES_2027) stmts.push(db.prepare("INSERT INTO tasting_dates (tasting_id, starts_at, kind) VALUES (?, ?, 'host')").bind(t.id, at));
  }
  if (stmts.length) await db.batch(stmts);
  await setSetting(db, 'seed_v7', new Date().toISOString());
}
