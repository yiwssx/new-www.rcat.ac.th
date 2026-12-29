import {
  FACEBOOK_ID,
  FACEBOOK_IMPORT_GRAPH,
  canonicalFacebookPermalink,
  type FacebookImportScope
} from "./facebookImportScope.ts";

const MAX_IMAGE = 1536 * 1024;
const MAX_ALTERNATIVES = 3;
const THUMBNAIL_LIMIT = 10;
const MAX_EDGE_ROWS = 50;
const MAX_GRAPH_BYTES = 256 * 1024;
type LegacyProof = { scope: FacebookImportScope; postId?: string };
type Diagnostic = {
  source: "PICTURE" | "THUMBNAIL" | "EDGE" | "LEGACY_POST" | "LEGACY_IMAGE";
  count?: number;
  reason: string;
  http?: number;
  mime?: "image/png" | "image/jpeg" | "OTHER";
  width?: number;
  height?: number;
};
type Raster = { bytes: Uint8Array; mime: string };
async function bounded(response: Response, maximum: number) {
  if (!(Number(response.headers.get("content-length") || 0) <= maximum)) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("RESPONSE_LIMIT");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("RESPONSE_LIMIT");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (!(length <= maximum)) throw new Error("RESPONSE_LIMIT");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export function rasterMime(bytes: Uint8Array, mime: string, dimensions?: (width: number, height: number) => void) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    mime === "image/png" &&
    bytes.length >= 45 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v) &&
    view.getUint32(12) === 0x49484452
  ) {
    const w = view.getUint32(16),
      h = view.getUint32(20);
    dimensions?.(w, h);
    if (view.getUint32(8) !== 13 || Math.min(w, h) < 120 || Math.max(w, h) < 240 || w > 10000 || h > 10000)
      return false;
    let offset = 8,
      data = false;
    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset),
        type = view.getUint32(offset + 4);
      if (length > bytes.length - offset - 12) return false;
      if (type === 0x49444154 && length > 0) data = true;
      offset += length + 12;
      if (type === 0x49454e44) return length === 0 && data && offset === bytes.length;
    }
    return false;
  }
  if (
    mime === "image/jpeg" &&
    bytes.length > 20 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes.at(-2) === 255 &&
    bytes.at(-1) === 217
  ) {
    let offset = 2;
    while (offset + 8 < bytes.length && bytes[offset] === 255) {
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) return false;
      const size = view.getUint16(offset);
      if (size < 2 || offset + size > bytes.length) return false;
      if (
        [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) &&
        size >= 8
      ) {
        const h = view.getUint16(offset + 3),
          w = view.getUint16(offset + 5);
        dimensions?.(w, h);
        return Math.min(w, h) >= 120 && Math.max(w, h) >= 240 && w <= 10000 && h <= 10000;
      }
      offset += size;
    }
  }
  return false;
}

function thumbnailUrl(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      url.pathname !== "/" &&
      (url.hostname === "fbcdn.net" || url.hostname.endsWith(".fbcdn.net"))
      ? url
      : null;
  } catch {
    return null;
  }
}

