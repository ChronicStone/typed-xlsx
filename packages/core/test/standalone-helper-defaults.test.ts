import { describe, expect, it } from "vite-plus/test";
import { conditionalStyle, createExcelSchema, validation } from "../src";

type Row = { amount: number; tax: number; region: string };

// Rules built once, with no type arguments, fit any schema: with or without column groups and
// with or without a schema context.
const positive = validation()
  .decimal()
  .gt(0)
  .prompt("Enter an amount")
  .error("Must be positive")
  .done();
const regions = validation().list(["North", "South"]).done();
const negativeRed = conditionalStyle()
  .when(({ refs }) => refs.column("amount").lt(0), { font: { color: "991B1B" } })
  .done();

const plain = createExcelSchema<Row>()
  .column("amount", { accessor: "amount", validation: positive, conditionalStyle: negativeRed })
  .column("region", { accessor: "region", validation: regions })
  .build();

const grouped = createExcelSchema<Row, { showTax: boolean }>()
  .column("amount", { accessor: "amount", validation: positive, conditionalStyle: negativeRed })
  .group("finance", { header: "Finance", condition: ({ ctx }) => ctx.showTax }, (group) => {
    group.column("tax", { accessor: "tax", validation: positive });
  })
  .column("region", { accessor: "region", validation: regions })
  .build();

describe("standalone validation() and conditionalStyle() defaults", () => {
  it("accepts rules built without type arguments in any schema", () => {
    expect(plain).toBeDefined();
    expect(grouped).toBeDefined();
  });
});
