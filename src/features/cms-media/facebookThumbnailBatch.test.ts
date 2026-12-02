import { beforeEach, describe, expect, it, vi } from "vitest";
import { CmsAuthError } from "../cms-auth";
import {
  FACEBOOK_THUMBNAIL_BATCH_LIMIT,
  parseFacebookThumbnailBatch,
  prepareFacebookThumbnailBatch,
  type FacebookThumbnailBatchResult
} from "./facebookThumbnailBatch";

const { importAsset } = vi.hoisted(() => ({ importAsset: vi.fn() }));
vi.mock("./api", () => ({ importFacebookThumbnailAsset: importAsset }));

const row = (n: number) => ({
  n,
  sourceUrl: `https://www.facebook.com/permalink.php?story_fbid=pfbidExample${n}&id=100`,
  title: `Post ${n}`
});

const pending = (count: number): FacebookThumbnailBatchResult[] =>
  Array.from({ length: count }, (_, index) => ({ ...row(index + 1), status: "pending" }));

const asset = (n: number) => ({
  id: `facebook-thumbnail-${n}`,
  type: "image",
  driveUrl: `https://drive.google.com/file/d/example${n}/view`
});

describe("Facebook thumbnail batch preparation", () => {
  beforeEach(() => {
    importAsset.mockReset();
  });

  it("validates a full 129-post manifest with a Reel and preserves order", () => {
    const rows = Array.from({ length: 129 }, (_, index) => row(index + 1));
    rows[128].sourceUrl = "https://www.facebook.com/reel/123";
    expect(parseFacebookThumbnailBatch(JSON.stringify(rows))).toEqual(rows);
    expect(importAsset).not.toHaveBeenCalled();
  });

  it("rejects malformed or oversized input and duplicate post identities before writes", () => {
    const badRows = [
      [],
      [row(1), row(1)],
      [row(1), { ...row(2), sourceUrl: row(1).sourceUrl.replace("www.", "m.") }],
      [{ ...row(1), sourceUrl: "https://facebook.com.example.com/posts/123" }],
      [{ ...row(1), sourceUrl: "https://www.facebook.com/share/p/abcdef/" }],
      [{ ...row(1), sourceUrl: "https://www.facebook.com@evil.example/posts/123" }],
      [{ ...row(1), title: "" }],
      [{ ...row(1), n: 0 }],
      Array.from({ length: FACEBOOK_THUMBNAIL_BATCH_LIMIT + 1 }, (_, index) => row(index + 1))
    ];
    for (const rows of badRows) expect(() => parseFacebookThumbnailBatch(JSON.stringify(rows))).toThrow();
    expect(() => parseFacebookThumbnailBatch("not JSON")).toThrow();
    expect(importAsset).not.toHaveBeenCalled();
  });

  it("limits work to three calls at a time and returns only persisted image identifiers", async () => {
    let concurrent = 0;
    let maxConcurrent = 0;
    importAsset.mockImplementation(async ({ sourceUrl }: { sourceUrl: string }) => {
      concurrent++;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      await Promise.resolve();
      concurrent--;
      return asset(Number(sourceUrl.match(/Example(\d+)/)?.[1]));
    });
    const outcome = await prepareFacebookThumbnailBatch(pending(7));
    expect(maxConcurrent).toBe(3);
    expect(outcome.summary).toEqual({ total: 7, ready: 7, failed: 0, pending: 0 });
    expect(outcome.results[0]).toEqual({ ...row(1), status: "ready", featuredMediaId: asset(1).id });
    expect(importAsset).toHaveBeenLastCalledWith({
      sourceUrl: row(7).sourceUrl,
      name: "Facebook - Post 7",
      owner: "Admin"
    });
  });

  it("preserves successful rows and retries only unresolved rows", async () => {
    importAsset
      .mockResolvedValueOnce(asset(1))
      .mockRejectedValueOnce(new Error("Unable to create Facebook thumbnail"))
      .mockResolvedValueOnce({ id: "", type: "image", driveUrl: "" });
    const first = await prepareFacebookThumbnailBatch(pending(3));
    expect(first.summary).toEqual({ total: 3, ready: 1, failed: 2, pending: 0 });
    importAsset.mockReset().mockResolvedValueOnce(asset(2)).mockResolvedValueOnce(asset(3));
    const retry = await prepareFacebookThumbnailBatch(first.results);
    expect(retry.summary.ready).toBe(3);
    expect(retry.results[0]).toEqual(first.results[0]);
    expect(importAsset).toHaveBeenCalledTimes(2);
    expect(importAsset).not.toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: row(1).sourceUrl }));
  });

  it("stops launching work after an authentication error while preserving in-flight successes", async () => {
    importAsset
      .mockRejectedValueOnce(new CmsAuthError(401))
      .mockResolvedValueOnce(asset(2))
      .mockResolvedValueOnce(asset(3));
    const outcome = await prepareFacebookThumbnailBatch(pending(7));
    expect(outcome.authStopped).toBe(true);
    expect(outcome.summary).toEqual({ total: 7, ready: 2, failed: 1, pending: 4 });
    expect(importAsset).toHaveBeenCalledTimes(3);
  });
});
