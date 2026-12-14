import { assertFormulaFits } from "../workbook/internal/limits";
// XML 1.0 forbids most control characters, U+FFFE, U+FFFF and unpaired surrogates. Excel repairs
// or refuses a file that contains them, so they are dropped from every text node and attribute.
function escapeText(value: string) {
  const len = value.length;
  let last = 0;
  let out = "";

  for (let i = 0; i < len; i += 1) {
    const code = value.charCodeAt(i);
    // Fast skip for the common BMP range that needs no escaping or stripping.
    if (code > 62 && code < 0xd800) continue;

    let replacement: string | undefined;
    if (code === 38) {
      replacement = "&amp;";
    } else if (code === 60) {
      replacement = "&lt;";
    } else if (code === 62) {
      replacement = "&gt;";
    } else if (code === 34) {
      replacement = "&quot;";
    } else if (code === 39) {
      replacement = "&apos;";
    } else if (code < 0x20) {
      if (code === 0x09 || code === 0x0a || code === 0x0d) continue;
      replacement = "";
    } else if (code >= 0xd800) {
      if (code <= 0xdbff) {
        if (i + 1 < len) {
          const next = value.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            i += 1;
            continue;
          }
        }
        replacement = "";
      } else if (code <= 0xdfff || code === 0xfffe || code === 0xffff) {
        replacement = "";
      } else {
        continue;
      }
    } else {
      continue;
    }

    if (last === 0) {
      out = value.slice(0, i) + replacement;
    } else {
      out += value.slice(last, i) + replacement;
    }
    last = i + 1;
  }

  if (last === 0) return value;
  return last < len ? out + value.slice(last) : out;
}

export function xmlEscape(value: unknown) {
  return escapeText(String(value));
}

// Spreadsheet text (ST_Xstring) reads `_xHHHH_` as the character U+HHHH. A literal one keeps its
// text by writing its leading underscore as `_x005F_`.
const XSTRING_ESCAPE_SEQUENCE = /_(?=x[0-9A-Fa-f]{4}_)/g;

/** Escapes text that a reader would otherwise decode as `_xHHHH_` character codes. */
export function xstring(value: string) {
  return value.includes("_x") ? value.replace(XSTRING_ESCAPE_SEQUENCE, "_x005F_") : value;
}

/**
 * Worksheet formula text. Excel decodes `_xHHHH_` in formulas, sheet names and table names alike,
 * so all of them are escaped. Chart references (`<c:f>`) are read as written and must not be.
 */
export function formulaText(formula: string) {
  assertFormulaFits(formula);
  return escapeText(xstring(formula));
}

const UNICODE_SPACE = /\s/;

function isSpaceCode(code: number, value: string, index: number) {
  if (code <= 32) return code === 32 || (code >= 9 && code <= 13);
  return code >= 160 && UNICODE_SPACE.test(value[index]!);
}

function isHexCode(code: number) {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

/** A `<t>` element; keeps leading, trailing and line-break whitespace that Excel would trim. */
export function textElement(value: string) {
  const len = value.length;
  if (len === 0) return "<t></t>";
  let preserve =
    isSpaceCode(value.charCodeAt(0), value, 0) ||
    isSpaceCode(value.charCodeAt(len - 1), value, len - 1);
  let last = 0;
  let out = "";

  for (let i = 0; i < len; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 62 && code < 0xd800 && code !== 95) continue;

    let replacement: string | undefined;
    if (code === 95) {
      if (
        i + 6 < len &&
        value.charCodeAt(i + 1) === 120 &&
        value.charCodeAt(i + 6) === 95 &&
        isHexCode(value.charCodeAt(i + 2)) &&
        isHexCode(value.charCodeAt(i + 3)) &&
        isHexCode(value.charCodeAt(i + 4)) &&
        isHexCode(value.charCodeAt(i + 5))
      ) {
        replacement = "_x005F_";
      } else {
        continue;
      }
    } else if (code === 38) {
      replacement = "&amp;";
    } else if (code === 60) {
      replacement = "&lt;";
    } else if (code === 62) {
      replacement = "&gt;";
    } else if (code === 34) {
      replacement = "&quot;";
    } else if (code === 39) {
      replacement = "&apos;";
    } else if (code < 0x20) {
      if (code === 0x0a || code === 0x09) {
        preserve = true;
        continue;
      }
      if (code === 0x0d) continue;
      replacement = "";
    } else if (code >= 0xd800) {
      if (code <= 0xdbff) {
        if (i + 1 < len) {
          const next = value.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            i += 1;
            continue;
          }
        }
        replacement = "";
      } else if (code <= 0xdfff || code === 0xfffe || code === 0xffff) {
        replacement = "";
      } else {
        continue;
      }
    } else {
      continue;
    }

    if (last === 0) {
      out = value.slice(0, i) + replacement;
    } else {
      out += value.slice(last, i) + replacement;
    }
    last = i + 1;
  }

  const escaped = last === 0 ? value : last < len ? out + value.slice(last) : out;
  return preserve ? `<t xml:space="preserve">${escaped}</t>` : `<t>${escaped}</t>`;
}

export function xmlSelfClosing(
  name: string,
  attributes?: Record<string, string | number | boolean | undefined>,
) {
  const attrs = !attributes
    ? ""
    : Object.entries(attributes)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => ` ${key}="${xmlEscape(value)}"`)
        .join("");

  return `<${name}${attrs}/>`;
}

export function xmlElement(
  name: string,
  attributes?: Record<string, string | number | boolean | undefined>,
  children?: string | string[],
) {
  const attrs = !attributes
    ? ""
    : Object.entries(attributes)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => ` ${key}="${xmlEscape(value)}"`)
        .join("");

  const content = Array.isArray(children) ? children.join("") : (children ?? "");
  return `<${name}${attrs}>${content}</${name}>`;
}

export function xmlDocument(
  name: string,
  attributes?: Record<string, string | number | boolean | undefined>,
  children?: string | string[],
) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${xmlElement(
    name,
    attributes,
    children,
  )}`;
}
