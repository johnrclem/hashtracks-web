# Organiser outreach kit (WS-G, Dec 2026)

Bet 1 of the [growth diagnostic](2026-11-diagnostic.md): the owner contacts 10–20 kennel organisers from 8 Dec and gives each a tagged link to their kennel's HashTracks page and a small badge for their website.

## What each kennel gets

| Piece | Where it goes | `utm_medium` |
|---|---|---|
| Badge (`public/badge/find-our-runs.svg`, 152×44, plus a 2x PNG) linking to the kennel page | The kennel's website | `badge` |
| Tagged link to the kennel page | The organiser's group, mailing list or Facebook page | `link` |
| Share button on the kennel page | Wherever a visitor or organiser pastes it | `share` |

![The badge on a light and a dark kennel site, with the HTML snippet](outreach-kit/badge-on-kennel-sites.png)

Every link carries `utm_source=kennel`, `utm_campaign=outreach-2026-12` and `utm_content=<kennel slug>`. The values live in `src/lib/outreach.ts`. The badge is a static file with a one-day browser cache (`next.config.ts`); loading it sends nothing to PostHog. PostHog records the `utm_*` parameters on the landing pageview by itself, so no extra tracking was added.

## Producing the kit

```bash
BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npx tsx scripts/outreach-kit.ts nych3 bfm ewh3 --from "Your Hash Name" > outreach.md
```

Arguments are kennel slugs or kennel codes, separated by spaces or commas. For each kennel the script prints, as Markdown:

- the page URL, upcoming runs in the next 60 days (and how many come from a live source rather than a schedule projection), and the kennel's own website and Facebook page;
- the link to post and the badge HTML snippet;
- a filled-in note to send.

It warns about hidden kennels, listing-only kennels and kennels with no upcoming runs, and exits non-zero if a slug is not found. It reads in one `READ ONLY` transaction and always writes production URLs. A code resolves to the kennel's page slug, because the page's legacy-slug redirect drops the query string and with it the tags.

Organisers who can't paste HTML (Facebook, some site builders) can post the link, or use the PNG at `https://www.hashtracks.xyz/badge/find-our-runs.png` with the link behind it.

## Counting at CP3

The diagnostic's visitor query (§2.3) already reports `outreach_human_visitors`. For a split by kennel and placement, run the same query with two changes. Add two columns to the `s` CTE, beside `campaign`:

```sql
    argMinIf(properties.utm_content, timestamp, event = '$pageview') AS content,
    argMinIf(properties.utm_medium, timestamp, event = '$pageview') AS medium,
```

and replace the final `SELECT` with:

```sql
SELECT content AS kennel, medium, count() AS human_visitors, countIf(engaged) AS engaged
FROM c
WHERE human AND campaign = 'outreach-2026-12'
GROUP BY kennel, medium
ORDER BY human_visitors DESC
```

The owner's own clicks on these links drop out once the owner's browsers carry the `?internal=1` flag (#3144). The flag is still set on a landing that also carries UTM tags.
