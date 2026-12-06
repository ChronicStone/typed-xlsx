/**
 * Geometry and styles for what XlsxSheet draws over cell values: row outlines, rich-text runs and
 * note boxes. Data bars and icons are drawn by XlsxCellVisual.
 */
import type { PreviewRun, PreviewSheet } from "typed-xlsx-examples";

/** Width of one outline level column, left of the row numbers. */
export const OUTLINE_STEP = 14;

export function outlineWidth(sheet: PreviewSheet) {
  return sheet.outline ? (sheet.outline.max + 1) * OUTLINE_STEP + 4 : 0;
}

export function hiddenRowSet(sheet: PreviewSheet) {
  return new Set(sheet.hiddenRows ?? []);
}

/**
 * What one row's outline gutter shows, per level: the group bracket passing through it (`line`, and
 * `end` on its last row) and the fold button of the group it summarises (`button`).
 */
export type OutlineMark = { level: number; line?: "mid" | "end"; button?: "open" | "folded" };

export function outlineMarks(sheet: PreviewSheet) {
  const marks = new Map<number, OutlineMark[]>();
  const outline = sheet.outline;
  if (!outline) return marks;
  const hidden = hiddenRowSet(sheet);
  const add = (r: number, mark: OutlineMark) => {
    const list = marks.get(r) ?? [];
    list.push(mark);
    marks.set(r, list);
  };
  const lastRow = Math.max(...Object.keys(outline.levels).map(Number), 0);
  for (let level = 1; level <= outline.max; level++) {
    let start = 0;
    for (let r = 1; r <= lastRow + 1; r++) {
      const inGroup = (outline.levels[r] ?? 0) >= level;
      if (inGroup && !start) start = r;
      if (!inGroup && start) {
        const end = r - 1;
        const visible = [];
        for (let k = start; k <= end; k++) if (!hidden.has(k)) visible.push(k);
        visible.forEach((k, i) =>
          add(k, {
            level,
            line: i === visible.length - 1 && !outline.summaryBelow ? "end" : "mid",
          }),
        );
        const buttonRow = outline.summaryBelow ? end + 1 : start - 1;
        if (buttonRow >= 1) add(buttonRow, { level, button: visible.length ? "open" : "folded" });
        start = 0;
      }
    }
  }
  return marks;
}

export function runCss(run: PreviewRun) {
  const css: Record<string, string> = {};
  if (run.b) css.fontWeight = "700";
  if (run.i) css.fontStyle = "italic";
  if (run.u || run.st)
    css.textDecoration = [run.u ? "underline" : "", run.st ? "line-through" : ""].join(" ").trim();
  if (run.c) css.color = run.c;
  if (run.sz) css.fontSize = `${run.sz}px`;
  return css;
}
