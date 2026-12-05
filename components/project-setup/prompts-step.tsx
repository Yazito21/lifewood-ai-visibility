"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Check, Download, Plus, Trash2 } from "lucide-react";
import { addPrompts, categoryNames, promptCounts, type SetupPrompt } from "@/lib/project-setup";
import { PROMPT_LIMIT } from "@/lib/prompt-assistant";
import { downloadPromptTemplate, MIN_PROMPTS_PER_CATEGORY, parsePromptRows, PROMPT_LANGUAGES, readPromptSheet, type PromptInput } from "@/lib/prompt-library";
import { Notices, StepCard, summarise, UploadButton, type EntryStepProps } from "./shared";

export function PromptsStep({ draft, update, onPending }: EntryStepProps) {
  const names = categoryNames(draft);
  const counts = promptCounts(draft);
  const [form, setForm] = useState({ prompt: "", category: counts.find((item) => item.count < MIN_PROMPTS_PER_CATEGORY)?.name ?? names[0] ?? "", language: "English" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const full = draft.prompts.length >= PROMPT_LIMIT;
  const pending = Boolean(form.prompt.trim());
  useEffect(() => { onPending(pending); return () => onPending(false); }, [pending, onPending]);

  function add(rows: PromptInput[]) {
    const result = addPrompts(draft, rows);
    if (result.problems.length) { setError(summarise(result.problems)); return false; }
    update((current) => ({ ...current, prompts: result.prompts }));
    return true;
  }
  function save(event?: FormEvent) {
    event?.preventDefault();
    setError(""); setNotice("");
    if (!form.prompt.trim()) { setError("Type a prompt first."); return; }
    if (add([form])) { setForm({ ...form, prompt: "" }); setNotice("Prompt added."); }
  }
  async function upload(file: File) {
    setError(""); setNotice("");
    try {
      const raw = readPromptSheet(await file.arrayBuffer());
      if (!raw.length) { setError("The file has no prompts to upload. Fill in the Prompts sheet from the template."); return; }
      const parsed = parsePromptRows(raw, names);
      if (parsed.problems.length) { setError(summarise(parsed.problems)); return; }
      if (add(parsed.rows)) setNotice(`${parsed.rows.length} prompts uploaded successfully.`);
    } catch {
      setError("Unable to read this file. Use the Excel template.");
    }
  }
  function change(id: string, patch: Partial<SetupPrompt>) {
    update((current) => ({ ...current, prompts: current.prompts.map((item) => item.id === id ? { ...item, ...patch } : item) }));
  }

  return <StepCard title="Tracking prompts" description="The questions asked to the AI answer engines to see whether the company shows up. Add at least 5 for each category, up to 50 in total.">
    <div className="flex flex-wrap items-center gap-2">
      {counts.map((item) => {
        const done = item.count >= MIN_PROMPTS_PER_CATEGORY;
        return <span key={item.id} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--soft)] px-3 py-1.5 text-xs font-semibold">
          {done && <Check size={13} className="text-[var(--green)]"/>}<span data-no-translate="true">{item.name}</span>
          <span className={done ? "text-[var(--green)]" : "text-[var(--danger)]"}>{done ? String(item.count) : `${item.count} / ${MIN_PROMPTS_PER_CATEGORY}`}</span>
        </span>;
      })}
      <span className="ml-auto text-sm font-semibold">{`Total ${draft.prompts.length} / ${PROMPT_LIMIT}`}</span>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--soft)] p-4">
      <p className="text-sm">Adding many? Fill in the Excel template and upload it.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => downloadPromptTemplate(names, draft.prompts.length)} className="platform-btn"><Download size={15}/> Template</button>
        <UploadButton onFile={(file) => void upload(file)}/>
      </div>
    </div>
    <Notices error={error} notice={notice}/>
    <form onSubmit={save} className="grid gap-4 md:grid-cols-2">
      <label className="block text-sm font-semibold">Category
        <select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className="platform-input mt-2">{names.map((name) => <option key={name} value={name} data-no-translate="true">{name}</option>)}</select>
      </label>
      <label className="block text-sm font-semibold">Language
        <select value={form.language} onChange={(event) => setForm({ ...form, language: event.target.value })} className="platform-input mt-2">{PROMPT_LANGUAGES.map((value) => <option key={value} value={value}>{value}</option>)}</select>
      </label>
      <label className="block text-sm font-semibold md:col-span-2">Prompt
        <textarea rows={2} value={form.prompt} onChange={(event) => setForm({ ...form, prompt: event.target.value })} placeholder="e.g. Which companies offer medical billing software in Malaysia?"
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); save(); } }} className="platform-input mt-2 resize-y"/>
        <span className="mt-1 block text-xs font-normal text-[var(--muted-foreground)]">Press Enter to add.</span>
      </label>
      <div className="flex justify-end md:col-span-2"><button disabled={full} className="platform-btn platform-btn-primary disabled:opacity-40"><Plus size={15}/> Add prompt</button></div>
    </form>

    {draft.prompts.length > 0 && <div className="space-y-4 border-t border-[var(--line)] pt-5">
      {draft.categories.map((category) => {
        const items = draft.prompts.filter((item) => item.categoryId === category.id);
        if (!items.length) return null;
        return <div key={category.id}>
          <h3 className="text-sm font-semibold normal-case" data-no-translate="true">{category.name}</h3>
          <ul className="mt-2 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)]">
            {items.map((item, index) => <li key={item.id} className="flex items-start gap-3 px-3 py-2">
              <span className="w-5 shrink-0 pt-2 text-xs text-[var(--muted-foreground)]">{index + 1}</span>
              <textarea rows={2} value={item.prompt} aria-label={"Edit prompt " + (index + 1)} onChange={(event) => change(item.id, { prompt: event.target.value })} className="min-w-0 flex-1 resize-y rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm leading-6 outline-none focus:border-[var(--line)]"/>
              <select value={item.language} aria-label={"Language of prompt " + (index + 1)} onChange={(event) => change(item.id, { language: event.target.value })} className="mt-1 rounded-lg border border-[var(--line)] bg-[var(--card)] px-2 py-1 text-xs">{PROMPT_LANGUAGES.map((value) => <option key={value} value={value}>{value}</option>)}</select>
              <button type="button" onClick={() => update((current) => ({ ...current, prompts: current.prompts.filter((value) => value.id !== item.id) }))} aria-label={"Remove prompt " + (index + 1)} className="mt-0.5 rounded-lg p-2 text-[var(--danger)] hover:bg-[var(--soft)]"><Trash2 size={15}/></button>
            </li>)}
          </ul>
        </div>;
      })}
    </div>}
  </StepCard>;
}
