// require() of the package from CommonJS (loads the ESM build; Node 20.19+ and 22.12+).
const { createExcelSchema, createWorkbook } = require("typed-xlsx");

const schema = createExcelSchema().column("id", { accessor: "id" }).build();
const workbook = createWorkbook();
workbook.sheet("S").table("t", { rows: [{ id: "A-1" }], schema });
const bytes = workbook.toUint8Array();
if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("require(): output is not a ZIP file");
console.log(`ok  require("typed-xlsx"): ${bytes.length} bytes`);

const core = require("typed-xlsx/core");
const coreWorkbook = core.createWorkbook();
coreWorkbook.sheet("S").table("t", { schema, rows: [{ id: "A-1" }] });
const coreBytes = coreWorkbook.toUint8Array();
if (coreBytes.length !== bytes.length)
  throw new Error('require("typed-xlsx/core"): output differs');
console.log(`ok  require("typed-xlsx/core"): ${coreBytes.length} bytes`);

const { encryptWorkbook } = require("typed-xlsx/encrypt");
encryptWorkbook(bytes, { password: "smoke" }).then((encrypted) => {
  if (encrypted[0] !== 0xd0 || encrypted[1] !== 0xcf)
    throw new Error('require("typed-xlsx/encrypt"): output is not a compound file');
  console.log(`ok  require("typed-xlsx/encrypt"): ${encrypted.length} bytes`);
});
