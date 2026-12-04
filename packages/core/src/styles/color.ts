/**
 * The ARGB hex Excel stores for a color: `#` is dropped, six digits get an opaque `FF` alpha and
 * eight digits are kept. The case is kept as written. Anything else throws.
 */
export function toArgbColor(color: string): string {
  const hex = color.startsWith("#") ? color.slice(1) : color;
  if (/^[0-9A-Fa-f]{6}$/.test(hex)) return `FF${hex}`;
  if (/^[0-9A-Fa-f]{8}$/.test(hex)) return hex;
  throw new Error(
    `Color "${color}" is not a hex color. Use six hex digits such as "1F6FEB" (a leading # is fine), or eight with an alpha channel first, such as "FF1F6FEB".`,
  );
}
