import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { competitorWorkbook, mergeCompetitors, overLimit, parseCompetitorRows, readCompetitorSheet } from "./competitors.ts";

const categories = ["Skin", "Mind"];
const own = { name: "Own Brand", domains: ["own.example"], terms: ["OwnCo"] };
const sheet = (rows: Array<Record<string, unknown>>) => parseCompetitorRows(rows, categories, own, []);

test("a valid row is read with tidy websites and lists", () => {
  const { rows, problems } = sheet([{ Category: "skin", Brand: "Rival", Aliases: "RivalCo; Rival Co", Website: "https://www.rival.example/page", "Other Websites": "rival.shop" }]);
  assert.deepEqual(problems, []);
  assert.deepEqual(rows, [{ category: "Skin", brand: "Rival", aliases: ["RivalCo", "Rival Co"], websites: ["rival.example", "rival.shop"] }]);
});

test("the Company column is read, and the older Brand column still works", () => {
  const fresh = sheet([{ Category: "Skin", Company: "Rival", Website: "rival.example" }]);
  const older = sheet([{ Category: "Skin", Brand: "Rival", Website: "rival.example" }, { Category: "Mind", "Brand Name": "Other", Website: "other.example" }]);
  assert.deepEqual(fresh.problems, []);
  assert.deepEqual(fresh.rows.map((row) => row.brand), ["Rival"]);
  assert.deepEqual(older.rows.map((row) => row.brand), ["Rival", "Other"]);
});

test("the competitor template names its column Company", () => {
  const book = competitorWorkbook(categories, []);
  const header = XLSX.utils.sheet_to_json<string[]>(book.Sheets.Competitors, { header: 1 })[0];
  assert.deepEqual(header, ["Category", "Company", "Aliases", "Website", "Other Websites"]);
});

test("an older registry workbook loses its tracked-brand rows and empty slots", () => {
  const result = sheet([
    { Category: "Skin", Brand: "Own Brand", Website: "own.example", Role: "tracked_brand" },
    { Category: "Skin", Brand: "", Role: "competitor" },
    { Category: "Skin", Brand: "Rival", Website: "rival.example", Role: "competitor" },
  ]);
  assert.equal(result.skippedOwn, 1);
  assert.deepEqual(result.rows.map((row) => row.brand), ["Rival"]);
  assert.deepEqual(result.problems, []);
});

test("rows that cannot be saved are named", () => {
  const { problems } = sheet([
    { Category: "Hair", Brand: "A", Website: "a.example" },
    { Category: "Skin", Brand: "B", Website: "" },
    { Category: "Skin", Brand: "ownco", Website: "c.example" },
    { Category: "Skin", Brand: "D", Website: "own.example" },
    { Category: "Skin", Brand: "E", Website: "e.example" },
    { Category: "Skin", Brand: "e", Website: "e.example" },
  ]);
  assert.equal(problems.length, 5);
});

test("a category cannot exceed 99 competitors, counting existing ones once", () => {
  const many = Array.from({ length: 99 }, (_, i) => ({ category: "Skin", brand: "B" + i, aliases: [], websites: ["b.example"] }));
  assert.deepEqual(overLimit(many, [many[0]]), []);
  assert.deepEqual(overLimit(many, [{ ...many[0], brand: "Extra" }]), [{ category: "Skin", count: 100 }]);
});

test("the exported workbook holds only competitors and reads back unchanged", () => {
  const rows = [{ category: "Mind", brand: "百度", aliases: ["Baidu"], websites: ["baidu.com", "baidu.cn"] }];
  const book = competitorWorkbook(categories, rows);
  assert.deepEqual(book.SheetNames, ["Competitors", "Instructions"]);
  const buffer = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  assert.deepEqual(parseCompetitorRows(readCompetitorSheet(buffer), categories, own, []).rows, rows);
});

test("a competitor shows the brand's names and websites together with the category's", () => {
  const [row] = mergeCompetitors(
    [{ id: "1", canonical_name: "Rival", aliases: ["R"], primary_website: "rival.example", additional_websites: null }],
    [{ category: "Skin", brand_id: "1", aliases: ["R", "RV"], websites: ["rival.shop"] }],
  );
  assert.deepEqual(row.aliases, ["R", "RV"]);
  assert.deepEqual(row.websites, ["rival.example", "rival.shop"]);
});
