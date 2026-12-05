/**
 * Excel function names for `fx.call(...)`.
 *
 * Functions added to Excel after 2007 are stored in the file with a `_xlfn.` prefix (Excel shows the
 * name without it). Written without the prefix, Excel shows `#NAME?` until the cell is edited. This
 * list follows the future functions of the file format ([MS-XLSX] 2.2.2) and Microsoft's list of
 * functions shown with `_xlfn.` in older versions.
 * `fx.call` adds the prefix for the names below; for a newer function missing from this list, pass
 * the prefixed name yourself (`fx.call("_xlfn.NEWFUNC", ...)`).
 */
const FUTURE_FUNCTIONS = /* @__PURE__ */ new Set([
  "ACOT",
  "ACOTH",
  "AGGREGATE",
  "ARABIC",
  "ARRAYTOTEXT",
  "BASE",
  "BETA.DIST",
  "BETA.INV",
  "BINOM.DIST",
  "BINOM.DIST.RANGE",
  "BINOM.INV",
  "BITAND",
  "BITLSHIFT",
  "BITOR",
  "BITRSHIFT",
  "BITXOR",
  "CEILING.MATH",
  "CEILING.PRECISE",
  "CHISQ.DIST",
  "CHISQ.DIST.RT",
  "CHISQ.INV",
  "CHISQ.INV.RT",
  "CHISQ.TEST",
  "COMBINA",
  "CONCAT",
  "CONFIDENCE.NORM",
  "CONFIDENCE.T",
  "COT",
  "COTH",
  "COVARIANCE.P",
  "COVARIANCE.S",
  "CSC",
  "CSCH",
  "DAYS",
  "DECIMAL",
  "ENCODEURL",
  "ERF.PRECISE",
  "ERFC.PRECISE",
  "EXPON.DIST",
  "F.DIST",
  "F.DIST.RT",
  "F.INV",
  "F.INV.RT",
  "F.TEST",
  "FIELDVALUE",
  "FILTERXML",
  "FLOOR.MATH",
  "FLOOR.PRECISE",
  "FORECAST.ETS",
  "FORECAST.ETS.CONFINT",
  "FORECAST.ETS.SEASONALITY",
  "FORECAST.ETS.STAT",
  "FORECAST.LINEAR",
  "FORMULATEXT",
  "GAMMA",
  "GAMMA.DIST",
  "GAMMA.INV",
  "GAMMALN.PRECISE",
  "GAUSS",
  "HYPGEOM.DIST",
  "IFNA",
  "IFS",
  "IMAGE",
  "IMCOSH",
  "IMCOT",
  "IMCSC",
  "IMCSCH",
  "IMSEC",
  "IMSECH",
  "IMSINH",
  "IMTAN",
  "ISFORMULA",
  "ISOMITTED",
  "ISOWEEKNUM",
  "LOGNORM.DIST",
  "LOGNORM.INV",
  "MAXIFS",
  "MINIFS",
  "MODE.MULT",
  "MODE.SNGL",
  "NEGBINOM.DIST",
  "NETWORKDAYS.INTL",
  "NORM.DIST",
  "NORM.INV",
  "NORM.S.DIST",
  "NORM.S.INV",
  "NUMBERVALUE",
  "PDURATION",
  "PERCENTILE.EXC",
  "PERCENTILE.INC",
  "PERCENTOF",
  "PERCENTRANK.EXC",
  "PERCENTRANK.INC",
  "PERMUTATIONA",
  "PHI",
  "POISSON.DIST",
  "QUARTILE.EXC",
  "QUARTILE.INC",
  "RANK.AVG",
  "RANK.EQ",
  "REGEXEXTRACT",
  "REGEXREPLACE",
  "REGEXTEST",
  "RRI",
  "SEC",
  "SECH",
  "SHEET",
  "SHEETS",
  "SKEW.P",
  "STDEV.P",
  "STDEV.S",
  "SWITCH",
  "T.DIST",
  "T.DIST.2T",
  "T.DIST.RT",
  "T.INV",
  "T.INV.2T",
  "T.TEST",
  "TEXTAFTER",
  "TEXTBEFORE",
  "TEXTJOIN",
  "UNICHAR",
  "UNICODE",
  "VALUETOTEXT",
  "VAR.P",
  "VAR.S",
  "WEBSERVICE",
  "WEIBULL.DIST",
  "WORKDAY.INTL",
  "XLOOKUP",
  "XMATCH",
  "XOR",
  "Z.TEST",
]);

/**
 * Functions that return arrays meant to spill over several cells. Excel only spills a formula
 * stored with dynamic-array metadata, which typed-xlsx does not write, so these are refused.
 */
export const DYNAMIC_ARRAY_FUNCTIONS = [
  "BYCOL",
  "BYROW",
  "CHOOSECOLS",
  "CHOOSEROWS",
  "DROP",
  "EXPAND",
  "FILTER",
  "GROUPBY",
  "HSTACK",
  "LAMBDA",
  "LET",
  "MAKEARRAY",
  "MAP",
  "MUNIT",
  "PIVOTBY",
  "RANDARRAY",
  "REDUCE",
  "SCAN",
  "SEQUENCE",
  "SORT",
  "SORTBY",
  "STOCKHISTORY",
  "TAKE",
  "TEXTSPLIT",
  "TOCOL",
  "TOROW",
  "TRIMRANGE",
  "UNIQUE",
  "VSTACK",
  "WRAPCOLS",
  "WRAPROWS",
] as const;

export type DynamicArrayFunctionName = (typeof DYNAMIC_ARRAY_FUNCTIONS)[number];

const DYNAMIC_ARRAY_FUNCTION_SET = /* @__PURE__ */ new Set<string>(DYNAMIC_ARRAY_FUNCTIONS);

const FUTURE_PREFIX = "_xlfn.";
const FUNCTION_NAME = /^[A-Z][A-Z0-9]*(?:\.[A-Z0-9]+)*$/;

/**
 * The name to write in the file for `fx.call(name)`: checked, and with `_xlfn.` added when Excel
 * stores the function that way.
 */
export function resolveCallFunctionName(name: string): string {
  const bare = name.startsWith(FUTURE_PREFIX) ? name.slice(FUTURE_PREFIX.length) : name;
  if (!FUNCTION_NAME.test(bare)) {
    throw new Error(
      `fx.call: '${name}' is not an Excel function name. Use the upper-case name, such as "STDEV.S".`,
    );
  }

  if (DYNAMIC_ARRAY_FUNCTION_SET.has(bare)) {
    throw new Error(
      `fx.call: ${bare} returns a spilling array, which typed-xlsx does not write. Use a function that returns one value.`,
    );
  }

  return FUTURE_FUNCTIONS.has(bare) ? `${FUTURE_PREFIX}${bare}` : name;
}
