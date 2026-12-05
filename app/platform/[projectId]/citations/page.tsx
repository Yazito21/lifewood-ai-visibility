"use client";
// Build verification trigger: deploy the latest main revision.
import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { useParams } from "next/navigation";
import { ProjectShell } from "@/components/project-shell";
import { supabase } from "@/lib/supabase";
import { fetchResponseCategories } from "@/lib/response-categories";
import { MIN_TRACKING_DATE, malaysiaDateString, reportingDateRange, REPORTING_PERIODS } from "@/lib/reporting-date";
import { brandDisplayName } from "@/lib/brand-display";
import { MetricInfo } from "@/components/metric-info";
import { DownloadReportButton } from "@/components/download-report-button";
import { trackingLocationLabel } from "@/lib/tracking-locations";

type AggregatedRow = { url: string; page_name: string | null; brand_name: string | null; frequency: number };
type CitationDetailResponse = {id:string;prompt_id:string|null;llm_provider:string;captured_at:string;prompt_snapshot:string|null;raw_response:any;response_text:string|null;response_status:string;tracking_location:string|null;category?:string};
function canonicalUrl(value:string){try{const u=new URL(value);u.hash="";u.hostname=u.hostname.replace(/^www\./,"").toLowerCase();u.protocol="https:";for(const k of [...u.searchParams.keys()])if(k.toLowerCase().startsWith("utm_")||["gclid","fbclid","dclid","ref","source","campaign"].includes(k.toLowerCase()))u.searchParams.delete(k);u.searchParams.sort();return u.toString().replace(/\/$/,"")}catch{return value}}
function extractCitationUrls(row:CitationDetailResponse){const urls:string[]=[];const raw=row.raw_response;if(raw&&typeof raw==="object"){const output=raw.output;if(Array.isArray(output))for(const item of output)for(const content of item?.content??[])for(const ann of content?.annotations??[])if(ann?.type==="url_citation"&&typeof ann.url==="string")urls.push(ann.url);const walk=(v:any)=>{if(!v||typeof v!=="object")return;if(Array.isArray(v)){v.forEach(walk);return}for(const [k,val] of Object.entries(v)){if((k==="url"||k==="uri")&&typeof val==="string"&&/^https?:\/\//i.test(val))urls.push(val);else walk(val)}};walk(raw)}const text=row.response_text||"";for(const match of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g))urls.push(match[0].replace(/[.,;:!?]+$/,""));return [...new Set(urls.map(canonicalUrl))]}

const LLMS = ["chatgpt", "gemini", "perplexity", "google_ai_overview", "claude"];
const labels: Record<string, string> = { chatgpt: "ChatGPT", gemini: "Gemini", perplexity: "Perplexity", google_ai_overview: "Google AI Overview", claude: "Claude" };

function CitationTable({ title, description, data, onSelect }: { title: string; description: string; data: AggregatedRow[]; onSelect:(row:AggregatedRow)=>void }) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const filteredData = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return data;
    return data.filter((row) =>
      [row.url, row.page_name ?? "", row.brand_name ?? ""].some((value) =>
        value.toLocaleLowerCase().includes(term)
      )
    );
  }, [data, query]);
  const visibleData = expanded ? filteredData : filteredData.slice(0, 10);

  return (
    <section className="platform-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-lg font-semibold">{title}</h3><p className="mt-1 max-w-3xl text-sm text-[#66736c]">{description}</p></div>
        <span className="text-sm text-[#66736c]">{filteredData.length.toLocaleString()} {filteredData.length === 1 ? "page" : "pages"}</span>
      </div>
      <label className="mt-4 flex w-full max-w-xl items-center gap-2 rounded-xl border border-[var(--line)] bg-white px-3 py-2.5 focus-within:border-[var(--green)]">
        <Search size={16} className="shrink-0 text-[#66736c]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setExpanded(false); }}
          placeholder="Search by company, page name, or URL…"
          aria-label={`Search ${title}`}
          className="w-full bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[#87918b]"
        />
      </label>
      <div className="mt-4 overflow-x-auto">
        <table className="platform-table min-w-[760px]">
          <thead><tr className="border-b border-[var(--line)] text-xs uppercase tracking-[0.12em] text-[#66736c]">
            <th className="px-3 py-3">No.</th><th className="px-3 py-3">Page</th><th className="px-3 py-3">Page Name</th><th className="px-3 py-3">Company Name</th><th className="px-3 py-3">Citation Occurrences<MetricInfo metric="citation_occurrences" /></th>
          </tr></thead>
          <tbody>
            {visibleData.map((row, index) => <tr key={row.url} onClick={()=>onSelect(row)} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==="Enter"||e.key===" ")onSelect(row)}} title="Click to view citation details" className="border-b border-[#eef0ee] cursor-pointer hover:bg-[var(--soft)]">
              <td className="px-3 py-3">{index + 1}</td>
              <td className="max-w-[380px] px-3 py-3"><a href={row.url} target="_blank" rel="noreferrer" title={row.url} className="inline-flex max-w-[360px] items-center gap-1 truncate font-semibold text-[var(--green)] hover:underline">{row.url}<ExternalLink size={13} className="shrink-0" /></a></td>
              <td className="px-3 py-3">{row.page_name || "N/A"}</td>
              <td className="px-3 py-3">{brandDisplayName(row.brand_name, row.url) || "N/A"}</td>
              <td className="px-3 py-3 font-semibold">{row.frequency}</td>
            </tr>)}
            {!visibleData.length && <tr><td colSpan={5} className="px-3 py-10 text-center text-sm text-[#66736c]">{query.trim() ? "No pages match your search." : "No citations found."}</td></tr>}
          </tbody>
        </table>
      </div>
      {filteredData.length > 10 && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
        <p className="text-sm text-[#66736c]">Showing {visibleData.length.toLocaleString()} of {filteredData.length.toLocaleString()} pages</p>
        <button type="button" onClick={() => setExpanded((value) => !value)} className="ops-filter-btn">
          {expanded ? "Show first 10" : `Show all ${filteredData.length.toLocaleString()} pages`}
        </button>
      </div>}
    </section>
  );
}

