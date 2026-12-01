"use server";

import type { Prisma } from "@/generated/prisma/client";
import { getAdminUser, getRosterGroupId } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { revalidatePath, revalidateTag } from "next/cache";
import { HARELINE_EVENTS_TAG } from "@/lib/cache-tags";
import { fuzzyMatch } from "@/lib/fuzzy";
import { toSlug, toKennelCode } from "@/lib/kennel-utils";
import { generateAliases } from "@/lib/auto-aliases";
import { safeUrl } from "@/lib/safe-url";
import { ensureKennelLabel, deleteKennelLabel } from "@/pipeline/kennel-label-sync";
import { regionNameToSlug, regionSlug } from "@/lib/region";
import { checkLogoUrl } from "@/lib/logo-url";
import { refreshAfterWrite } from "@/lib/kennel-confirmations";
import { ARCHIVE_KENNEL_LOCKED, kennelHasArchiveSource } from "@/lib/archive-source";
import { HALF_MIND_EXTERNAL_SOURCE } from "@/lib/half-mind";

/**
 * Bust the ISR-cached region landing page (`/kennels/region/[slug]`, which sets
 * `revalidate = 3600`) for a kennel's region. Without this, creating, editing,
 * hiding, deleting, or moving a kennel between regions left both region pages
 * stale for up to an hour (#1461). No-op for a null/unknown region name.
 */
function revalidateRegion(name?: string | null) {
  if (!name) return;
  revalidatePath(`/kennels/region/${regionNameToSlug(name) ?? regionSlug(name)}`);
}

function extractProfileFields(formData: FormData) {
  const result: Record<string, string | number | boolean | null> = {};
  const str = (name: string) => {
    if (!formData.has(name)) return;
    result[name] = (formData.get(name) as string)?.trim() || null;
  };
  // For URL fields rendered as an `href` on the public profile: protocol-validate
  // so an admin can't persist a `javascript:` (or other non-http) scheme that
  // SocialLinks would render as a live link. NOTE: do not use this for logoUrl —
  // that field legitimately accepts relative paths like "/kennel-logos/x.png",
  // which safeUrl rejects (logoUrl renders as an <img src>, where a relative
  // path is both valid and same-origin-safe).
  const url = (name: string) => {
    if (!formData.has(name)) return;
    result[name] = safeUrl(formData.get(name) as string);
  };
  const triState = (name: string) => {
    if (!formData.has(name)) return;
    const val = (formData.get(name) as string)?.trim();
    if (val === "true") result[name] = true;
    else if (val === "false") result[name] = false;
    else result[name] = null;
  };
  const int = (name: string) => {
    if (!formData.has(name)) return;
    const val = (formData.get(name) as string)?.trim();
    if (!val) { result[name] = null; return; }
    const parsed = parseInt(val, 10);
    result[name] = isNaN(parsed) ? null : parsed;
  };

  str("scheduleDayOfWeek");
  str("scheduleTime");
  str("scheduleFrequency");
  str("scheduleNotes");
  url("facebookUrl");
  str("instagramHandle");
  str("twitterHandle");
  url("discordUrl");
  url("mailingListUrl");
  url("whatsappUrl");
  str("contactEmail");
  str("contactName");
  // #1415: Profile fields surfaced from chrome-kennel audits.
  str("gm");
  str("hareRaiser");
  str("signatureEvent");
  str("founder");
  // Normalize to the canonical lowercase-hyphenated kennelCode shape. Lookup
  // on the public profile is exact-match, so short names like "Memphis H3"
  // (whose real code is "mh3-tn") still fall back to plain text.
  str("parentKennelCode");
  if (typeof result.parentKennelCode === "string") {
    result.parentKennelCode = toKennelCode(result.parentKennelCode) || null;
  }
  str("hashCash");
  str("paymentLink");
  int("foundedYear");
  str("logoUrl");
  triState("dogFriendly");
  triState("walkersWelcome");

  result.isHidden = formData.get("isHidden") === "true";

  return result;
}

/**
 * Validate a kennel `logoUrl` (#1414). Empty is fine (cleared). Otherwise it
 * must be a site-relative `/path` or a full `https://` URL — `http://` and other
 * schemes are rejected so the public profile (served over https) never shows a
 * mixed-content/broken logo. Returns an error message, or null when valid.
 * Shares the underlying rule with the admin form via `checkLogoUrl`.
 */
function validateLogoUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  switch (checkLogoUrl(value)) {
    case "ok":
      return null;
    case "unparseable":
      return "Logo URL must be a full https:// URL or a site-relative /path";
    default:
      return "Logo URL must use https:// (http is blocked to avoid mixed-content warnings)";
  }
}

