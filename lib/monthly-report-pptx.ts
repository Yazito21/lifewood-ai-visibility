"use client";

import JSZip from "jszip";
import ExcelJS from "exceljs";
import type { ReportSnapshot } from "@/lib/report-types";

export type MonthlyReportContent = {
  preparedBy: string;
  preparedOn: string;
  projectName: string;
  summaryDone: string;
  summaryFocus: string;
  knowledgeAssets: string;
  progress: Record<string, string[]>;
  initiatives: { area: string; title: string; description: string }[];
  actions: { week: string; website: string; knowledge: string; branding: string; community: string; monitoring: string }[];
  targets: Record<string, { score: string }>;
  competitorAssets: Record<string, string>;
  competitorDetails: Record<string, { knowledgeAssets: string; knowledgeDescription: string; externalTotal: string; news: string; directories: string; websites: string; social: string }>;
  citationByCategory: Record<string, { citations: number; totalCitations?: number; pages: { url: string; frequency: number }[] }>;
};

const xmlEscape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function setTextInBlock(block: string, value: string) {
  let index = 0;
  const lines = value.split("\n");
  return block.replace(/(<a:t(?:\s+[^>]*)?>)([\s\S]*?)(<\/a:t>)/g, (_match, open, _old, close) => {
    const next = lines[index++] ?? "";
    return open + xmlEscape(next) + close;
  });
}

function setShapeText(xml: string, name: string, value: string, occurrence = 0) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const shapePattern = /<p:sp>[\s\S]*?<\/p:sp>/g;
  let seen = 0;
  return xml.replace(shapePattern, (block) => {
    if (!new RegExp('<p:cNvPr[^>]*name="' + escapedName + '"').test(block)) return block;
    if (seen++ !== occurrence) return block;
    return setTextInBlock(block, value);
  });
}


function setShapeBulletList(xml: string, name: string, items: string[]) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const shapePattern = /<p:sp>[\s\S]*?<\/p:sp>/g;
  return xml.replace(shapePattern, (block) => {
    if (!new RegExp('<p:cNvPr[^>]*name="' + escapedName + '"').test(block)) return block;
    const paragraphs = block.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? [];
    const textParagraphs = paragraphs.filter((paragraph) => /<a:t(?:\s+[^>]*)?>/.test(paragraph));
    if (!textParagraphs.length) return block;
    const template = textParagraphs[0];
    const nextParagraphs = (items.length ? items : [""]).map((item, index) => setTextInBlock(textParagraphs[index] ?? template, item));
    const first = block.indexOf(textParagraphs[0]);
    const lastParagraph = textParagraphs[textParagraphs.length - 1];
    const last = block.lastIndexOf(lastParagraph) + lastParagraph.length;
    return block.slice(0, first) + nextParagraphs.join("") + block.slice(last);
  });
}
function setShapeTextAll(xml: string, name: string, value: string) {
  for (let occurrence = 0; occurrence < 12; occurrence++) {
    const next = setShapeText(xml, name, value, occurrence);
    if (next === xml) break;
    xml = next;
  }
  return xml;
}


type ShapeGeometry = { x: number; y: number; width: number; height: number };

function findShapeBlock(xml: string, name: string, occurrence = 0) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let seen = 0;
  for (const match of xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
    const block = match[0];
    if (!new RegExp('<p:cNvPr[^>]*name="' + escaped + '"').test(block)) continue;
    if (seen++ === occurrence) return block;
  }
  throw new Error("PowerPoint template shape not found: " + name);
}

function nextShapeId(xml: string) {
  return Math.max(0, ...Array.from(xml.matchAll(/<p:cNvPr id="(\d+)"/g), (match) => Number(match[1]))) + 1;
}

function cloneShape(
  prototype: string,
  name: string,
  id: number,
  geometry: ShapeGeometry,
  text?: string,
  fontSize?: number,
) {
  const emu = (value: number) => String(Math.round(value * 914400));
  let block = prototype.replace(/<p:cNvPr id="\d+" name="[^"]*"/, '<p:cNvPr id="' + id + '" name="' + name.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '"');
  block = block.replace(/<a:xfrm([^>]*)>([\s\S]*?)<\/a:xfrm>/, (_match, attrs, inner) => {
    const positioned = inner
      .replace(/<a:off x="[^"]+" y="[^"]+"\s*\/>/, '<a:off x="' + emu(geometry.x) + '" y="' + emu(geometry.y) + '"/>')
      .replace(/<a:ext cx="[^"]+" cy="[^"]+"\s*\/>/, '<a:ext cx="' + emu(geometry.width) + '" cy="' + emu(geometry.height) + '"/>');
    return '<a:xfrm' + attrs + '>' + positioned + '</a:xfrm>';
  });
  if (text !== undefined) block = setTextInBlock(block, text);
  if (fontSize !== undefined) {
    block = block.replace(/<a:(rPr|defRPr|endParaRPr)\b([^>]*?)(\/?)>/g, (_match, tag, attrs, slash) => {
      const nextAttrs = /\bsz="\d+"/.test(attrs)
        ? attrs.replace(/\bsz="\d+"/, 'sz="' + fontSize + '"')
        : attrs + ' sz="' + fontSize + '"';
      return "<a:" + tag + nextAttrs + slash + ">";
    });
  }
  return block;
}

