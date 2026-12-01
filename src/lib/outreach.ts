/**
 * Organiser outreach (WS8 growth bet 1, Dec 2026): UTM-tagged kennel links
 * and the "Find our runs on HashTracks" badge snippet.
 *
 * Every link carries `utm_campaign=outreach-2026-12`, the value the bot-filtered
 * visitor query counts (`docs/growth/2026-11-diagnostic.md` §2.3), and
 * `utm_content=<kennel slug>` so referred visitors can be counted per kennel.
 * `utm_medium` says where the link was placed. PostHog records the `utm_*`
 * parameters on the landing pageview by itself; nothing else is tracked.
 * For a later campaign, change `OUTREACH_CAMPAIGN` here and in the query.
 */
import { DEFAULT_SITE_URL } from "@/lib/site-url";

export const OUTREACH_CAMPAIGN = "outreach-2026-12";
const OUTREACH_SOURCE = "kennel";

/**
 * - `badge`: the badge on the kennel's own website
 * - `link`: a link the organiser posts in their group, mailing list or Facebook page
 * - `share`: the Share button on the kennel page
 */
export type OutreachMedium = "badge" | "link" | "share";

/** Static files in `public/badge/`, cached by `next.config.ts`. */
export const BADGE_SVG_PATH = "/badge/find-our-runs.svg";
export const BADGE_PNG_PATH = "/badge/find-our-runs.png";
export const BADGE_WIDTH = 152;
export const BADGE_HEIGHT = 44;
const BADGE_ALT = "Find our runs on HashTracks";

/** The kennel page URL, untagged. Defaults to the production site. */
export function kennelPageUrl(slug: string, baseUrl: string = DEFAULT_SITE_URL): string {
  return new URL(`/kennels/${encodeURIComponent(slug)}`, baseUrl).href;
}

/** The kennel page URL tagged for the outreach campaign. Defaults to the production site. */
export function kennelOutreachUrl(
  slug: string,
  medium: OutreachMedium,
  baseUrl: string = DEFAULT_SITE_URL,
): string {
  const url = new URL(kennelPageUrl(slug, baseUrl));
  url.searchParams.set("utm_source", OUTREACH_SOURCE);
  url.searchParams.set("utm_medium", medium);
  url.searchParams.set("utm_campaign", OUTREACH_CAMPAIGN);
  url.searchParams.set("utm_content", slug);
  return url.href;
}

/**
 * HTML an organiser pastes into their website: the badge image linking to the
 * kennel page. Followed link (backlinks help indexing) that keeps the referrer.
 */
export function badgeSnippetHtml(slug: string, baseUrl: string = DEFAULT_SITE_URL): string {
  const href = kennelOutreachUrl(slug, "badge", baseUrl).replaceAll("&", "&amp;");
  const src = new URL(BADGE_SVG_PATH, baseUrl).href;
  return (
    `<a href="${href}" target="_blank" rel="noopener">` +
    `<img src="${src}" alt="${BADGE_ALT}" width="${BADGE_WIDTH}" height="${BADGE_HEIGHT}">` +
    `</a>`
  );
}