/** Resolve region name from regionId, falling back to the raw form value. */
async function resolveRegionName(regionId: string | null, formRegion: string): Promise<string> {
  if (regionId) {
    const record = await prisma.region.findUnique({ where: { id: regionId }, select: { name: true } });
    if (record) return record.name;
  }
  return formRegion;
}

interface SimilarKennel {
  id: string;
  shortName: string;
  slug: string;
  fullName: string;
  score: number;
}

/**
 * Find kennels with similar names using fuzzy matching.
 * Returns top 3 matches with score > 0.6 (60% similarity threshold).
 */
export async function findSimilarKennels(shortName: string): Promise<SimilarKennel[]> {
  const allKennels = await prisma.kennel.findMany({
    select: { id: true, shortName: true, slug: true, fullName: true },
  });

  const matches = fuzzyMatch(
    shortName,
    allKennels.map((k) => ({ id: k.id, shortName: k.shortName, fullName: k.fullName })),
    3, // Top 3 matches
  );

  // Filter to only high-confidence matches (score > 0.6 = 60% similarity)
  const similar = matches
    .filter((m) => m.score > 0.6)
    .map((m) => {
      const kennel = allKennels.find((k) => k.id === m.id)!;
      return {
        id: kennel.id,
        shortName: kennel.shortName,
        slug: kennel.slug,
        fullName: kennel.fullName,
        score: m.score,
      };
    });

  return similar;
}

export async function createKennel(formData: FormData, force: boolean = false) {
  const admin = await getAdminUser();
  if (!admin) return { error: "Not authorized" };

  const shortName = (formData.get("shortName") as string)?.trim();
  const fullName = (formData.get("fullName") as string)?.trim();
  const regionId = (formData.get("regionId") as string)?.trim() || null;
  const country = (formData.get("country") as string)?.trim() || "USA";
  const description = (formData.get("description") as string)?.trim() || null;
  const website = (formData.get("website") as string)?.trim() || null;
  const aliasesRaw = (formData.get("aliases") as string)?.trim() || "";

  // Resolve region name from regionId (dual-write: regionId FK + denormalized region string)
  const formRegion = (formData.get("region") as string)?.trim() || "";
  const region = await resolveRegionName(regionId, formRegion);

  if (!shortName || !fullName || !region || !regionId) {
    return { error: "Short name, full name, and region are required" };
  }

  const slug = toSlug(shortName);
  const kennelCode = toKennelCode(shortName);

  // Check uniqueness: kennelCode must be globally unique
  const existingCode = await prisma.kennel.findUnique({ where: { kennelCode } });
  if (existingCode) {
    return { error: `A kennel with code "${kennelCode}" already exists` };
  }

  // Check uniqueness: slug must be globally unique
  const existingSlug = await prisma.kennel.findUnique({ where: { slug } });
  if (existingSlug) {
    return { error: `A kennel with slug "${slug}" already exists` };
  }

  // Check uniqueness: (shortName, regionId) must be unique
  const existingInRegion = await prisma.kennel.findFirst({
    where: { shortName, regionId },
  });
  if (existingInRegion) {
    return { error: `A kennel named "${shortName}" already exists in ${region}` };
  }

  // Check for similar kennels (fuzzy matching) unless force=true
  if (!force) {
    const similar = await findSimilarKennels(shortName);
    if (similar.length > 0) {
      return {
        warning: "Similar kennel(s) found",
        similarKennels: similar,
      };
    }
  }

  const manualAliases = aliasesRaw
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

  // Merge manual aliases with auto-generated ones (case-insensitive dedup)
  const autoAliases = generateAliases(shortName, fullName);
  const seen = new Set<string>();
  const aliases: string[] = [];
  for (const a of [...manualAliases, ...autoAliases]) {
    const key = a.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      aliases.push(a);
    }
  }

  const profileFields = extractProfileFields(formData);
  const logoError = validateLogoUrl(profileFields.logoUrl);
  if (logoError) return { error: logoError };

  // Parse kennel coordinates
  const latRaw = (formData.get("latitude") as string)?.trim();
  const lngRaw = (formData.get("longitude") as string)?.trim();
  const latitude = latRaw ? Number.parseFloat(latRaw) : null;
  const longitude = lngRaw ? Number.parseFloat(lngRaw) : null;

  await prisma.kennel.create({
    data: {
      kennelCode,
      shortName,
      slug,
      fullName,
      region,
      regionRef: { connect: { id: regionId } },
      country,
      description,
      website,
      ...(latitude != null && !Number.isNaN(latitude) ? { latitude } : {}),
      ...(longitude != null && !Number.isNaN(longitude) ? { longitude } : {}),
      ...profileFields,
      aliases: {
        create: aliases.map((alias) => ({ alias })),
      },
    },
  });

  // Fast-path canonicalize the `kennel:<code>` GitHub label so audit issues
  // filed before the next daily sync get correct color/description. Failures
  // are non-fatal — the daily cron reconciles drift.
  const labelOutcome = await ensureKennelLabel(kennelCode, shortName);
  if (!labelOutcome.ok) {
    console.warn("[createKennel] label sync failed", {
      kennelCode,
      error: labelOutcome.error,
    });
  }

  revalidatePath("/admin/kennels");
  revalidatePath("/kennels");
  revalidateRegion(region);
  return { success: true };
}

