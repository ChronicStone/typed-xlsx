// Structural stand-ins for the Node types used in public signatures. The bundled declarations
// must compile in projects without @types/node (browsers, Workers), while Node values (Buffer,
// http.ServerResponse, fs.WriteStream, stream.Readable) still fit them.

/**
 * What `toBuffer()` returns: Node's `Buffer` when `@types/node` is loaded, `Uint8Array` otherwise.
 * At runtime it is always a `Buffer`.
 */
export type NodeBufferLike = typeof globalThis extends {
  Buffer: { alloc(size: number): infer TBuffer };
}
  ? TBuffer
  : Uint8Array;

type NodeListener = (...args: any[]) => void;

/**
 * A Node writable stream, as `pipeToNode()` uses it: an `http.ServerResponse`, an
 * `fs.WriteStream`, a `PassThrough`, or any `NodeJS.WritableStream`.
 */
export interface NodeWritableLike {
  write(chunk: Uint8Array, callback?: (error?: Error | null) => void): boolean;
  end(callback?: () => void): unknown;
  once(event: string, listener: NodeListener): unknown;
  off(event: string, listener: NodeListener): unknown;
  readonly destroyed?: boolean;
  readonly writableEnded?: boolean;
  destroy?(error?: Error): unknown;
}

declare global {
  // Empty where @types/node is not loaded, so the declarations compile in browser projects; merged
  // with Node's own interface otherwise, so `toNodeReadable()` keeps its exact Node type.
  // oxlint-disable-next-line typescript/no-namespace
  namespace NodeJS {
    // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
    interface ReadableStream {}
  }
}

/**
 * The Node `Readable` that `toNodeReadable()` returns: `NodeJS.ReadableStream` when `@types/node`
 * is loaded. Works with `.pipe(response)`, `stream.pipeline()` and `for await`.
 */
export type NodeReadableLike = NodeJS.ReadableStream;
