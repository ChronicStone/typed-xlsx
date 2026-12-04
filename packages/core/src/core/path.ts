export type Primitive = string | number | boolean | bigint | symbol | null | undefined | Date;

/** Values a path stops at: their own fields (a byte buffer's `buffer.resize`…) aren't data. */
type PathLeaf = Primitive | readonly unknown[] | ArrayBuffer | ArrayBufferView;

type Join<K, P> = K extends string ? (P extends string ? `${K}.${P}` : never) : never;

type PrevDepth = [never, 0, 1, 2, 3, 4, 5];

export type Path<T, TDepth extends number = 5> = [TDepth] extends [never]
  ? never
  : T extends Primitive
    ? never
    : T extends readonly unknown[] | ArrayBuffer | ArrayBufferView
      ? never
      : {
          [K in keyof T & string]: NonNullable<T[K]> extends PathLeaf
            ? K
            : K | Join<K, Path<NonNullable<T[K]>, PrevDepth[TDepth]>>;
        }[keyof T & string];

export type PathValue<T, TPath extends string> = TPath extends keyof T
  ? T[TPath]
  : TPath extends `${infer K}.${infer Rest}`
    ? K extends keyof T
      ? PathValue<NonNullable<T[K]>, Rest>
      : never
    : never;

// Column accessors repeat the same few paths for every row, so their segments are split once.
const MAX_CACHED_PATHS = 1024;
const pathSegments = new Map<string, string[]>();

function getPathSegments(path: string) {
  let segments = pathSegments.get(path);
  if (!segments) {
    segments = path.split(".");
    if (pathSegments.size < MAX_CACHED_PATHS) pathSegments.set(path, segments);
  }
  return segments;
}

export function getValueAtPath<T extends object>(row: T, path: string): unknown {
  const key = String(path);
  if (!key.includes(".")) {
    return row == null || typeof row !== "object"
      ? undefined
      : (row as Record<string, unknown>)[key];
  }

  let current: unknown = row;

  for (const segment of getPathSegments(key)) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }

  return current;
}