export async function updateKennel(kennelId: string, formData: FormData) {
  const admin = await getAdminUser();
  if (!admin) return { error: "Not authorized" };

  const shortName = (formData.get("shortName") as string)?.trim();
  const fullName = (formData.get("fullName") as string)?.trim();
  const regionId = (formData.get("regionId") as string)?.trim() || null;
  const country = (formData.get("country") as string)?.trim() || "USA";
  const description = (formData.get("description") as string)?.trim() || null;
  const website = (formData.get("website") as string)?.trim() || null;
  const aliasesRaw = (formData.get("aliases") as string)?.trim() || "";

  // Resolve region name from regionId (dual-write: regionId FK + denormalized region string)
  const formRegion = (formData.get("region") as string)?.trim() || "";
  const region = await resolveRegionName(regionId, formRegion);

  if (!shortName || !fullName || !region) {
    return { error: "Short name, full name, and region are required" };
  }

  const slug = toSlug(shortName);

  // Check slug uniqueness (exclude current kennel)
  const existingSlug = await prisma.kennel.findFirst({
    where: { slug, NOT: { id: kennelId } },
  });
  if (existingSlug) {
    return { error: `A kennel with slug "${slug}" already exists` };
  }

  // Check (shortName, region) uniqueness (exclude current kennel)
  const existingInRegion = await prisma.kennel.findFirst({
    where: {
      shortName,
      ...(regionId ? { regionId } : { region }),
      NOT: { id: kennelId },
    },
  });
  if (existingInRegion) {
    return { error: `A kennel named "${shortName}" already exists in ${region}` };
  }

  // If shortName changed, auto-add the old name as an alias so the resolver can still match it
  const current = await prisma.kennel.findUnique({
    where: { id: kennelId },
    select: { shortName: true, region: true },
  });

  const newAliases = aliasesRaw
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

  if (current && current.shortName !== shortName) {
    const oldNameLower = current.shortName.toLowerCase();
    const alreadyIncluded = newAliases.some((a) => a.toLowerCase() === oldNameLower);
    if (!alreadyIncluded) {
      newAliases.push(current.shortName);
    }
  }

  const profileFields = extractProfileFields(formData);
  const logoError = validateLogoUrl(profileFields.logoUrl);
  if (logoError) return { error: logoError };

  // Parse kennel coordinates (only update if form provided values)
  const latRaw = (formData.get("latitude") as string)?.trim();
  const lngRaw = (formData.get("longitude") as string)?.trim();
  const latParsed = latRaw ? Number.parseFloat(latRaw) : undefined;
  const lngParsed = lngRaw ? Number.parseFloat(lngRaw) : undefined;

  // Replace all aliases: delete existing, create new
  await prisma.$transaction([
    prisma.kennelAlias.deleteMany({ where: { kennelId } }),
    prisma.kennel.update({
      where: { id: kennelId },
      data: {
        shortName,
        slug,
        fullName,
        region,
        ...(regionId ? { regionRef: { connect: { id: regionId } } } : {}),
        country,
        description,
        website,
        ...(latParsed !== undefined ? { latitude: Number.isNaN(latParsed) ? null : latParsed } : {}),
        ...(lngParsed !== undefined ? { longitude: Number.isNaN(lngParsed) ? null : lngParsed } : {}),
        ...profileFields,
        aliases: {
          create: newAliases.map((alias) => ({ alias })),
        },
      },
    }),
  ]);

  revalidatePath("/admin/kennels");
  revalidatePath("/kennels");
  // Bust both the new region page and — if the kennel moved — the old one (#1461).
  revalidateRegion(region);
  if (current?.region && current.region !== region) revalidateRegion(current.region);
  // Kennel display fields (shortName/fullName/slug/region/country) are
  // denormalized into the cached Hareline event list via a nested
  // `kennel` select, so any mutation here can leave stale labels/routes
  // in the cache until TTL.
  revalidateTag(HARELINE_EVENTS_TAG, { expire: 0 });
  return { success: true };
}

