export type DocumentType = "Invoice" | "Payment" | "Credit note";

export type StatementLine = {
  postedOn: Date;
  document: string;
  type: DocumentType;
  /** The customer's purchase order number: digits, kept as text. */
  poNumber: string;
  dueOn: Date | null;
  debit: number;
  credit: number;
  /** Running balance after this line, as the ledger computed it. */
  balance: number;
  daysOverdue: number;
};

export type RemittanceLine = { document: string; amount: number; paying: string };

/** A collector's log entry. `at` is the instant the CRM stored, in UTC. */
export type CollectorNote = { at: Date; by: string; invoice: string; note: string };

export const NOTES: CollectorNote[] = [
  {
    at: new Date(Date.UTC(2026, 10, 18, 8, 42)),
    by: "Ana Ruiz",
    invoice: "INV-26-09104",
    note: "Called AP: approved, in the 5 Dec payment run.",
  },
  {
    at: new Date(Date.UTC(2026, 10, 26, 15, 5)),
    by: "Ana Ruiz",
    invoice: "INV-26-09377",
    note: "Waiting for a signed delivery note.",
  },
];

/** Settled by the payments of 30 Sep and 28 Oct (with the credit note of 9 Oct). */
const SETTLED = new Set(["INV-26-08812", "INV-26-08990"]);

export const STATEMENT_DATE = new Date(Date.UTC(2026, 10, 30));
export const OPENING_BALANCE = 18_420;

export const CUSTOMER = {
  name: "Brasserie Vauban SARL",
  account: "C-004718",
  address: "12 quai de la Fosse, 44000 Nantes",
  contact: "Hélène Marchand, comptabilité fournisseurs",
};

const day = (m: number, d: number) => new Date(Date.UTC(2026, m - 1, d));

// [posted, document, type, PO, due, debit, credit]
const LEDGER: Array<[Date, string, DocumentType, string, Date | null, number, number]> = [
  [day(9, 4), "INV-26-08812", "Invoice", "4500118702", day(10, 4), 6_240, 0],
  [day(9, 18), "INV-26-08990", "Invoice", "4500118833", day(10, 18), 3_980.5, 0],
  [day(9, 30), "PAY-77120", "Payment", "", null, 0, 18_420],
  [day(10, 2), "INV-26-09104", "Invoice", "4500119010", day(11, 1), 8_715, 0],
  [day(10, 9), "CN-26-00311", "Credit note", "4500118833", null, 0, 480.5],
  [day(10, 16), "INV-26-09377", "Invoice", "4500119254", day(11, 15), 5_120, 0],
  [day(10, 28), "PAY-77544", "Payment", "", null, 0, 9_740],
  [day(11, 6), "INV-26-09702", "Invoice", "4500119611", day(12, 6), 7_365.25, 0],
  [day(11, 13), "INV-26-09851", "Invoice", "4500119702", day(12, 13), 2_890, 0],
  [day(11, 20), "INV-26-10016", "Invoice", "4500119840", day(12, 20), 4_455, 0],
  [day(11, 27), "INV-26-10144", "Invoice", "4500119977", day(12, 27), 6_030, 0],
];

export function createStatementLines(): StatementLine[] {
  let balance = OPENING_BALANCE;
  return LEDGER.map(([postedOn, document, type, poNumber, dueOn, debit, credit]) => {
    balance = Math.round((balance + debit - credit) * 100) / 100;
    const late =
      dueOn && !SETTLED.has(document)
        ? Math.round((STATEMENT_DATE.getTime() - dueOn.getTime()) / 86_400_000)
        : 0;
    return {
      postedOn,
      document,
      type,
      poNumber,
      dueOn,
      debit,
      credit,
      balance,
      daysOverdue: Math.max(0, late),
    };
  });
}

/** Open invoices the customer ticks on the remittance slip and returns with the payment. */
export function createRemittance(lines: StatementLine[]): RemittanceLine[] {
  return lines
    .filter((l) => l.type === "Invoice" && !SETTLED.has(l.document))
    .map((l) => ({ document: l.document, amount: l.debit, paying: "" }));
}
