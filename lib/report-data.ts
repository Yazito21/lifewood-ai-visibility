// Gathers the AI visibility snapshot for an audit report, using the same queries as the
// Dashboard, Analytics, Citations and Leaderboards pages so the numbers match the app.
import type { SupabaseClient } from "@supabase/supabase-js";
import { hostFromUrl, loadLeaderboard, TRACKED_BRAND_KEY } from "./leaderboard.ts";
import { latestSnapshots, rankDisplay, type DailyMetric } from "./rank-snapshot.ts";
import { reportingDateRange } from "./reporting-date.ts";
import type { BenchmarkRow, ReportSnapshot } from "./report-types.ts";

export type PeriodChoice = "Last 7 Days" | "Last 30 Days" | "Last 90 Days" | "Custom";
export type ReportPeriod = { label: string; start: string; end: string };

export const ENGINE_LABELS: Record<string, string> = {
  chatgpt: "ChatGPT", gemini: "Gemini", perplexity: "Perplexity", google_ai_overview: "Google AI Overview", claude: "Claude",
};

const MAX_COMPETITORS = 3;
const TOP_N = 10;

export function periodFromChoice(choice: PeriodChoice, customStart = "", customEnd = "", today?: string): ReportPeriod {
  const range = today ? reportingDateRange(choice, customStart, customEnd, today) : reportingDateRange(choice, customStart, customEnd);
  return { label: choice, ...range };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Each company's visibility as a share of the summed visibility of all compared companies (1 dp). */
export function benchmarkShareOfVoice(scores: number[]): (number | null)[] {
  const total = scores.reduce((sum, s) => sum + Math.max(0, s), 0);
  return scores.map((s) => (total > 0 ? round1((100 * Math.max(0, s)) / total) : null));
}

const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

async function pagedRpc<T>(client: SupabaseClient, name: string, args: Record<string, unknown>, max = 5000): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; offset < max; offset += 1000) {
    const { data, error } = await client.rpc(name, args).range(offset, offset + 999);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    out.push(...batch);
    if (batch.length < 1000) break;
  }
  return out;
}

/** Notes recorded against any date inside the report period. A failed read stops the report rather than dropping a caveat. */
async function periodDataNotes(client: SupabaseClient, projectId: string, period: ReportPeriod): Promise<string[]> {
  const { data, error } = await client.from("project_data_notes")
    .select("note").eq("project_id", projectId)
    .lte("start_date", period.end).gte("end_date", period.start).order("start_date");
  if (error) throw error;
  return ((data ?? []) as { note: string }[]).map((row) => row.note);
}