export async function deleteKennel(kennelId: string) {
  const admin = await getAdminUser();
  if (!admin) return { error: "Not authorized" };
  if (await kennelHasArchiveSource(kennelId)) return { error: ARCHIVE_KENNEL_LOCKED };

  // Check for events, members, or attendance
  const kennel = await prisma.kennel.findUnique({
    where: { id: kennelId },
    include: {
      _count: { select: { events: true, members: true } },
    },
  });

  if (!kennel) return { error: "Kennel not found" };

  if (kennel._count.events > 0) {
    return {
      error: `Cannot delete: kennel has ${kennel._count.events} event(s). Remove events first.`,
    };
  }

  if (kennel._count.members > 0) {
    return {
      error: `Cannot delete: kennel has ${kennel._count.members} subscriber(s). Remove subscribers first.`,
    };
  }

  // _count.events covers events where this kennel is the primary
  // (Event.kennelId). Co-host EventKennel rows aren't covered by that count
  // — guard against them separately so the FK RESTRICT on EventKennel.kennelId
  // doesn't surface as a confusing 'foreign key violation' deep in the cascade.
  const coHostCount = await prisma.eventKennel.count({
    where: { kennelId },
  });
  if (coHostCount > 0) {
    return {
      error: `Cannot delete: kennel is a co-host on ${coHostCount} event(s). Remove from those events first.`,
    };
  }

  // Check for attendance records via events. #1023 step 5: scope by
  // EventKennel set so co-hosted events are also covered (the prior
  // co-host guard already short-circuits when any exist, but using the
  // join here keeps semantics consistent).
  const attendanceCount = await prisma.kennelAttendance.count({
    where: { event: { eventKennels: { some: { kennelId } } } },
  });
  if (attendanceCount > 0) {
    return {
      error: `Cannot delete: kennel has ${attendanceCount} attendance record(s). Remove attendance first.`,
    };
  }

  // Clean up misman-related records, then delete kennel
  await prisma.$transaction([
    // Delete hasher links for hashers created via this kennel
    prisma.kennelHasherLink.deleteMany({
      where: { kennelHasher: { kennelId } },
    }),
    // Delete hashers created via this kennel
    prisma.kennelHasher.deleteMany({ where: { kennelId } }),
    // Delete roster group membership
    prisma.rosterGroupKennel.deleteMany({ where: { kennelId } }),
    // Delete misman requests
    prisma.mismanRequest.deleteMany({ where: { kennelId } }),
    // Delete aliases and source links
    prisma.kennelAlias.deleteMany({ where: { kennelId } }),
    prisma.sourceKennel.deleteMany({ where: { kennelId } }),
    // ScheduleRule and MismanInvite FK to Kennel with ON DELETE RESTRICT, so
    // the kennel.delete below throws a foreign-key error while either exists.
    prisma.scheduleRule.deleteMany({ where: { kennelId } }),
    prisma.mismanInvite.deleteMany({ where: { kennelId } }),
    // AuditSuppression.kennelCode FKs to Kennel.kennelCode with ON DELETE SET
    // NULL, and a NULL kennelCode means a GLOBAL suppression. Left alone, every
    // per-kennel suppression would turn into a rule-wide one for all kennels.
    prisma.auditSuppression.deleteMany({ where: { kennelCode: kennel.kennelCode } }),
    prisma.kennel.delete({ where: { id: kennelId } }),
  ]);

  // Clean up orphaned `kennel:<code>` GitHub label. Non-fatal — an orphan
  // label is cosmetic only.
  const delOutcome = await deleteKennelLabel(kennel.kennelCode);
  if (!delOutcome.ok) {
    console.warn("[deleteKennel] label cleanup failed", {
      kennelCode: kennel.kennelCode,
      error: delOutcome.error,
    });
  }

  console.log("[admin-audit] deleteKennel", JSON.stringify({
    adminId: admin.id,
    action: "delete_kennel",
    kennelId,
    kennelName: kennel.shortName,
    timestamp: new Date().toISOString(),
  }));

  revalidatePath("/admin/kennels");
  revalidatePath("/kennels");
  revalidateRegion(kennel.region);
  revalidateTag(HARELINE_EVENTS_TAG, { expire: 0 });
  return { success: true };
}

/**
 * Assign misman role to a user for a kennel (site admin only).
 */