function CitationDetailModal({row,projectId,start,end,category,llms,trackingLocation,onClose}:{row:AggregatedRow;projectId:string;start:string;end:string;category:string;llms:string[];trackingLocation:string;onClose:()=>void}){
 const [records,setRecords]=useState<CitationDetailResponse[]>([]);const [responseDays,setResponseDays]=useState<string[]>([]);const [loading,setLoading]=useState(true);const [err,setErr]=useState("");const [openPrompts,setOpenPrompts]=useState<string[]>([]);const [openDates,setOpenDates]=useState<string[]>([]);
 useEffect(()=>{let cancelled=false;async function load(){setLoading(true);setErr("");const startAt=new Date(start+"T00:00:00+08:00").toISOString(),endAt=new Date(end+"T23:59:59.999+08:00").toISOString();let all:CitationDetailResponse[]=[];for(let off=0;;off+=1000){const {data,error}=await supabase.from("ai_responses").select("id,prompt_id,llm_provider,captured_at,prompt_snapshot,raw_response,response_text,response_status,tracking_location").eq("project_id",projectId).eq("tracking_location",trackingLocation).in("llm_provider",llms).gte("captured_at",startAt).lte("captured_at",endAt).eq("response_status","completed").order("captured_at",{ascending:false}).range(off,off+999);if(error){if(!cancelled)setErr(error.message);break}all.push(...(data||[]) as CitationDetailResponse[]);if((data||[]).length<1000)break}
 if(category!=="All"&&all.length){try{const found=await fetchResponseCategories(supabase,projectId,all.map(x=>x.id));all=all.filter(r=>found.get(r.id)===category)}catch(e){all=[];if(!cancelled)setErr(e instanceof Error?e.message:"Could not read answer categories.")}}
 const allResponseDays=[...new Set(all.map(r=>new Date(r.captured_at).toLocaleDateString("en-CA",{timeZone:"Asia/Kuala_Lumpur"})))];const target=canonicalUrl(row.url);all=all.filter(r=>extractCitationUrls(r).includes(target));if(!cancelled){setResponseDays(allResponseDays);setRecords(all);setLoading(false)}}void load();return()=>{cancelled=true}},[row.url,projectId,start,end,category,llms,trackingLocation]);
 const days:string[]=[];for(let d=new Date(start+"T12:00:00");d<=new Date(end+"T12:00:00");d.setDate(d.getDate()+1))days.push(new Date(d).toLocaleDateString("en-CA",{timeZone:"Asia/Kuala_Lumpur"}));
 const citedByDay=new Map<string,number>();records.forEach(r=>{const d=new Date(r.captured_at).toLocaleDateString("en-CA",{timeZone:"Asia/Kuala_Lumpur"});citedByDay.set(d,(citedByDay.get(d)||0)+1)});
 return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-3 sm:p-6" onClick={onClose}><div role="dialog" aria-modal="true" className="max-h-[92vh] w-full max-w-5xl overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card)] shadow-2xl" onClick={e=>e.stopPropagation()}><div className="flex items-start justify-between gap-4 border-b border-[var(--line)] p-5"><div><h2 className="text-xl font-semibold">Citation page details</h2><p className="mt-1 text-xs text-[var(--muted-foreground)]">{row.brand_name||"Company / website"} · {row.frequency} citation occurrences in the selected filters</p></div><button onClick={onClose} className="platform-btn">Close</button></div><div className="max-h-[calc(92vh-80px)] overflow-y-auto p-5 space-y-6"><section className="grid gap-4 sm:grid-cols-2"><div><p className="text-xs font-semibold text-[var(--muted-foreground)]">Company name</p><p className="mt-1 font-medium">{row.brand_name||"N/A"}</p></div><div><p className="text-xs font-semibold text-[var(--muted-foreground)]">Page name</p><p className="mt-1 font-medium">{row.page_name||"N/A"}</p></div><div className="sm:col-span-2"><p className="text-xs font-semibold text-[var(--muted-foreground)]">Page link</p><a href={row.url} target="_blank" rel="noreferrer" className="mt-1 break-all text-[var(--green)] underline">{row.url}</a></div></section><section className="rounded-xl border border-[var(--line)] p-4"><h3 className="font-semibold">Citation timeline</h3><p className="mt-1 text-xs text-[var(--muted-foreground)]">Green means cited in at least one available response that day. Gray means responses were collected but this page was not cited. A blank marker means no response data for the selected filters.</p><div className="mt-4 grid grid-cols-7 gap-2 sm:grid-cols-10 lg:grid-cols-14">{days.map(d=>{const count=citedByDay.get(d)||0;const hasData=responseDays.includes(d);return <div key={d} title={d+(count?" · cited "+count+" times":hasData?" · response data, page not cited":" · no response data")} className="flex flex-col items-center gap-1"><div className={"h-8 w-full rounded-md border "+(count?"bg-emerald-500 border-emerald-600":hasData?"bg-slate-200 border-slate-300":"bg-transparent border-dashed border-[var(--line)]")}></div><span className="text-[9px] text-[var(--muted-foreground)]">{d.slice(5)}</span>{count>0&&<span className="text-[10px] font-bold text-emerald-700">{count}</span>}</div>})}</div><div className="mt-3 flex flex-wrap gap-3 text-xs"><span>🟩 Cited</span><span>⬜ Not cited (response data)</span><span>◌ No data</span></div></section><section><h3 className="font-semibold">Prompts citing this page</h3><p className="mt-1 text-xs text-[var(--muted-foreground)]">Grouped by prompt. Expand a prompt to see the dates it cited this page, then expand a date to read the recorded response.</p>{loading?<div className="mt-3 h-24 animate-pulse rounded-xl bg-[var(--soft)]"/>:err?<p className="mt-3 text-sm text-red-600">{err}</p>:!records.length?<p className="mt-3 rounded-xl border border-dashed p-4 text-sm text-[var(--muted-foreground)]">No matching raw responses were found for this URL in the selected scope. Some older or non-annotation response formats may not retain source URLs in a searchable form.</p>:(()=>{const grouped=new Map<string,CitationDetailResponse[]>();records.forEach(r=>{const key=r.prompt_id||r.prompt_snapshot||"unknown";if(!grouped.has(key))grouped.set(key,[]);grouped.get(key)!.push(r)});const prompts=[...grouped.entries()].map(([key,items])=>({key,prompt:items[0]?.prompt_snapshot||"Prompt unavailable",items:items.sort((a,b)=>b.captured_at.localeCompare(a.captured_at))})).sort((a,b)=>b.items.length-a.items.length);return <div className="mt-3 overflow-hidden rounded-xl border border-[var(--line)]"><table className="platform-table w-full"><thead><tr className="border-b border-[var(--line)] text-left text-xs uppercase tracking-wider text-[var(--muted-foreground)]"><th className="px-3 py-3">Prompt</th><th className="px-3 py-3 text-right">Frequency</th></tr></thead><tbody>{prompts.map(p=><React.Fragment key={p.key}><tr className="cursor-pointer border-b border-[var(--line)] hover:bg-[var(--soft)]" onClick={()=>setOpenPrompts(v=>v.includes(p.key)?v.filter(x=>x!==p.key):[...v,p.key])}><td className="px-3 py-3"><span className="mr-2 text-[var(--green)]">{openPrompts.includes(p.key)?"▾":"▸"}</span>{p.prompt}</td><td className="px-3 py-3 text-right font-semibold">{p.items.length}</td></tr>{openPrompts.includes(p.key)&&<tr><td colSpan={2} className="bg-[var(--soft)]/50 p-3"><div className="space-y-2">{p.items.map(r=><div key={r.id} className="overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--card)]"><button className="flex w-full items-center gap-3 p-3 text-left hover:bg-[var(--soft)]" onClick={()=>setOpenDates(v=>v.includes(r.id)?v.filter(x=>x!==r.id):[...v,r.id])}><span className="text-[var(--green)]">{openDates.includes(r.id)?"▾":"▸"}</span><span className="flex-1">{new Date(r.captured_at).toLocaleString(undefined,{timeZone:"Asia/Kuala_Lumpur"})}</span><span className="text-xs text-[var(--muted-foreground)]">{labels[r.llm_provider]||r.llm_provider}</span></button>{openDates.includes(r.id)&&<div className="border-t border-[var(--line)] bg-[var(--soft)]/40 p-4 whitespace-pre-wrap break-words text-sm leading-6">{r.response_text||(()=>{const raw=r.raw_response;return raw&&typeof raw==="object"?(raw as any).output_text||(raw as any).text||JSON.stringify(raw,null,2):"No response text available"})()}</div>}</div>)}</div></td></tr>}</React.Fragment>)}</tbody></table></div>})()}</section></div></div></div>;
}

