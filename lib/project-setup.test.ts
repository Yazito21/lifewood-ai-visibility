import assert from "node:assert/strict";
import test from "node:test";
import { addCompetitors, addPrompts, emptyDraft, furthestStep, removeCategory, restoreDraft, setupPayload, stepProblems, type SetupDraft } from "./project-setup.ts";
import { parsePromptRows, promptWorkbook, readPromptSheet } from "./prompt-library.ts";
import * as XLSX from "xlsx";

function draft(): SetupDraft {
  return {
    ...emptyDraft(), brandName: "Acme", mainWebsite: "https://www.acme.com/about", otherWebsites: "acme.cn\nacme.com", aliases: "艾克美\nAcme Group\n",
    categories: [{ id: "a", name: "Skin" }, { id: "b", name: "Mind" }],
  };
}
const five = (category: string) => [1, 2, 3, 4, 5].map((n) => ({ prompt: `${category} question ${n}`, category, language: "English" }));
function complete() {
  const value = draft();
  value.prompts = addPrompts(value, [...five("Mind"), ...five("Skin")]).prompts;
  return value;
}

test("the brand step needs a name and valid websites", () => {
  assert.equal(stepProblems(emptyDraft(), 0).length, 2);
  assert.deepEqual(stepProblems(draft(), 0), []);
  assert.match(stepProblems({ ...draft(), otherWebsites: "not a site" }, 0)[0], /not a web address/);
});

test("categories are limited to five, named and unique", () => {
  assert.deepEqual(stepProblems(draft(), 1), []);
  const named = (...names: string[]) => ({ ...draft(), categories: names.map((name, index) => ({ id: String(index), name })) });
  assert.match(stepProblems(named("a", "b", "c", "d", "e", "f"), 1)[0], /at most 5/);
  assert.match(stepProblems(named("Skin", "skin"), 1)[0], /twice/);
  assert.match(stepProblems(named("Overall"), 1)[0], /combined results/);
  assert.match(stepProblems(named(""), 1)[0], /Name every category/);
});

test("competitors are optional, merged by name, and may not copy the tracked brand", () => {
  const value = draft();
  assert.deepEqual(stepProblems(value, 2), []);
  value.competitors = addCompetitors(value, [{ category: "Skin", brand: "Rival", aliases: [], websites: ["rival.com"] }]).competitors;
  const again = addCompetitors(value, [{ category: "Skin", brand: "rival", aliases: ["RV"], websites: ["rival.com"] }]);
  assert.deepEqual([again.added, again.updated, again.competitors.length], [0, 1, 1]);
  value.competitors = addCompetitors(value, [{ category: "Mind", brand: "Acme Group", aliases: [], websites: ["x.com"] }]).competitors;
  assert.match(stepProblems(value, 2)[0], /the company/);
});

test("every category needs five prompts, with fifty at most and no repeats", () => {
  const value = draft();
  assert.equal(stepProblems(value, 3).length, 2);
  assert.equal(furthestStep(value), 3);
  assert.deepEqual(stepProblems(complete(), 3), []);
  assert.match(addPrompts(complete(), [five("Skin")[0]]).problems[0], /more than once/);
  const many = Array.from({ length: 51 }, (_, n) => ({ prompt: "q" + n, category: "Skin", language: "English" }));
  assert.match(addPrompts(value, many).problems[0], /50 more fit/);
});

test("renaming a category keeps its entries; removing it drops them", () => {
  const value = complete();
  value.categories[0].name = "Skincare";
  assert.equal(setupPayload(value).prompts[0].category, "Skincare");
  assert.equal(removeCategory(value, "a").prompts.length, 5);
});

test("the payload fills Settings, Competitors and Prompts in category order", () => {
  const payload = setupPayload(complete());
  assert.deepEqual(payload.domains, ["acme.com", "acme.cn"]);
  assert.deepEqual(payload.terms, ["艾克美", "Acme Group"]);
  assert.deepEqual(payload.categories, ["Skin", "Mind"]);
  assert.equal(payload.prompts[0].category, "Skin");
  assert.equal(payload.tracking_location, "MY");
});

test("a saved draft is restored, and its step never skips incomplete work", () => {
  const restored = restoreDraft(JSON.stringify({ ...draft(), step: 4 }));
  assert.equal(restored?.step, 3);
  assert.equal(restoreDraft("{bad"), null);
  assert.equal(restoreDraft(JSON.stringify({ brandName: 1 })), null);
});

test("the prompt template round-trips and rejects its example row", () => {
  const buffer = XLSX.write(promptWorkbook(["Skin"], 0), { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const parsed = parsePromptRows(readPromptSheet(buffer), ["Skin"]);
  assert.match(parsed.problems[0], /example row/);
  assert.deepEqual(parsePromptRows([{ Prompt: "Best?", Category: "skin", Language: "chinese" }], ["Skin"]).rows, [{ prompt: "Best?", category: "Skin", language: "Chinese" }]);
});
