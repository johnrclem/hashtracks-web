/** Check whether a kennel is missing geocoordinates. */
export const isMissingCoords = (k: { latitude: number | null; longitude: number | null }) =>
  k.latitude == null || k.longitude == null;

/** A parent kennel as the kennel page loads it, hidden or not. */
export interface ParentKennelRef {
  slug: string;
  shortName: string;
  isHidden: boolean;
}

/**
 * What the kennel page shows for its parent kennel. A visible parent is its
 * name with a link; a hidden one is its name alone, since its page 404s (#3152).
 * The stored code shows only when no kennel has it.
 */
export function parentKennelDisplay(
  parentKennelCode: string,
  parent: ParentKennelRef | null | undefined,
): { text: string; href: string | null } {
  if (!parent) return { text: parentKennelCode, href: null };
  return { text: parent.shortName, href: parent.isHidden ? null : `/kennels/${parent.slug}` };
}
