export type Sale = { region: string; month: string; channel: string; revenue: number };

const REGIONS = ["AMER", "EMEA", "APAC"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr"] as const;
const CHANNELS = ["Direct", "Partner"] as const;

/** Deterministic sales: every region, month and channel once. */
export const sales: Sale[] = REGIONS.flatMap((region, r) =>
  MONTHS.flatMap((month, m) =>
    CHANNELS.map((channel, c) => ({
      region,
      month,
      channel,
      revenue: (120 - r * 28 + m * 9 - c * 35 + ((r * 7 + m * 5 + c * 3) % 11)) * 1000,
    })),
  ),
);

export type ProductSale = { region: string; product: string; revenue: number; orders: number };
const PRODUCTS = ["Seats", "Support", "Training"] as const;
export const productSales: ProductSale[] = REGIONS.flatMap((region, r) =>
  PRODUCTS.flatMap((product, p) =>
    [0, 1].map((k) => ({
      region,
      product,
      revenue: (90 - r * 20 - p * 22 + k * 14 + ((r + p * 3 + k) % 5) * 3) * 1000,
      orders: 18 - r * 3 - p * 4 + k * 5,
    })),
  ),
);

export type DatedSale = { orderedAt: Date; region: string; revenue: number };
export const datedSales: DatedSale[] = [2025, 2026].flatMap((year, y) =>
  [0, 1, 2, 3, 4, 5].flatMap((month) =>
    REGIONS.map((region, r) => ({
      orderedAt: new Date(Date.UTC(year, month, 3 + r * 9)),
      region,
      revenue: (60 + y * 12 + month * 4 - r * 11 + ((month * 3 + r) % 7)) * 1000,
    })),
  ),
);