/** Everything the report needs from tracking data, for one project and period. */
export async function gatherSnapshot(client: SupabaseClient, projectId: string, period: ReportPeriod): Promise<ReportSnapshot> {
  const { data: project, error: projectError } = await client.from("projects")
    .select("brand_name,brand_domains,brand_terms,categories,tracking_market").eq("id", projectId).single();
  if (projectError) throw projectError;
  const brandName: string = project?.brand_name ?? "";
  const brandDomains: string[] = project?.brand_domains ?? [];
  const categories: string[] = (project?.categories ?? []).filter((c: string) => c && c !== "Overall");
  const location: string = project?.tracking_market ?? "MY";
  const brandHosts = brandDomains.map((d) => hostFromUrl(d)).filter((h): h is string => Boolean(h));
  const isBrandUrl = (url: string) => {
    const host = hostFromUrl(url);
    return Boolean(host && brandHosts.some((b) => host === b || host.endsWith("." + b)));
  };

  // Overall + per-category visibility (Dashboard query).
  const { data: overallRows, error: overallError } = await client.from("visibility_daily")
    .select("metric_date,category,visibility_score,visibility_rank,rank_population_count,rank_population_status")
    .eq("project_id", projectId).eq("llm_provider", "Overall").eq("tracking_location", location)
    .gte("metric_date", period.start).lte("metric_date", period.end).order("metric_date");
  if (overallError) throw overallError;
  const metrics = (overallRows ?? []) as DailyMetric[];
  const snapshots = latestSnapshots(metrics, ["Overall", ...categories]);
  const overallSnap = snapshots.get("Overall");
  const overallRank = rankDisplay(overallSnap);

  // Per-engine visibility and share of voice (Analytics query), paged past the 1,000-row API limit.
  const engineRows: unknown[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error: engineError } = await client.from("visibility_daily")
      .select("metric_date,category,llm_provider,visibility_score,share_of_voice_score")
      .eq("project_id", projectId).eq("tracking_location", location).neq("llm_provider", "Overall")
      .gte("metric_date", period.start).lte("metric_date", period.end).order("metric_date").range(offset, offset + 999);
    if (engineError) throw engineError;
    engineRows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  const perEngine = (engineRows as { metric_date: string; category: string; llm_provider: string; visibility_score: unknown; share_of_voice_score: unknown }[])
    .filter((row) => row.llm_provider && row.llm_provider !== "Overall");
  const engines = [...new Set(perEngine.map((row) => row.llm_provider))];
  const latestByEngine = engines.map((engine) => [...perEngine].reverse().find((row) => row.llm_provider === engine && row.category === "Overall" && num(row.visibility_score) !== null));
  const shares = latestByEngine.map((row) => num(row?.share_of_voice_score)).filter((v): v is number => v !== null);

  // Daily share of voice is the average tracked-company share across available LLM providers.
  const sharesByDate = new Map<string, number[]>();
  for (const row of perEngine) {
    if (row.category !== "Overall") continue;
    const value = num(row.share_of_voice_score);
    if (value === null) continue;
    const day = sharesByDate.get(row.metric_date) ?? [];
    day.push(value);
    sharesByDate.set(row.metric_date, day);
  }
  const shareOfVoiceTrend = [...sharesByDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, values]) => ({ date, score: round1(values.reduce((sum, value) => sum + value, 0) / values.length) }));

  // Citations (Citations page RPCs).
  const citationArgs = { p_project_id: projectId, p_start_date: period.start, p_end_date: period.end, p_category: null, p_engines: [], p_tracking_location: location };
  const [brandPages, allPages, gapsResult, promptCount, dataNotes] = await Promise.all([
    pagedRpc<{ url: string; frequency: number }>(client, "get_cumulative_citations", { ...citationArgs, p_brand_related_only: true }),
    pagedRpc<{ url: string; frequency: number }>(client, "get_cumulative_citations", { ...citationArgs, p_brand_related_only: false }, 1000),
    client.rpc("get_report_prompt_gaps", { p_project_id: projectId, p_start_date: period.start, p_end_date: period.end, p_tracking_location: location, p_limit: TOP_N }),
    client.from("prompts").select("id", { count: "exact", head: true }).eq("project_id", projectId),
    periodDataNotes(client, projectId, period),
  ]);
  // The gaps table is helpful but not essential: if it fails, the report still generates without it.
  const gapRows = gapsResult.error ? [] : (gapsResult.data ?? []);

  // Competitor benchmark (Leaderboards logic, all engines, all categories).
  const leaderboard = engines.length
    ? await loadLeaderboard(client, { projectId, category: "Overall", engines, start: period.start, end: period.end, location, brandName, brandDomains })
    : { rows: [], activeCompetitors: 0, totalCompetitors: 0 };
  const trackedRow = leaderboard.rows.find((row) => row.key === TRACKED_BRAND_KEY);
  const topCompetitors = leaderboard.rows.filter((row) => row.key !== TRACKED_BRAND_KEY).slice(0, MAX_COMPETITORS);
  const benchRows = trackedRow ? [trackedRow, ...topCompetitors] : [];
  const sov = benchmarkShareOfVoice(benchRows.map((row) => row.visibility_score));
  const competitors: BenchmarkRow[] = benchRows.length
    ? benchRows.map((row, i) => ({
      name: row.brand_name,
      website: row.website,
      isTracked: row.key === TRACKED_BRAND_KEY,
      rank: leaderboard.activeCompetitors > 0 ? row.rank : null,
      visibilityScore: round1(row.visibility_score),
      shareOfVoice: sov[i],
      citations: row.citations,
    }))
    : [{
      name: brandName, website: brandDomains[0] ? "https://" + (hostFromUrl(brandDomains[0]) ?? brandDomains[0]) : null, isTracked: true,
      rank: null, visibilityScore: null, shareOfVoice: null, citations: 0,
    }];

  return {
    version: 1,
    brand: { name: brandName, website: brandDomains[0] ?? null, categories },
    period: { start: period.start, end: period.end, label: period.label },
    location,
    engines,
    promptCount: promptCount.count ?? 0,
    hasData: metrics.length > 0,
    overall: {
      visibilityScore: num(overallSnap?.visibility_score),
      scoreChange: overallSnap?.scoreChange ?? null,
      rank: overallSnap?.visibility_rank ?? null,
      population: overallSnap?.rank_population_status === "verified" ? overallSnap.rank_population_count : null,
      rankText: overallRank.text,
      shareOfVoice: shares.length ? round1(shares.reduce((a, b) => a + b, 0) / shares.length) : null,
      brandCitations: brandPages.reduce((sum, row) => sum + (num(row.frequency) ?? 0), 0),
    },
    trend: metrics.filter((row) => row.category === "Overall").map((row) => ({ date: row.metric_date, score: num(row.visibility_score) })),
    shareOfVoiceTrend,
    byEngine: engines.map((engine, i) => ({ engine, label: ENGINE_LABELS[engine] ?? engine, visibilityScore: num(latestByEngine[i]?.visibility_score) })),
    byCategory: categories.map((category) => {
      const snap = snapshots.get(category);
      return { category, visibilityScore: num(snap?.visibility_score), rank: snap?.visibility_rank ?? null, rankText: rankDisplay(snap).text };
    }),
    competitors,
    gaps: (gapRows as { prompt: string; category: string | null; competitors: string[] | null }[])
      .map((row) => ({ prompt: row.prompt, category: row.category, competitors: row.competitors ?? [] })),
    topCitedPages: allPages.slice(0, TOP_N).map((row) => ({ url: row.url, frequency: num(row.frequency) ?? 0, isBrand: isBrandUrl(row.url) })),
    brandSiteCited: brandPages.some((row) => isBrandUrl(row.url)),
    dataNotes,
  };
}
