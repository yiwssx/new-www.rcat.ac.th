// ASVS 2.2.1: bound actual streamed bytes before buffering SSR HTML for Emotion.
// This is a candidate-only limit; the Vercel adapter keeps its existing default.
export async function readBoundedSsrHtml(response: Response, maximumBytes: number): Promise<string> {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes <= 0) throw new RangeError("Invalid SSR HTML budget");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let html = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maximumBytes) throw new RangeError("SSR HTML byte budget exceeded");
      html += decoder.decode(value, { stream: true });
    }
    return html + decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export function assertSsrHtmlBudget(html: string, maximumBytes: number) {
  if (new TextEncoder().encode(html).byteLength > maximumBytes)
    throw new RangeError("Final SSR HTML byte budget exceeded");
}
