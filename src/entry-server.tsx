import React from "react";
import type { PublicReadTransport } from "./features/public-read/request";
import { RouterServer, createRequestHandler, renderRouterToStream } from "@tanstack/react-router/ssr/server";
import AppProviders from "./AppProviders";
import { createEmotionSsrResponseFinalizer } from "./emotionSsr";
import { applyPublicSsrHttpSemantics } from "./public/routing/publicHttpSemantics";
import { createAppRuntime } from "./runtime";
import { buildContentSecurityPolicy } from "./security/cspPolicy";

export async function renderSsrResponse(
  request: Request,
  {
    publicReadTransport,
    maximumHtmlBytes
  }: { publicReadTransport?: PublicReadTransport; maximumHtmlBytes?: number } = {}
) {
  // 192 bits of randomness; use the common Web Crypto API in both server runtimes.
  const cspNonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  const runtime = createAppRuntime({ documentMode: true, cspNonce, publicReadTransport });
  try {
    const finalizeEmotionSsrResponse = createEmotionSsrResponseFinalizer(runtime.emotionCache, maximumHtmlBytes);
    const handler = createRequestHandler({
      request,
      createRouter: () => runtime.router
    });

    return await handler(async ({ request: handledRequest, responseHeaders, router }) => {
      const streamedResponse = await renderRouterToStream({
        request: handledRequest,
        responseHeaders,
        router,
        children: (
          <AppProviders emotionCache={runtime.emotionCache} queryClient={runtime.queryClient}>
            <RouterServer router={router} />
          </AppProviders>
        )
      });

      let emotionResponse: Response;

      try {
        emotionResponse = await finalizeEmotionSsrResponse(streamedResponse.response);
      } finally {
        if (streamedResponse.serverSsrCleanup === "stream") {
          await streamedResponse.dispose();
        }
      }

      const securityHeaders = new Headers(emotionResponse.headers);
      securityHeaders.set("Content-Security-Policy", buildContentSecurityPolicy({ scriptNonce: cspNonce }));
      const securedResponse = new Response(emotionResponse.body, {
        status: emotionResponse.status,
        statusText: emotionResponse.statusText,
        headers: securityHeaders
      });

      return applyPublicSsrHttpSemantics({
        request,
        response: securedResponse,
        matches: router.state.matches
      });
    });
  } finally {
    // The renderer fully buffers HTML (including dehydrated queries) before returning.
    // Dispose per-request query data and finite GC timers on every exit, including errors.
    runtime.queryClient.clear();
  }
}
