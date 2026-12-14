import fs from "node:fs";
import path from "node:path";
import { buildStreamingFulfillmentExport } from "typed-xlsx-examples/showcase/streaming-fulfillment-export/stream";

async function main() {
  const examplesDirectory = path.resolve(
    import.meta.dirname,
    "../artifacts/samples/streaming-fulfillment-export",
  );
  fs.mkdirSync(examplesDirectory, { recursive: true });

  const outputPath = path.join(examplesDirectory, "streaming-fulfillment-export-sample.xlsx");
  fs.writeFileSync(outputPath, await buildStreamingFulfillmentExport());

  console.log(`Generated ${outputPath}`);
}

await main();