function removeNamedShapes(xml: string, names: string[]) {
  const nameSet = new Set(names);
  return xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (block) => {
    const name = block.match(/<p:cNvPr[^>]*name="([^"]*)"/)?.[1];
    return name && nameSet.has(name) ? "" : block;
  });
}

function appendShapes(xml: string, blocks: string[]) {
  return xml.replace("</p:spTree>", blocks.join("") + "</p:spTree>");
}

/**
 * Prints data notes in a small box under the named caption, using the caption's own style.
 * When there is no room below it, or its position comes from the layout, the notes join the caption text.
 */
export function addDataNotes(xml: string, captionName: string, caption: string, notes: string[]) {
  if (!notes.length) return xml;
  const text = "Data note: " + notes.join(" ");
  const block = findShapeBlock(xml, captionName);
  if (!block) return xml;
  const offset = block.match(/<a:off x="(\d+)" y="(\d+)"\s*\/>/);
  const extent = block.match(/<a:ext cx="(\d+)" cy="(\d+)"\s*\/>/);
  if (offset && extent) {
    const inches = (value: string) => Number(value) / 914400;
    const y = inches(offset[2]) + inches(extent[2]);
    const height = Math.min(7.45 - y, 0.6);
    if (height >= 0.35) {
      const geometry = { x: inches(offset[1]), y, width: inches(extent[1]), height };
      return appendShapes(xml, [cloneShape(block, "Data Note", nextShapeId(xml), geometry, text, 800)]);
    }
  }
  return setShapeText(xml, captionName, caption + " " + text);
}

function categoryShapeNames() {
  return ["Overall", "Skin", "Mind", "Longevity"].flatMap((key) => [
    "Card " + key, "Card Header " + key, "Card Title " + key,
    "Latest Label " + key, "Latest Value " + key, "Divider " + key,
    "Target Label " + key, "Target Value " + key, "Gap " + key,
  ]);
}

// Update only the KPI placeholders/value portions. Keeping the existing text runs
// intact preserves the template's wording, paragraph breaks, and character styling.
function updateMonthlyMetricText(
  xml: string,
  name: string,
  values: { change: string; peak: string; date: string },
  occurrence = 0,
) {
  const shapePattern = /<p:sp>[\s\S]*?<\/p:sp>/g;
  let seen = 0;
  return xml.replace(shapePattern, (block) => {
    if (!block.includes('name="' + name + '"')) return block;
    if (seen++ !== occurrence) return block;
    const hasChangePlaceholder = /\[Change\]/i.test(block);
    const hasPeakPlaceholder = /\[Peak Score\]/i.test(block);
    const hasDatePlaceholder = /\[date\]/i.test(block);
    return block.replace(/(<a:t(?:\s+[^>]*)?>)([\s\S]*?)(<\/a:t>)/g, (_match, open, rawText, close) => {
      const decoded = String(rawText)
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
      let next = decoded
        .replace(/\[Change\]/gi, values.change)
        .replace(/\[Peak Score\]/gi, values.peak)
        .replace(/\[date\]/gi, values.date);
      // Backward compatibility for older templates with complete literal value runs.
      // If a placeholder is split into its own run, leave the adjacent label run alone.
      if (!hasChangePlaceholder && /Change vs start of month:/i.test(next)) {
        next = next.replace(/(Change vs start of month:\s*).*/i, "$1" + values.change);
      }
      if (!hasPeakPlaceholder && !hasDatePlaceholder && /Peak Score:/i.test(next)) {
        next = next.replace(/(Peak Score:\s*).*/i, "$1" + values.peak + " on " + values.date);
      }
      return open + xmlEscape(next) + close;
    });
  });
}
function setTable(xml: string, rows: string[][]) {
  return xml.replace(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g, (frame) => {
    if (!/<p:cNvPr[^>]*name="Table 0"/.test(frame)) return frame;
    let rowIndex = 0;
    return frame.replace(/<a:tr[\s\S]*?<\/a:tr>/g, (row) => {
      const values = rows[rowIndex++] ?? [];
      let colIndex = 0;
      return row.replace(/<a:tc>[\s\S]*?<\/a:tc>/g, (cell) => {
        const value = values[colIndex++];
        return value === undefined ? cell : setTextInBlock(cell, value);
      });
    });
  });
}