export async function assignMismanRole(kennelId: string, userId: string) {
  const admin = await getAdminUser();
  if (!admin) return { error: "Not authorized" };

  const kennel = await prisma.kennel.findUnique({
    where: { id: kennelId },
    select: { slug: true },
  });
  if (!kennel) return { error: "Kennel not found" };

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!user) return { error: "User not found" };

  await prisma.userKennel.upsert({
    where: { userId_kennelId: { userId, kennelId } },
    update: { role: "MISMAN" },
    create: { userId, kennelId, role: "MISMAN" },
  });

  revalidatePath("/admin/kennels");
  revalidatePath(`/kennels/${kennel.slug}`);
  revalidatePath("/misman");
  return { success: true };
}

/**
 * Revoke misman role from a user (downgrade to MEMBER). Site admin only.
 */
export async function revokeMismanRole(kennelId: string, userId: string) {
  const admin = await getAdminUser();
  if (!admin) return { error: "Not authorized" };

  const membership = await prisma.userKennel.findUnique({
    where: { userId_kennelId: { userId, kennelId } },
  });
  if (!membership) return { error: "User is not a member of this kennel" };

  if (membership.role === "MEMBER") {
    return { error: "User does not have misman access" };
  }

  await prisma.userKennel.update({
    where: { userId_kennelId: { userId, kennelId } },
    data: { role: "MEMBER" },
  });

  revalidatePath("/admin/kennels");
  revalidatePath("/misman");
  return { success: true };
}

interface MergePreviewCounts {
  events: number;
  subscriptions: number;
  rosterEntries: number;
  mismanRequests: number;
  sourceLinks: number;
  aliases: number;
}

interface MergeConflict {
  type: "event_date" | "other";
  message: string;
  details?: string[];
}

interface MergeResult {
  success?: boolean;
  error?: string;
  preview?: {
    source: { id: string; shortName: string; slug: string };
    target: { id: string; shortName: string; slug: string };
    counts: MergePreviewCounts;
    conflicts: MergeConflict[];
  };
}

/** Handle UserKennel deduplication: keep the higher role when both exist. */
async function deduplicateUserKennels(sourceKennelId: string, targetKennelId: string): Promise<void> {
  const roleRank: Record<string, number> = { ADMIN: 3, MISMAN: 2, MEMBER: 1 };

  const userKennelDuplicates = await prisma.userKennel.findMany({
    where: { kennelId: sourceKennelId },
    select: { id: true, role: true, userId: true },
  });

  for (const uk of userKennelDuplicates) {
    const existing = await prisma.userKennel.findUnique({
      where: { userId_kennelId: { userId: uk.userId, kennelId: targetKennelId } },
      select: { id: true, role: true },
    });

    if (existing) {
      if ((roleRank[uk.role] || 0) > (roleRank[existing.role] || 0)) {
        await prisma.userKennel.update({ where: { id: existing.id }, data: { role: uk.role } });
      }
      await prisma.userKennel.delete({ where: { id: uk.id } });
    }
  }
}

/** Handle KennelHasher deduplication: merge more-complete source data into target. */
async function deduplicateHashers(sourceKennelId: string, targetKennelId: string): Promise<void> {
  const hashers = await prisma.kennelHasher.findMany({
    where: { kennelId: sourceKennelId },
    select: { id: true, hashName: true, nerdName: true, email: true, phone: true, notes: true },
  });

  for (const hasher of hashers) {
    const existing = await prisma.kennelHasher.findFirst({
      where: {
        kennelId: targetKennelId,
        hashName: { equals: hasher.hashName, mode: "insensitive" },
      },
    });

    if (existing) {
      const sourceComplete = [hasher.email, hasher.phone, hasher.notes].filter(Boolean).length;
      const targetComplete = [existing.email, existing.phone, existing.notes].filter(Boolean).length;

      if (sourceComplete > targetComplete) {
        await prisma.kennelHasher.update({
          where: { id: existing.id },
          data: {
            nerdName: hasher.nerdName || existing.nerdName,
            email: hasher.email || existing.email,
            phone: hasher.phone || existing.phone,
            notes: hasher.notes || existing.notes,
          },
        });
      }

      await prisma.kennelHasher.delete({ where: { id: hasher.id } });
    }
  }
}

/**
 * Handle EventKennel deduplication during kennel merge (#1023 step 2).
 * Runs inside the merge's interactive transaction so it shares a snapshot
 * with the subsequent reassignment + delete steps.
 *
 * For each source EventKennel row:
 *   - Target already has a row on the same event: collapse to one row.
 *     If source was primary and target wasn't, the source row must be
 *     deleted *first* — the partial unique index `(eventId) WHERE
 *     isPrimary = true` rejects two-primaries-at-once states even
 *     transiently. Then promote target.
 *   - Target has no row on the event: re-point sourceRow.kennelId → target.
 */
