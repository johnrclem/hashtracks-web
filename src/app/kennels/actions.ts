"use server";

import { getOrCreateUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import type { HarelineEvent } from "@/components/hareline/EventCard";
import {
  getKennelPageCards,
  getKennelPageEventIndex,
  KENNEL_PAGE_EVENTS_PAGE_SIZE,
} from "@/lib/kennel-page-events";

export async function subscribeToKennel(kennelId: string) {
  const user = await getOrCreateUser();
  if (!user) return { error: "Not authenticated" };

  // Check if already subscribed (handle race conditions gracefully)
  const existing = await prisma.userKennel.findUnique({
    where: { userId_kennelId: { userId: user.id, kennelId } },
  });
  if (existing) return { success: true };

  await prisma.userKennel.create({
    data: { userId: user.id, kennelId, role: "MEMBER" },
  });

  const kennel = await prisma.kennel.findUnique({
    where: { id: kennelId },
    select: { slug: true },
  });
  const { captureServerEvent } = await import("@/lib/analytics-server");
  await captureServerEvent(user.id, "kennel_subscribe", {
    kennelSlug: kennel?.slug ?? kennelId,
  });

  revalidatePath("/kennels");
  revalidatePath("/profile");
  return { success: true };
}

export async function unsubscribeFromKennel(kennelId: string) {
  const user = await getOrCreateUser();
  if (!user) return { error: "Not authenticated" };

  await prisma.userKennel.deleteMany({
    where: { userId: user.id, kennelId },
  });

  const kennel = await prisma.kennel.findUnique({
    where: { id: kennelId },
    select: { slug: true },
  });
  const { captureServerEvent } = await import("@/lib/analytics-server");
  await captureServerEvent(user.id, "kennel_unsubscribe", {
    kennelSlug: kennel?.slug ?? kennelId,
  });

  revalidatePath("/kennels");
  revalidatePath("/profile");
  return { success: true };
}

/**
 * The next page of a kennel page's Upcoming or Past cards, after the first
 * `offset`. Public, like the page: a hidden or unknown kennel gets nothing.
 */
export async function loadKennelPageEvents(
  kennelId: string,
  tab: "upcoming" | "past",
  offset: number,
): Promise<{ events: HarelineEvent[]; hasMore: boolean }> {
  const none = { events: [], hasMore: false };
  if (typeof kennelId !== "string" || (tab !== "upcoming" && tab !== "past")) return none;
  if (!Number.isSafeInteger(offset) || offset < 0) return none;

  const kennel = await prisma.kennel.findUnique({ where: { id: kennelId }, select: { isHidden: true } });
  if (!kennel || kennel.isHidden) return none;

  const list = (await getKennelPageEventIndex(kennelId))[tab];
  const end = offset + KENNEL_PAGE_EVENTS_PAGE_SIZE;
  return {
    events: await getKennelPageCards(list.slice(offset, end).map((e) => e.id)),
    hasMore: end < list.length,
  };
}
