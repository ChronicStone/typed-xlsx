import type { Path, PathValue } from "./path";
import { getValueAtPath } from "./path";

export type AccessorContext<T extends object, TContext = unknown> = {
  row: T;
  ctx: TContext;
};

/**
 * A dot path of the row, or a function. The function receives the row first and the schema
 * context second: `(row, ctx) => row.price * ctx.rate`. The first argument also exposes `row` and
 * `ctx`, so `({ row, ctx }) => …` and `(c) => c.price * c.ctx.rate` work too.
 */
export type Accessor<T extends object, TValue = unknown, TContext = unknown> =
  | Path<T>
  | ((context: T & AccessorContext<T, TContext>, ctx: TContext) => TValue);

export type AccessorValue<T extends object, TAccessor> = TAccessor extends (
  ...args: any[]
) => infer TReturn
  ? TReturn
  : TAccessor extends Path<T>
    ? PathValue<T, TAccessor>
    : unknown;

/**
 * Holds the accessor view of one row (its fields plus `row` and `ctx`), so several accessors of that row share it.
 * Callers create one per row expansion; a view must never outlive it, since rows can be mutated
 * and reused between commits.
 */
export interface AccessorRowScope {
  view?: object;
  readsView?: object;
}

export function resolveAccessor<
  T extends object,
  TAccessor extends Accessor<T, unknown, TContext>,
  TContext = unknown,
>(
  row: T,
  accessor: TAccessor,
  ctx?: TContext,
  scope?: AccessorRowScope,
): AccessorValue<T, TAccessor> | undefined {
  if (typeof accessor === "function") {
    const resolvedAccessor = accessor as (...args: any[]) => unknown;
    const form = accessorForm(resolvedAccessor);
    const first =
      form === "row"
        ? row
        : form === "reads"
          ? scope
            ? (scope.readsView ??= createAccessorView(row, ctx, readsViewHandler))
            : createAccessorView(row, ctx, readsViewHandler)
          : scope
            ? (scope.view ??= createAccessorView(row, ctx, accessorViewHandler))
            : createAccessorView(row, ctx, accessorViewHandler);
    // Only an accessor that declares a second parameter gets the context there, so a
    // one-parameter accessor with a default (`(row, sep = "-") => …`) keeps its default.
    return (
      resolvedAccessor.length === 1 ? resolvedAccessor(first) : resolvedAccessor(first, ctx)
    ) as AccessorValue<T, TAccessor>;
  }

  return getValueAtPath(row, accessor as Path<T>) as AccessorValue<T, TAccessor> | undefined;
}

/**
 * What a function accessor gets as its first argument:
 * - `"row"`: the row itself, so class instances, getters, `#private` methods and identity lookups
 *   keep working. The default.
 * - `"destructures"`: a view of the row's fields plus `row` and `ctx`, where `row` and `ctx` win
 *   over fields of the same name (`({ row, ctx }) => …`, `({ amount }) => …`).
 * - `"reads"`: the same view, but a row's own `row` or `ctx` field wins, so an accessor that read
 *   such a field before keeps its result (`(c) => c.price * c.ctx.rate`).
 */
type AccessorForm = "row" | "destructures" | "reads";

const formByAccessor = new WeakMap<Function, AccessorForm>();

