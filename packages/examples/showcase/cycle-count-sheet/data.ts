import { createShowcaseFaker } from "../../src/_shared/faker";

export type CountLine = {
  zone: string;
  bin: string;
  /** Item number and barcode: digits, kept as text so leading zeros survive. */
  sku: string;
  ean: string;
  description: string;
  unit: "each" | "box" | "roll" | "pallet";
  expected: number;
  unitCost: number;
  /** Keyed back from the paper sheet; empty until the bin is counted. */
  counted: number | null;
};

export const COUNT_DATE = new Date(Date.UTC(2026, 11, 3));

const ZONES: Array<[string, string[]]> = [
  [
    "A · Fast movers",
    [
      "Shipping carton 40x30x20",
      "Packing tape 50 mm",
      "Bubble wrap roll 1 m",
      "Thermal labels 100x150",
    ],
  ],
  [
    "B · Electrical",
    [
      "LED panel 60x60 40W",
      "Cable gland M20",
      "DIN rail 1 m",
      "Circuit breaker 16 A",
      "Junction box IP65",
    ],
  ],
  ["C · Bulk", ["Pallet wrap 23 µm", "Euro pallet", "Cable drum 3x2.5 mm²"]],
  ["D · Cage (high value)", ["Barcode scanner", "Label printer", "Rugged tablet 10 in"]],
];

function ean13(base: string) {
  const digits = base.slice(0, 12).split("").map(Number);
  const sum = digits.reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0);
  return base.slice(0, 12) + String((10 - (sum % 10)) % 10);
}

/** The December cycle count for the Lyon warehouse, ordered by zone and bin. */
export function createCountLines(): CountLine[] {
  const faker = createShowcaseFaker(1203);
  const lines: CountLine[] = [];
  let sku = 4_100;
  ZONES.forEach(([zone, items], z) => {
    const aisle = "ABCD"[z]!;
    const count = z === 3 ? 6 : 14;
    for (let i = 0; i < count; i++) {
      sku += faker.number.int({ min: 3, max: 40 });
      const description = items[i % items.length]!;
      const highValue = z === 3;
      const expected = highValue
        ? faker.number.int({ min: 2, max: 18 })
        : faker.number.int({ min: 12, max: 640 });
      const counted = faker.datatype.boolean({ probability: 0.7 })
        ? expected + faker.helpers.arrayElement([0, 0, 0, 0, 0, -1, -2, 1, -6, 3])
        : null;
      lines.push({
        zone,
        bin: `${aisle}-${String(1 + Math.floor(i / 3)).padStart(2, "0")}-${(i % 3) + 1}`,
        sku: String(sku).padStart(6, "0"),
        ean: ean13(`376${String(sku).padStart(9, "0")}`),
        description,
        unit: highValue ? "each" : faker.helpers.arrayElement(["each", "box", "roll"] as const),
        expected,
        unitCost: highValue
          ? faker.number.int({ min: 180, max: 1_400 })
          : faker.number.float({ min: 0.4, max: 38, fractionDigits: 2 }),
        counted,
      });
    }
  });
  return lines;
}
