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
import { PrismaClient } from "@/generated/prisma/client";
import { createScriptPool } from "./lib/db-pool";
import { kennelPageEventWhere } from "@/lib/kennel-page-events";
import { getTodayUtcNoon } from "@/lib/date";
import { withinScheduleOnlyDisplayHorizon } from "@/lib/event-filters";
import { DEFAULT_SITE_URL } from "@/lib/site-url";
import {
  BADGE_PNG_PATH,
  BADGE_SVG_PATH,
  OUTREACH_CAMPAIGN,
  badgeSnippetHtml,
  kennelOutreachUrl,
} from "@/lib/outreach";

const WINDOW_DAYS = 60;
const DAY_MS = 86_400_000;

interface KennelKit {
  input: string;
  slug: string;
  shortName: string;
  fullName: string;
  website: string | null;
  facebookUrl: string | null;
  hidden: boolean;
  listingOnly: boolean;
  upcoming: number;
  upcomingFromSources: number;
  nextRun: Date | null;
}

function parseArgs(argv: string[]): { inputs: string[]; from: string } {
  const inputs: string[] = [];
  let from = "[your name]";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--from") from = argv[++i] ?? from;
    else if (arg.startsWith("--from=")) from = arg.slice("--from=".length);
    else inputs.push(...arg.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  }
  return { inputs: [...new Set(inputs)], from };
}

function outreachNote(kit: KennelKit, from: string): string {
  const link = kennelOutreachUrl(kit.slug, "link");
  return [
    `Hi ${kit.shortName} mismanagement,`,
    "",
    `I run HashTracks (hashtracks.xyz), a free site where hashers find upcoming runs near home or when they travel. ` +
      `${kit.shortName}'s runs are already listed there: ${link}`,
    "",
    `Would you share that link with your members, or add the small "Find our runs on HashTracks" badge below to your website? ` +
      `If anything on the page is wrong or missing, reply and I'll fix it.`,
    "",
    "On on,",
    from,
  ].join("\n");
}

function warnings(kit: KennelKit): string[] {
  const out: string[] = [];
  if (kit.hidden) out.push("Hidden kennel: the page 404s. Don't send.");
  if (kit.listingOnly) out.push("Listing-only kennel: no runs on the page.");
  if (kit.upcoming === 0) out.push(`No upcoming runs in the next ${WINDOW_DAYS} days. Check the page before sending.`);
  else if (kit.upcomingFromSources === 0) out.push("Every upcoming run is a schedule projection, none from a live source.");
  return out;
}

function renderKit(kit: KennelKit, from: string): string {
  const lines = [`## ${kit.shortName} (${kit.fullName})`, ""];
  if (kit.input !== kit.slug) lines.push(`Resolved "${kit.input}" to the page slug \`${kit.slug}\`.`, "");
  const warns = warnings(kit);
  for (const w of warns) lines.push(`> ⚠️ ${w}`);
  if (warns.length) lines.push("");
  const next = kit.nextRun ? `; next ${kit.nextRun.toISOString().slice(0, 10)}` : "";
  lines.push(
    `- Page: ${DEFAULT_SITE_URL}/kennels/${kit.slug}`,
    `- Runs in the next ${WINDOW_DAYS} days: ${kit.upcoming} (${kit.upcomingFromSources} from a live source)${next}`,
  );
  if (kit.website) lines.push(`- Their website: ${kit.website}`);
  if (kit.facebookUrl) lines.push(`- Their Facebook: ${kit.facebookUrl}`);
  lines.push(
    "",
    "**Link to post** (group, mailing list, Facebook):",
    "",
    kennelOutreachUrl(kit.slug, "link"),
    "",
    "**Badge for their website** (paste as HTML):",
    "",
    "```html",
    badgeSnippetHtml(kit.slug),
    "```",
    "",
    "**Note:**",
    "",
    outreachNote(kit, from),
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

  const pool = createScriptPool();
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  const today = new Date(getTodayUtcNoon());
  const windowEnd = new Date(today.getTime() + WINDOW_DAYS * DAY_MS);

  try {
    const { kits, missing } = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        const kits: KennelKit[] = [];
        const missing: string[] = [];
        const select = {
          id: true, slug: true, shortName: true, fullName: true,
          website: true, facebookUrl: true, isHidden: true, listingOnly: true,
        } as const;
        for (const input of inputs) {
          // A slug match wins over a different kennel's code.
          const kennel =
            (await tx.kennel.findUnique({ where: { slug: input }, select })) ??
            (await tx.kennel.findUnique({ where: { kennelCode: input }, select }));
          if (!kennel) {
            missing.push(input);
            continue;
          }
          const events = await tx.event.findMany({
            // Same filter as the page, so the count matches what the organiser will see.
            where: {
              AND: [
                kennelPageEventWhere(kennel.id),
                withinScheduleOnlyDisplayHorizon(today),
                { date: { gte: today, lte: windowEnd } },
              ],
            },
            select: { date: true, isScheduleOnly: true },
            orderBy: { date: "asc" },
          });
          const fromSources = events.filter((e) => !e.isScheduleOnly);
          kits.push({
            input,
            slug: kennel.slug,
            shortName: kennel.shortName,
            fullName: kennel.fullName,
            website: kennel.website,
            facebookUrl: kennel.facebookUrl,
            hidden: kennel.isHidden,
            listingOnly: kennel.listingOnly,
            upcoming: events.length,
            upcomingFromSources: fromSources.length,
            nextRun: events[0]?.date ?? null,
          });
        }
        return { kits, missing };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );

    const ready = kits.filter((k) => warnings(k).length === 0).length;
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
