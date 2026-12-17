import { getLabelForUrl } from "@/lib/format";

export interface SourceLink {
  url: string;
  label: string;
}

/** Only allow http/https URLs to prevent javascript: XSS. */
function isSafeUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/**
 * An event's source links for display: its `sourceUrl` first, then each
 * `EventLink`, skipping unsafe schemes and any URL already listed. The merge
 * pipeline can store the source URL as an `EventLink` too (#3767), so without
 * the de-dup the same button showed twice.
 */
export function buildSourceLinks(
  sourceUrl: string | null | undefined,
  eventLinks: readonly { url: string; label: string }[] | null | undefined,
): SourceLink[] {
  const links: SourceLink[] = [];
  const seen = new Set<string>();
  const add = (url: string, label: string) => {
    if (!isSafeUrl(url) || seen.has(url)) return;
    seen.add(url);
    links.push({ url, label });
  };
  if (sourceUrl) add(sourceUrl, getLabelForUrl(sourceUrl));
  for (const link of eventLinks ?? []) add(link.url, getLabelForUrl(link.url, link.label));
  return links;
}