export async function deduplicateEventKennels(
  tx: Prisma.TransactionClient,
  sourceKennelId: string,
  targetKennelId: string,
): Promise<void> {
  const sourceRows = await tx.eventKennel.findMany({
    where: { kennelId: sourceKennelId },
    select: { eventId: true, isPrimary: true },
  });

  for (const sourceRow of sourceRows) {
    const targetRow = await tx.eventKennel.findUnique({
      where: { eventId_kennelId: { eventId: sourceRow.eventId, kennelId: targetKennelId } },
      select: { isPrimary: true },
    });

    if (targetRow) {
      const needsPromotion = sourceRow.isPrimary && !targetRow.isPrimary;
      // Always delete source first — promoting target while source is still
      // primary would briefly violate the partial unique index and raise P2002.
      await tx.eventKennel.delete({
        where: { eventId_kennelId: { eventId: sourceRow.eventId, kennelId: sourceKennelId } },
      });
      if (needsPromotion) {
        await tx.eventKennel.update({
          where: { eventId_kennelId: { eventId: sourceRow.eventId, kennelId: targetKennelId } },
          data: { isPrimary: true },
        });
      }
    } else {
      await tx.eventKennel.update({
        where: { eventId_kennelId: { eventId: sourceRow.eventId, kennelId: sourceKennelId } },
        data: { kennelId: targetKennelId },
      });
    }
  }
}

/**
 * Handle SourceKennel deduplication: when both kennels link the same source,
 * delete the merged kennel's link. A Hash Rego link carries the account slug to
 * scrape (`externalSlug`): if the target's link has none, it takes the merged
 * kennel's slug first, so the account keeps being scraped. A target that already
 * holds a different slug keeps its own (one slug per kennel and source).
 */
async function deduplicateSourceKennels(sourceKennelId: string, targetKennelId: string): Promise<void> {
  const sourceLinks = await prisma.sourceKennel.findMany({
    where: { kennelId: sourceKennelId },
    select: { sourceId: true, externalSlug: true },
  });

  for (const link of sourceLinks) {
    const existingLink = await prisma.sourceKennel.findUnique({
      where: { sourceId_kennelId: { sourceId: link.sourceId, kennelId: targetKennelId } },
      select: { externalSlug: true },
    });

    if (existingLink) {
      if (link.externalSlug && !existingLink.externalSlug) {
        await prisma.sourceKennel.update({
          where: { sourceId_kennelId: { sourceId: link.sourceId, kennelId: targetKennelId } },
          data: { externalSlug: link.externalSlug },
        });
      }
      await prisma.sourceKennel.delete({
        where: { sourceId_kennelId: { sourceId: link.sourceId, kennelId: sourceKennelId } },
      });
    }
  }
}

/**
 * Carry the merged kennel's directory identity to the target, inside the merge
 * transaction. Without this the kennel delete nulls `matchedKennelId` and leaves
 * LINKED discovery rows pointing at nothing.
 *
 * - The Half-Mind listing moves when the target has none (`halfMindListingId`
 *   is unique, so it is cleared on the source first).
 * - Discovery rows move to the target, except Half-Mind rows for a listing the
 *   target does not hold (it already has a different one): those are unlinked
 *   back to NEW, as `unlinkHalfMindListing` does. Half-Mind review only acts on
 *   NEW rows, and the next sync re-ranks them, so an admin decides.
 */
async function repointDirectoryIdentity(
  tx: Prisma.TransactionClient,
  source: { id: string; halfMindListingId: string | null },
  target: { id: string; halfMindListingId: string | null },
): Promise<void> {
  // The listing the target holds after the merge. With none on either kennel,
  // every LINKED/ADDED Half-Mind row is a link without a listing behind it, so
  // all of them go back to review.
  const targetListing = target.halfMindListingId ?? source.halfMindListingId;
  if (source.halfMindListingId) {
    await tx.kennel.update({ where: { id: source.id }, data: { halfMindListingId: null } });
    if (!target.halfMindListingId) {
      await tx.kennel.update({ where: { id: target.id }, data: { halfMindListingId: source.halfMindListingId } });
    }
  }
  await tx.kennelDiscovery.updateMany({
    where: {
      matchedKennelId: source.id,
      externalSource: HALF_MIND_EXTERNAL_SOURCE,
      status: { in: ["LINKED", "ADDED"] },
      NOT: targetListing ? { externalSlug: targetListing } : undefined,
    },
    data: { status: "NEW", matchedKennelId: null, processedBy: null, processedAt: null },
  });
  await tx.kennelDiscovery.updateMany({
    where: { matchedKennelId: source.id },
    data: { matchedKennelId: target.id },
  });
}

