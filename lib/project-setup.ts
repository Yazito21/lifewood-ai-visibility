import { normaliseBrandKey, normaliseWebsite } from "./brand-registry.ts";
import { competitorProblem, overLimit, MAX_COMPETITORS_PER_CATEGORY, type CompetitorInput, type OwnBrand } from "./competitors.ts";
import { defaultModels, modelOptions } from "./llm-providers.ts";
import { PROMPT_LIMIT } from "./prompt-assistant.ts";
import { MIN_PROMPTS_PER_CATEGORY, PROMPT_LANGUAGES, type PromptInput } from "./prompt-library.ts";

// The guided project setup: what the user has entered so far and whether each step is complete.
// Competitors and prompts point at a category's id, so renaming a category keeps them.

export const MAX_SETUP_CATEGORIES = 5;
export const SETUP_STEPS = ["Company", "Categories", "Competitors", "Prompts", "Final setup"] as const;

export type SetupCategory = { id: string; name: string };
export type SetupCompetitor = { categoryId: string; brand: string; aliases: string[]; websites: string[] };
export type SetupPrompt = { id: string; categoryId: string; prompt: string; language: string };

export type SetupDraft = {
  step: number;
  brandName: string;
  summary: string;
  mainWebsite: string;
  /** One per line, as on the Settings page. */
  aliases: string;
  otherWebsites: string;
  categories: SetupCategory[];
  competitors: SetupCompetitor[];
  prompts: SetupPrompt[];
  /** "GLOBAL" or a two-letter country code. */
  location: string;
  models: Record<string, string>;
};

export const newId = () => Math.random().toString(36).slice(2, 10);

export function emptyDraft(): SetupDraft {
  return {
    step: 0, brandName: "", summary: "", mainWebsite: "", aliases: "", otherWebsites: "",
    categories: [{ id: newId(), name: "" }], competitors: [], prompts: [],
    location: "MY", models: { ...defaultModels },
  };
}

const lines = (text: string) => [...new Set(text.split("\n").map((value) => value.trim()).filter(Boolean))];
const isWebsite = (site: string) => site.includes(".") && !/\s/.test(site);

export function ownBrand(draft: SetupDraft): OwnBrand {
  const domains = [draft.mainWebsite, ...lines(draft.otherWebsites)].map(normaliseWebsite).filter(Boolean);
  return { name: draft.brandName.trim(), domains: [...new Set(domains)], terms: lines(draft.aliases) };
}

export function categoryNames(draft: SetupDraft) {
  return draft.categories.map((category) => category.name.trim()).filter(Boolean);
}

const nameOf = (draft: SetupDraft, categoryId: string) => draft.categories.find((category) => category.id === categoryId)?.name.trim() ?? "";
const idOf = (draft: SetupDraft, name: string) => draft.categories.find((category) => category.name.trim() === name)?.id;

export function competitorInputs(draft: SetupDraft): CompetitorInput[] {
  return draft.competitors.map(({ categoryId, brand, aliases, websites }) => ({ category: nameOf(draft, categoryId), brand, aliases, websites }));
}

const competitorKey = (row: { categoryId: string; brand: string }) => row.categoryId + "\u0000" + normaliseBrandKey(row.brand);
const merged = (a: string[], b: string[]) => [...new Set([...a, ...b])];

/** Adds competitors. One already listed in the category gains the new aliases and websites. */
export function addCompetitors(draft: SetupDraft, rows: CompetitorInput[]) {
  const list = new Map(draft.competitors.map((row) => [competitorKey(row), row]));
  let added = 0;
  let updated = 0;
  for (const row of rows) {
    const categoryId = idOf(draft, row.category);
    if (!categoryId) continue;
    const next = { categoryId, brand: row.brand.trim(), aliases: row.aliases, websites: row.websites };
    const existing = list.get(competitorKey(next));
    if (!existing) { list.set(competitorKey(next), next); added++; continue; }
    const combined = { ...existing, aliases: merged(existing.aliases, next.aliases), websites: merged(existing.websites, next.websites) };
    if (combined.aliases.length !== existing.aliases.length || combined.websites.length !== existing.websites.length) updated++;
    list.set(competitorKey(next), combined);
  }
  return { competitors: [...list.values()], added, updated };
}

const promptKey = (text: string) => text.trim().replace(/\s+/g, " ").toLocaleLowerCase();

/** Adds prompts only if all of them fit and none repeats one already listed. */
export function addPrompts(draft: SetupDraft, rows: PromptInput[]): { prompts: SetupPrompt[]; problems: string[] } {
  const free = PROMPT_LIMIT - draft.prompts.length;
  if (rows.length > free) {
    return { prompts: draft.prompts, problems: [`You have ${draft.prompts.length} of ${PROMPT_LIMIT} prompts, so ${Math.max(0, free)} more fit, but this adds ${rows.length}.`] };
  }
  const seen = new Set(draft.prompts.map((item) => promptKey(item.prompt)));
  const problems: string[] = [];
  const added: SetupPrompt[] = [];
  for (const row of rows) {
    const categoryId = idOf(draft, row.category);
    if (!categoryId) { problems.push(`Category "${row.category}" is not one of your categories.`); continue; }
    if (seen.has(promptKey(row.prompt))) { problems.push(`"${row.prompt.trim()}" is listed more than once.`); continue; }
    seen.add(promptKey(row.prompt));
    added.push({ id: newId(), categoryId, prompt: row.prompt.trim(), language: row.language });
  }
  return { prompts: problems.length ? draft.prompts : [...draft.prompts, ...added], problems };
}