function replaceCachePoints(cache: string, values: (string | number)[]) {
  const tag = cache.match(/^<c:(numCache|strCache)>/)?.[1];
  if (!tag) return cache;
  const formatCode = cache.match(/<c:formatCode>[\s\S]*?<\/c:formatCode>/)?.[0] ?? "";
  const points = values.map((value, index) =>
    '<c:pt idx="' + index + '"><c:v>' + (typeof value === "number" ? String(Number.isFinite(value) ? value : 0) : xmlEscape(value)) + '</c:v></c:pt>',
  ).join("");
  return '<c:' + tag + '>' + formatCode + '<c:ptCount val="' + values.length + '"/>' + points + '</c:' + tag + '>';
}

function updateSeriesChartCache(xml: string, seriesIndex: number, values: number[], labels: string[]) {
  let currentSeries = 0;
  return xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (series) => {
    if (currentSeries++ !== seriesIndex) return series;
    let stringCacheIndex = 0;
    series = series.replace(/<c:strCache>[\s\S]*?<\/c:strCache>/g, (cache) => {
      const index = stringCacheIndex++;
      return index === 1 ? replaceCachePoints(cache, labels) : cache;
    });
    let numericCacheUpdated = false;
    series = series.replace(/<c:numCache>[\s\S]*?<\/c:numCache>/g, (cache) => {
      if (numericCacheUpdated) return cache;
      numericCacheUpdated = true;
      return replaceCachePoints(cache, values);
    });
    return series;
  });
}

