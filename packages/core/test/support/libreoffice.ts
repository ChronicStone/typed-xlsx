import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";

/** Path to LibreOffice's `soffice`, or undefined when it is not installed. */
export const SOFFICE = [
  process.env.SOFFICE_PATH,
  "/opt/homebrew/bin/soffice",
  "/usr/local/bin/soffice",
  "/usr/bin/soffice",
  "/Applications/LibreOffice.app/Contents/MacOS/soffice",
].find((path): path is string => !!path && existsSync(path));

/** Opens a workbook in LibreOffice and saves it again as `format`; returns the converted bytes. */
export function convertWithLibreOffice(bytes: Uint8Array, format: "csv" | "xlsx") {
  const dir = mkdtempSync(join(tmpdir(), "typed-xlsx-lo-"));
  try {
    const input = join(dir, "in", "book.xlsx");
    const outdir = join(dir, "out");
    execFileSync("mkdir", ["-p", join(dir, "in"), outdir]);
    writeFileSync(input, bytes);
    execFileSync(
      SOFFICE!,
      [
        `-env:UserInstallation=${pathToFileURL(join(dir, "profile")).href}`,
        "--headless",
        "--convert-to",
        format,
        "--outdir",
        outdir,
        input,
      ],
      { stdio: "ignore", timeout: 120_000 },
    );
    const [file] = readdirSync(outdir);
    return new Uint8Array(readFileSync(join(outdir, file!)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The first sheet's cells as LibreOffice computes them, one array per row. */
export function libreOfficeCsvRows(bytes: Uint8Array) {
  const csv = new TextDecoder().decode(convertWithLibreOffice(bytes, "csv"));
  return csv
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .map((line) => line.split(","));
}

/** The parts of a workbook after a LibreOffice open-and-save round trip. */
export function libreOfficeRoundTripParts(bytes: Uint8Array) {
  return Object.keys(unzipSync(convertWithLibreOffice(bytes, "xlsx")));
}

/**
 * Every formula cell's value after LibreOffice opens the workbook, recalculates it and saves it
 * again, keyed `Sheet!A1`. Values are the text LibreOffice stores (`#N/A` for an error).
 */
export function libreOfficeFormulaValues(bytes: Uint8Array) {
  const archive = unzipSync(convertWithLibreOffice(bytes, "xlsx"));
  const text = (path: string) => new TextDecoder().decode(archive[path]);
  const workbook = text("xl/workbook.xml");
  const rels = text("xl/_rels/workbook.xml.rels");
  const values = new Map<string, string>();
  for (const sheet of workbook.matchAll(/<sheet [^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g)) {
    const target =
      new RegExp(`Id="${sheet[2]}"[^>]*Target="([^"]*)"`).exec(rels)?.[1] ??
      new RegExp(`Target="([^"]*)"[^>]*Id="${sheet[2]}"`).exec(rels)?.[1];
    const xml = text(`xl/${target!.replace(/^\/?xl\//, "")}`);
    const name = sheet[1]!.replaceAll("&apos;", "'").replaceAll("&amp;", "&");
    // `(?<!\/)>` skips empty cells (`<c r="B8" s="1"/>`), which would otherwise run on into the next.
    for (const cell of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*)(?<!\/)>(.*?)<\/c>/g)) {
      if (!cell[3]!.includes("<f")) continue;
      const value = /<v>([^<]*)<\/v>/.exec(cell[3]!)?.[1];
      values.set(`${name}!${cell[1]}`, value ?? "");
    }
  }
  return values;
}
