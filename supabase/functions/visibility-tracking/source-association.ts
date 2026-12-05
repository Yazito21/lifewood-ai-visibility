/**
 * Which companies an outside web page may be linked to.
 *
 * A page on a company's own website, or one that names the company in its title or
 * address, is linked to it. Otherwise only
 * companies named in the same list item or paragraph as the citation are. Appearing
 * somewhere else in the same answer is not enough.
 */
import { mentionText } from "./mention-text.ts";

export type AssociationStatus = "verified" | "inferred" | "unverified";

// A line that begins a new heading, list item, table row or bold lead-in.
const OPENS_BLOCK = /^(?:#{1,6}\s|\d+[.)、]|[-*•]\s|\*\*|\|)/;

/** The answer text around each place the address is cited, with link addresses blanked. */
export function citedContext(text: string, url: string) {
  const lines = text.split("\n");
  let needle = url;
  if (!text.includes(needle)) needle = url.split(/[?#]/)[0];
  if (!needle || !text.includes(needle)) return "";
  const visible = lines.map((line) => mentionText(line));
  const hasWords = (index: number) => /[\p{L}\p{N}]/u.test(visible[index]);
  const opens = (index: number) => {
    // A line holding only a citation belongs to the text above it.
    if (!hasWords(index)) return false;
    if (OPENS_BLOCK.test(lines[index])) return true;
    return !/^\s/.test(lines[index]) && (index === 0 || lines[index - 1].trim() === "");
  };
  const blocks: string[] = [];
  lines.forEach((line, index) => {
    if (!line.includes(needle)) return;
    let start = index;
    while (start > 0 && !opens(start)) start--;
    blocks.push(visible.slice(start, index + 1).join("\n"));
  });
  return blocks.join("\n");
}

export function associateSource<Brand>(
  brands: Brand[],
  namedOnPage: (brand: Brand) => boolean,
  namedInText: (brand: Brand, text: string) => boolean,
  context: string,
): { brands: Brand[]; status: AssociationStatus } {
  const direct = brands.filter(namedOnPage);
  if (direct.length) return { brands: direct, status: "verified" };
  const nearby = context ? brands.filter((brand) => namedInText(brand, context)) : [];
  return nearby.length ? { brands: nearby, status: "inferred" } : { brands: [], status: "unverified" };
}

/**
 * Host of a configured company website, given as a domain or a full address. A page
 * inside a larger site (a path, such as a marketplace profile) does not own that host.
 */
export function ownSiteHost(site: string) {
  const bare = site.trim().toLowerCase().replace(/^[a-z]+:\/\//, "");
  if (/\/[^/?#]/.test(bare.split(/[?#]/)[0])) return "";
  return bare.split(/[/?#:]/)[0].replace(/^www\./, "");
}

export function onOwnSite(host: string, ownHosts: string[]) {
  const page = host.toLowerCase().replace(/^www\./, "");
  return ownHosts.some((own) => own.includes(".") && (page === own || page.endsWith("." + own)));
}