const dateLabel = (value: string) => new Date(value + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const pct = (value: number | null | undefined) => value == null ? "N/A" : value.toFixed(1) + "%";
const fmt = (value: number | null | undefined) => value == null ? "N/A" : value.toLocaleString("en-MY");
const periodLabel = (snapshot: ReportSnapshot) => {
  const startMonth = snapshot.period.start.slice(0, 7);
  const endMonth = snapshot.period.end.slice(0, 7);
  if (startMonth === endMonth) return new Date(snapshot.period.start + "T00:00:00").toLocaleDateString("en-GB", { month: "long" });
  return dateLabel(snapshot.period.start) + " to " + dateLabel(snapshot.period.end);
};
const nextMonthLabel = (snapshot: ReportSnapshot) => {
  const [year, month] = snapshot.period.end.slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(year, month, 1)).toLocaleDateString("en-GB", { month: "long" });
};
const compactNumber = (value: number) => value.toLocaleString("en-MY");
const formatSignedPercent = (value: number) => {
  const rounded = Number(value.toFixed(1));
  return (rounded > 0 ? "+" : "") + String(rounded) + "%";
};
const changeAndPeak = (series: { date: string; score: number | null }[]) => {
  const valid = series.filter((point): point is { date: string; score: number } => point.score !== null).sort((a, b) => a.date.localeCompare(b.date));
  if (!valid.length) return { change: "N/A", peak: "N/A", date: "N/A" };
  const first = valid[0];
  const last = valid[valid.length - 1];
  const peak = valid.reduce((best, point) => point.score > best.score ? point : best, first);
  return {
    change: formatSignedPercent(last.score - first.score),
    peak: pct(peak.score),
    date: dateLabel(peak.date),
  };
};
const numericCount = (value: string | undefined) => {
  if (!value?.trim()) return null;
  const parsed = Number(value.replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : null;
};
const compareToCompetitor = (brandValue: number | null, competitorValue: number | null, competitorName: string) => {
  if (brandValue === null || competitorValue === null) return "Comparison unavailable";
  const delta = brandValue - competitorValue;
  return (delta > 0 ? "+" : "") + compactNumber(delta) + " vs " + competitorName + " (top competitor)";
};

export async function generateMonthlyReportPptx(
  templateUrl: string,
  snapshot: ReportSnapshot,
  content: MonthlyReportContent,
  brandLogoUrl?: string,
) {
  const response = await fetch(templateUrl);
  if (!response.ok) throw new Error("The PowerPoint template could not be downloaded from platform storage.");
  const zip = await JSZip.loadAsync(await response.arrayBuffer());
  if (brandLogoUrl) {
    try {
      const logoResponse = await fetch(brandLogoUrl, { cache: "no-store" });
      if (logoResponse.ok) {
        const source = await logoResponse.blob();
        const bitmap = await createImageBitmap(source);
        const canvas = document.createElement("canvas");
        canvas.width = 2104; canvas.height = 285;
        const context = canvas.getContext("2d");
        if (context) {
          const scale = Math.min((canvas.width - 40) / bitmap.width, (canvas.height - 20) / bitmap.height);
          const width = bitmap.width * scale;
          const height = bitmap.height * scale;
          context.drawImage(bitmap, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
          const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Logo conversion failed")), "image/png"));
          zip.file("ppt/media/image3.png", await png.arrayBuffer());
        }
        bitmap.close();
      }
    } catch (error) { console.warn("Company logo could not be embedded in the report:", error); }
  }
  const categories = snapshot.brand.categories;
  const categoryScores = categories.map((name) => snapshot.byCategory.find((row) => row.category === name)?.visibilityScore ?? null);
  const trend = snapshot.trend;
  const labels = trend.map((row) => dateLabel(row.date));
  const values = trend.map((row) => Number(row.score ?? 0));
  const targetValue = Number(content.targets.Overall?.score || 0);

  const editSlide = async (number: number, edit: (xml: string) => string) => {
    const file = zip.file("ppt/slides/slide" + number + ".xml");
    if (!file) return;
    zip.file("ppt/slides/slide" + number + ".xml", edit(await file.async("string")));
  };

  await editSlide(1, (xml) => {
    xml = setShapeText(xml, "Text 1", snapshot.brand.name);
    xml = setShapeText(xml, "Text 3", periodLabel(snapshot) + " Report");
    return setShapeText(xml, "Text 4", "Prepared by " + (content.preparedBy || "Platform User") + " on " + dateLabel(content.preparedOn || snapshot.period.end) + " as part of the SEO/GEO project operations for " + snapshot.brand.name + ".");
  });

  const visibilityCompetitor = snapshot.competitors
    .filter((row) => !row.isTracked && row.visibilityScore !== null)
    .sort((a, b) => (b.visibilityScore ?? -Infinity) - (a.visibilityScore ?? -Infinity))[0] ?? null;
  const trackedCitationCount = Object.values(content.citationByCategory ?? {}).reduce((sum, item) => sum + Number(item.citations || 0), 0);
  const competitorCitationCount = visibilityCompetitor?.citations ?? null;
  const citationComparison = compareToCompetitor(trackedCitationCount, competitorCitationCount, visibilityCompetitor?.name ?? "N/A");
  const trackedKnowledgeCount = numericCount(content.knowledgeAssets);
  const competitorKnowledgeCount = visibilityCompetitor ? numericCount(content.competitorDetails?.[visibilityCompetitor.name]?.knowledgeAssets) : null;
  const knowledgeComparison = compareToCompetitor(trackedKnowledgeCount, competitorKnowledgeCount, visibilityCompetitor?.name ?? "N/A");
  const visibilityChangeAndPeak = changeAndPeak(snapshot.trend ?? []);
  const shareOfVoiceChangeAndPeak = changeAndPeak(snapshot.shareOfVoiceTrend ?? []);

  await editSlide(2, (xml) => {
    xml = setShapeText(xml, "Text 6", pct(snapshot.overall.visibilityScore), 0);
    xml = updateMonthlyMetricText(xml, "Text 8", visibilityChangeAndPeak, 0);
    xml = setShapeText(xml, "Text 18", pct(snapshot.overall.shareOfVoice), 0);
    xml = updateMonthlyMetricText(xml, "Text 20", shareOfVoiceChangeAndPeak, 0);
    xml = setShapeText(xml, "Text 6", fmt(trackedCitationCount), 1);
    xml = setShapeText(xml, "Text 8", citationComparison, 1);
    xml = setShapeText(xml, "Text 18", content.knowledgeAssets || "N/A", 1);
    xml = setShapeText(xml, "Text 20", knowledgeComparison, 1);
    xml = setShapeText(xml, "Text 23", "Improvements made in " + periodLabel(snapshot));
    xml = setShapeText(xml, "Text 24", content.summaryDone || "Progress summary to be completed");
    xml = setShapeText(xml, "Text 27", "Where to focus in " + nextMonthLabel(snapshot));
    return setShapeText(xml, "Text 28", content.summaryFocus || "Priorities to be completed");
  });

  await editSlide(3, (xml) => {
    xml = setShapeText(xml, "Text 6", "Daily Visibility Score, " + dateLabel(snapshot.period.start) + " to " + dateLabel(snapshot.period.end));
    const chartCaption = "Visibility Score: the percentage of benchmark questions that mentions " + snapshot.brand.name + " in its answer. A higher score means AI recommends the company more often.";
    xml = setShapeText(xml, "Chart Caption", chartCaption);
    xml = addDataNotes(xml, "Chart Caption", chartCaption, snapshot.dataNotes ?? []);

    // Rebuild the right-hand score-card rail from the template's own card shapes.
    // This keeps the original fills, borders, typography and rounded-card styling,
    // while making the number and vertical spacing of cards data-driven.
    const overallBg = findShapeBlock(xml, "Shape 8");
    const categoryBg = findShapeBlock(xml, "Shape 12");
    const overallLabel = findShapeBlock(xml, "Text 9");
    const categoryLabel = findShapeBlock(xml, "Text 13");
    const overallValue = findShapeBlock(xml, "Text 10");
    const categoryValue = findShapeBlock(xml, "Text 14");
    const oldNames = ["Shape 8", "Shape 12", "Shape 16", "Shape 20", "Text 9", "Text 13", "Text 17", "Text 21", "Text 10", "Text 14", "Text 18", "Text 22"];
    xml = removeNamedShapes(xml, oldNames);

    const cardCount = categories.length + 1;
    const railX = 9.3;
    const railY = 1.35;
    const railWidth = 3.43;
    const railHeight = 5.4;
    const gap = cardCount > 1 ? Math.min(0.1, 0.5 / (cardCount - 1)) : 0;
    const cardHeight = (railHeight - gap * (cardCount - 1)) / cardCount;
    let id = nextShapeId(xml);
    const backgrounds: string[] = [];
    const foregrounds: string[] = [];

    const cards = [
      { title: "Latest Overall Score", score: pct(snapshot.overall.visibilityScore), overall: true },
      ...categories.map((category, index) => ({
        title: "Latest Score for " + category,
        score: pct(categoryScores[index]),
        overall: false,
      })),
    ];

    cards.forEach((card, index) => {
      const y = railY + index * (cardHeight + gap);
      const bgPrototype = card.overall ? overallBg : categoryBg;
      const labelPrototype = card.overall ? overallLabel : categoryLabel;
      const valuePrototype = card.overall ? overallValue : categoryValue;
      const key = card.overall ? "Overall" : "Category " + index;
      backgrounds.push(cloneShape(bgPrototype, "Dynamic Score Card " + key, id++, { x: railX, y, width: railWidth, height: cardHeight }));
      const labelFont = cardCount >= 6 ? 1050 : cardCount >= 5 ? 1150 : 1350;
      const valueFont = cardCount >= 6 ? 1900 : cardCount >= 5 ? 2200 : 2600;
      foregrounds.push(cloneShape(labelPrototype, "Dynamic Score Label " + key, id++, { x: railX + 0.25, y: y + 0.07, width: 2.93, height: cardHeight * 0.49 }, card.title, labelFont));
      foregrounds.push(cloneShape(valuePrototype, "Dynamic Score Value " + key, id++, { x: railX + 0.25, y: y + cardHeight * 0.59, width: 2.93, height: cardHeight * 0.34 }, card.score, valueFont));
    });

    xml = appendShapes(xml, [...backgrounds, ...foregrounds]);
    return xml.replace(/\[AI platform\]/g, "AI platforms").replace(/\[region\]/g, snapshot.location);
  });

  await editSlide(4, (xml) => {
    const brandRow = snapshot.competitors.find((c) => c.isTracked) ?? null;
    const competitors = snapshot.competitors.filter((c) => !c.isTracked).slice(0, 3);
    const headers = ["Category", snapshot.brand.name, ...competitors.map((c) => c.name)];
    while (headers.length < 5) headers.push("Not tracked");
    const rows = [headers];
    const manual = (c: typeof competitors[number] | null) => c ? (content.competitorDetails?.[c.name] ?? { knowledgeAssets: "", knowledgeDescription: "", externalTotal: "", news: "", directories: "", websites: "", social: "" }) : null;
    const metrics: [string, (c: typeof competitors[number] | null, i: number) => string][] = [
      ["Latest Visibility Score", (c) => pct(c?.visibilityScore)],
      ["Latest Share of Voice Score", (c) => pct(c?.shareOfVoice)],
      ["Latest Number of Citations", (c) => fmt(c?.citations)],
      ["Number of Knowledge Assets", (c) => { const d = manual(c); return d ? (d.knowledgeAssets || "—") + (d.knowledgeDescription ? "\\n" + d.knowledgeDescription : "") : "—"; }],
      ["Number of External Presence", (c) => {
        const d = manual(c);
        return d ? (d.externalTotal || "—") + "\n" + (d.news || "—") + " news · " + (d.directories || "—") + " directories / websites · " + (d.websites || "—") + " websites · " + (d.social || "—") + " social media" : "—";
      }],
    ];
    for (const [label, fn] of metrics) {
      const row = [label, fn(brandRow, -1), ...competitors.map((c, i) => fn(c, i))];
      while (row.length < 5) row.push("N/A");
      rows.push(row);
    }
    xml = setTable(xml, rows);
    const auditDate = dateLabel(snapshot.period.end);
    const caption = "Visibility, share of voice and citations: latest run on " + auditDate + ". Knowledge assets and external presence checked on each website and the open web on " + auditDate + "; external presence is a best-effort count.";
    xml = setShapeText(xml, "Text 5", caption);
    return xml.replace(/\[AI platform\]/g, "AI platforms").replace(/\[region\]/g, snapshot.location).replace(/\[date\]/g, auditDate);
  });

  await editSlide(5, (xml) => {
    const citationEntries = categories.map(category => [category, content.citationByCategory?.[category] ?? { citations: 0, totalCitations: 0, pages: [] }] as const);
    const totalBrandCitations = citationEntries.reduce((sum, [, item]) => sum + Number(item.citations || 0), 0);
    const hasAllCitationTotals = citationEntries.every(([, item]) => typeof item.totalCitations === "number");
    const totalAllCitations = hasAllCitationTotals ? citationEntries.reduce((sum, [, item]) => sum + Number(item.totalCitations || 0), 0) : null;
    const everyPage = citationEntries.flatMap(([category, item]) => item.pages.map((page) => ({ ...page, category })));
    const allPages = [...everyPage].sort((a, b) => b.frequency - a.frequency).slice(0, 5);
    const distinctPages = new Set(everyPage.map(page => page.url)).size;
    const brandWebsite = (() => { try { const website = snapshot.brand.website || ""; return new URL(website.includes("://") ? website : "https://" + website).hostname.toLowerCase().replace(/^www\./, "") || snapshot.brand.name; } catch { return snapshot.brand.name; } })();
    xml = setShapeText(xml, "Text 6", fmt(totalBrandCitations));
    xml = setShapeText(xml, "Text 7", "times AI platforms cited " + brandWebsite);
    xml = setShapeText(xml, "Text 8", dateLabel(snapshot.period.start) + " to " + dateLabel(snapshot.period.end));
    const brandShareOfAllCitations = totalAllCitations !== null && totalAllCitations > 0 ? totalBrandCitations / totalAllCitations * 100 : null;
    xml = setShapeText(xml, "Text 10", pct(brandShareOfAllCitations));
    xml = setShapeText(xml, "Text 11", "of all " + fmt(totalAllCitations) + " citations");
    xml = setShapeText(xml, "Text 12", citationComparison);
    const topCategory = [...citationEntries].sort((a,b)=>b[1].citations-a[1].citations)[0] ?? null;
    const topCategoryShare = totalBrandCitations > 0 && topCategory ? topCategory[1].citations / totalBrandCitations * 100 : null;
    xml = setShapeText(xml, "Text 14", pct(topCategoryShare));
    xml = setShapeText(xml, "Text 15", "of company citations come from " + (topCategory?.[0] ?? "N/A") + " pages");
    xml = setShapeText(xml, "Text 16", fmt(distinctPages) + " of the company’s pages were cited at least once");
    xml = setShapeText(xml, "Text 18", "Share of citations pointing to " + brandWebsite);
    xml = setShapeText(xml, "Text 19", citationEntries.map(([name, item]) => name + " " + fmt(item.citations) + "/" + fmt(item.totalCitations ?? null)).join(" · "));
    return setTable(xml, [["Page", "Category", "Citations"], ...Array.from({ length: 5 }, (_, i) => {
      const page = allPages[i];
      return page ? [page.url, page.category, fmt(page.frequency)] : ["—", "—", "—"];
    })]);
  });

  await editSlide(6, (xml) => {
    const areaNames = ["Website Content and Structure", "Knowledge Assets and Resources", "Branding and Authority", "Community Engagement", "Monitoring and Research"];
    const headerNames = ["Text 7", "Text 11", "Text 15", "Text 19", "Text 23"];
    const bodyNames = ["Text 8", "Text 12", "Text 16", "Text 20", "Text 24"];
    areaNames.forEach((area, i) => {
      xml = setShapeText(xml, headerNames[i], area);
      xml = setShapeText(xml, bodyNames[i], (content.progress[area] || []).filter(Boolean).join("\n"));
    });
    return xml;
  });

  await editSlide(7, (xml) => {
    const titleNames = ["Text 8", "Text 13", "Text 18", "Text 23", "Text 28", "Text 33"];
    const descriptionNames = ["Text 9", "Text 14", "Text 19", "Text 24", "Text 29", "Text 34"];
    const areaNames = ["Text 7", "Text 12", "Text 17", "Text 22", "Text 32", "Text 32"];
    content.initiatives.slice(0, 6).forEach((item, i) => {
      xml = setShapeText(xml, titleNames[i], item.title || "");
      xml = setShapeText(xml, descriptionNames[i], item.description || "");
      xml = setShapeText(xml, areaNames[i], item.area || ["Website","Website","Knowledge","Branding","Community","Monitoring"][i], i === 5 ? 1 : 0);
    });
    return xml;
  });

  await editSlide(8, (xml) => {
    const rows = [["Timing", "Focus"], ...Array.from({ length: 5 }, (_, i) => {
      const action = content.actions[i];
      if (!action) return ["—", "No action plan entered"];
      const lines = [
        action.website && "Website: " + action.website,
        action.knowledge && "Knowledge: " + action.knowledge,
        action.branding && "Branding: " + action.branding,
        action.community && "Community: " + action.community,
        action.monitoring && "Monitoring: " + action.monitoring,
      ].filter(Boolean);
      return [action.week, lines.join("\n") || "Action plan to be completed"];
    })];
    return setTable(xml, rows).replace(/\[next month\]/gi, nextMonthLabel(snapshot));
  });

  await editSlide(9, (xml) => {
    const prototypes = {
      card: findShapeBlock(xml, "Card Overall"),
      header: findShapeBlock(xml, "Card Header Overall"),
      title: findShapeBlock(xml, "Card Title Overall"),
      latestLabel: findShapeBlock(xml, "Latest Label Overall"),
      latestValue: findShapeBlock(xml, "Latest Value Overall"),
      divider: findShapeBlock(xml, "Divider Overall"),
      targetLabel: findShapeBlock(xml, "Target Label Overall"),
      targetValue: findShapeBlock(xml, "Target Value Overall"),
      gap: findShapeBlock(xml, "Gap Overall"),
    };
    xml = removeNamedShapes(xml, categoryShapeNames());

    // Keep exactly two rows. The number of columns grows with the number of
    // cards, so 5 cards become 3 on row one and 2 on row two, for example.
    const cards = [
      { category: "Overall", latest: snapshot.overall.visibilityScore },
      ...categories.map((category, index) => ({ category, latest: categoryScores[index] })),
    ];
    const columns = Math.ceil(cards.length / 2);
    const slideLeft = 0.6;
    const slideWidth = 12.13;
    const columnGap = 0.25;
    const cardWidth = (slideWidth - columnGap * (columns - 1)) / columns;
    const cardHeight = 2.38;
    const rowGap = 0.25;
    const firstY = 1.35;
    let id = nextShapeId(xml);
    const blocks: string[] = [];

    cards.forEach((card, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const x = slideLeft + column * (cardWidth + columnGap);
      const y = firstY + row * (cardHeight + rowGap);
      const innerPad = Math.min(0.22, cardWidth * 0.055);
      const innerWidth = cardWidth - innerPad * 2;
      const halfWidth = innerWidth / 2 - 0.12;
      const dividerX = x + cardWidth / 2;
      const targetX = dividerX + 0.2;
      const targetWidth = Math.max(0.8, x + cardWidth - innerPad - targetX);
      const target = Number(content.targets[card.category]?.score || 0);
      const gap = target && card.latest != null ? (target - card.latest).toFixed(1) : "N/A";
      const key = card.category === "Overall" ? "Overall" : "Category " + (index);
      const titleSize = columns >= 4 ? 1300 : columns === 3 ? 1550 : 1900;
      const valueSize = columns >= 4 ? 1700 : columns === 3 ? 2050 : 2700;

      blocks.push(cloneShape(prototypes.card, "Card " + key, id++, { x, y, width: cardWidth, height: cardHeight }));
      blocks.push(cloneShape(prototypes.header, "Card Header " + key, id++, { x, y, width: cardWidth, height: 0.6 }));
      blocks.push(cloneShape(prototypes.title, "Card Title " + key, id++, { x: x + innerPad, y, width: innerWidth, height: 0.6 }, card.category, titleSize));
      blocks.push(cloneShape(prototypes.latestLabel, "Latest Label " + key, id++, { x: x + innerPad, y: y + 0.82, width: halfWidth, height: 0.3 }, "Latest score", 1150));
      blocks.push(cloneShape(prototypes.latestValue, "Latest Value " + key, id++, { x: x + innerPad, y: y + 1.15, width: halfWidth, height: 0.7 }, pct(card.latest), valueSize));
      blocks.push(cloneShape(prototypes.divider, "Divider " + key, id++, { x: dividerX, y: y + 0.83, width: 0.01, height: 1.04 }));
      blocks.push(cloneShape(prototypes.targetLabel, "Target Label " + key, id++, { x: targetX, y: y + 0.82, width: targetWidth, height: 0.3 }, "Target score", 1150));
      blocks.push(cloneShape(prototypes.targetValue, "Target Value " + key, id++, { x: targetX, y: y + 1.11, width: targetWidth, height: 0.81 }, target ? target.toFixed(1) + "%" : "Not set", valueSize));
      blocks.push(cloneShape(prototypes.gap, "Gap " + key, id++, { x: x + innerPad, y: y + 1.95, width: innerWidth, height: 0.3 }, gap === "N/A" ? "Target not set" : (Number(gap) >= 0 ? "+" : "") + gap + " pts to target", 1000));
    });

    // Put the generated cards before the slide's final caption, above the footer.
    xml = xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (block) => {
      const name = block.match(/<p:cNvPr[^>]*name="([^"]*)"/)?.[1];
      if (name === "Text 45") return blocks.join("") + block;
      return block;
    });
    return xml.replace(/\[next month\]/gi, nextMonthLabel(snapshot)).replace(/\[AI platform\]/g, "AI platforms").replace(/\[region\]/g, snapshot.location).replace(/\[date\]/g, dateLabel(snapshot.period.end)).replace(/\[benchmark description\]/g, "configured benchmark prompts and tracked competitors");
  });

  // Update the embedded Excel workbooks as well as the chart caches. PowerPoint
  // uses both sources; changing only cached XML values can leave charts blank.
  const chart1WorkbookFile = zip.file("ppt/embeddings/Microsoft_Excel_Worksheet.xlsx");
  if (chart1WorkbookFile) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await chart1WorkbookFile.async("arraybuffer"));
    const sheet = workbook.getWorksheet("Sheet1");
    if (sheet) {
      sheet.getCell("B1").value = "Visibility score (%)";
      sheet.getCell("C1").value = "Next Target (" + targetValue + "%)";
      for (let i = 0; i < 59; i++) {
        const row = i + 2;
        const point = trend[i];
        sheet.getCell("A" + row).value = point ? dateLabel(point.date) : null;
        sheet.getCell("B" + row).value = point?.score ?? null;
        sheet.getCell("C" + row).value = point ? targetValue : null;
      }
    }
    zip.file("ppt/embeddings/Microsoft_Excel_Worksheet.xlsx", await workbook.xlsx.writeBuffer());
  }

  const chart1 = zip.file("ppt/charts/chart1.xml");
  if (chart1) {
    let xml = await chart1.async("string");
    const chartLabels = labels.slice(0, 59);
    xml = updateSeriesChartCache(xml, 0, values.slice(0, 59), chartLabels);
    xml = updateSeriesChartCache(xml, 1, values.slice(0, 59).map(() => targetValue), chartLabels);
    const highestChartValue = Math.max(targetValue, ...values, 0);
    const axisMax = highestChartValue <= 30 ? 30 : Math.ceil((highestChartValue + 1) / 10) * 10;
    xml = xml
      .replace(/<c:max val="[^"]*"\/>/, '<c:max val="' + axisMax + '" />')
      .replace(/<c:majorUnit val="[^"]*"\/>/, '<c:majorUnit val="' + (axisMax > 40 ? 10 : 5) + '" />')
      .replace(/Sheet1!\$A\$2:\$A\$60/g, "Sheet1!$A$2:$A$" + Math.max(2, chartLabels.length + 1))
      .replace(/Sheet1!\$B\$2:\$B\$60/g, "Sheet1!$B$2:$B$" + Math.max(2, chartLabels.length + 1))
      .replace(/Sheet1!\$C\$2:\$C\$60/g, "Sheet1!$C$2:$C$" + Math.max(2, chartLabels.length + 1))
      .replace(/\[XX\]/g, String(targetValue));
    zip.file("ppt/charts/chart1.xml", xml);
  }

  const chart2WorkbookFile = zip.file("ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx");
  const citationEntries = categories.map((category) => [category, content.citationByCategory?.[category] ?? { citations: 0, totalCitations: 0, pages: [] }] as const);
  const citationTotal = citationEntries.reduce((sum, [, item]) => sum + item.citations, 0);
  const categoryShares = citationEntries.map(([, item]) => citationTotal ? item.citations / citationTotal * 100 : 0);
  const citationLabels = citationEntries.map(([category]) => category);
  if (chart2WorkbookFile) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await chart2WorkbookFile.async("arraybuffer"));
    const sheet = workbook.getWorksheet("Sheet1");
    if (sheet) {
      sheet.getCell("B1").value = "Company share";
      for (let i = 0; i < Math.max(3, citationLabels.length); i++) {
        const row = i + 2;
        sheet.getCell("A" + row).value = citationLabels[i] ?? null;
        sheet.getCell("B" + row).value = categoryShares[i] ?? null;
      }
    }
    zip.file("ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx", await workbook.xlsx.writeBuffer());
  }

  const chart2 = zip.file("ppt/charts/chart2.xml");
  if (chart2) {
    let xml = await chart2.async("string");
    xml = updateSeriesChartCache(xml, 0, categoryShares, citationLabels)
      .replace(/Sheet1!\$A\$2:\$A\$4/g, "Sheet1!$A$2:$A$" + Math.max(2, citationLabels.length + 1))
      .replace(/Sheet1!\$B\$2:\$B\$4/g, "Sheet1!$B$2:$B$" + Math.max(2, citationLabels.length + 1));
    zip.file("ppt/charts/chart2.xml", xml);
  }

  return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
}
