"use client";
import { hint, StepCard, type StepProps } from "./shared";

export function BrandStep({ draft, update }: StepProps) {
  const set = (key: "brandName" | "mainWebsite" | "aliases" | "otherWebsites" | "summary") =>
    (event: { target: { value: string } }) => { const value = event.target.value; update((current) => ({ ...current, [key]: value })); };
  return <StepCard title="The company" description="Tell us what to look for in AI answers. Companies that work in several language markets often have more than one name and website.">
    <div className="grid gap-5 md:grid-cols-2">
      <label className="block text-sm font-semibold">Company name
        <span className={hint}>The main name tracked for AI visibility.</span>
        <input autoFocus value={draft.brandName} onChange={set("brandName")} placeholder="e.g. Lifewood" className="platform-input mt-2"/>
      </label>
      <label className="block text-sm font-semibold">Main website
        <span className={hint}>Used to track citations of your own pages.</span>
        <input value={draft.mainWebsite} onChange={set("mainWebsite")} placeholder="e.g. lifewood.com" inputMode="url" className="platform-input mt-2"/>
      </label>
      <label className="block text-sm font-semibold">Aliases <span className="font-normal text-[var(--muted-foreground)]">(optional, one per line)</span>
        <span className={hint}>Other names for the company, including names in other languages. A mention of any of them counts.</span>
        <textarea rows={4} value={draft.aliases} onChange={set("aliases")} placeholder={"e.g. Lifewood Data Technology"} className="platform-input mt-2 resize-y"/>
      </label>
      <label className="block text-sm font-semibold">Other websites <span className="font-normal text-[var(--muted-foreground)]">(optional, one per line)</span>
        <span className={hint}>For example, sites for other markets. Citations of these also count as your own.</span>
        <textarea rows={4} value={draft.otherWebsites} onChange={set("otherWebsites")} placeholder="e.g. lifewood.ai" className="platform-input mt-2 resize-y"/>
      </label>
    </div>
    <label className="block text-sm font-semibold">Company summary <span className="font-normal text-[var(--muted-foreground)]">(optional)</span>
      <textarea rows={3} value={draft.summary} onChange={set("summary")} placeholder="Briefly describe the company and its services." className="platform-input mt-2 resize-y leading-6"/>
    </label>
  </StepCard>;
}
