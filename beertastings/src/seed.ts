// The first tastings, loaded once into an empty database. Edit them in admin afterwards.
import { getSetting, setSetting } from './db';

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
  confirmed_at?: string; // single fixed date, Amsterdam time
  price_cents?: number;
  bottle_discount_cents?: number;
  capacity?: number;
  brewery_name?: string;
  brewery_location?: string;
  brewery_info?: string;
  brewery_url?: string;
  brewery_untappd?: string;
  bottles: SeedBottle[];
}

const P = 'Páihálâš';
const H = 'Hopfengrund_';
const B = 'Bofkont';

export const SEED: SeedTasting[] = [
  {
    slug: 'paihalas-arctic-wild-ales',
    title: 'Páihálâš: Arctic wild ales',
    status: 'concept',
    date_hint: 'March to April 2027',
    description:
      'The full 2026 bottle club from Páihálâš. Twelve bottles of barrel-aged wild ale from Finnish Lapland.\n\nSix are in the cellar. Six more arrive in December, picked from their barrels. Register now and I send you the dates once they are set.',
    brewery_name: P,
    brewery_location: 'Sodankylä, Lapland, Finland',
    brewery_info:
      'A nano brewery in Sodankylä, far north in Finnish Lapland. They call what they make Arctic wild ales.\n\nEvery beer ages in oak. They use local groundwater, berries and wild herbs, and ferment with yeasts and bacteria from the region.',
    brewery_url: 'https://paihalas.com',
    brewery_untappd: 'https://untappd.com/PaihalasBrewery',
    bottles: [
      { name: 'Before the Rain', brewery: P, style: 'Arctic wild ale' },
      { name: 'Marred Moon', brewery: P, style: 'Arctic wild ale' },
      { name: 'Cloudless Brow', brewery: P, style: 'Arctic wild ale' },
      { name: 'Perforated Sky', brewery: P, style: 'Arctic wild ale' },
      { name: 'Handhefty', brewery: P, style: 'Arctic wild ale' },
      { name: 'Deadfire', brewery: P, style: 'Arctic wild ale' },
      { name: 'Six more from the barrels', brewery: P, style: 'announced in December 2026' },
    ],
  },
  {
    slug: 'hopfengrund',
    title: 'Hopfengrund_: wild ales from the Kremstal',
    status: 'live',
    confirmed_at: '2027-02-27T14:00',
    capacity: 6,
    description:
      'Two of the Hopfengrund_ collection boxes, edition A and edition C. Five shared bottles, two of each, plus both rare sixth bottles.\n\nThe Rose & Wild 2026 is one of 30 bottles made worldwide.',
    brewery_name: H,
    brewery_location: 'Krems an der Donau, Austria',
    brewery_info:
      'A nano brewery run by winemakers in Krems, in the Austrian wine region of the Kremstal. Everything is organic and spontaneously fermented.\n\nGrapes and fruit from their own region go into most of the beers, and they grow their own Aurora hops.',
    brewery_untappd: 'https://untappd.com/Hopfengrund_',
    bottles: [
      { name: 'Dirndl & Wild 2025', brewery: H, style: 'wild ale with Austrian heritage fruit' },
      { name: 'Isabella & Wild 2024', brewery: H, style: 'wild ale with Isabella grapes' },
      { name: 'Marille & Wild 2025, late release', brewery: H, style: 'wild ale with Wachau apricots, an extra year on the lees' },
      { name: 'Hop & Wild 2025', brewery: H, style: 'wild ale with fresh Aurora hops' },
      { name: 'Elderflower & Wild 2025', brewery: H, style: 'wild ale with elderflower' },
      { name: 'Rose & Wild 2026', brewery: H, style: 'edition A, Rose de Resht petals, 30 bottles made' },
      { name: 'Verbena & Wild 2025', brewery: H, style: 'edition C, verbena' },
    ],
  },
  {
    slug: 'bofkont',
    title: 'Bofkont: lambic meets Piedmont',
    status: 'concept',
    date_hint: 'date to follow',
    description:
      'Bofkont box C, Once Wasn\'t Enough. Nine bottles from their winter release, including the fourth Piedmont vintage and a new Bourbon Rye Kriek.\n\nRegister now and I send you the dates once they are set.',
    brewery_name: B,
    brewery_location: 'Kontich, Belgium',
    brewery_info:
      'A lambic blendery in Kontich, started by Sam Hellemans in 2018. He buys lambic, blends it and ages it in oak, often with fruit or wine grapes.\n\nThe Piedmont beers are made with Nebbiolo and Barbera from La Carlina, a winery near Alba.',
    bottles: [
      { name: 'Nebbiolo 2024, white label', brewery: B, style: 'grape lambic' },
      { name: 'Barbera 2024, white label', brewery: B, style: 'grape lambic' },
      { name: 'Nebbiolo, blue label', brewery: B, style: 'grape lambic' },
      { name: 'Barbera, blue label', brewery: B, style: 'grape lambic' },
      { name: 'Olasz Rizling 2024', brewery: B, style: 'grape lambic' },
      { name: 'Bourbon Rye Kriek 2023', brewery: B },
      { name: 'Carlina 2024', brewery: B },
      { name: 'Geen Kriek wel Barrique 2024', brewery: B },
      { name: "Once Wasn't Enough 2024, Dr. No 2019 edition", brewery: B },
    ],
  },
  {
    slug: 'premium-cellar',
    title: 'Premium cellar tasting',
    status: 'concept',
    date_hint: 'April to June 2027',
    description:
      'Around ten of the rarest bottles in my cellar, opened in one sitting. Food and snacks on the table.\n\nBring a rare bottle of your own and, once I approve it, you pay less.',
    bottles: [
      { name: 'Zenne y Frontera, batch 1', brewery: '3 Fonteinen', style: 'lambic, sherry barrels' },
      { name: 'Zenne y Frontera, batch 2', brewery: '3 Fonteinen', style: 'lambic, sherry barrels' },
      { name: 'Sensei 1', brewery: 'Bokke x Mikkeller Baghaven' },
      { name: 'Sensei 2', brewery: 'Bokke x Insight Cellars' },
      { name: 'Bottle to be announced', brewery: 'Floodland' },
      { name: 'Bottle to be announced', brewery: 'Hill Farmstead' },
      { name: 'Bottle to be announced', brewery: 'Wildflower' },
      { name: 'More from the cellar', style: 'to be announced' },
    ],
  },
];