export default function CitationsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [brandPages, setBrandPages] = useState<AggregatedRow[]>([]);
  const [projectName, setProjectName] = useState("Project");
  const [trackingMarket, setTrackingMarket] = useState("MY");
  const [allPages, setAllPages] = useState<AggregatedRow[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState("All");
  const [llms, setLlms] = useState<string[]>(["chatgpt"]);
  const [period, setPeriod] = useState("Last 7 Days");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState(malaysiaDateString());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedCitation,setSelectedCitation]=useState<AggregatedRow|null>(null);

  const { start, end } = useMemo(() => reportingDateRange(period, customStart, customEnd), [period, customStart, customEnd]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      const { data: project, error: projectError } = await supabase.from("projects").select("brand_name,categories,tracking_market").eq("id", projectId).single();
      const location = project?.tracking_market ?? "MY";
      if (!cancelled) { setProjectName(project?.brand_name || "Project"); setTrackingMarket(location); }
      const dataLocation = location;
      if (!llms.length) {
        if (cancelled) return;
        setCategories(project?.categories ?? []);
         if (projectError) setError(projectError.message);
        setBrandPages([]);
        setAllPages([]);
        setLoading(false);
        return;
      }
      async function loadAllCitationRows(brandRelatedOnly: boolean) {
        const allRows: AggregatedRow[] = [];
        for (let offset = 0; ; offset += 1000) {
          const { data: batch, error } = await supabase.rpc("get_cumulative_citations", {
            p_project_id: projectId, p_start_date: start, p_end_date: end,
            p_category: category === "All" ? null : category, p_engines: llms,
            p_brand_related_only: brandRelatedOnly, p_tracking_location: dataLocation,
          }).range(offset, offset + 999);
          if (error) return { data: null as AggregatedRow[] | null, error };
          const rows = (batch ?? []) as AggregatedRow[];
          allRows.push(...rows);
          if (rows.length < 1000) break;
        }
        return { data: allRows, error: null };
      }
      const [{ data: brandRows, error: brandError }, { data: pageRows, error: pagesError }] = await Promise.all([
        loadAllCitationRows(true),
        loadAllCitationRows(false),
      ]);
      if (cancelled) return;
      setCategories(project?.categories ?? []);
      if (projectError || brandError || pagesError) setError((projectError || brandError || pagesError)?.message ?? "Unable to load citation data.");
      setBrandPages((brandRows ?? []) as AggregatedRow[]);
      setAllPages((pageRows ?? []) as AggregatedRow[]);
      setLoading(false);
    }
    void load();
    return () => { cancelled = true; };
  }, [projectId, start, end, category, llms]);



  return <ProjectShell><div className="ops-page">
    <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1">
    <p className="page-eyebrow">Citations</p>
    <h2 className="page-title mt-1">Citation intelligence</h2>
    <p className="page-description mt-2">See which web pages AI answer engines point to when they answer your tracked prompts. Choose a period with the buttons, then browse the tables below, which list pages from the company and every cited page. Each table has a search box, and you can expand it to see every row.</p>
    </div>
    <DownloadReportButton disabled={loading} build={async () => {
      const { buildCitationsReport } = await import("@/lib/page-reports");
      return buildCitationsReport({ projectName, locationLabel: trackingLocationLabel(trackingMarket), period, start, end, categoryLabel: category === "All" ? "All categories" : category, engineLabels: llms.map((id) => labels[id] ?? id), totalEngines: LLMS.length, brandPages, allPages });
    }} /></div>
    <div className="mt-8 ops-filter-panel">
      <div className="ops-filter-row"><span className="ops-filter-label">Period</span>{REPORTING_PERIODS.map((value) => <button key={value} onClick={() => setPeriod(value)} className={`ops-filter-btn ${period === value ? "is-active" : ""}`}>{value}</button>)}{period === "Custom" && <><label className="sr-only" htmlFor="period-start">Start date</label><input id="period-start" type="date" value={customStart} min={MIN_TRACKING_DATE} max={customEnd} onChange={(event) => setCustomStart(event.target.value)} className="platform-input max-w-[180px] text-xs" /><span className="text-xs font-semibold text-[var(--muted-foreground)]">to</span><label className="sr-only" htmlFor="period-end">End date</label><input id="period-end" type="date" value={customEnd} min={customStart || MIN_TRACKING_DATE} onChange={(event) => setCustomEnd(event.target.value)} className="platform-input max-w-[180px] text-xs" /></>}
      </div>
      <div className="ops-filter-row"><span className="ops-filter-label">Category</span><button onClick={() => setCategory("All")} className={`ops-filter-pill ${category === "All" ? "is-active" : ""}`}>All</button>{categories.map((value) => <button key={value} onClick={() => setCategory(value)} className={`ops-filter-pill ${category === value ? "is-active" : ""}`}>{value}</button>)}</div>
      <div className="ops-filter-row"><span className="ops-filter-label">Engines</span>{LLMS.map((engine) => <button key={engine} onClick={() => setLlms((current) => current.includes(engine) ? current.filter((item) => item !== engine) : [...current, engine])} className={`ops-filter-pill ${llms.includes(engine) ? "is-active" : ""}`}>{labels[engine]}</button>)}</div>
    </div>
    {error && <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
    <div className="mt-6 space-y-5">{loading ? <div className="h-80 animate-pulse platform-card" /> : <>
      <CitationTable title="The Company's Pages" description="Pages from your own website that AI engines cited. Click any row for prompt and timeline details." data={brandPages} onSelect={setSelectedCitation} />
      <CitationTable title="All Cited Pages" description="Every page the AI engines linked to as a source, whether it belongs to the company or not. Click any row for prompt and timeline details." data={allPages} onSelect={setSelectedCitation} />
    </>}</div>
  </div>{selectedCitation&&<CitationDetailModal row={selectedCitation} projectId={projectId} start={start} end={end} category={category} llms={llms} trackingLocation={trackingMarket} onClose={()=>setSelectedCitation(null)}/>}</ProjectShell>;
}