// Decided once per function from its source: `fn.length` is 1 for `(row) => …` and `({ row }) => …`.
function accessorForm(accessor: (...args: any[]) => unknown): AccessorForm {
  let form = formByAccessor.get(accessor);
  if (form === undefined) {
    form = detectAccessorForm(accessor);
    formByAccessor.set(accessor, form);
  }
  return form;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*/;
const LEADING_SPACE_AND_COMMENTS = /^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*/;

function detectAccessorForm(fn: Function): AccessorForm {
  // No declared parameter (`(...args) => …`, `() => …`): the view, as in 5.3.0.
  if (fn.length === 0) return "destructures";
  const source = Function.prototype.toString.call(fn);
  // Bound and native functions have no readable source: as in 5.3.0, one parameter gets the row.
  if (/\{\s*\[native code\]\s*\}\s*$/.test(source)) {
    return fn.length === 1 ? "row" : "destructures";
  }

  const parameter = firstParameter(source);
  if (parameter === undefined) return "row";
  if (parameter.destructured) return "destructures";
  return readsRowOrContext(withoutLiterals(source.slice(parameter.end)), parameter.name)
    ? "reads"
    : "row";
}

/** The first parameter of a function's source: its name, or that it is destructured. */
function firstParameter(
  source: string,
):
  | { destructured: true; end: number }
  | { destructured: false; name: string; end: number }
  | undefined {
  const arrow = source.indexOf("=>");
  const open = source.indexOf("(");
  // `x => …` and `async x => …` have no parenthesis before their arrow.
  if (arrow >= 0 && (open < 0 || arrow < open)) {
    const head = source
      .slice(0, arrow)
      .trim()
      .replace(/^async\s+/, "");
    const name = IDENTIFIER.exec(head)?.[0];
    return name === undefined ? undefined : { destructured: false, name, end: arrow };
  }
  if (open < 0) return undefined;
  const afterOpen = source.slice(open + 1);
  const skipped = LEADING_SPACE_AND_COMMENTS.exec(afterOpen)![0].length;
  const rest = afterOpen.slice(skipped);
  if (rest.startsWith("{") || rest.startsWith("[")) {
    return { destructured: true, end: open + 1 + skipped };
  }
  const name = IDENTIFIER.exec(rest)?.[0];
  if (name === undefined) return undefined;
  return { destructured: false, name, end: open + 1 + skipped + name.length };
}

/**
 * The code with the text of its strings, template strings and comments blanked, so `"r.ctx"` or
 * `// r.ctx` is not read as code. The code inside a template's `${…}` is kept, and so is a string
 * that is exactly `row` or `ctx`, for `p["ctx"]`. Regular expression literals are not recognised.
 */
function withoutLiterals(code: string) {
  let out = "";
  let index = 0;
  // Brace depth of each open `${`; when it closes, the template string resumes.
  const templates: number[] = [];
  let depth = 0;
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  const template = () => {
    // At the character after a backtick or a closing `}` of `${…}`.
    while (index < code.length) {
      const char = code[index]!;
      if (char === "\\") {
        out += "  ";
        index += 2;
      } else if (char === "`") {
        out += "`";
        index += 1;
        return;
      } else if (char === "$" && code[index + 1] === "{") {
        out += "${";
        index += 2;
        templates.push(depth);
        depth += 1;
        return;
      } else {
        out += blank(char);
        index += 1;
      }
    }
  };
  while (index < code.length) {
    const char = code[index]!;
    const next = code[index + 1];
    if (char === "/" && next === "/") {
      const end = code.indexOf("\n", index);
      const stop = end < 0 ? code.length : end;
      out += blank(code.slice(index, stop));
      index = stop;
    } else if (char === "/" && next === "*") {
      const end = code.indexOf("*/", index + 2);
      const stop = end < 0 ? code.length : end + 2;
      out += blank(code.slice(index, stop));
      index = stop;
    } else if (char === '"' || char === "'") {
      let end = index + 1;
      while (end < code.length && code[end] !== char && code[end] !== "\n") {
        end += code[end] === "\\" ? 2 : 1;
      }
      const text = code.slice(index + 1, end);
      out += char + (text === "row" || text === "ctx" ? text : blank(text)) + char;
      index = end + 1;
    } else if (char === "`") {
      out += "`";
      index += 1;
      template();
    } else if (char === "{") {
      depth += 1;
      out += char;
      index += 1;
    } else if (char === "}") {
      depth -= 1;
      out += char;
      index += 1;
      if (templates.length > 0 && templates[templates.length - 1] === depth) {
        templates.pop();
        template();
      }
    } else {
      out += char;
      index += 1;
    }
  }
  return out;
}

/**
 * Whether the code after the parameter reads `row` or `ctx` from it: `p.row`, `p?.ctx`,
 * `p["ctx"]`, or `const { ctx } = p`. A helper the parameter is passed to is not seen;
 * `(row, ctx) => helper(row, ctx)` needs no detection.
 */
function readsRowOrContext(code: string, name: string) {
  // The parameter itself, not a property or another identifier that contains its name.
  const parameter = String.raw`(?<![\w$.])${name.replaceAll("$", "\\$")}(?![\w$])`;
  const member = String.raw`${parameter}\s*(?:\?\.|\.)\s*(?:row|ctx)(?![\w$])`;
  const indexed = String.raw`${parameter}\s*(?:\?\.)?\[\s*(["'\x60])(?:row|ctx)\1\s*\]`;
  const destructured = String.raw`\}\s*=\s*${parameter}`;
  return new RegExp(`${member}|${indexed}|${destructured}`).test(code);
}

const VIEW_ROW = Symbol("row");
const VIEW_CTX = Symbol("ctx");
type ViewTarget = { [VIEW_ROW]: object; [VIEW_CTX]: unknown };

/**
 * The row's fields plus `row` and `ctx`, without copying the row. Reads go to the row itself with
 * the row as `this`, so class getters (even ones using `#private` fields), prototype getters such
 * as Mongoose documents', and frozen rows behave as they do on the row. `row` and `ctx` win over
 * fields of the same name; rest destructuring sees the row's own enumerable fields.
 */
const accessorViewHandler: ProxyHandler<ViewTarget> = {
  get(target, key) {
    if (key === "row") return target[VIEW_ROW];
    if (key === "ctx") return target[VIEW_CTX];
    return Reflect.get(target[VIEW_ROW], key);
  },
  has(target, key) {
    return key === "row" || key === "ctx" || key in target[VIEW_ROW];
  },
  ownKeys(target) {
    const keys = Reflect.ownKeys(target[VIEW_ROW]).filter((key) => key !== "row" && key !== "ctx");
    keys.push("row", "ctx");
    return keys;
  },
  getOwnPropertyDescriptor(target, key) {
    if (key === "row" || key === "ctx") {
      return {
        value: key === "row" ? target[VIEW_ROW] : target[VIEW_CTX],
        writable: false,
        enumerable: true,
        configurable: true,
      };
    }
    const descriptor = Reflect.getOwnPropertyDescriptor(target[VIEW_ROW], key);
    // A proxy may only report a non-configurable property that its own target has.
    return descriptor && { ...descriptor, configurable: true };
  },
};

/** Like `accessorViewHandler`, but a row's own `row` or `ctx` field (or getter) wins. */
const readsViewHandler: ProxyHandler<ViewTarget> = {
  ...accessorViewHandler,
  get(target, key) {
    const row = target[VIEW_ROW];
    if ((key === "row" || key === "ctx") && !Reflect.has(row, key)) {
      return key === "row" ? row : target[VIEW_CTX];
    }
    return Reflect.get(row, key);
  },
  getOwnPropertyDescriptor(target, key) {
    const row = target[VIEW_ROW];
    if ((key === "row" || key === "ctx") && Reflect.has(row, key)) {
      const descriptor = Reflect.getOwnPropertyDescriptor(row, key);
      if (descriptor) return { ...descriptor, configurable: true };
    }
    return accessorViewHandler.getOwnPropertyDescriptor!(target, key);
  },
};

function createAccessorView(row: object, ctx: unknown, handler: ProxyHandler<ViewTarget>): object {
  return new Proxy({ [VIEW_ROW]: row, [VIEW_CTX]: ctx }, handler);
}
