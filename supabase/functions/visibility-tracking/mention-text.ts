/**
 * Answer text as a reader sees it, for finding company mentions: link addresses and
 * bracketed domain citations such as "([example.com](https://example.com/page))" are
 * blanked, because a company that only appears there was not named in the answer.
 *
 * Every blanked character becomes a space, so match positions stay valid.
 * public.mention_text in the database applies the same pattern; change both together
 * (supabase/tests/mention_text_cases.json is run against each of them).
 */
const HIDDEN = new RegExp(
  // A citation marker: a bare domain as the link label, wrapped in brackets.
  "\\(\\[\\s*(?:www[.])?[A-Za-z0-9-]+(?:[.][A-Za-z0-9-]+)+\\s*\\]\\(https?://(?:[^()\\s]|\\([^()\\s]*\\))*\\)\\)" +
    // The address part of any other markdown link; its label stays.
    "|\\]\\(https?://(?:[^()\\s]|\\([^()\\s]*\\))*\\)" +
    // A bare address.
    "|https?://[^\\]\\[\\s<>\"'()‘’“”、。〃〈《》「」『』【】！（），：；？]+",
  "gi",
);

export function mentionText(text: string) {
  return text.replace(HIDDEN, (hidden) => " ".repeat(hidden.length));
}
