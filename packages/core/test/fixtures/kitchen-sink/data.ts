export interface KitchenSinkLineItem {
  sku: string;
  description: string;
  quantity: number;
  unitPrice: number;
  fulfilled: boolean;
}

export interface KitchenSinkOrder {
  orderId: string;
  customer: {
    name: string;
    email: string;
    tier: "enterprise" | "growth" | "starter";
  };
  region: "EMEA" | "AMER" | "APAC";
  createdAt: Date;
  notes: string;
  tags: string[];
  items: KitchenSinkLineItem[];
}

export interface KitchenSinkSparklineRow {
  segment: string;
  jan: number;
  feb: number;
  mar: number;
  apr: number;
  may: number;
  jun: number;
  deltaJan: number;
  deltaFeb: number;
  deltaMar: number;
  deltaApr: number;
  deltaMay: number;
  deltaJun: number;
}

export interface KitchenSinkProductImageRow {
  productName: string;
  sku: string;
  thumbnail: Uint8Array;
  unitPrice: number;
}

const productThumbnails = {
  node: "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAbElEQVR4nO3QwQ2AIBREQSqxFkuxOc725wVLICTCapyfvCvZoWz72b5cSQ8ASA8ASA8ASA8ASA8AeOqho15DAQAABAGzbilg9Md7AQAAAAAAAAAAAPwIMOOWAd4UQDqAdADpANIBpANIB5DuBt7QUN1JPkANAAAAAElFTkSuQmCC",
  license:
    "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAmElEQVR4nO3SsQ2AMBBD0VRMxAyswVzMxUAgCiREFV0i7CO/cB2/nMu0LkfmFHUBAOoCANQF0gLmfcsLuMqnBdzlUwKe5e0A73I1AQAAAAAA4wJ6vdsFEPl9qwtEAT0QckArwgLQgrABRBEAfguIwGwA0ctYAFqmJQfUTMsWUDMtW0DNtAAAAAAAwHiALwJAHQDqAFAHgDon2COGMuDoxsEAAAAASUVORK5CYII=",
  device:
    "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAaklEQVR4nO3PsQ2AQBADwa+Aigio8dslgJwUOHNiLG3uGXNbjs6N9AGA9AGA9AGA9AGA9AGA9AGA9IFSwD7XkgAACjG3AdcBAPwN8HYAAAAAAI+fBmgL+GIA6QDSAaQDSAeQDiAdQLr2gBM067YHeC33XQAAAABJRU5ErkJggg==",
} satisfies Record<string, string>;

function decodePng(base64: string) {
  return Uint8Array.from(Buffer.from(base64, "base64"));
}

function computeSeededDate(day: number) {
  return new Date(Date.UTC(2025, 2, day, 9, 30, 0));
}

export function createKitchenSinkOrders(): KitchenSinkOrder[] {
  return [
    {
      orderId: "ORD-1001",
      customer: {
        name: "Acme Manufacturing",
        email: "ops@acme.example",
        tier: "enterprise",
      },
      region: "EMEA",
      createdAt: computeSeededDate(3),
      notes: "Priority shipment\nRequires customs docs",
      tags: ["priority", "hardware", "renewal"],
      items: [
        {
          sku: "AX-100",
          description: "Assembly node\nRack-ready kit",
          quantity: 8,
          unitPrice: 1450,
          fulfilled: true,
        },
        {
          sku: "SUP-11",
          description: "Premium support extension",
          quantity: 1,
          unitPrice: 950,
          fulfilled: false,
        },
      ],
    },
    {
      orderId: "ORD-1002",
      customer: {
        name: "Bluebird Health",
        email: "finance@bluebird.example",
        tier: "growth",
      },
      region: "AMER",
      createdAt: computeSeededDate(7),
      notes: "Bundle with migration hours",
      tags: ["services", "migration"],
      items: [
        {
          sku: "LIC-24",
          description: "Workspace license",
          quantity: 24,
          unitPrice: 79,
          fulfilled: true,
        },
        {
          sku: "MIG-08",
          description: "Migration workshop",
          quantity: 2,
          unitPrice: 1250,
          fulfilled: true,
        },
        {
          sku: "TRN-04",
          description: "Enablement training\nRemote session",
          quantity: 1,
          unitPrice: 600,
          fulfilled: false,
        },
      ],
    },
    {
      orderId: "ORD-1003",
      customer: {
        name: "Cinder Labs",
        email: "team@cinder.example",
        tier: "starter",
      },
      region: "APAC",
      createdAt: computeSeededDate(12),
      notes: "Keep starter discount",
      tags: ["self-serve"],
      items: [
        {
          sku: "LITE-05",
          description: "Starter seats",
          quantity: 5,
          unitPrice: 39,
          fulfilled: true,
        },
      ],
    },
    {
      orderId: "ORD-1004",
      customer: {
        name: "Delta Retail Group",
        email: "buyers@delta.example",
        tier: "enterprise",
      },
      region: "EMEA",
      createdAt: computeSeededDate(18),
      // Longer than Excel's 32,767-character cell limit: the workbooks set `textOverflow: "truncate"`.
      notes: `Split invoice by subsidiary\nSend PDF copy\n${"Audit trail: archived export, line by line.\n".repeat(900)}`,
      tags: ["multi-entity", "finance-review", "renewal"],
      items: [
        {
          sku: "POS-14",
          description: "Retail POS devices",
          quantity: 14,
          unitPrice: 520,
          fulfilled: true,
        },
        {
          sku: "NET-02",
          description: "Network gateway",
          quantity: 2,
          unitPrice: 2100,
          fulfilled: true,
        },
      ],
    },
  ];
}

