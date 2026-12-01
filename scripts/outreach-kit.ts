/**
 * Organiser outreach kit (WS8 growth bet 1): for each kennel, print the tagged
 * link to post, the badge snippet for their website and a filled-in note, as
 * Markdown. Links always point at production, whatever NEXT_PUBLIC_APP_URL says.
 *
 * Usage (prod data, read-only):
 *   BACKFILL_ALLOW_SELF_SIGNED_CERT=1 npx tsx scripts/outreach-kit.ts nych3 bfm ewh3 > outreach.md
 *   ... --from "Your Hash Name"   signs the notes
 *
 * Arguments are kennel slugs or kennel codes. Each resolves to the canonical
 * slug, since the page's legacy-slug redirect drops the UTM tags. All reads run
 * in one READ ONLY transaction. See docs/growth/outreach-kit.md.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";
import { createScriptPool } from "./lib/db-pool";
import { addDays, fmtDate } from "./lib/audit-shared";
import { kennelPageVisibleWhere } from "@/lib/kennel-page-events";
import { endsOnOrAfter } from "@/lib/event-filters";
import { getTodayUtcNoon } from "@/lib/date";
import { DEFAULT_SITE_URL } from "@/lib/site-url";
import {
  BADGE_PNG_PATH,
  BADGE_SVG_PATH,
  OUTREACH_CAMPAIGN,
  badgeSnippetHtml,
  kennelOutreachUrl,
  kennelPageUrl,
} from "@/lib/outreach";

const WINDOW_DAYS = 60;

const KENNEL_SELECT = {
  id: true, slug: true, shortName: true, fullName: true,
  website: true, facebookUrl: true, isHidden: true, listingOnly: true,
} as const;

type KennelRow = Prisma.KennelGetPayload<{ select: typeof KENNEL_SELECT }>;

interface KennelKit {
  input: string;
  kennel: KennelRow;
  /** Upcoming runs in the window, as the kennel page shows them, earliest first. */
  events: { date: Date; isScheduleOnly: boolean }[];
  warnings: string[];
}

function parseArgs(argv: string[]): { inputs: string[]; from: string } {
  const inputs: string[] = [];
  let from = "[your name]";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--from") from = argv[++i] ?? from;
    else inputs.push(...arg.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  }
  return { inputs: [...new Set(inputs)], from };
}

function outreachNote(shortName: string, link: string, from: string): string {
  return [
    `Hi ${shortName} mismanagement,`,
    "",
    `I run HashTracks (hashtracks.xyz), a free site where hashers find upcoming runs near home or when they travel. ` +
      `${shortName}'s runs are already listed there: ${link}`,
    "",
    `Would you share that link with your members, or add the small "Find our runs on HashTracks" badge below to your website? ` +
      `If anything on the page is wrong or missing, reply and I'll fix it.`,
    "",
    "On on,",
    from,
  ].join("\n");
}

function warningsFor(kennel: KennelRow, upcoming: number, fromSources: number): string[] {
  const out: string[] = [];
  if (kennel.isHidden) out.push("Hidden kennel: the page 404s. Don't send.");
  if (kennel.listingOnly) out.push("Listing-only kennel: no runs on the page.");
  if (upcoming === 0) out.push(`No upcoming runs in the next ${WINDOW_DAYS} days. Check the page before sending.`);
  else if (fromSources === 0) out.push("Every upcoming run is a schedule projection, none from a live source.");
  return out;
}

function renderKit({ input, kennel, events, warnings }: KennelKit, from: string): string {
  const { slug, shortName } = kennel;
  const link = kennelOutreachUrl(slug, "link");
  const fromSources = events.filter((e) => !e.isScheduleOnly).length;
  const lines = [`## ${shortName} (${kennel.fullName})`, ""];
  if (input !== slug) lines.push(`Resolved "${input}" to the page slug \`${slug}\`.`, "");
  for (const w of warnings) lines.push(`> ⚠️ ${w}`);
  if (warnings.length) lines.push("");
  const next = events.length ? `; next ${fmtDate(events[0].date)}` : "";
  lines.push(
    `- Page: ${kennelPageUrl(slug)}`,
    `- Runs in the next ${WINDOW_DAYS} days: ${events.length} (${fromSources} from a live source)${next}`,
  );
  if (kennel.website) lines.push(`- Their website: ${kennel.website}`);
  if (kennel.facebookUrl) lines.push(`- Their Facebook: ${kennel.facebookUrl}`);
  lines.push(
    "",
    "**Link to post** (group, mailing list, Facebook):",
    "",
    link,
    "",
    "**Badge for their website** (paste as HTML):",
    "",
    "```html",
    badgeSnippetHtml(slug),
    "```",
    "",
    "**Note:**",
    "",
    outreachNote(shortName, link, from),
    "",
  );
  return lines.join("\n");
}

async function main() {
  const { inputs, from } = parseArgs(process.argv.slice(2));
  if (inputs.length === 0) {
    console.error("Usage: npx tsx scripts/outreach-kit.ts <slug|kennelCode> [...] [--from \"Your Name\"]");
    process.exitCode = 1;
    return;
  }

  const pool = createScriptPool({ readOnly: true });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  const today = new Date(getTodayUtcNoon());
  const windowEnd = addDays(today, WINDOW_DAYS);

  try {
    const { kits, missing } = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        const kits: KennelKit[] = [];
        const missing: string[] = [];
        for (const input of inputs) {
          // The owner copies slugs from page URLs, so a slug match wins over a
          // different kennel's code (the audit API's resolveKennel, #2588, does
          // the reverse because its callers send codes).
          const kennel =
            (await tx.kennel.findUnique({ where: { slug: input }, select: KENNEL_SELECT })) ??
            (await tx.kennel.findUnique({ where: { kennelCode: input }, select: KENNEL_SELECT }));
          if (!kennel) {
            missing.push(input);
            continue;
          }
          const events = await tx.event.findMany({
            // Same filter as the page, so the count matches what the organiser will see.
            // Counted like the page's Upcoming tab: a multi-day event still under way counts.
            where: { AND: [kennelPageVisibleWhere(kennel.id, today), endsOnOrAfter(today), { date: { lte: windowEnd } }] },
            select: { date: true, isScheduleOnly: true },
            orderBy: { date: "asc" },
          });
          const fromSources = events.filter((e) => !e.isScheduleOnly).length;
          kits.push({ input, kennel, events, warnings: warningsFor(kennel, events.length, fromSources) });
        }
        return { kits, missing };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );

    const ready = kits.filter((k) => k.warnings.length === 0).length;
    const out = [
      `# Outreach kit: ${kits.length} kennel${kits.length === 1 ? "" : "s"} (campaign \`${OUTREACH_CAMPAIGN}\`)`,
      "",
      `${ready} ready to send, ${kits.length - ready} with warnings${missing.length ? `, ${missing.length} not found: ${missing.join(", ")}` : ""}.`,
      "",
      `Badge image: ${DEFAULT_SITE_URL}${BADGE_SVG_PATH} (PNG for Facebook or site builders: ${DEFAULT_SITE_URL}${BADGE_PNG_PATH})`,
      "",
      ...kits.map((k) => renderKit(k, from)),
    ];
    console.log(out.join("\n"));
    if (missing.length) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
