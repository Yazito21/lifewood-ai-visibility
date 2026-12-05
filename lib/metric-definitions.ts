// Mirrors public.metric_definitions (version v2) so labels render without a round trip.
// Keep the wording in sync with supabase/migrations/20261026120000_metric_pipeline_schema.sql.

export type MetricKey =
  | "visibility_score"
  | "visibility_rank"
  | "share_of_voice"
  | "citation_occurrences"
  | "unique_cited_pages"
  | "unique_cited_domains";

export const METRIC_VERSION = "v2";

export const METRIC_DEFINITIONS: Record<MetricKey, { label: string; short: string; detail: string[] }> = {
  visibility_score: {
    label: "Visibility Score",
    short: "Share of valid AI responses that mention the company at least once.",
    detail: [
      "Numerator: distinct valid responses mentioning the entity (repeat mentions in one response count once).",
      "Denominator: distinct valid completed responses for the same category, engine, date and location.",
      "Company and competitors use the identical calculation.",
      "Overall pools the responses of all categories published that day; it is not an average of category scores.",
    ],
  },
  visibility_rank: {
    label: "Visibility Rank",
    short: "Position among the company and competitors with valid observations in the same scope. 1 is best.",
    detail: [
      "The number after the slash is the rank population: the company plus competitors with at least one valid response in that scope.",
      "Rank compares exact unrounded scores. Equal scores share a rank (1, 1, 3).",
      "Overall rank measures every company across all of the day's answers. Category rank uses that category's answers.",
      "Competitors without a valid observation are excluded, never counted as zero.",
      "Rows labelled \"population unverified\" predate verified run lineage.",
    ],
  },
  share_of_voice: {
    label: "Share of Voice",
    short: "The company's share of all entity mentions in the scope.",
    detail: ["Mentions of the company divided by mentions of the company plus eligible competitors."],
  },
  citation_occurrences: {
    label: "Citation Occurrences",
    short: "Cited URLs attributed to the entity. One canonical URL counts once per response.",
    detail: [
      "The same URL cited in separate responses counts once per response; repeats inside one response count once.",
      "Company and competitors use the identical attribution rule.",
      "Unique pages and unique domains are separate, smaller counts.",
    ],
  },
  unique_cited_pages: {
    label: "Unique Cited Pages",
    short: "Distinct canonical URLs cited for the entity in the scope.",
    detail: [],
  },
  unique_cited_domains: {
    label: "Unique Cited Domains",
    short: "Distinct canonical domains cited for the entity in the scope.",
    detail: [],
  },
};
