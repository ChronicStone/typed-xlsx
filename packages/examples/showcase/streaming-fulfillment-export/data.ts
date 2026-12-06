import { createShowcaseFaker } from "../../src/_shared/faker";

export type Warehouse = "Chicago" | "Rotterdam" | "Singapore";
export type ServiceCode = "DHL-EXP" | "DHL-ECO" | "FDX-PRI" | "FDX-GND" | "UPS-SAV" | "UPS-STD";

export type CarrierService = {
  service: ServiceCode;
  carrier: string;
  name: string;
  slaDays: number;
};

export type Shipment = {
  shipmentId: string;
  /** Order numbers from the web shop: digits, kept as text. */
  orderNo: string;
  warehouse: Warehouse;
  customer: string;
  service: ServiceCode;
  shippedOn: Date;
  transitDays: number;
  units: number;
  weightKg: number;
  freight: number;
};

export const SERVICES: CarrierService[] = [
  { service: "DHL-EXP", carrier: "DHL", name: "Express Worldwide", slaDays: 2 },
  { service: "DHL-ECO", carrier: "DHL", name: "Economy Select", slaDays: 6 },
  { service: "FDX-PRI", carrier: "FedEx", name: "International Priority", slaDays: 3 },
  { service: "FDX-GND", carrier: "FedEx", name: "Ground", slaDays: 5 },
  { service: "UPS-SAV", carrier: "UPS", name: "Worldwide Saver", slaDays: 3 },
  { service: "UPS-STD", carrier: "UPS", name: "Standard", slaDays: 5 },
];

export const SLA_DAYS = Object.fromEntries(SERVICES.map((s) => [s.service, s.slaDays])) as Record<
  ServiceCode,
  number
>;

export const WAREHOUSES: Warehouse[] = ["Chicago", "Rotterdam", "Singapore"];

/**
 * November shipments as the warehouse system returns them: ordered by warehouse, which a
 * streamed groupBy needs, in pages of `pageSize` like a database cursor.
 */
export function* shipmentPages(total = 10_000, pageSize = 500): Generator<Shipment[]> {
  const faker = createShowcaseFaker(606);
  const customers = Array.from({ length: 420 }, () => faker.company.name());
  const services = SERVICES.map((s) => s.service);
  let page: Shipment[] = [];
  for (let i = 0; i < total; i++) {
    const warehouse = WAREHOUSES[Math.floor((i * WAREHOUSES.length) / total)]!;
    const service = faker.helpers.arrayElement(services);
    const sla = SLA_DAYS[service];
    const units = faker.number.int({ min: 1, max: 48 });
    const weightKg = Math.round(units * faker.number.float({ min: 0.3, max: 2.4 }) * 10) / 10;
    page.push({
      shipmentId: `SHP-${warehouse.slice(0, 3).toUpperCase()}-${String(i + 1).padStart(6, "0")}`,
      orderNo: String(70_000_000 + i * 13),
      warehouse,
      customer: faker.helpers.arrayElement(customers),
      service,
      shippedOn: new Date(Date.UTC(2026, 10, 1 + Math.floor((i % (total / 3)) / (total / 3 / 30)))),
      // Most arrive within the SLA; one in eight runs late by up to three days.
      transitDays: faker.datatype.boolean({ probability: 0.125 })
        ? sla + faker.number.int({ min: 1, max: 3 })
        : faker.number.int({ min: Math.max(1, sla - 2), max: sla }),
      units,
      weightKg,
      freight: Math.round((9 + weightKg * (sla <= 3 ? 4.2 : 1.8)) * 100) / 100,
    });
    if (page.length === pageSize) {
      yield page;
      page = [];
    }
  }
  if (page.length) yield page;
}
