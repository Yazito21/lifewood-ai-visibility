"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { CalendarDays, ChevronDown, ChevronRight, Download, ExternalLink, FileText, Search } from "lucide-react";
import * as XLSX from "xlsx";
import { fitCell } from "@/lib/excel-cell";
import { brandMentionTest } from "@/lib/answer-mention";
import { fetchResponseCategories } from "@/lib/response-categories";
import { ProjectShell } from "@/components/project-shell";
import { supabase } from "@/lib/supabase";
import { MIN_TRACKING_DATE, malaysiaDateString, shiftDateString, malaysiaDayStart, malaysiaDayEndExclusive } from "@/lib/reporting-date";

type ResponseRow = {
  id: string;
  prompt_id: string | null;
  llm_provider: string;
  captured_at: string;
  prompt_snapshot: string | null;
  raw_response: unknown;
  response_text: string | null;
  response_status: string;
  error_message: string | null;
  run_id: string | null;
  tracking_location: string | null;
  brand_name_snapshot: string | null;
  project_snapshot: Record<string, unknown> | null;
};

const PAGE_SIZE = 50;
const providerLabels: Record<string, string> = {
  chatgpt: "ChatGPT", gemini: "Gemini", perplexity: "Perplexity",
  google_ai_overview: "Google AI Overview", claude: "Claude",
};

function dateValue(date: Date) {
  return malaysiaDateString(date);
}
function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(undefined, {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
}
function responseText(row: ResponseRow) {
  let text = "";
  if (row.response_text) text = row.response_text;
  else if (row.raw_response && typeof row.raw_response === "object") {
    const raw = row.raw_response as Record<string, unknown>;
    if (typeof raw.output_text === "string") text = raw.output_text;
    else if (typeof raw.text === "string") text = raw.text;
  }
  return text.replace(/\\\\([*_[\]()])/g, "$1")
    .replace(/\[([^\]]+)\]\s+\((https?:\/\/[^)]+)\)/g, "[$1]($2)")
    .replace(/\*\*\s+([^*\n]+?)\s+\*\*/g, "**$1**");
}

