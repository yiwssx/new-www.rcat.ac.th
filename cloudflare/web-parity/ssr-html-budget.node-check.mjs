import assert from "node:assert/strict";
import test from "node:test";
import { assertSsrHtmlBudget, readBoundedSsrHtml } from "../../src/ssrHtmlBudget.ts";

test("SSR HTML budget accepts exact UTF-8 bytes and decodes split multi-byte characters", async () => {
  const html = "<html>ทดสอบ</html>";
  const bytes = new TextEncoder().encode(html);
  const body = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    }
  });
  assert.equal(await readBoundedSsrHtml(new Response(body), bytes.length), html);
  assert.doesNotThrow(() => assertSsrHtmlBudget(html, bytes.length));
  assert.throws(() => assertSsrHtmlBudget(html, bytes.length - 1), RangeError);
});

test("SSR stream is canceled at its actual byte limit, not a forged Content-Length", async () => {
  let canceled = false;
  const body = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(1024));
    },
    cancel() {
      canceled = true;
    }
  });
  await assert.rejects(
    () => readBoundedSsrHtml(new Response(body, { headers: { "Content-Length": "1" } }), 2048),
    RangeError
  );
  assert.equal(canceled, true);
});