let done = false;

export async function ensureSeed(db: D1Database) {
  if (done) return;
  if (await getSetting(db, 'seeded')) {
    await seedV2(db);
    done = true;
    return;
  }
  const any = await db.prepare('SELECT 1 FROM tastings LIMIT 1').first();
  if (!any) {
    for (const t of SEED) {
      const row = await db
        .prepare(
          `INSERT INTO tastings (slug, title, status, description, date_hint, price_cents, bottle_discount_cents, capacity,
            brewery_name, brewery_location, brewery_info, brewery_url, brewery_untappd)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        )
        .bind(
          t.slug, t.title, t.status, t.description, t.date_hint ?? null, t.price_cents ?? null, t.bottle_discount_cents ?? null, t.capacity ?? null,
          t.brewery_name ?? null, t.brewery_location ?? null, t.brewery_info ?? null, t.brewery_url ?? null, t.brewery_untappd ?? null,
        )
        .first<{ id: number }>();
      const id = row!.id;
      if (t.confirmed_at) {
        const d = await db.prepare("INSERT INTO tasting_dates (tasting_id, starts_at, kind) VALUES (?, ?, 'set') RETURNING id").bind(id, t.confirmed_at).first<{ id: number }>();
        await db.prepare('UPDATE tastings SET confirmed_date_id = ? WHERE id = ?').bind(d!.id, id).run();
      }
      await db.batch(
        t.bottles.map((b, i) =>
          db
            .prepare('INSERT INTO bottles (tasting_id, sort, name, brewery, style, abv, untappd_url) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .bind(id, i, b.name, b.brewery ?? null, b.style ?? null, b.abv ?? null, b.untappd_url ?? null),
        ),
      );
    }
  }
  await setSetting(db, 'seeded', new Date().toISOString());
  await setSetting(db, 'seed_v2', new Date().toISOString());
  done = true;
}

/** Fixes from 9 December for a database seeded by the first version. Skips anything Bas has edited. */
async function seedV2(db: D1Database) {
  if (await getSetting(db, 'seed_v2')) return;
  const untouched = 'updated_at IS NULL';
  await db.batch([
    db.prepare(`UPDATE tasting_dates SET starts_at = '2027-02-27T14:00', kind = 'set' WHERE id = (SELECT confirmed_date_id FROM tastings WHERE slug = 'hopfengrund' AND ${untouched})`),
    db.prepare(`UPDATE tastings SET status = 'concept' WHERE slug IN ('paihalas-arctic-wild-ales','bofkont') AND ${untouched}`),
    db.prepare(`UPDATE tastings SET status = 'concept', price_cents = NULL, bottle_discount_cents = NULL, capacity = NULL WHERE slug = 'premium-cellar' AND ${untouched}`),
  ]);
  await setSetting(db, 'seed_v2', new Date().toISOString());
}
