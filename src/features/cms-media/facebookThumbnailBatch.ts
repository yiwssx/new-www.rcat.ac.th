import { isValidFacebookPostUrl } from "../../utils/facebookEmbed";
import { CmsAuthError } from "../cms-auth";
import { importFacebookThumbnailAsset } from "./api";

export const FACEBOOK_THUMBNAIL_BATCH_LIMIT = 200;
const MAX_BATCH_INPUT_LENGTH = 1_000_000;
const CONCURRENCY = 3;

export interface FacebookThumbnailBatchRow {
  n: number;
  sourceUrl: string;
  title: string;
}

export type FacebookThumbnailBatchResult = FacebookThumbnailBatchRow &
  ({ status: "ready"; featuredMediaId: string } | { status: "failed" | "pending"; reason?: string });

export interface FacebookThumbnailBatchSummary {
  total: number;
  ready: number;
  failed: number;
  pending: number;
}

function postIdentity(sourceUrl: string) {
  const url = new URL(sourceUrl);
  const parts = url.pathname.split("/").filter(Boolean);
  if (["permalink.php", "story.php"].includes(parts[0]?.toLowerCase())) {
    return JSON.stringify(["post", url.searchParams.get("story_fbid")]);
  }
  if (parts[0]?.toLowerCase() === "reel") {
    return JSON.stringify(["reel", parts[1]]);
  }
  return JSON.stringify(["post", parts[2]]);
}

// ASVS 1.5.2, 2.2.1: parse only bounded JSON data, explicitly select supported fields,
// and validate the entire manifest before initiating any media writes.
export function parseFacebookThumbnailBatch(input: string): FacebookThumbnailBatchRow[] {
  if (input.length > MAX_BATCH_INPUT_LENGTH) throw new Error("ข้อมูลชุดภาพปกใหญ่เกินกำหนด");
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    throw new Error("กรุณาใส่รายการ JSON ที่ถูกต้อง");
  }
  if (!Array.isArray(value) || value.length === 0 || value.length > FACEBOOK_THUMBNAIL_BATCH_LIMIT) {
    throw new Error(`ต้องมี 1–${FACEBOOK_THUMBNAIL_BATCH_LIMIT} รายการต่อชุด`);
  }
  const numbers = new Set<number>();
  const postIds = new Set<string>();

  return value.map((entry: unknown, index): FacebookThumbnailBatchRow => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`รายการที่ ${index + 1} ไม่ถูกต้อง`);
    }
    const row = entry as Record<string, unknown>;
    const n = row.n;
    const sourceUrl = typeof row.sourceUrl === "string" ? row.sourceUrl.trim() : "";
    const title = typeof row.title === "string" ? row.title.trim() : "";
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1 || numbers.has(n)) {
      throw new Error(`ลำดับรายการที่ ${index + 1} ไม่ถูกต้องหรือซ้ำ`);
    }
    // ASVS 1.2.2, 2.2.2: shared permalink validation; server proxy independently validates requests.
    if (!title || title.length > 1000 || !isValidFacebookPostUrl(sourceUrl)) {
      throw new Error(`รายการ ${n} ต้องมีชื่อเรื่องและ URL โพสต์หรือ Reel Facebook โดยตรง`);
    }
    const identity = postIdentity(sourceUrl);
    if (postIds.has(identity)) throw new Error(`โพสต์ Facebook รายการ ${n} ซ้ำ`);
    numbers.add(n);
    postIds.add(identity);
    return { n, sourceUrl, title };
  });
}

export function summarizeFacebookThumbnailBatch(
  results: FacebookThumbnailBatchResult[]
): FacebookThumbnailBatchSummary {
  return {
    total: results.length,
    ready: results.filter((row) => row.status === "ready").length,
    failed: results.filter((row) => row.status === "failed").length,
    pending: results.filter((row) => row.status === "pending").length
  };
}

function isAuthStop(error: unknown) {
  return error instanceof CmsAuthError && [401, 403, 428].includes(error.status);
}

function failureReason(error: unknown) {
  if (isAuthStop(error)) return "ต้องเข้าสู่ระบบหรือยืนยันสิทธิ์ใหม่";
  if (error instanceof Error && error.message === "Unable to create Facebook thumbnail") {
    return "Facebook ไม่ส่งภาพตัวอย่างสาธารณะ";
  }
  return "สร้างหรือบันทึกข้อมูลภาพปกไม่สำเร็จ กรุณาลองใหม่";
}

export interface FacebookThumbnailBatchOptions {
  onProgress?: (results: FacebookThumbnailBatchResult[]) => void;
}

export async function prepareFacebookThumbnailBatch(
  rows: FacebookThumbnailBatchResult[],
  { onProgress }: FacebookThumbnailBatchOptions = {}
) {
  const results = [...rows];
  const pendingIndices = results.flatMap((row, index) => (row.status === "ready" ? [] : [index]));
  let authStopped = false;
  onProgress?.([...results]);

  // ASVS 2.3.1, 2.3.2: media preparation is isolated from publication, bounded at
  // three concurrent calls, and keeps successful persist results during retry.
  for (let offset = 0; offset < pendingIndices.length; offset += CONCURRENCY) {
    const indices = pendingIndices.slice(offset, offset + CONCURRENCY);
    await Promise.all(
      indices.map(async (index) => {
        const { n, title, sourceUrl } = results[index];
        try {
          const asset = await importFacebookThumbnailAsset({
            sourceUrl,
            name: `Facebook - ${title}`.slice(0, 160),
            owner: "Admin"
          });
          if (!asset.id || asset.type !== "image" || !asset.driveUrl) {
            throw new Error("Invalid persisted image");
          }
          results[index] = { n, title, sourceUrl, status: "ready", featuredMediaId: asset.id };
        } catch (error) {
          authStopped ||= isAuthStop(error);
          results[index] = { n, title, sourceUrl, status: "failed", reason: failureReason(error) };
        }
        onProgress?.([...results]);
      })
    );
    if (authStopped) break;
  }

  return { results, authStopped, summary: summarizeFacebookThumbnailBatch(results) };
}
