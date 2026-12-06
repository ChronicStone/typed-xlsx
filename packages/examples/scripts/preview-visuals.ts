/**
 * The parts of a worksheet the preview draws on top of cell values: data bars, color scales and
 * icon sets (conditional formats that are not expression rules), row outlines and hidden rows,
 * notes, and rich-text runs. Kept apart from preview-model.ts, which calls `addSheetVisuals` once
 * per sheet after it has built the cells.
 */
import { DOMParser } from "@xmldom/xmldom";
import type { Element as XmlElement } from "@xmldom/xmldom";
import type {
  PreviewCell,
  PreviewOutline,
  PreviewRun,
  PreviewSheet,
} from "../src/_shared/preview-types";

const parser = new DOMParser();
const parse = (xml: string) =>
  parser.parseFromString(xml, "application/xml").documentElement as unknown as XmlElement;
const kids = (el: XmlElement | null | undefined, tag: string) =>
  el ? (Array.from(el.getElementsByTagName(tag)) as XmlElement[]) : [];
const first = (el: XmlElement | null | undefined, tag: string) => kids(el, tag)[0] ?? null;
const directKids = (el: XmlElement | null | undefined, tag: string) =>
  el
    ? (Array.from(el.childNodes).filter(
        (n) => n.nodeType === 1 && (n as XmlElement).tagName === tag,
      ) as XmlElement[])
    : [];
const attr = (el: XmlElement | null | undefined, name: string) => el?.getAttribute(name) ?? null;
const text = (el: XmlElement | null | undefined) => (el?.textContent ?? "") as string;
const rgb = (el: XmlElement | null) => {
  const value = attr(el, "rgb");
  return value ? `#${value.slice(-6).toLowerCase()}` : undefined;
};

const indexToCol = (n: number) => {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};
const parseRef = (ref: string) => {
  const m = ref.replace(/\$/g, "").match(/^([A-Z]+)(\d+)$/);
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]!) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { c, r: Number(m[2]) };
};

function parseRange(ref: string) {
  const [a, b] = ref.split(":");
  const s = parseRef(a ?? "");
  const e = parseRef(b ?? a ?? "");
  if (!s || !e) return null;
  return {
    r1: Math.min(s.r, e.r),
    c1: Math.min(s.c, e.c),
    r2: Math.max(s.r, e.r),
    c2: Math.max(s.c, e.c),
  };
}

/* ============================== rich text ============================== */

function readRuns(container: XmlElement | null): PreviewRun[] | undefined {
  const runs = directKids(container, "r");
  if (!runs.length) return undefined;
  return runs.map((r) => {
    const run: PreviewRun = { t: kids(r, "t").map(text).join("") };
    const pr = first(r, "rPr");
    if (pr) {
      if (first(pr, "b") && attr(first(pr, "b"), "val") !== "0") run.b = 1;
      if (first(pr, "i") && attr(first(pr, "i"), "val") !== "0") run.i = 1;
      if (first(pr, "u")) run.u = 1;
      if (first(pr, "strike")) run.st = 1;
      const c = rgb(first(pr, "color"));
      if (c) run.c = c;
      const sz = attr(first(pr, "sz"), "val");
      if (sz && Number(sz) !== 11) run.sz = Math.round((Number(sz) * 4) / 3);
    }
    return run;
  });
}

/* ============================== visual conditional formats ============================== */

interface Cfvo {
  type: string;
  val?: number;
}
const cfvos = (el: XmlElement | null, tag: string): Cfvo[] =>
  kids(el, tag).map((v) => {
    const raw = attr(v, "val") ?? (first(v, "xm:f") ? text(first(v, "xm:f")) : null);
    return { type: attr(v, "type") ?? "min", val: raw == null ? undefined : Number(raw) };
  });

function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (rank - lo);
}

function threshold(v: Cfvo, sorted: number[]) {
  const min = sorted[0] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  switch (v.type) {
    case "min":
    case "autoMin":
      return min;
    case "max":
    case "autoMax":
      return max;
    case "percent":
      return min + ((max - min) * (v.val ?? 0)) / 100;
    case "percentile":
      return percentile(sorted, v.val ?? 0);
    default:
      return v.val ?? 0;
  }
}

function mix(a: string, b: string, t: number) {
  const pa = Number.parseInt(a.slice(1), 16);
  const pb = Number.parseInt(b.slice(1), 16);
  const ch = (shift: number) =>
    Math.round(((pa >> shift) & 255) * (1 - t) + ((pb >> shift) & 255) * t);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}

type Rule =
  | { kind: "colorScale"; stops: Cfvo[]; colors: string[] }
  | {
      kind: "dataBar";
      min: Cfvo;
      max: Cfvo;
      color: string;
      negative: string;
      gradient: boolean;
      showValue: boolean;
    }
  | { kind: "iconSet"; set: string; stops: Cfvo[]; reverse: boolean; showValue: boolean };

