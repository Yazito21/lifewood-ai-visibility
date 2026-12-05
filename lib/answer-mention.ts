// The "company mentioned" label on the Responses page. It uses the same matching as tracking,
// so a name that appears only inside a link address or a bracketed domain citation does not count.
import { aliasMatcher } from "../supabase/functions/visibility-tracking/brand-matching.ts";
import { mentionText } from "../supabase/functions/visibility-tracking/mention-text.ts";

/** A website entered as a company term is matched by its host and path, without "https://www.". */
function cleanTerm(term: string) {
  return term.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}

export function brandMentionTest(terms: string[]): (answer: string) => boolean {
  const matcher = aliasMatcher([...new Set(terms.map(cleanTerm))].filter((term) => term.length > 1));
  if (!matcher) return () => false;
  // search() ignores the matcher's lastIndex, so the same matcher can be reused.
  return (answer) => mentionText(answer).search(matcher) !== -1;
}
