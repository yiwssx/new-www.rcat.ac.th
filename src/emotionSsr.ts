import type { EmotionCache } from "@emotion/cache";
import createEmotionServer from "@emotion/server/create-instance";
import { assertSsrHtmlBudget, readBoundedSsrHtml } from "./ssrHtmlBudget";

export function injectEmotionCriticalStyleTags(html: string, styleTags: string) {
  if (!styleTags) {
    return html;
  }

  const closingHeadIndex = html.search(/<\/head\s*>/i);
  if (closingHeadIndex >= 0) {
    return `${html.slice(0, closingHeadIndex)}${styleTags}${html.slice(closingHeadIndex)}`;
  }

  const doctypeMatch = html.match(/^<!doctype html>/i);
  if (doctypeMatch) {
    return `${doctypeMatch[0]}${styleTags}${html.slice(doctypeMatch[0].length)}`;
  }

  return `${styleTags}${html}`;
}

export function createEmotionSsrResponseFinalizer(cache: EmotionCache, maximumHtmlBytes?: number) {
  const { constructStyleTagsFromChunks, extractCriticalToChunks } = createEmotionServer(cache);

  return async function finalizeEmotionSsrResponse(response: Response) {
    const html =
      maximumHtmlBytes === undefined ? await response.text() : await readBoundedSsrHtml(response, maximumHtmlBytes);
    const chunks = extractCriticalToChunks(html);
    const styleTags = constructStyleTagsFromChunks(chunks);
    const renderedHtml = injectEmotionCriticalStyleTags(html, styleTags);
    if (maximumHtmlBytes !== undefined) assertSsrHtmlBudget(renderedHtml, maximumHtmlBytes);
    const headers = new Headers(response.headers);

    headers.delete("content-length");

    return new Response(renderedHtml, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  };
}