/** Excel 2010's half of a data bar, by id: fill style, negative color, automatic bounds. */
function readDataBarExtensions(doc: XmlElement) {
  const out = new Map<string, XmlElement>();
  for (const rule of kids(doc, "x14:cfRule"))
    if (attr(rule, "type") === "dataBar" && attr(rule, "id"))
      out.set(attr(rule, "id")!, first(rule, "x14:dataBar")!);
  return out;
}

function readRules(doc: XmlElement) {
  const ext = readDataBarExtensions(doc);
  const out: Array<{ sqref: string; rule: Rule }> = [];
  for (const block of directKids(doc, "conditionalFormatting")) {
    const sqref = attr(block, "sqref") ?? "";
    for (const rule of directKids(block, "cfRule")) {
      const type = attr(rule, "type");
      if (type === "colorScale") {
        const scale = first(rule, "colorScale");
        out.push({
          sqref,
          rule: {
            kind: "colorScale",
            stops: cfvos(scale, "cfvo"),
            colors: kids(scale, "color").map((c) => rgb(c) ?? "#ffffff"),
          },
        });
      } else if (type === "dataBar") {
        const bar = first(rule, "dataBar");
        const [min, max] = cfvos(bar, "cfvo");
        const x14 = ext.get(text(first(rule, "x14:id")));
        const color = rgb(first(bar, "color")) ?? "#638ec6";
        out.push({
          sqref,
          rule: {
            kind: "dataBar",
            min: x14 ? (cfvos(x14, "x14:cfvo")[0] ?? min!) : min!,
            max: x14 ? (cfvos(x14, "x14:cfvo")[1] ?? max!) : max!,
            color,
            negative: rgb(first(x14, "x14:negativeFillColor")) ?? "#ff0000",
            gradient: x14 ? attr(x14, "gradient") !== "0" : true,
            showValue: attr(bar, "showValue") !== "0",
          },
        });
      } else if (type === "iconSet") {
        const set = first(rule, "iconSet");
        out.push({ sqref, rule: iconRule(set, "cfvo") });
      }
    }
  }
  // icon sets that only exist in Excel 2010's extension
  for (const block of kids(doc, "x14:conditionalFormatting")) {
    const rule = first(block, "x14:cfRule");
    if (attr(rule, "type") !== "iconSet") continue;
    out.push({
      sqref: text(first(block, "xm:sqref")),
      rule: iconRule(first(rule, "x14:iconSet"), "x14:cfvo"),
    });
  }
  return out;
}

function iconRule(set: XmlElement | null, tag: string): Rule {
  return {
    kind: "iconSet",
    set: attr(set, "iconSet") ?? "3TrafficLights1",
    stops: cfvos(set, tag),
    reverse: attr(set, "reverse") === "1",
    showValue: attr(set, "showValue") !== "0",
  };
}

function applyRule(
  rule: Rule,
  sqref: string,
  cells: Record<string, PreviewCell>,
  valueAt: (r: number, c: number) => unknown,
  keep: (r: number) => boolean,
) {
  const refs: Array<{ k: string; r: number; v: number }> = [];
  for (const part of sqref.split(/\s+/)) {
    const range = parseRange(part);
    if (!range) continue;
    for (let r = range.r1; r <= range.r2; r++)
      for (let c = range.c1; c <= range.c2; c++) {
        const v = valueAt(r, c);
        if (typeof v === "number" && Number.isFinite(v))
          refs.push({ k: `${indexToCol(c)}${r}`, r, v });
      }
  }
  if (!refs.length) return;
  const sorted = refs.map((x) => x.v).sort((a, b) => a - b);

  for (const { k, r, v } of refs) {
    if (!keep(r)) continue;
    const cell = (cells[k] ??= { v: "" });
    const vis = (cell.vis ??= {});
    if (rule.kind === "colorScale") {
      const at = rule.stops.map((s) => threshold(s, sorted));
      let color = rule.colors[0]!;
      if (v >= at[at.length - 1]!) color = rule.colors[rule.colors.length - 1]!;
      else
        for (let i = 0; i < at.length - 1; i++) {
          if (v >= at[i]! && v <= at[i + 1]!) {
            const span = at[i + 1]! - at[i]!;
            color = mix(rule.colors[i]!, rule.colors[i + 1]!, span ? (v - at[i]!) / span : 0);
            break;
          }
        }
      vis.bg = color;
    } else if (rule.kind === "dataBar") {
      // Excel 2010 bars: automatic bounds include zero, so the axis sits at zero
      const auto = (s: Cfvo, side: "min" | "max") =>
        s.type === "num"
          ? (s.val ?? 0)
          : side === "min"
            ? Math.min(0, sorted[0]!)
            : Math.max(0, sorted[sorted.length - 1]!);
      const lo = auto(rule.min, "min");
      const hi = auto(rule.max, "max");
      const span = hi - lo || 1;
      const pos = (x: number) => Math.min(1, Math.max(0, (x - lo) / span));
      const axis = lo < 0 ? pos(0) : 0;
      const end = pos(v);
      vis.bar = {
        x0: Math.min(axis, end),
        x1: Math.max(axis, end),
        c: v < 0 ? rule.negative : rule.color,
        ...(rule.gradient ? { g: 1 as const } : {}),
        ...(lo < 0 ? { axis } : {}),
      };
      if (!rule.showValue) vis.hide = 1;
    } else {
      const at = rule.stops.map((s) => threshold(s, sorted));
      let i = 0;
      for (let j = 0; j < at.length; j++) if (v >= at[j]!) i = j;
      if (rule.reverse) i = at.length - 1 - i;
      vis.icon = { set: rule.set, i };
      if (!rule.showValue) vis.hide = 1;
    }
  }
}

