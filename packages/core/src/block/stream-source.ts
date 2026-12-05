import type { BlockAggregate } from "./types";

/** Links a KPI aggregate made by a streamed table handle back to the table, so it can tally rows. */
export const STREAM_BLOCK_SOURCE: unique symbol = Symbol("typed-xlsx.stream-block-source");

export interface StreamBlockSource {
  attachBlockAggregate(blockId: string, columnId: string): void;
}

export function streamBlockSourceOf(aggregate: BlockAggregate): StreamBlockSource | undefined {
  return (aggregate as unknown as { [STREAM_BLOCK_SOURCE]?: StreamBlockSource })[
    STREAM_BLOCK_SOURCE
  ];
}