// Both the protected diagnostic and Worker use this exact selector. No URL,
// response text, provider identifier or credentials are returned in diagnostics.
export async function selectFacebookReelRaster(
  videoId: string,
  picture: URL,
  token: string,
  fetcher = fetch,
  report: (value: Diagnostic) => void = () => undefined,
  legacy?: LegacyProof
): Promise<Raster | null> {
  if (!FACEBOOK_ID.test(videoId) || !token || !thumbnailUrl(picture.href) || picture.href.includes(token)) return null;
  // One overall budget including response bodies, never follow provider paging.
  const budget = AbortSignal.timeout(30000);
  const seen = new Set<string>();
  async function inspect(url: URL, source: "PICTURE" | "THUMBNAIL" | "LEGACY_IMAGE"): Promise<Raster | null> {
    seen.add(url.href);
    const result: Diagnostic = { source, reason: "TRANSPORT" };
    try {
      const response = await fetcher(url, { method: "GET", redirect: "manual", cache: "no-store", signal: budget });
      result.http = response.status;
      if (!response.ok || response.redirected) {
        result.reason = (response.status >= 300 && response.status < 400) || response.redirected ? "REDIRECT" : "HTTP";
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      const mime = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
      result.mime = mime === "image/png" || mime === "image/jpeg" ? mime : "OTHER";
      if (result.mime === "OTHER") {
        result.reason = "MIME";
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      result.reason = "RESPONSE_LIMIT_OR_READ";
      const bytes = await bounded(response, MAX_IMAGE);
      result.reason = "RASTER_INVALID";
      if (
        !rasterMime(bytes, mime, (w, h) => {
          result.width = w;
          result.height = h;
        })
      ) {
        if (
          result.width !== undefined &&
          result.height !== undefined &&
          (Math.min(result.width, result.height) < 120 ||
            Math.max(result.width, result.height) < 240 ||
            result.width > 10000 ||
            result.height > 10000)
        )
          result.reason = "DIMENSIONS";
        return null;
      }
      result.reason = "PASS";
      return { bytes, mime };
    } catch {
      return null;
    } finally {
      report(result);
    }
  }
  const first = await inspect(picture, "PICTURE");
  if (first || budget.aborted) return first;
  const edge = new URL(FACEBOOK_IMPORT_GRAPH + "/" + videoId + "/thumbnails");
  edge.searchParams.set("fields", "uri,width,height,is_preferred");
  edge.searchParams.set("limit", String(THUMBNAIL_LIMIT));
  let rows: unknown[] = [];
  async function readGraph(url: URL, source: "EDGE" | "LEGACY_POST") {
    const result: Diagnostic = { source, reason: "TRANSPORT" };
    try {
      const response = await fetcher(url, {
        method: "GET",
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        redirect: "manual",
        cache: "no-store",
        signal: budget
      });
      result.http = response.status;
      if (!response.ok || response.redirected) {
        result.reason = response.redirected || (response.status >= 300 && response.status < 400) ? "REDIRECT" : "HTTP";
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      result.reason = "RESPONSE_READ";
      const bytes = await bounded(response, MAX_GRAPH_BYTES);
      result.reason = "JSON_INVALID";
      const value = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        result.reason = "SHAPE_INVALID";
        return null;
      }
      if (value.error) {
        result.reason = "PROVIDER_ERROR";
        return null;
      }
      if (source === "EDGE") {
        if (!Array.isArray(value.data)) {
          result.reason = "DATA_NOT_ARRAY";
          return null;
        }
        result.count = Math.min(value.data.length, MAX_EDGE_ROWS + 1);
        if (value.data.length > MAX_EDGE_ROWS) {
          result.reason = "ROW_LIMIT";
          return null;
        }
        result.reason =
          value.data.length === 0 ? "EMPTY" : value.data.length > THUMBNAIL_LIMIT ? "BOUNDED_OVER_RETURN" : "PASS";
      } else result.reason = "PASS";
      return value;
    } catch (error) {
      if (error instanceof Error && error.message === "RESPONSE_LIMIT") result.reason = "RESPONSE_LIMIT";
      return null;
    } finally {
      report(result);
    }
  }
  const response = await readGraph(edge, "EDGE");
  if (response) rows = response.data;
  const candidates = rows
    .flatMap((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        report({ source: "THUMBNAIL", reason: "ROW_SHAPE_INVALID" });
        return [];
      }
      const item = row as Record<string, unknown>;
      const url = thumbnailUrl(item.uri);
      if (!url || url.href.includes(token)) {
        report({ source: "THUMBNAIL", reason: "URL_INVALID" });
        return [];
      }
      const width = item.width,
        height = item.height;
      if (
        typeof width !== "number" ||
        typeof height !== "number" ||
        !Number.isSafeInteger(width) ||
        !Number.isSafeInteger(height) ||
        Math.min(width, height) < 120 ||
        Math.max(width, height) < 240 ||
        width > 10000 ||
        height > 10000
      ) {
        report({ source: "THUMBNAIL", reason: "METADATA_DIMENSIONS" });
        return [];
      }
      return [{ url, preferred: item.is_preferred === true, area: width * height }];
    })
    .sort((a, b) => Number(b.preferred) - Number(a.preferred) || b.area - a.area);
  let attempts = 0;
  for (const candidate of candidates) {
    if (seen.has(candidate.url.href)) continue;
    if (attempts >= MAX_ALTERNATIVES || budget.aborted) break;
    attempts++;
    const selected = await inspect(candidate.url, "THUMBNAIL");
    if (selected) return selected;
  }
  if (!legacy?.postId || !FACEBOOK_ID.test(legacy.postId) || budget.aborted) return null;
  // The Video already proved its Page post_id. Independently prove the exact
  // public Page post and its video attachment before accepting any image.
  const post = new URL(FACEBOOK_IMPORT_GRAPH + "/" + legacy.scope.pageId + "_" + legacy.postId);
  post.searchParams.set(
    "fields",
    "id,from{id},is_published,privacy,targeting,permalink_url,object_id,full_picture,attachments{type,target{id},media{image}}"
  );
  const value = await readGraph(post, "LEGACY_POST");
  if (!value) return null;
  const attachments = value.attachments?.data;
  const attachment = Array.isArray(attachments) && attachments.length === 1 ? attachments[0] : null;
  try {
    canonicalFacebookPermalink(legacy.scope, legacy.postId, value.permalink_url);
    if (
      value.id !== legacy.scope.pageId + "_" + legacy.postId ||
      !legacy.scope.pageIds.has(value.from?.id) ||
      value.is_published !== true ||
      value.privacy?.value !== "EVERYONE" ||
      value.privacy.allow ||
      value.privacy.deny ||
      (value.targeting != null &&
        (typeof value.targeting !== "object" ||
          Array.isArray(value.targeting) ||
          Object.keys(value.targeting).length)) ||
      !attachment ||
      !["video", "video_autoplay", "video_inline", "video_share"].includes(attachment.type) ||
      attachment.target?.id !== videoId ||
      (value.object_id != null && value.object_id !== videoId)
    )
      throw new Error("LEGACY_IDENTITY_REFUSED");
  } catch {
    report({ source: "LEGACY_POST", reason: "IDENTITY_REFUSED" });
    return null;
  }
  report({ source: "LEGACY_POST", reason: "IDENTITY_PASS" });
  for (const raw of [attachment.media?.image?.src, value.full_picture]) {
    const url = thumbnailUrl(raw);
    if (!url || url.href.includes(token)) {
      report({ source: "LEGACY_IMAGE", reason: "URL_INVALID" });
      continue;
    }
    if (seen.has(url.href) || budget.aborted) continue;
    const selected = await inspect(url, "LEGACY_IMAGE");
    if (selected) return selected;
  }
  return null;
}
