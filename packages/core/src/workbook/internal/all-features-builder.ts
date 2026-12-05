// For tests: the buffered builder with every optional feature, as `createWorkbook()` uses it.
import { BufferedWorkbookBuilder } from "../buffered";
import { fullBufferedFeatures } from "./full-features";

export class BufferedWorkbookBuilderWithAllFeatures extends BufferedWorkbookBuilder {
  static override create(options?: Parameters<typeof BufferedWorkbookBuilder.create>[0]) {
    return new BufferedWorkbookBuilderWithAllFeatures({
      features: fullBufferedFeatures,
      ...options,
    });
  }
}
