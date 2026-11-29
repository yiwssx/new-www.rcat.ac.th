import { createAppEmotionCache } from "./emotionCache";
import type { PublicReadTransport } from "./features/public-read/request";
import { createAppQueryClient } from "./queryClient";
import { createAppRouter } from "./routes";

export interface CreateAppRuntimeOptions {
  documentMode?: boolean;
  cspNonce?: string;
  publicReadTransport?: PublicReadTransport;
}

export function createAppRuntime({
  documentMode = false,
  cspNonce,
  publicReadTransport
}: CreateAppRuntimeOptions = {}) {
  const emotionCache = createAppEmotionCache();
  const queryClient = createAppQueryClient();
  const router = createAppRouter({ queryClient, documentMode, cspNonce, publicReadTransport });

  return {
    emotionCache,
    queryClient,
    router
  };
}

export type AppRuntime = ReturnType<typeof createAppRuntime>;
