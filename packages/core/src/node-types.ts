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

/**
 * The Node `Readable` that `toNodeReadable()` returns. Works with `.pipe(response)`,
 * `stream.pipeline()` and `for await`; each chunk is a `Uint8Array`.
 */
export interface NodeReadableLike extends AsyncIterable<Uint8Array> {
  readonly readable: boolean;
  readonly destroyed: boolean;
  pipe<TDestination extends NodeWritableLike>(
    destination: TDestination,
    options?: { end?: boolean },
  ): TDestination;
  unpipe(destination?: NodeWritableLike): this;
  pause(): this;
  resume(): this;
  isPaused(): boolean;
  on(event: string, listener: NodeListener): this;
  once(event: string, listener: NodeListener): this;
  off(event: string, listener: NodeListener): this;
  destroy(error?: Error): this;
}
