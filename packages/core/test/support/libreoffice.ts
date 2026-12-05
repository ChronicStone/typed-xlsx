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