export function createKitchenSinkSparklineRows(): KitchenSinkSparklineRow[] {
  return [
    {
      segment: "Enterprise",
      jan: 82,
      feb: 91,
      mar: 88,
      apr: 106,
      may: 118,
      jun: 132,
      deltaJan: 4,
      deltaFeb: 9,
      deltaMar: -3,
      deltaApr: 18,
      deltaMay: 12,
      deltaJun: 14,
    },
    {
      segment: "Growth",
      jan: 44,
      feb: 47,
      mar: 54,
      apr: 52,
      may: 63,
      jun: 71,
      deltaJan: -2,
      deltaFeb: 3,
      deltaMar: 7,
      deltaApr: -2,
      deltaMay: 11,
      deltaJun: 8,
    },
    {
      segment: "Starter",
      jan: 22,
      feb: 19,
      mar: 24,
      apr: 28,
      may: 25,
      jun: 31,
      deltaJan: 1,
      deltaFeb: -3,
      deltaMar: 5,
      deltaApr: 4,
      deltaMay: -3,
      deltaJun: 6,
    },
    {
      segment: "Expansion",
      jan: 18,
      feb: 24,
      mar: 37,
      apr: 34,
      may: 46,
      jun: 58,
      deltaJan: 2,
      deltaFeb: 6,
      deltaMar: 13,
      deltaApr: -3,
      deltaMay: 12,
      deltaJun: 12,
    },
    {
      segment: "Risk",
      jan: 68,
      feb: 62,
      mar: 57,
      apr: 49,
      may: 44,
      jun: 39,
      deltaJan: -1,
      deltaFeb: -6,
      deltaMar: -5,
      deltaApr: -8,
      deltaMay: -5,
      deltaJun: -5,
    },
    {
      segment: "Seasonal",
      jan: 36,
      feb: 52,
      mar: 49,
      apr: 68,
      may: 55,
      jun: 73,
      deltaJan: 5,
      deltaFeb: 16,
      deltaMar: -3,
      deltaApr: 19,
      deltaMay: -13,
      deltaJun: 18,
    },
    {
      segment: "Turnaround",
      jan: 96,
      feb: 74,
      mar: 51,
      apr: 48,
      may: 67,
      jun: 92,
      deltaJan: -8,
      deltaFeb: -22,
      deltaMar: -23,
      deltaApr: -3,
      deltaMay: 19,
      deltaJun: 25,
    },
  ];
}

export function createKitchenSinkProductImageRows(): KitchenSinkProductImageRow[] {
  return [
    {
      productName: "Assembly node kit",
      sku: "AX-100",
      thumbnail: decodePng(productThumbnails.node),
      unitPrice: 1450,
    },
    {
      productName: "Workspace license",
      sku: "LIC-24",
      thumbnail: decodePng(productThumbnails.license),
      unitPrice: 79,
    },
    {
      productName: "Retail POS device",
      sku: "POS-14",
      thumbnail: decodePng(productThumbnails.device),
      unitPrice: 520,
    },
  ];
}

export function createKitchenSinkRegionSummaryRows(orders: KitchenSinkOrder[]) {
  const byRegion = new Map<string, { orders: number; revenue: number }>();
  for (const order of orders) {
    const entry = byRegion.get(order.region) ?? { orders: 0, revenue: 0 };
    entry.orders += 1;
    entry.revenue += order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    byRegion.set(order.region, entry);
  }
  return [...byRegion.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([region, totals]) => ({ region, ...totals }));
}

const DAY_MS = 86_400_000;

export function createKitchenSinkOrderLineRows(orders: KitchenSinkOrder[]) {
  let lineIndex = 0;
  return orders.flatMap((order) =>
    order.items.map((item) => ({
      // Lines ship in waves after the order, so shipments span several quarters and years.
      shippedAt: new Date(order.createdAt.getTime() + (lineIndex++ * 41 + 3) * DAY_MS),
      region: order.region,
      tier: order.customer.tier,
      sku: item.sku,
      quantity: item.quantity,
      lineTotal: item.quantity * item.unitPrice,
    })),
  );
}
