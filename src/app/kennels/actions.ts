"use server";

import { getOrCreateUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { getKennelPageEventIndex, getKennelPageTab, type KennelPageTab } from "@/lib/kennel-page-events";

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
 * The page of a kennel page's Upcoming or Past cards after `afterId`, the
 * last card the client has. Public, like the page: a hidden or unknown kennel
 * gets nothing.
 */
export async function loadKennelPageEvents(
  kennelId: string,
  tab: "upcoming" | "past",
  afterId: string,
): Promise<KennelPageTab> {
  const none = { events: [], total: 0, hasMore: false };
  if (typeof kennelId !== "string" || typeof afterId !== "string" || !afterId) return none;
  if (tab !== "upcoming" && tab !== "past") return none;

  const [kennel, index] = await Promise.all([
    prisma.kennel.findUnique({ where: { id: kennelId }, select: { isHidden: true } }),
    getKennelPageEventIndex(kennelId),
  ]);
  if (!kennel || kennel.isHidden) return none;
  return getKennelPageTab(index, tab, afterId);
}