export default function ResponsesPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const today = useMemo(() => dateValue(new Date()), []);
  const sevenDaysAgo = useMemo(() => shiftDateString(today, -6), [today]);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState(today);
  const [provider, setProvider] = useState<string[]>([]);
  const [trackingLocation, setTrackingLocation] = useState("MY");
  const [status, setStatus] = useState("all");
  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [searched, setSearched] = useState(false);
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<ResponseRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [trackedBrandName, setTrackedBrandName] = useState("");
  const [brandMatchTerms, setBrandMatchTerms] = useState<string[]>([]);

  const mentionTests = useMemo(() => new Map<string, (answer: string) => boolean>(), [brandMatchTerms]);
  const containsTrackedBrand = useCallback((row: ResponseRow) => {
    const answer = responseText(row);
    if (!answer.trim()) return false;
    // Each answer is checked against the company name it was collected under.
    const name = row.brand_name_snapshot || trackedBrandName;
    let test = mentionTests.get(name);
    if (!test) mentionTests.set(name, test = brandMentionTest([name, ...brandMatchTerms]));
    return test(answer);
  }, [trackedBrandName, brandMatchTerms, mentionTests]);

  const loadResponses = useCallback(async () => {
    if (!fromDate || !toDate || !categories.length || !provider.length) { setError("Choose a date range, at least one category, and at least one AI engine."); return; }
    setLoading(true);
    setSearched(true);
    setError("");
    const start = malaysiaDayStart(fromDate);
    const end = malaysiaDayStart(toDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
      setError("Choose a valid date range. The start date must be on or before the end date.");
      setRows([]);
      setLoading(false);
      return;
    }
    const endExclusive = malaysiaDayEndExclusive(toDate);
    const result: ResponseRow[] = [];
    let queryError: { message: string } | null = null;
    for (let offset = 0; ; offset += 1000) {
      const { data: batch, error: batchError } = await supabase
        .from("ai_responses")
        .select("id,prompt_id,llm_provider,captured_at,prompt_snapshot,raw_response,response_text,response_status,error_message,run_id,tracking_location,brand_name_snapshot,project_snapshot")
        .eq("project_id", projectId)
        .eq("tracking_location", trackingLocation)
        .in("llm_provider", provider)
        .gte("captured_at", start.toISOString())
        .lt("captured_at", endExclusive.toISOString())
        .order("captured_at", { ascending: false })
        .order("id", { ascending: true })
        .range(offset, offset + 999);
      if (batchError) { queryError = batchError; break; }
      const batchRows = (batch ?? []) as ResponseRow[];
      result.push(...batchRows);
      if (batchRows.length < 1000) break;
    }
    if (queryError) {
      setError(queryError.message);
      setRows([]);
    } else {
      try {
        const categoryById = await fetchResponseCategories(supabase, projectId, result.map((r) => r.id));
        setRows(result.filter((r) => categories.includes(categoryById.get(r.id) || "")));
      } catch (lookupError) {
        setError(lookupError instanceof Error ? lookupError.message : "Could not read answer categories.");
        setRows([]);
      }
    }
    setPage(1);
    setExpanded([]);
    setLoading(false);
  }, [projectId, fromDate, toDate, categories, provider, trackingLocation]);

  useEffect(() => {
    let cancelled = false;
    async function loadFilters() {
      const [{ data: project }, { data: promptRows }] = await Promise.all([
        supabase.from("projects").select("tracking_market,brand_name,brand_domains,brand_terms").eq("id", projectId).single(),
        supabase.from("prompts").select("id,category").eq("project_id", projectId).limit(2000),
      ]);
      if (cancelled) return;
      setTrackingLocation(project?.tracking_market ?? "MY");
      setTrackedBrandName(String(project?.brand_name ?? ""));
      setBrandMatchTerms([...(Array.isArray(project?.brand_terms) ? project.brand_terms : []), ...(Array.isArray(project?.brand_domains) ? project.brand_domains : [])].map((term: unknown) => String(term)));
      setCategoryOptions([...new Set((promptRows ?? []).map((p) => String((p as Record<string, unknown>).category ?? "")).filter(Boolean))].sort());
    }
    void loadFilters();
    return () => { cancelled = true; };
  }, [projectId]);

  const filtered = useMemo(() => rows.filter((row) => {
    if (provider.length && !provider.includes(row.llm_provider)) return false;
    if (status !== "all" && row.response_status !== status) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return [
      row.prompt_snapshot ?? "", row.response_text ?? "", row.llm_provider,
      row.tracking_location ?? "", row.run_id ?? "", row.response_status,
      row.error_message ?? "",
    ].some((value) => value.toLowerCase().includes(needle));
  }), [rows, provider, status, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, ResponseRow[]>();
    for (const row of filtered) {
      const key = row.prompt_id || row.prompt_snapshot || row.id;
      map.set(key, [...(map.get(key) || []), row]);
    }
    return [...map.entries()].map(([key, responses]) => {
      const readable = responses.filter((row) => row.response_status === "completed" && responseText(row).trim());
      const availableEngines = new Set(readable.map((row) => row.llm_provider));
      const mentionedEngines = new Set(readable.filter(containsTrackedBrand).map((row) => row.llm_provider));
      return {
        key,
        prompt: responses[0].prompt_snapshot || "Prompt unavailable",
        responses,
        mentionStatus: readable.length === 0 ? "unknown" : mentionedEngines.size > 0 ? "mentioned" : "not-mentioned",
        mentionedEngineCount: mentionedEngines.size,
        availableEngineCount: availableEngines.size,
      };
    });
  }, [filtered, containsTrackedBrand]);
    const pageCount = Math.max(1, Math.ceil(grouped.length / PAGE_SIZE));
  const visible = grouped.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function exportExcel() {
    const workbook = XLSX.utils.book_new();
    const exportRows = filtered.map((row) => ({
      Captured_At: row.captured_at,
      Prompt: row.prompt_snapshot ?? "",
      Platform: providerLabels[row.llm_provider] ?? row.llm_provider,
      Region: row.tracking_location ?? "",
      Status: row.response_status,
      Brand_Mentioned: row.response_status !== "completed" || !responseText(row).trim() ? "Unable to verify" : containsTrackedBrand(row) ? "Yes" : "No",
      // Excel cells hold at most 32,767 characters; longer values are shortened here and complete in the dashboard export.
      Response: fitCell(responseText(row)),
      Raw_Response_JSON: fitCell(row.raw_response == null ? "" : JSON.stringify(row.raw_response)),
      Error: row.error_message ?? "",
      Run_ID: row.run_id ?? "",
      Response_ID: row.id,
    }));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(exportRows), "Raw Responses");
    XLSX.writeFile(workbook, `lifewood-responses-${fromDate}-to-${toDate}.xlsx`);
  }

  return (
    <ProjectShell>
      <div className="ops-page space-y-6">
        <header>
          <p className="page-eyebrow">Tracking data</p>
          <h1 className="page-title mt-1">Responses</h1>
          <p className="page-description mt-2">Read the actual answers the AI engines gave during tracking runs. Pick a date range, categories and engines in the filter box, then press Show responses. Use the search bar to find a prompt or a phrase, open any answer to read it in full, and press Export Excel to download what you see.</p>
        </header>


        <section className="ops-card p-5 sm:p-6">
          <h2 className="text-sm font-semibold">Filter responses</h2><p className="mb-4 mt-1 text-xs text-[var(--muted-foreground)]">Choose which dates, categories and engines to load, then press Show responses.</p>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-xs font-semibold text-[var(--muted-foreground)]">Start date
              <input type="date" value={fromDate} min={MIN_TRACKING_DATE} max={toDate || today} onChange={(e) => setFromDate(e.target.value)} className="platform-input mt-2 text-sm"/>
            </label>
            <label className="text-xs font-semibold text-[var(--muted-foreground)]">End date
              <input type="date" value={toDate} min={fromDate || MIN_TRACKING_DATE} max={today} onChange={(e) => setToDate(e.target.value)} className="platform-input mt-2 text-sm"/>
            </label>
          </div>
          <div className="mt-4"><p className="mb-2 text-xs font-semibold text-[var(--muted-foreground)]">Categories</p><div className="flex flex-wrap gap-2">
            {categoryOptions.map((category) => <label key={category} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-xs"><input type="checkbox" checked={categories.includes(category)} onChange={(e) => setCategories((s) => e.target.checked ? [...s, category] : s.filter((x) => x !== category))} className="accent-emerald-600"/>{category}</label>)}
            {!categoryOptions.length && <span className="text-xs text-[var(--muted-foreground)]">No categories found.</span>}
          </div></div>
          <div className="mt-4"><p className="mb-2 text-xs font-semibold text-[var(--muted-foreground)]">AI engines</p><div className="flex flex-wrap gap-2">
            {Object.entries(providerLabels).map(([id,label]) => <label key={id} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-xs"><input type="checkbox" checked={provider.includes(id)} onChange={(e) => setProvider((s) => e.target.checked ? [...s,id] : s.filter((x) => x !== id))} className="accent-emerald-600"/>{label}</label>)}
          </div></div>
          <div className="mt-5 flex justify-end border-t border-[var(--border)] pt-4"><button type="button" onClick={() => void loadResponses()} disabled={loading} className="platform-btn platform-btn-primary h-10 px-5">{loading ? "Loading…" : "Show responses"}</button></div>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--muted-foreground)]">
          <span>{searched ? `${grouped.length} prompts · ${filtered.length} responses` : "Choose filters to view responses"}</span>
          {searched && <div className="flex w-full gap-2 sm:w-auto sm:min-w-[34rem]"><input value={search} onChange={(e) => {setSearch(e.target.value);setPage(1)}} placeholder="Search prompts or responses…" className="platform-input min-w-0 flex-1 text-sm"/><button type="button" onClick={exportExcel} disabled={!filtered.length} className="platform-btn h-10 shrink-0 gap-2 whitespace-nowrap px-6"><Download size={15}/> Export Excel</button></div>}
        </div>

        {error && <div role="alert" className="platform-notice-error rounded-xl px-4 py-3 text-sm">{error}</div>}

        <section className="ops-card overflow-hidden">
          {searched && <div className="border-b border-[var(--border)] px-5 py-4"><h2 className="text-sm font-semibold">Results</h2><p className="mt-1 text-xs text-[var(--muted-foreground)]">Answers are grouped by prompt. Click a prompt to open it and read the answer from each engine.</p></div>}
          {loading ? <div className="space-y-3 p-5">{[0,1,2,3,4].map((n) => <div key={n} className="h-16 animate-pulse rounded-lg bg-[var(--soft)]"/>)}</div> :
            !searched ? <div className="px-6 py-16 text-center"><FileText size={28} className="mx-auto text-[var(--muted-foreground)]"/><h2 className="mt-3 font-semibold">Choose filters to get started</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">Select a date range, categories, and AI engines to view responses.</p></div> : !visible.length ? <div className="px-6 py-16 text-center">
              <FileText size={28} className="mx-auto text-[var(--muted-foreground)]"/>
              <h2 className="mt-3 font-semibold">No responses found</h2>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">Try another date range or filter. Responses are saved when a persistent tracking run completes.</p>
            </div> :
            <div className="divide-y divide-[var(--border)]">
              {visible.map((group) => {
                const isOpen = expanded.includes(group.key);
                const byDate = new Map<string, ResponseRow[]>();
                for (const response of group.responses) {
                  const dateKey = dateValue(new Date(response.captured_at));
                  byDate.set(dateKey, [...(byDate.get(dateKey) || []), response]);
                }
                return <article key={group.key} className="min-w-0">
                  <button type="button" onClick={() => setExpanded(isOpen ? expanded.filter((x) => x !== group.key && !x.startsWith(group.key + "::")) : [...expanded, group.key])} className="flex w-full min-w-0 items-center gap-3 p-4 text-left transition hover:bg-[var(--accent)]/50 sm:px-5">
                    <span className="shrink-0 text-[var(--muted-foreground)]">{isOpen ? <ChevronDown size={17}/> : <ChevronRight size={17}/>}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                        <span>{group.prompt}</span>
                        <span className={group.mentionStatus === "mentioned" ? "inline-flex shrink-0 items-center rounded-full border border-emerald-700 bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 shadow-sm dark:border-emerald-400 dark:bg-emerald-950 dark:text-emerald-100" : group.mentionStatus === "not-mentioned" ? "inline-flex shrink-0 items-center rounded-full border border-rose-700 bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-900 shadow-sm dark:border-rose-400 dark:bg-rose-950 dark:text-rose-100" : "inline-flex shrink-0 items-center rounded-full border border-amber-700 bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 shadow-sm dark:border-amber-400 dark:bg-amber-950 dark:text-amber-100"}>
                          {group.mentionStatus === "mentioned" ? "Mentioned" : group.mentionStatus === "not-mentioned" ? "Not mentioned" : "Unable to verify"}
                        </span>
                      </span>
                      <span className="mt-1 block text-xs text-[var(--muted-foreground)]">
                        {group.responses.length} engine response{group.responses.length === 1 ? "" : "s"} across {byDate.size} date{byDate.size === 1 ? "" : "s"}
                        {group.mentionStatus !== "unknown" ? " · " + group.mentionedEngineCount + "/" + group.availableEngineCount + " engines mentioned the company" : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-[var(--muted-foreground)]">{isOpen ? "Collapse prompt" : "Expand prompt"}</span>
                  </button>
                  {isOpen && <div className="space-y-3 border-t border-[var(--border)] bg-[var(--soft)]/30 p-3 sm:p-4">
                    {[...byDate.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([dateKey, dateResponses]) => {
                      const dateId = group.key + "::date::" + dateKey;
                      const dateOpen = expanded.includes(dateId);
                      return <section key={dateId} className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
                        <button type="button" onClick={() => setExpanded(dateOpen ? expanded.filter((x) => x !== dateId && !x.startsWith(dateId + "::")) : [...expanded, dateId])} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--accent)]/40">
                          <span className="text-[var(--muted-foreground)]">{dateOpen ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}</span>
                          <CalendarDays size={15} className="text-[var(--primary)]"/>
                          <span className="flex-1 text-sm font-semibold">{new Date(dateKey + "T12:00:00").toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}</span>
                          <span className="text-xs text-[var(--muted-foreground)]">{dateResponses.length} engine{dateResponses.length === 1 ? "" : "s"}</span>
                        </button>
                        {dateOpen && <div className="space-y-2 border-t border-[var(--border)] p-3 sm:p-4">
                          {dateResponses.slice().sort((a, b) => a.llm_provider.localeCompare(b.llm_provider) || a.captured_at.localeCompare(b.captured_at)).map((response) => {
                            const engineId = dateId + "::engine::" + response.id;
                            const engineOpen = expanded.includes(engineId);
                            const answer = responseText(response);
                            const links = [...new Set((answer.match(/https?:\/\/[^\s<>"')\]]+/g) || []).map((url) => url.replace(/[.,;:!?]+$/, "")))];
                            const rawJson = JSON.stringify(response.raw_response, null, 2) ?? "null";
                            return <section key={response.id} className="overflow-hidden rounded-lg border border-[var(--border)]">
                              <button type="button" onClick={() => setExpanded(engineOpen ? expanded.filter((x) => x !== engineId && !x.startsWith(engineId + "::")) : [...expanded, engineId])} className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-[var(--accent)]/40 sm:px-4">
                                <span className="text-[var(--muted-foreground)]">{engineOpen ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}</span>
                                <span className="flex-1">
                                  <span className="block text-sm font-semibold">{providerLabels[response.llm_provider] || response.llm_provider}</span>
                                  <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">{formatDate(response.captured_at)}{response.tracking_location ? " · " + response.tracking_location : ""}</span>
                                </span>
                                <span className={response.response_status === "completed" ? "rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300" : "rounded-full bg-red-500/10 px-2 py-1 text-[10px] font-semibold text-red-700 dark:text-red-300"}>{response.response_status}</span>
                              </button>
                              {engineOpen && <div className="space-y-4 border-t border-[var(--border)] bg-[var(--background)] p-4 sm:p-5">
                                {response.error_message && <p className="rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-sm">{response.error_message}</p>}
                                {answer ? <div className="whitespace-pre-wrap break-words text-sm leading-7 text-[var(--foreground)]">{answer.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g).map((part, i) => { const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/); if (link) return <a key={i} href={link[2]} target="_blank" rel="noreferrer" className="text-emerald-700 underline underline-offset-2 dark:text-emerald-300">{link[1]}</a>; return part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2).trim()}</strong> : part; })}</div> : <p className="text-sm italic text-[var(--muted-foreground)]">No readable response text is available for this engine.</p>}
                                <details className="overflow-hidden rounded-lg border border-[var(--border)]">
                                  <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 text-xs font-semibold hover:bg-[var(--accent)]/40"><ChevronRight size={14}/> Cited pages <span className="ml-auto text-[var(--muted-foreground)]">{links.length} sources</span></summary>
                                  <div className="border-t border-[var(--border)] p-3">
                                    {links.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{links.map((url, i) => { let domain = url; try { domain = new URL(url).hostname.replace(/^www\./, ""); } catch {} return <a key={url} href={url} target="_blank" rel="noreferrer" className="group min-w-0 rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 transition hover:border-emerald-600/50"><div className="flex items-center gap-2"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--soft)] text-[10px] font-bold text-[var(--muted-foreground)]">{i + 1}</span><span className="truncate text-[11px] font-medium text-[var(--muted-foreground)]">{domain}</span><ExternalLink size={12} className="ml-auto shrink-0"/></div><p className="mt-2 break-words text-sm font-semibold text-[var(--foreground)]">{url}</p></a>})}</div> : <p className="text-xs text-[var(--muted-foreground)]">No cited page URLs were found in this response.</p>}
                                  </div>
                                </details>
                                <details className="overflow-hidden rounded-lg border border-[var(--border)]">
                                  <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 text-xs font-semibold hover:bg-[var(--accent)]/40"><ChevronRight size={14}/> Raw JSON <span className="ml-auto text-[var(--muted-foreground)]">Provider payload</span></summary>
                                  <div className="border-t border-[var(--border)]">
                                    <div className="flex items-center justify-between gap-3 px-3 py-2"><span className="text-xs text-[var(--muted-foreground)]">Original response payload in JSON format</span><a href={"data:application/json;charset=utf-8," + encodeURIComponent(rawJson)} download={"response-" + response.id + ".json"} className="platform-btn h-8 gap-2 px-3 text-xs"><Download size={13}/> Download JSON</a></div>
                                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words border-t border-[var(--border)] bg-[var(--soft)]/40 p-3 text-xs leading-5">{rawJson}</pre>
                                  </div>
                                </details>
                              </div>}
                            </section>;
                          })}
                        </div>}
                      </section>;
                    })}
                  </div>}
                </article>;
              })}
            </div>}
          {!loading && grouped.length > PAGE_SIZE && <div className="flex items-center justify-between border-t border-[var(--border)] p-4">
            <span className="text-xs text-[var(--muted-foreground)]">Page {page} of {pageCount}</span>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => {setPage((p) => p - 1); setExpanded([]);}} className="platform-btn h-9 disabled:opacity-40">Previous</button>
              <button type="button" disabled={page >= pageCount} onClick={() => {setPage((p) => p + 1); setExpanded([]);}} className="platform-btn h-9 disabled:opacity-40">Next</button>
            </div>
          </div>}
        </section>
      </div>
    </ProjectShell>
  );
}
