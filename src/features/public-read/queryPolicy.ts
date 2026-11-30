import type { PublicReadRequestOptions, PublicReadTransport } from "./request";

export { PUBLIC_CACHE_FRESHNESS_MS, PUBLIC_QUERY_GC_TIME_MS } from "../../config/publicCachePolicy";

export interface PublicQueryRuntimeOptions {
  consumeAbortSignal?: boolean;
  transport?: PublicReadTransport;
}

export function getPublicQueryRequestOptions(
  context: { readonly signal: AbortSignal },
  options: PublicQueryRuntimeOptions = {}
): PublicReadRequestOptions {
  const transport = options.transport ? { transport: options.transport } : {};
  if (options.consumeAbortSignal === false) {
    return transport;
  }

  return { ...transport, signal: context.signal };
}

export function isPublicQueryCacheFresh(savedAt: number, ttlMs: number) {
  return savedAt + ttlMs > Date.now();
}