/**
 * Merge two kennels: move all records from source to target, then delete source.
 * @param sourceKennelId - Kennel to merge FROM (will be deleted)
 * @param targetKennelId - Kennel to merge TO (will keep)
 * @param preview - If true, only returns preview without executing merge
 */
export async function mergeKennels(
  sourceKennelId: string,
  targetKennelId: string,
  preview: boolean = true
): Promise<MergeResult> {
  const admin = await getAdminUser();
  if (!admin) return { error: "Not authorized" };
  // Merging would move an archive source's single link to another kennel (design 6.5).
  if (await kennelHasArchiveSource(sourceKennelId)) return { error: ARCHIVE_KENNEL_LOCKED };

  // 1. Load both kennels with counts
  const sourceKennel = await prisma.kennel.findUnique({
    where: { id: sourceKennelId },
    include: {
      _count: {
        select: {
          events: true,
          members: true,
          kennelHashers: true,
          mismanRequests: true,
          sources: true,
          aliases: true,
        },
      },
    },
  });

  const targetKennel = await prisma.kennel.findUnique({
    where: { id: targetKennelId },
    select: { id: true, shortName: true, slug: true, region: true, halfMindListingId: true },
  });

  if (!sourceKennel) return { error: "Source kennel not found" };
  if (!targetKennel) return { error: "Target kennel not found" };

  if (sourceKennel.id === targetKennel.id) {
    return { error: "Cannot merge a kennel with itself" };
  }

  // 2. Detect conflicts
  const conflicts: MergeConflict[] = [];

  // Check for Event date conflicts
  const eventDates = await prisma.event.findMany({
    where: { kennelId: sourceKennel.id },
    select: { date: true },
  });

  const existingEventDates = await prisma.event.findMany({
    where: {
      kennelId: targetKennel.id,
      date: { in: eventDates.map((e) => e.date) },
    },
    select: { date: true },
  });

  if (existingEventDates.length > 0) {
    conflicts.push({
      type: "event_date",
      message: `${existingEventDates.length} event(s) have conflicting dates`,
      details: existingEventDates.map((e) => e.date.toISOString().split("T")[0]),
    });
  }

  // 3. If preview mode, return counts + conflicts
  if (preview) {
    return {
      success: true,
      preview: {
        source: {
          id: sourceKennel.id,
          shortName: sourceKennel.shortName,
          slug: sourceKennel.slug,
        },
        target: {
          id: targetKennel.id,
          shortName: targetKennel.shortName,
          slug: targetKennel.slug,
        },
        counts: {
          events: sourceKennel._count.events,
          subscriptions: sourceKennel._count.members,
          rosterEntries: sourceKennel._count.kennelHashers,
          mismanRequests: sourceKennel._count.mismanRequests,
          sourceLinks: sourceKennel._count.sources,
          aliases: sourceKennel._count.aliases,
        },
        conflicts,
      },
    };
  }

  // 4. Execute merge (block if conflicts exist)
  if (conflicts.length > 0) {
    return { error: "Cannot proceed with merge due to conflicts. Please resolve manually." };
  }

  // 5-7. Pre-merge dedup for UserKennel/Hasher/SourceKennel runs outside
  //      the merge transaction (pre-existing pattern; #1023 spec doesn't
  //      change these). EventKennel dedup runs INSIDE the transaction below
  //      so it shares a snapshot with the reassignment + delete steps and
  //      no concurrent EventKennel insert can leave us with a stale primary
  //      pointing at the now-deleted source kennel.
  await deduplicateUserKennels(sourceKennel.id, targetKennel.id);
  await deduplicateHashers(sourceKennel.id, targetKennel.id);
  await deduplicateSourceKennels(sourceKennel.id, targetKennel.id);

  // 8. Execute reassignment + delete in one interactive transaction. Any
  //    concurrent Event/EventKennel insert that races us either commits
  //    before our snapshot (we see it and re-point it correctly) or after
  //    our delete (its FK to the deleted source kennel fails cleanly via
  //    RESTRICT, rolling back just the racing tx). Either way, the merge
  //    leaves the DB consistent.
  const targetRosterGroupId = await getRosterGroupId(targetKennel.id);
  // Prisma's default interactive-tx timeout is 5s. The per-row dedup loop
  // for a kennel with thousands of EventKennel rows can blow past that and
  // roll back the whole merge — bump the timeout. Admin-triggered, infrequent.
  await prisma.$transaction(
    async (tx) => {
      await deduplicateEventKennels(tx, sourceKennel.id, targetKennel.id);
      await tx.event.updateMany({
        where: { kennelId: sourceKennel.id },
        data: { kennelId: targetKennel.id },
      });
      await tx.userKennel.updateMany({
        where: { kennelId: sourceKennel.id },
        data: { kennelId: targetKennel.id },
      });
      await tx.kennelHasher.updateMany({
        where: { kennelId: sourceKennel.id },
        data: { kennelId: targetKennel.id, rosterGroupId: targetRosterGroupId },
      });
      await tx.mismanRequest.updateMany({
        where: { kennelId: sourceKennel.id },
        data: { kennelId: targetKennel.id },
      });
      // Never move an archive link, even one created after the check above: it
      // stays on the source kennel, so the kennel.delete below fails on its
      // foreign key and the whole merge rolls back (design 6.5).
      await tx.sourceKennel.updateMany({
        where: { kennelId: sourceKennel.id, source: { archiveOnly: false } },
        data: { kennelId: targetKennel.id },
      });
      // Confirmations would cascade-delete with the kennel. An open STOPPED one
      // records the sources it disabled (now the target's), so keep it restartable.
      await tx.kennelConfirmation.updateMany({
        where: { kennelId: sourceKennel.id },
        data: { kennelId: targetKennel.id },
      });
      await repointDirectoryIdentity(tx, sourceKennel, targetKennel);
      await tx.kennelAlias.deleteMany({
        where: { kennelId: sourceKennel.id },
      });
      await tx.rosterGroupKennel.deleteMany({
        where: { kennelId: sourceKennel.id },
      });
      await tx.kennel.delete({
        where: { id: sourceKennel.id },
      });
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  // The target now holds the merged-away kennel's events and any open stop.
  // Refresh after the commit: the refresh reads outside the transaction.
  await refreshAfterWrite(targetKennel.id, new Date());

  console.log("[admin-audit] mergeKennels", JSON.stringify({
    adminId: admin.id,
    action: "merge_kennels",
    sourceKennelId: sourceKennel.id,
    sourceKennelName: sourceKennel.shortName,
    targetKennelId: targetKennel.id,
    targetKennelName: targetKennel.shortName,
    eventsMoved: sourceKennel._count.events,
    timestamp: new Date().toISOString(),
  }));

  revalidatePath("/admin/kennels");
  revalidatePath("/kennels");
  revalidatePath(`/kennels/${targetKennel.slug}`);
  // The source kennel is deleted and its events move to the target — bust both
  // region landing pages (#1461).
  revalidateRegion(sourceKennel.region);
  if (targetKennel.region && targetKennel.region !== sourceKennel.region) {
    revalidateRegion(targetKennel.region);
  }
  // Merge reassigns events to the target kennel, so their cached kennel
  // display fields (shortName/slug/region) go stale until tag bust.
  revalidateTag(HARELINE_EVENTS_TAG, { expire: 0 });
  return { success: true };
}

/**
 * Toggle kennel visibility (isHidden flag). Admin only.
 */
export async function toggleKennelVisibility(kennelId: string) {
  const admin = await getAdminUser();
  if (!admin) return { error: "Not authorized" };

  const kennel = await prisma.kennel.findUnique({
    where: { id: kennelId },
    select: { isHidden: true, shortName: true, slug: true, region: true },
  });
  if (!kennel) return { error: "Kennel not found" };

  const newValue = !kennel.isHidden;
  await prisma.kennel.update({
    where: { id: kennelId },
    data: { isHidden: newValue },
  });

  console.log("[admin-audit] toggleKennelVisibility", JSON.stringify({
    adminId: admin.id,
    action: newValue ? "hide_kennel" : "show_kennel",
    kennelId,
    kennelName: kennel.shortName,
    timestamp: new Date().toISOString(),
  }));

  revalidatePath("/admin/kennels");
  revalidatePath("/admin/sources/coverage");
  revalidatePath("/kennels");
  revalidatePath(`/kennels/${kennel.slug}`);
  revalidateRegion(kennel.region);
  revalidatePath("/hareline");
  revalidatePath("/misman");
  // Hareline's cached event list filters on `kennel.isHidden`; without a
  // tag bust the cache would continue to include (or exclude) this kennel's
  // events until the 3600s revalidate window expired.
  revalidateTag(HARELINE_EVENTS_TAG, { expire: 0 });
  return { success: true, isHidden: newValue };
}

