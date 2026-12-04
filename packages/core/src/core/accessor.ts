import type { Path, PathValue } from "./path";
import { getValueAtPath } from "./path";

export type AccessorContext<T extends object, TContext = unknown> = {
  row: T;
  ctx: TContext;
};

export type Accessor<T extends object, TValue = unknown, TContext = unknown> =
  | Path<T>
  | ((context: T & AccessorContext<T, TContext>) => TValue);

export type AccessorValue<T extends object, TAccessor> = TAccessor extends (
  ...args: any[]
) => infer TReturn
  ? TReturn
  : TAccessor extends Path<T>
    ? PathValue<T, TAccessor>
    : unknown;

/**
 * Holds the `{ ...row, row, ctx }` view of one row, so several accessors of that row share it.
 * Callers create one per row expansion; a view must never outlive it, since rows can be mutated
 * and reused between commits.
 */
export interface AccessorRowScope {
  view?: object;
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
    if (!wantsAccessorContext(resolvedAccessor)) {
      return resolvedAccessor(row) as AccessorValue<T, TAccessor>;
    }
    const view = scope ? (scope.view ??= { ...row, row, ctx }) : { ...row, row, ctx };
    return resolvedAccessor(view) as AccessorValue<T, TAccessor>;
  }

  return getValueAtPath(row, accessor as Path<T>) as AccessorValue<T, TAccessor> | undefined;
}

const wantsContextByAccessor = new WeakMap<Function, boolean>();

/**
 * A function accessor gets the row itself, so class instances, getters and identity lookups keep
 * working, unless it destructures its parameter (`({ row, ctx }) => …`, `({ amount }) => …`) or
 * declares no single parameter: then it gets the row's fields plus `row` and `ctx`. Decided once
 * per function, since `fn.length` is 1 for both `(row) => …` and `({ row }) => …`.
 */
function wantsAccessorContext(accessor: (...args: any[]) => unknown) {
  let wants = wantsContextByAccessor.get(accessor);
  if (wants === undefined) {
    wants = accessor.length !== 1 || destructuresFirstParameter(accessor);
    wantsContextByAccessor.set(accessor, wants);
  }
  return wants;
}

function destructuresFirstParameter(fn: Function) {
  const source = Function.prototype.toString.call(fn);
  // `x => …` has no parenthesis before its arrow; every other form opens its parameters with `(`.
  const arrow = source.indexOf("=>");
  const open = source.indexOf("(");
  if (open < 0 || (arrow >= 0 && arrow < open)) return false;
  return /^\(\s*(?:\/\*[\s\S]*?\*\/\s*)*[{[]/.test(source.slice(open));
}
