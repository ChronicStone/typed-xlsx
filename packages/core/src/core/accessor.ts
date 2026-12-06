import type { Path, PathValue } from "./path";
import { getValueAtPath } from "./path";

/**
 * A dot path of the row, or a function of the row and the schema context:
 * `(row, ctx) => row.price * ctx.rate`. The function always receives the row object itself, so
 * class instances, getters, `#private` fields and identity lookups (`map.get(row)`) work.
 */
export type Accessor<T extends object, TValue = unknown, TContext = unknown> =
  | Path<T>
  | ((row: T, ctx: TContext) => TValue);

export type AccessorValue<T extends object, TAccessor> = TAccessor extends (
  ...args: any[]
) => infer TReturn
  ? TReturn
  : TAccessor extends Path<T>
    ? PathValue<T, TAccessor>
    : unknown;

export function resolveAccessor<
  T extends object,
  TAccessor extends Accessor<T, unknown, TContext>,
  TContext = unknown,
>(row: T, accessor: TAccessor, ctx?: TContext): AccessorValue<T, TAccessor> | undefined {
  if (typeof accessor === "function") {
    return (accessor as (row: T, ctx: TContext | undefined) => unknown)(row, ctx) as AccessorValue<
      T,
      TAccessor
    >;
  }

  return getValueAtPath(row, accessor as Path<T>) as AccessorValue<T, TAccessor> | undefined;
}