/* ============================== notes ============================== */

function readNotes(
  files: Map<string, string>,
  rels: Map<string, { target: string }>,
): PreviewSheet["notes"] {
  const target = [...rels.values()].find((r) => /comments\d*\.xml$/.test(r.target))?.target;
  const xml = target ? files.get(target) : undefined;
  if (!xml) return undefined;
  const doc = parse(xml);
  const authors = kids(doc, "author").map(text);
  const notes: NonNullable<PreviewSheet["notes"]> = {};
  for (const comment of kids(doc, "comment")) {
    const ref = attr(comment, "ref");
    if (!ref) continue;
    const author = authors[Number(attr(comment, "authorId") ?? -1)];
    notes[ref] = {
      text: kids(first(comment, "text"), "t").map(text).join(""),
      ...(author ? { author } : {}),
    };
  }
  return Object.keys(notes).length ? notes : undefined;
}

/* ============================== rows: outline and hidden ============================== */

function readRows(doc: XmlElement, keep: (r: number) => boolean) {
  const levels: Record<number, number> = {};
  const collapsed: number[] = [];
  const hidden: number[] = [];
  let max = 0;
  for (const row of kids(doc, "row")) {
    const r = Number(attr(row, "r"));
    if (!keep(r)) continue;
    const level = Number(attr(row, "outlineLevel") ?? 0);
    if (level) {
      levels[r] = level;
      max = Math.max(max, level);
    }
    if (attr(row, "collapsed") === "1") collapsed.push(r);
    if (attr(row, "hidden") === "1") hidden.push(r);
  }
  const outline: PreviewOutline | undefined = max
    ? {
        levels,
        max,
        summaryBelow: attr(first(doc, "outlinePr"), "summaryBelow") !== "0",
        ...(collapsed.length ? { collapsed } : {}),
      }
    : undefined;
  return { outline, hidden };
}

/* ============================== entry point ============================== */

/**
 * Adds what the preview draws over the cells: visual conditional formats and rich-text runs on
 * `sheet.cells`, and the outline, hidden rows and notes on the sheet.
 */
export function addSheetVisuals(
  sheet: PreviewSheet,
  ctx: {
    xml: string;
    files: Map<string, string>;
    rels: Map<string, { target: string }>;
    keep: (r: number) => boolean;
    valueAt: (r: number, c: number) => unknown;
  },
) {
  const doc = parse(ctx.xml);

  for (const { sqref, rule } of readRules(doc))
    applyRule(rule, sqref, sheet.cells, ctx.valueAt, ctx.keep);

  // rich text: inline strings in the sheet, or shared strings with runs
  const shared = ctx.files.get("xl/sharedStrings.xml");
  const sharedRuns = shared ? kids(parse(shared), "si").map((si) => readRuns(si)) : [];
  for (const row of kids(doc, "row")) {
    const r = Number(attr(row, "r"));
    if (!ctx.keep(r)) continue;
    for (const c of directKids(row, "c")) {
      const t = attr(c, "t");
      const runs =
        t === "inlineStr"
          ? readRuns(first(c, "is"))
          : t === "s"
            ? sharedRuns[Number(text(first(c, "v")))]
            : undefined;
      const ref = attr(c, "r");
      if (runs && ref && sheet.cells[ref]) sheet.cells[ref]!.rt = runs;
    }
  }

  const { outline, hidden } = readRows(doc, ctx.keep);
  if (outline) sheet.outline = outline;
  if (hidden.length) sheet.hiddenRows = hidden;
  const notes = readNotes(ctx.files, ctx.rels);
  if (notes) sheet.notes = notes;
}
