"use client";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { Download, Pencil, Plus, Save, Search, Trash2, Upload, X } from "lucide-react";
import { useParams } from "next/navigation";
import { ProjectShell, UserRole } from "@/components/project-shell";
import { CompetitorRecomputeStatus } from "@/components/competitor-recompute-status";
import {
  cleanWebsites, competitorProblem, downloadCompetitorTemplate, downloadCompetitors, loadCompetitors,
  MAX_COMPETITORS_PER_CATEGORY, overLimit, parseCompetitorRows, readCompetitorSheet, splitList,
  type Competitor, type CompetitorInput, type OwnBrand,
} from "@/lib/competitors";
import { normaliseBrandKey } from "@/lib/brand-registry";
import { supabase } from "@/lib/supabase";

const emptyForm = { brand: "", category: "", website: "", otherWebsites: "", aliases: "" };
const rowId = (row: Competitor) => row.brandId + "|" + row.category;
const plural = (count: number) => count + (count === 1 ? " competitor" : " competitors");
const RECALCULATE = " Press Recalculate now when you want past results updated.";

export default function ManageCompetitorsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [rows, setRows] = useState<Competitor[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [own, setOwn] = useState<OwnBrand>({ name: "", domains: [], terms: [] });
  const [role, setRole] = useState<UserRole>("viewer");
  const [loaded, setLoaded] = useState(false);
  const [version, setVersion] = useState(0);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [expanded, setExpanded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteIds, setDeleteIds] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Competitor | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    try {
      const [{ data: project, error: projectError }, { data: profile }, { data: member }, competitors] = await Promise.all([
        supabase.from("projects").select("brand_name,brand_domains,brand_terms,categories").eq("id", projectId).single(),
        supabase.from("profiles").select("role").eq("id", user.id).single(),
        supabase.from("project_members").select("role").eq("project_id", projectId).eq("user_id", user.id).maybeSingle(),
        loadCompetitors(supabase, projectId),
      ]);
      if (projectError) throw new Error(projectError.message);
      setCategories(project?.categories ?? []);
      setOwn({ name: project?.brand_name ?? "", domains: project?.brand_domains ?? [], terms: project?.brand_terms ?? [] });
      setRole(profile?.role === "superadmin" ? "superadmin" : member?.role ?? profile?.role ?? "viewer");
      setRows(competitors);
      setLoaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }
  useEffect(() => { void load(); }, [projectId]);

  async function reload() {
    await load();
    setVersion((value) => value + 1);
  }

  const canEdit = role === "admin" || role === "superadmin";
  const listed = useMemo(() => rows.filter((row) => categories.includes(row.category)), [rows, categories]);
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return listed.filter((row) =>
      (categoryFilter === "All" || row.category === categoryFilter) &&
      (!term || [row.brand, row.category, ...row.aliases, ...row.websites].some((value) => value.toLocaleLowerCase().includes(term)))
    );
  }, [listed, search, categoryFilter]);
  const visible = expanded ? filtered : filtered.slice(0, 10);
  const allFilteredSelected = filtered.length > 0 && filtered.every((row) => selectedIds.includes(rowId(row)));
  const counts = categories.map((category) => ({ category, count: listed.filter((row) => row.category === category).length }));

  function toggle(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }
  function toggleAllFiltered() {
    const ids = filtered.map(rowId);
    setSelectedIds((current) => allFilteredSelected ? current.filter((id) => !ids.includes(id)) : [...new Set([...current, ...ids])]);
  }

  function openAdd() {
    setEditing(null);
    setForm({ ...emptyForm, category: categoryFilter !== "All" ? categoryFilter : categories[0] ?? "" });
    setError(""); setNotice(""); setOpen(true);
  }
  function openEdit(row: Competitor) {
    setEditing(row);
    setForm({ brand: row.brand, category: row.category, website: row.websites[0] ?? "", otherWebsites: row.websites.slice(1).join("\n"), aliases: row.aliases.join("\n") });
    setError(""); setNotice(""); setOpen(true);
  }
  function closeDialog() { setOpen(false); setEditing(null); setError(""); }

  const draft = (): CompetitorInput => ({
    category: form.category, brand: form.brand.trim(), aliases: splitList(form.aliases),
    websites: cleanWebsites([form.website, ...splitList(form.otherWebsites)]),
  });

  async function save(keepOpen = false) {
    if (!canEdit) return;
    const next = draft();
    const problem = competitorProblem(next, categories, own);
    if (problem) { setError("This competitor " + problem); return; }
    if (!form.website.trim()) { setError("This competitor needs a website."); return; }
    const sameEntry = (row: Competitor) => row.category === next.category && normaliseBrandKey(row.brand) === normaliseBrandKey(next.brand);
    if (listed.some((row) => sameEntry(row) && (!editing || rowId(row) !== rowId(editing)))) { setError(next.brand + " is already listed under " + next.category + "."); return; }
    const others = editing ? listed.filter((row) => rowId(row) !== rowId(editing)) : listed;
    if (overLimit(others, [next]).length) { setError(next.category + " already has " + MAX_COMPETITORS_PER_CATEGORY + " competitors."); return; }
    setBusy(true); setError(""); setNotice("");
    const { error: saveError } = editing
      ? await supabase.rpc("update_competitor", { p_project_id: projectId, p_brand_id: editing.brandId, p_old_category: editing.category, p_category: next.category, p_name: next.brand, p_aliases: next.aliases, p_websites: next.websites })
      : await supabase.rpc("save_competitors", { p_project_id: projectId, p_rows: [next] });
    if (saveError) setError(saveError.message);
    else {
      setNotice(next.brand + (editing ? " updated." : " added.") + RECALCULATE);
      if (keepOpen) setForm({ ...emptyForm, category: next.category });
      else { setOpen(false); setEditing(null); }
      setSelectedIds([]);
      await reload();
    }
    setBusy(false);
  }

  async function confirmDelete() {
    if (!canEdit || !deleteIds.length) return;
    setBusy(true); setError(""); setNotice("");
    const items = listed.filter((row) => deleteIds.includes(rowId(row))).map((row) => ({ brand_id: row.brandId, category: row.category }));
    const { error: removeError } = await supabase.rpc("remove_competitors", { p_project_id: projectId, p_items: items });
    if (removeError) setError(removeError.message);
    else {
      setSelectedIds((current) => current.filter((id) => !deleteIds.includes(id)));
      setNotice(plural(items.length) + " removed." + RECALCULATE);
      await reload();
    }
    setDeleteIds([]);
    setBusy(false);
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file || !canEdit) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const parsed = parseCompetitorRows(readCompetitorSheet(await file.arrayBuffer()), categories, own, listed);
      if (parsed.problems.length) {
        const shown = parsed.problems.slice(0, 8).join(" ");
        throw new Error(shown + (parsed.problems.length > 8 ? ` And ${parsed.problems.length - 8} more.` : "") + " Nothing was uploaded.");
      }
      const { data, error: saveError } = await supabase.rpc("save_competitors", { p_project_id: projectId, p_rows: parsed.rows });
      if (saveError) throw new Error(saveError.message + " Nothing was uploaded.");
      const result = data as { added: number; updated: number; unchanged: number };
      setNotice(`Upload complete: ${result.added} added, ${result.updated} updated, ${result.unchanged} already up to date.` +
        (parsed.skippedOwn ? " Rows for the company were skipped." : "") + (result.added || result.updated ? RECALCULATE : ""));
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
      input.value = "";
    }
  }

  return <ProjectShell><div className="ops-page">
    <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
      <div><p className="page-eyebrow">Competitors</p><h2 className="page-title mt-1">Competitor library</h2><p className="page-description mt-2">These are the companies the company is compared against in each category. Search or filter to find a competitor, and tick the boxes to pick several at once. If you have edit access, you can add, edit, remove or bulk upload competitors, up to 99 in each category.</p></div>
      {canEdit && <div className="flex flex-wrap gap-2">
        <button onClick={() => downloadCompetitorTemplate(categories)} disabled={!categories.length} className="inline-flex items-center gap-2 platform-btn px-4 py-3 text-sm font-semibold disabled:opacity-40"><Download size={16}/> Template</button>
        <button onClick={() => downloadCompetitors(categories, listed)} disabled={!listed.length} className="inline-flex items-center gap-2 platform-btn px-4 py-3 text-sm font-semibold disabled:opacity-40"><Save size={16}/> Export</button>
        <label className={"inline-flex items-center gap-2 platform-btn px-4 py-3 text-sm font-semibold " + (busy || !loaded ? "pointer-events-none opacity-50" : "cursor-pointer")}><Upload size={16}/> Bulk upload<input type="file" accept=".xlsx,.xls,.csv" className="hidden" disabled={busy || !loaded} onChange={upload}/></label>
        <button disabled={busy || !categories.length} onClick={openAdd} className="inline-flex items-center gap-2 platform-btn platform-btn-primary disabled:opacity-40"><Plus size={16}/> Add competitor</button>
      </div>}
    </div>

    {error && !open && <div role="alert" className="mt-5 rounded-xl border platform-notice-error px-4 py-3 text-sm">{error}</div>}
    {notice && <div role="status" className="mt-5 rounded-xl border platform-notice-success px-4 py-3 text-sm">{notice}</div>}

    <CompetitorRecomputeStatus projectId={projectId} canRequest={canEdit} version={version}/>

    <section className="mt-6 platform-card p-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h3 className="text-lg font-semibold">All competitors <span className="ml-2 rounded-full bg-[var(--soft)] px-2.5 py-1 text-sm font-semibold text-[var(--green)]">{listed.length}</span></h3>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">{`One row for each competitor in each category. Showing ${visible.length} of ${filtered.length}.`}</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="flex items-center gap-2 platform-input">
            <Search size={16} className="text-[var(--muted-foreground)]" aria-hidden="true"/>
            <input value={search} onChange={(event) => { setSearch(event.target.value); setExpanded(false); }} placeholder="Search competitors…" aria-label="Search competitors" className="w-full min-w-[190px] bg-transparent text-sm outline-none"/>
          </label>
          <select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setExpanded(false); }} aria-label="Filter competitors by category" className="platform-input text-sm">
            <option value="All">All categories</option>{categories.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {counts.map((item) => <span key={item.category} className="rounded-full border border-[var(--line)] bg-[var(--soft)] px-3 py-1.5 text-xs font-semibold"><span data-no-translate="true">{item.category}</span> <span className="text-[var(--green)]">{item.count} / {MAX_COMPETITORS_PER_CATEGORY}</span></span>)}
      </div>

      {canEdit && selectedIds.length > 0 && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border platform-notice-error px-4 py-3">
        <span className="text-sm font-medium">{plural(selectedIds.length)} selected</span>
        <div className="flex items-center gap-2">
          <button onClick={() => setSelectedIds([])} className="platform-btn text-sm">Clear selection</button>
          <button onClick={() => setDeleteIds(selectedIds)} className="inline-flex items-center gap-2 platform-btn platform-btn-danger text-sm"><Trash2 size={15}/> Remove selected</button>
        </div>
      </div>}

      <div className="mt-4 overflow-x-auto">
        <table className="platform-table min-w-[1100px]">
          <thead><tr className="border-b border-[var(--line)] text-xs uppercase tracking-[.12em] text-[var(--muted-foreground)]">
            {canEdit && <th className="w-10 px-3 py-3"><input type="checkbox" checked={allFilteredSelected} onChange={toggleAllFiltered} aria-label="Select all filtered competitors" className="h-4 w-4 accent-[#0d5b3a]"/></th>}
            <th className="px-3 py-3">#</th><th className="px-3 py-3">Company</th><th className="px-3 py-3">Category</th><th className="px-3 py-3">Website</th><th className="px-3 py-3">Other Websites</th><th className="px-3 py-3">Aliases</th>
            {canEdit && <th className="px-3 py-3">Edit</th>}
            {canEdit && <th className="px-3 py-3">Remove</th>}
          </tr></thead>
          <tbody>
            {visible.map((row, index) => <tr key={rowId(row)} className="border-b border-[var(--line)]">
              {canEdit && <td className="px-3 py-3"><input type="checkbox" checked={selectedIds.includes(rowId(row))} onChange={() => toggle(rowId(row))} aria-label={"Select " + row.brand} className="h-4 w-4 accent-[#0d5b3a]"/></td>}
              <td className="px-3 py-3">{index + 1}</td>
              <td className="max-w-[260px] whitespace-normal px-3 py-3 font-semibold" data-no-translate="true">{row.brand}</td>
              <td className="px-3 py-3"><span className="rounded-full bg-[var(--soft)] px-2.5 py-1 text-xs font-semibold text-[var(--green)]" data-no-translate="true">{row.category}</span></td>
              <td className="px-3 py-3" data-no-translate="true">{row.websites[0] ?? "N/A"}</td>
              <td className="max-w-[240px] whitespace-normal break-words px-3 py-3" data-no-translate="true">{row.websites.slice(1).join(", ") || "—"}</td>
              <td className="max-w-[280px] whitespace-normal px-3 py-3" data-no-translate="true">{row.aliases.join(", ") || "—"}</td>
              {canEdit && <td className="px-3 py-3"><button onClick={() => openEdit(row)} disabled={busy} aria-label={"Edit " + row.brand} className="rounded-lg p-2 text-[var(--green)] hover:bg-[var(--soft)] disabled:opacity-40"><Pencil size={16}/></button></td>}
              {canEdit && <td className="px-3 py-3"><button onClick={() => setDeleteIds([rowId(row)])} disabled={busy} aria-label={"Remove " + row.brand} className="rounded-lg p-2 text-[var(--danger)] hover:bg-[var(--soft)] disabled:opacity-40"><Trash2 size={16}/></button></td>}
            </tr>)}
            {!visible.length && <tr><td colSpan={canEdit ? 9 : 6} className="px-3 py-10 text-center text-sm text-[var(--muted-foreground)]">
              {!loaded ? "Loading competitors…" : !listed.length ? "No competitors added yet" : "No competitors found"}
            </td></tr>}
          </tbody>
        </table>
      </div>
      {filtered.length > 10 && <div className="mt-4 flex justify-end border-t border-[var(--line)] pt-4">
        <button type="button" onClick={() => setExpanded((value) => !value)} className="ops-filter-btn">{expanded ? "Show first 10" : "Show all " + filtered.length + " competitors"}</button>
      </div>}
    </section>

    {open && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-5" role="presentation">
      <div role="dialog" aria-modal="true" aria-labelledby="competitor-dialog-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[var(--line)] bg-[var(--card)] p-7 shadow-xl">
        <div className="flex items-center justify-between"><h3 id="competitor-dialog-title" className="text-2xl font-semibold">{editing ? "Edit competitor" : "Add competitor"}</h3><button onClick={closeDialog} aria-label="Close competitor dialog"><X/></button></div>
        {editing && <p className="mt-2 text-sm text-[var(--muted-foreground)]">Changes to the name, websites and aliases apply in every category this competitor belongs to.</p>}
        {error && <div role="alert" className="mt-4 rounded-xl border platform-notice-error px-4 py-3 text-sm">{error}</div>}
        <label className="mt-5 block text-sm font-semibold">Company name<input value={form.brand} onChange={(event) => setForm({ ...form, brand: event.target.value })} className="mt-2 w-full platform-input"/></label>
        <label className="mt-4 block text-sm font-semibold">Category<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className="mt-2 w-full platform-input">{categories.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label className="mt-4 block text-sm font-semibold">Website<input value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} placeholder="e.g. example.com" className="mt-2 w-full platform-input"/></label>
        <label className="mt-4 block text-sm font-semibold">Other websites <span className="font-normal text-[var(--muted-foreground)]">(optional, one per line)</span><textarea rows={2} value={form.otherWebsites} onChange={(event) => setForm({ ...form, otherWebsites: event.target.value })} className="mt-2 w-full platform-input"/></label>
        <label className="mt-4 block text-sm font-semibold">Aliases <span className="font-normal text-[var(--muted-foreground)]">(optional, one per line)</span><textarea rows={3} value={form.aliases} onChange={(event) => setForm({ ...form, aliases: event.target.value })} className="mt-2 w-full platform-input"/></label>
        <div className="mt-6 flex flex-wrap justify-end gap-2"><button onClick={closeDialog} className="platform-btn">Cancel</button>{editing ? <button disabled={busy || !form.brand.trim() || !form.website.trim()} onClick={() => void save()} className="platform-btn platform-btn-primary disabled:opacity-40">{busy ? "Saving…" : "Save changes"}</button> : <><button disabled={busy || !form.brand.trim() || !form.website.trim()} onClick={() => void save(true)} className="platform-btn disabled:opacity-40">Add &amp; next</button><button disabled={busy || !form.brand.trim() || !form.website.trim()} onClick={() => void save()} className="platform-btn platform-btn-primary disabled:opacity-40">Add competitor</button></>}</div>
      </div>
    </div>}

    {deleteIds.length > 0 && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-5" role="presentation">
      <div role="alertdialog" aria-modal="true" aria-labelledby="remove-competitors-title" className="w-full max-w-md rounded-3xl border border-[var(--line)] bg-[var(--card)] p-7 shadow-xl">
        <h3 id="remove-competitors-title" className="text-xl font-semibold">Confirm competitor removal</h3>
        <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">{"Remove " + plural(deleteIds.length) + " from the list? Stored AI answers are kept."}</p>
        <div className="mt-6 flex justify-end gap-2"><button disabled={busy} onClick={() => setDeleteIds([])} className="platform-btn disabled:opacity-50">Cancel</button><button disabled={busy} onClick={() => void confirmDelete()} className="inline-flex items-center gap-2 platform-btn platform-btn-danger disabled:opacity-50"><Trash2 size={16}/>{busy ? "Removing…" : "Remove"}</button></div>
      </div>
    </div>}
  </div></ProjectShell>;
}
