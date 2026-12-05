"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Download, Pencil, Plus, Trash2, X } from "lucide-react";
import { cleanWebsites, competitorProblem, downloadCompetitorTemplate, MAX_COMPETITORS_PER_CATEGORY, overLimit, parseCompetitorRows, readCompetitorSheet, splitList, type CompetitorInput } from "@/lib/competitors";
import { normaliseBrandKey } from "@/lib/brand-registry";
import { addCompetitors, categoryNames, competitorInputs, ownBrand, type SetupCompetitor } from "@/lib/project-setup";
import { Notices, StepCard, summarise, UploadButton, type EntryStepProps } from "./shared";

const emptyForm = { category: "", brand: "", website: "", otherWebsites: "", aliases: "" };

export function CompetitorsStep({ draft, update, onPending }: EntryStepProps) {
  const names = categoryNames(draft);
  const [form, setForm] = useState({ ...emptyForm, category: names[0] ?? "" });
  const [editing, setEditing] = useState<SetupCompetitor | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const rows = competitorInputs(draft);
  const pending = Boolean(editing || [form.brand, form.website, form.otherWebsites, form.aliases].some((value) => value.trim()));
  useEffect(() => { onPending(pending); return () => onPending(false); }, [pending, onPending]);

  function reset(category = form.category) { setForm({ ...emptyForm, category }); setEditing(null); }

  function save(event: FormEvent) {
    event.preventDefault();
    setError(""); setNotice("");
    const row: CompetitorInput = { category: form.category, brand: form.brand.trim(), aliases: splitList(form.aliases), websites: cleanWebsites([form.website, ...splitList(form.otherWebsites)]) };
    const problem = !form.website.trim() ? "needs a website." : competitorProblem(row, names, ownBrand(draft));
    if (problem) { setError("This competitor " + problem); return; }
    const others = { ...draft, competitors: draft.competitors.filter((item) => item !== editing) };
    const otherRows = competitorInputs(others);
    if (otherRows.some((item) => item.category === row.category && normaliseBrandKey(item.brand) === normaliseBrandKey(row.brand))) { setError(row.brand + " is already listed under " + row.category + "."); return; }
    if (overLimit(otherRows, [row]).length) { setError(row.category + " already has " + MAX_COMPETITORS_PER_CATEGORY + " competitors."); return; }
    update(() => ({ ...others, competitors: addCompetitors(others, [row]).competitors }));
    setNotice(row.brand + (editing ? " updated." : " added."));
    reset(row.category);
  }

  async function upload(file: File) {
    setError(""); setNotice("");
    try {
      const parsed = parseCompetitorRows(readCompetitorSheet(await file.arrayBuffer()), names, ownBrand(draft), rows);
      if (parsed.problems.length) { setError(summarise(parsed.problems)); return; }
      const result = addCompetitors(draft, parsed.rows);
      update((current) => ({ ...current, competitors: addCompetitors(current, parsed.rows).competitors }));
      setNotice(`Upload complete: ${result.added} added, ${result.updated} updated.` + (parsed.skippedOwn ? " Rows for the company were skipped." : ""));
    } catch {
      setError("Unable to read this file. Use the Excel template.");
    }
  }

  function edit(item: SetupCompetitor) {
    const category = draft.categories.find((value) => value.id === item.categoryId)?.name.trim() ?? "";
    setEditing(item); setError(""); setNotice("");
    setForm({ category, brand: item.brand, website: item.websites[0] ?? "", otherWebsites: item.websites.slice(1).join("\n"), aliases: item.aliases.join("\n") });
  }
  function remove(item: SetupCompetitor) {
    if (item === editing) reset();
    update((current) => ({ ...current, competitors: current.competitors.filter((value) => value !== item) }));
  }

  const field = (key: keyof typeof emptyForm) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });

  return <StepCard title="Competitors" description="The companies yours is compared against in each category. Ranks only mean something once competitors are listed, but you can also skip this and add them later.">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--soft)] p-4">
      <p className="text-sm">Adding many? Fill in the Excel template and upload it.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => downloadCompetitorTemplate(names)} className="platform-btn"><Download size={15}/> Template</button>
        <UploadButton onFile={(file) => void upload(file)}/>
      </div>
    </div>
    <Notices error={error} notice={notice}/>
    <form onSubmit={save} className="grid gap-4 md:grid-cols-2">
      <label className="block text-sm font-semibold">Category
        <select value={form.category} onChange={field("category")} className="platform-input mt-2">{names.map((name) => <option key={name} value={name} data-no-translate="true">{name}</option>)}</select>
      </label>
      <label className="block text-sm font-semibold">Competitor name
        <input value={form.brand} onChange={field("brand")} className="platform-input mt-2"/>
      </label>
      <label className="block text-sm font-semibold">Website
        <input value={form.website} onChange={field("website")} placeholder="e.g. example.com" inputMode="url" className="platform-input mt-2"/>
      </label>
      <label className="block text-sm font-semibold">Other websites <span className="font-normal text-[var(--muted-foreground)]">(optional, one per line)</span>
        <textarea rows={2} value={form.otherWebsites} onChange={field("otherWebsites")} className="platform-input mt-2 resize-y"/>
      </label>
      <label className="block text-sm font-semibold md:col-span-2">Aliases <span className="font-normal text-[var(--muted-foreground)]">(optional, one per line)</span>
        <textarea rows={2} value={form.aliases} onChange={field("aliases")} className="platform-input mt-2 resize-y"/>
      </label>
      <div className="flex flex-wrap justify-end gap-2 md:col-span-2">
        {pending && <button type="button" onClick={() => { reset(); setError(""); }} className="platform-btn"><X size={15}/> {editing ? "Cancel edit" : "Clear"}</button>}
        <button className="platform-btn platform-btn-primary"><Plus size={15}/> {editing ? "Save changes" : "Add competitor"}</button>
      </div>
    </form>

    <div className="space-y-4 border-t border-[var(--line)] pt-5">
      {draft.categories.map((category) => {
        const items = draft.competitors.filter((item) => item.categoryId === category.id);
        return <div key={category.id}>
          <h3 className="flex items-center gap-2 text-sm font-semibold normal-case"><span data-no-translate="true">{category.name}</span><span className="rounded-full bg-[var(--soft)] px-2.5 py-0.5 text-xs text-[var(--green)]">{`${items.length} / ${MAX_COMPETITORS_PER_CATEGORY}`}</span></h3>
          {items.length === 0 ? <p className="mt-2 text-sm text-[var(--muted-foreground)]">No competitors added yet</p> :
            <ul className="mt-2 max-h-72 divide-y divide-[var(--line)] overflow-y-auto rounded-xl border border-[var(--line)]">
              {items.map((item) => <li key={item.brand} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1" data-no-translate="true">
                  <p className="truncate text-sm font-semibold">{item.brand}</p>
                  <p className="truncate text-xs text-[var(--muted-foreground)]">{[...item.websites, ...item.aliases].join(" · ")}</p>
                </div>
                <button type="button" onClick={() => edit(item)} aria-label={"Edit " + item.brand} className="rounded-lg p-2 text-[var(--green)] hover:bg-[var(--soft)]"><Pencil size={15}/></button>
                <button type="button" onClick={() => remove(item)} aria-label={"Remove " + item.brand} className="rounded-lg p-2 text-[var(--danger)] hover:bg-[var(--soft)]"><Trash2 size={15}/></button>
              </li>)}
            </ul>}
        </div>;
      })}
    </div>
  </StepCard>;
}