export function removeCategory(draft: SetupDraft, categoryId: string): SetupDraft {
  return {
    ...draft,
    categories: draft.categories.filter((category) => category.id !== categoryId),
    competitors: draft.competitors.filter((row) => row.categoryId !== categoryId),
    prompts: draft.prompts.filter((row) => row.categoryId !== categoryId),
  };
}

function brandProblems(draft: SetupDraft) {
  const problems: string[] = [];
  if (!normaliseBrandKey(draft.brandName)) problems.push("Enter the company name.");
  const main = normaliseWebsite(draft.mainWebsite);
  if (!main) problems.push("Enter the main website.");
  else if (!isWebsite(main)) problems.push(`"${draft.mainWebsite.trim()}" is not a web address.`);
  for (const site of lines(draft.otherWebsites)) {
    if (!isWebsite(normaliseWebsite(site))) problems.push(`"${site}" is not a web address.`);
  }
  return problems;
}

function categoryProblems(draft: SetupDraft) {
  const problems: string[] = [];
  if (!draft.categories.length) problems.push("Add at least one category.");
  if (draft.categories.length > MAX_SETUP_CATEGORIES) problems.push(`Use at most ${MAX_SETUP_CATEGORIES} categories.`);
  if (draft.categories.some((category) => !category.name.trim())) problems.push("Name every category, or remove the empty one.");
  const seen = new Set<string>();
  for (const name of categoryNames(draft)) {
    const key = name.toLocaleLowerCase();
    if (key === "overall") problems.push("\"Overall\" is used for the combined results, so a category cannot have that name.");
    if (seen.has(key)) problems.push(`"${name}" is listed twice.`);
    seen.add(key);
  }
  return problems;
}

function competitorProblems(draft: SetupDraft) {
  const names = categoryNames(draft);
  const own = ownBrand(draft);
  const rows = competitorInputs(draft);
  const problems = rows.flatMap((row) => {
    const problem = competitorProblem(row, names, own);
    return problem ? [`${row.brand}: ${problem}`] : [];
  });
  for (const item of overLimit([], rows)) problems.push(`"${item.category}" has ${item.count} competitors; the most allowed is ${MAX_COMPETITORS_PER_CATEGORY}.`);
  return problems;
}

export function promptCounts(draft: SetupDraft) {
  return draft.categories.map((category) => ({
    id: category.id, name: category.name.trim(), count: draft.prompts.filter((row) => row.categoryId === category.id).length,
  }));
}

function promptProblems(draft: SetupDraft) {
  const problems = promptCounts(draft).filter((item) => item.count < MIN_PROMPTS_PER_CATEGORY)
    .map((item) => `"${item.name}" needs ${MIN_PROMPTS_PER_CATEGORY - item.count} more (${item.count} of ${MIN_PROMPTS_PER_CATEGORY}).`);
  if (draft.prompts.length > PROMPT_LIMIT) problems.push(`Use at most ${PROMPT_LIMIT} prompts.`);
  if (draft.prompts.some((row) => !row.prompt.trim())) problems.push("A prompt is empty. Fill it in or remove it.");
  if (draft.prompts.some((row) => !PROMPT_LANGUAGES.includes(row.language))) problems.push("A prompt has an unsupported language.");
  if (new Set(draft.prompts.map((row) => promptKey(row.prompt))).size !== draft.prompts.length) problems.push("The same prompt is listed more than once.");
  return problems;
}

function finalProblems(draft: SetupDraft) {
  const problems: string[] = [];
  if (draft.location !== "GLOBAL" && !/^[A-Z]{2}$/.test(draft.location)) problems.push("Choose a tracking location.");
  if (Object.entries(draft.models).some(([provider, model]) => !modelOptions[provider]?.some((option) => option.value === model))) problems.push("Choose a model from the list.");
  return problems;
}

const checks = [brandProblems, categoryProblems, competitorProblems, promptProblems, finalProblems];

export function stepProblems(draft: SetupDraft, step: number): string[] {
  return checks[step]?.(draft) ?? [];
}

/** The furthest step that can be opened: every step before it is complete. */
export function furthestStep(draft: SetupDraft) {
  let step = 0;
  while (step < SETUP_STEPS.length - 1 && !stepProblems(draft, step).length) step++;
  return step;
}

/** What create_project_with_setup receives. API keys are not part of it; they go to llm-key-management. */
export function setupPayload(draft: SetupDraft) {
  const own = ownBrand(draft);
  const order = new Map(draft.categories.map((category, index) => [category.id, index]));
  return {
    brand_name: own.name,
    brand_description: draft.summary.trim(),
    domains: own.domains,
    terms: own.terms,
    categories: categoryNames(draft),
    competitors: competitorInputs(draft),
    prompts: [...draft.prompts].sort((a, b) => order.get(a.categoryId)! - order.get(b.categoryId)!)
      .map((row) => ({ prompt: row.prompt.trim(), category: nameOf(draft, row.categoryId), language: row.language })),
    tracking_location: draft.location,
  };
}

/** A draft saved in the browser, or null when it cannot be used. */
export function restoreDraft(text: string | null): SetupDraft | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<SetupDraft>;
    const base = emptyDraft();
    const strings = (["brandName", "summary", "mainWebsite", "aliases", "otherWebsites", "location"] as const).every((key) => typeof value[key] === "string");
    const lists = [value.categories, value.competitors, value.prompts].every((list) => Array.isArray(list) && list.every((item) => item && typeof item === "object"));
    if (!strings || !lists) return null;
    const draft = { ...base, ...value, models: { ...base.models, ...value.models } } as SetupDraft;
    draft.step = Math.min(Math.max(0, Number(draft.step) || 0), furthestStep(draft));
    return draft;
  } catch {
    return null;
  }
}
