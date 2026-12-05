"use client";
import { useState } from "react";
import { Eye, EyeOff, Search } from "lucide-react";
import { defaultModels, modelOptions, providers } from "@/lib/llm-providers";
import { categoryNames, ownBrand } from "@/lib/project-setup";
import { countryOptions, trackingLocationLabel } from "@/lib/tracking-locations";
import { hint, StepCard, type StepProps } from "./shared";

type Props = StepProps & { keys: Record<string, string>; setKeys: (keys: Record<string, string>) => void };

export function FinalStep({ draft, update, keys, setKeys }: Props) {
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const term = search.trim().toLocaleLowerCase();
  const locations = [{ value: "GLOBAL", label: "Global" }, ...countryOptions].filter((option) => !term || option.label.toLocaleLowerCase().includes(term));
  const own = ownBrand(draft);

  function engine([id, label]: readonly [string, string]) {
    return <div key={id} className="rounded-xl border border-[var(--line)] p-4">
      <h4 className="text-sm font-semibold">{label}</h4>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <label className="block text-xs font-semibold">Model
          <select value={draft.models[id] ?? defaultModels[id]} onChange={(event) => { const model = event.target.value; update((current) => ({ ...current, models: { ...current.models, [id]: model } })); }} className="platform-input mt-1 text-sm">
            {modelOptions[id].map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="block text-xs font-semibold">API key <span className="font-normal text-[var(--muted-foreground)]">(optional)</span>
          <span className="relative mt-1 block">
            <input type={shown[id] ? "text" : "password"} autoComplete="off" spellCheck={false} value={keys[id] ?? ""} onChange={(event) => setKeys({ ...keys, [id]: event.target.value })} placeholder="Paste API key" className="platform-input pr-10 text-sm"/>
            <button type="button" onClick={() => setShown({ ...shown, [id]: !shown[id] })} aria-label={shown[id] ? "Hide API key" : "Show API key"} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]">{shown[id] ? <EyeOff size={16}/> : <Eye size={16}/>}</button>
          </span>
        </label>
      </div>
    </div>;
  }

  const summary: [string, string, boolean][] = [
    ["Company", own.name, true],
    ["Websites", own.domains.join(", "), true],
    ["Aliases", own.terms.join(", ") || "—", true],
    ["Categories", categoryNames(draft).join(", "), true],
    ["Competitors", String(draft.competitors.length), true],
    ["Prompts", String(draft.prompts.length), true],
    ["Tracking location", trackingLocationLabel(draft.location), false],
  ];

  return <div className="space-y-6">
    <StepCard title="Tracking location" description="Choose one country, or Global, for this company's AI visibility tracking.">
      <p className="text-sm font-semibold">{`Selected: ${trackingLocationLabel(draft.location)}`}</p>
      <label className="flex items-center gap-2 platform-input"><Search size={16} className="text-[var(--muted-foreground)]" aria-hidden="true"/>
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search countries…" aria-label="Search countries" className="w-full bg-transparent text-sm outline-none"/>
      </label>
      <div className="max-h-56 overflow-y-auto rounded-xl border border-[var(--line)] p-2">
        {locations.map((option) => <label key={option.value} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-[var(--soft)]">
          <input type="radio" name="tracking-location" className="accent-[var(--green)]" checked={draft.location === option.value} onChange={() => update((current) => ({ ...current, location: option.value }))}/>
          <span>{option.label}</span>
        </label>)}
        {!locations.length && <p className="px-3 py-2 text-sm text-[var(--muted-foreground)]">No countries match your search.</p>}
      </div>
    </StepCard>

    <StepCard title="AI answer engines" description="Tracking currently runs on ChatGPT only and needs its API key. You can also add the key later in Settings.">
      {engine(providers[0])}
      <details className="rounded-xl border border-[var(--line)] p-4">
        <summary className="cursor-pointer text-sm font-semibold">Other engines (not used in tracking yet)</summary>
        <div className="mt-4 space-y-4">{providers.slice(1).map(engine)}</div>
      </details>
      <span className={hint}>API keys are sent only when you create the project and are never saved in this browser.</span>
    </StepCard>

    <StepCard title="Review" description="Check the details, then create the project. Everything can be changed later.">
      <dl className="divide-y divide-[var(--line)]">
        {summary.map(([label, value, own]) => <div key={label} className="grid gap-1 py-2.5 text-sm sm:grid-cols-[170px_1fr]">
          <dt className="font-semibold text-[var(--muted-foreground)]">{label}</dt><dd className="break-words" data-no-translate={own || undefined}>{value}</dd>
        </div>)}
      </dl>
    </StepCard>
  </div>;
}
