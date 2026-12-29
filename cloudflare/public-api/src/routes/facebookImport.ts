import {
  canonicalFacebookPermalink,
  facebookReelSourceDigest,
  verifiedFacebookReelSource,
  FACEBOOK_REEL_IMPORT_FIELDS,
  facebookImportTitle,
  FACEBOOK_ID,
  FACEBOOK_IMPORT_CATEGORIES,
  FACEBOOK_IMPORT_GRAPH,
  FACEBOOK_IMPORT_PATH,
  parseFacebookImportScope,
  type FacebookImportScope
} from "../../../../shared/facebookImportScope.ts";
import { constantTimeTextEqual } from "../auth/cmsSessionCrypto";
import { CONTENT_ADMIN_ROW_COLUMNS, MEDIA_ASSET_ROW_COLUMNS } from "../db/schema";
import type { Env } from "../env";
import { json, jsonError } from "../responses";
import { invalidatePublicReadCacheAfterAdminMutation } from "../publicReadCacheInvalidation";

export { FACEBOOK_IMPORT_PATH };
const ACTOR = "automation:facebook-import";
const OWNER = "facebook-import";
const MAX_IMAGE = 1536 * 1024;
type RecordValue = Record<string, unknown>;

class Refused extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}
function need(value: unknown, status: number, message: string): asserts value {
  if (!value) throw new Refused(status, message);
}
function object(value: unknown): RecordValue {
  need(value && typeof value === "object" && !Array.isArray(value), 422, "invalid provider response");
  return value as RecordValue;
}
function secureUrl(value: unknown, hosts: (host: string) => boolean) {
  need(typeof value === "string" && value.length <= 4096, 422, "invalid provider URL");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Refused(422, "invalid provider URL");
  }
  need(
    url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash && hosts(url.hostname),
    422,
    "invalid provider URL"
  );
  return url;
}
async function bounded(response: Response, maximum: number) {
  need(Number(response.headers.get("content-length") || 0) <= maximum, 413, "response exceeds size limit");
  const reader = response.body?.getReader();
  need(reader, 422, "empty response");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      need(length <= maximum, 413, "response exceeds size limit");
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
async function parseJson(response: Response, maximum: number) {
  try {
    return object(
      JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(await bounded(response, maximum)))
    );
  } catch (error) {
    if (error instanceof Refused) throw error;
    throw new Refused(422, "invalid JSON");
  }
}
async function sha256(value: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
const duplicate = `(id = ? OR slug = ? OR substr(id, -length(?)-1) = '-' || ? OR substr(slug,-length(?)-1) = '-' || ?
  OR canonical_url IN (?, ?) OR instr(canonical_url, ?) > 0)`;
function duplicateBindings(id: string, slug: string, postId: string, canonical: string, alternative: string) {
  return [id, slug, postId, postId, postId, postId, canonical, alternative, postId];
}
function canonicalIdentity(scope: FacebookImportScope, pageId: string, postId: string, raw: unknown) {
  try {
    return {
      canonical: canonicalFacebookPermalink(scope, postId, raw),
      alternative: `https://www.facebook.com/${pageId}/posts/${postId}`
    };
  } catch {
    throw new Refused(422, "post permalink does not match college source");
  }
}
function titleFromMessage(message: string) {
  const title = facebookImportTitle(message);
  need(title.length > 0, 422, "source has no text");
  return title;
}
async function graphSource(env: Env, scope: FacebookImportScope, pageId: string, postId: string) {
  const url = new URL(`${FACEBOOK_IMPORT_GRAPH}/${pageId}_${postId}`);
  url.searchParams.set(
    "fields",
    "id,from{id},message,created_time,permalink_url,full_picture,is_published,privacy,targeting,attachments{type,media,subattachments{type,media}}"
  );
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${env.FACEBOOK_IMPORT_GRAPH_TOKEN}`, Accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    cache: "no-store"
  });
  // Pinned Worker date precedes redirect:error support. Manual never follows; refuse all 3xx.
  need(response.status < 300 || response.status >= 400, 502, "Facebook source unavailable");
  need(response.ok, 502, "Facebook source unavailable");
  const source = await parseJson(response, 128 * 1024);
  const author = object(source.from);
  const privacy = object(source.privacy);
  need(
    typeof source.id === "string" &&
      source.id.split("_").length === 2 &&
      scope.pageIds.has(source.id.split("_")[0]) &&
      source.id.split("_")[1] === postId &&
      scope.pageIds.has(String(author.id)) &&
      source.is_published === true &&
      privacy.value === "EVERYONE" &&
      (source.targeting == null || Object.keys(object(source.targeting)).length === 0),
    422,
    "source is not a verified public college post"
  );
  const { canonical, alternative } = canonicalIdentity(scope, pageId, postId, source.permalink_url);
  need(
    typeof source.message === "string" && source.message.trim().length > 0 && source.message.length <= 12000,
    422,
    "invalid source text"
  );
  need(typeof source.created_time === "string", 422, "invalid source timestamp");
  const timestamp = Date.parse(source.created_time);
  need(Number.isFinite(timestamp) && timestamp <= Date.now() + 60000, 422, "invalid source timestamp");
  const attachments = object(source.attachments).data;
  need(Array.isArray(attachments) && attachments.length > 0, 422, "source has no verified photo attachment");
  const first = object(attachments[0]);
  const children = first.type === "album" ? object(first.subattachments).data : [first];
  need(Array.isArray(children) && children.length > 0, 422, "source has no verified photo attachment");
  const photo = object(children[0]);
  need(photo.type === "photo", 422, "source has no verified photo attachment");
  const image = object(object(photo.media).image);
  const imageUrl = secureUrl(image.src, (host) => host === "fbcdn.net" || host.endsWith(".fbcdn.net"));
  return { canonical, alternative, message: source.message, timestamp: new Date(timestamp).toISOString(), imageUrl };
}
async function graphReelSource(env: Env, scope: FacebookImportScope, videoId: string) {
  const url = new URL(FACEBOOK_IMPORT_GRAPH + "/" + videoId);
  url.searchParams.set("fields", FACEBOOK_REEL_IMPORT_FIELDS);
  const token = env.FACEBOOK_IMPORT_GRAPH_TOKEN || "";
  const identity = await fetch(FACEBOOK_IMPORT_GRAPH + "/me?fields=id", {
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    cache: "no-store"
  });
  need(
    identity.ok && (await parseJson(identity, 16 * 1024)).id === scope.pageId,
    422,
    "source is not a verified public college Reel"
  );
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    cache: "no-store"
  });
  need(response.status < 300 || response.status >= 400, 502, "Facebook source unavailable");
  need(response.ok, 502, "Facebook source unavailable");
  const value = await parseJson(response, 128 * 1024);
  try {
    const source = verifiedFacebookReelSource(scope, videoId, value, token);
    return { ...source, alternative: "https://www.facebook.com/reel/" + videoId };
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "REEL_TEXT_REFUSED") throw new Refused(422, "invalid source text");
      if (error.message === "REEL_TIMESTAMP_REFUSED") throw new Refused(422, "invalid source timestamp");
      if (error.message === "REEL_PREVIEW_REFUSED") throw new Refused(422, "invalid provider URL");
    }
    throw new Refused(422, "source is not a verified public college Reel");
  }
}
function reelDuplicateGuard(scope: FacebookImportScope, videoId: string, canonical: string, legacyPostId?: string) {
  const ids = [...new Set([videoId, ...(legacyPostId ? [legacyPostId] : [])])];
  const bindings = ids.flatMap((id) =>
    duplicateBindings(
      "facebook-post-" + scope.pageId + "-" + id,
      "facebook-" + scope.pageId + "-" + id,
      id,
      canonical,
      "https://www.facebook.com/" + scope.pageId + "/posts/" + id
    )
  );
  const redirects = ids.flatMap((id) => ["facebook-" + scope.pageId + "-" + id, id, id]);
  const sql =
    "NOT EXISTS (SELECT 1 FROM contents WHERE " +
    ids.map(() => "(" + duplicate + ")").join(" OR ") +
    ") AND NOT EXISTS (SELECT 1 FROM content_redirects WHERE " +
    ids.map(() => "(old_slug = ? OR substr(old_slug,-length(?)-1) = '-' || ?)").join(" OR ") +
    ")";
  return { sql, params: [...bindings, ...redirects] };
}
function rasterMime(bytes: Uint8Array, mime: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    mime === "image/png" &&
    bytes.length >= 45 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v) &&
    view.getUint32(12) === 0x49484452
  ) {
    const w = view.getUint32(16),
      h = view.getUint32(20);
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
        return Math.min(w, h) >= 120 && Math.max(w, h) >= 240 && w <= 10000 && h <= 10000;
      }
      offset += size;
    }
  }
  return false;
}
function encodeBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}
async function bridge(env: Env, resource: string, payload: RecordValue) {
  const url = secureUrl(env.FACEBOOK_IMPORT_MEDIA_BRIDGE_URL, (host) => host === "script.google.com");
  need(/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname) && !url.search, 503, "import media unavailable");
  url.searchParams.set("resource", resource);
  let response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, appsScriptBridgeToken: env.FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN }),
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
    cache: "no-store"
  });
  if (response.status === 302 || response.status === 303) {
    const target = secureUrl(response.headers.get("location"), (host) => host === "script.googleusercontent.com");
    await response.body?.cancel();
    response = await fetch(target, { redirect: "manual", signal: AbortSignal.timeout(15000), cache: "no-store" });
  }
  // Only the original bridge 302/303 may take the validated, credential-free result hop.
  need(response.status < 300 || response.status >= 400, 502, "import media unavailable");
  need(response.ok, 502, "import media unavailable");
  const data = await parseJson(response, 16 * 1024);
  need(
    !data.error && !(typeof data.statusCode === "number" && data.statusCode >= 400),
    502,
    "import media unavailable"
  );
  return data;
}
async function prepareMedia(env: Env, imageUrl: URL, postId: string, title: string, now: string) {
  const response = await fetch(imageUrl, { redirect: "manual", signal: AbortSignal.timeout(15000), cache: "no-store" });
  need(response.status < 300 || response.status >= 400, 502, "source image unavailable");
  need(response.ok, 502, "source image unavailable");
  const mime = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
  const bytes = await bounded(response, MAX_IMAGE);
  need(rasterMime(bytes, mime), 422, "source image is not a usable verified raster");
  const digest = await sha256(bytes);
  const id = `facebook-graph-${postId}-${digest.slice(0, 32)}`;
  const metadata = {
    id,
    name: title,
    type: "image",
    owner: OWNER,
    fileName: id + (mime === "image/png" ? ".png" : ".jpg"),
    mimeType: mime,
    uploadKey: id,
    totalBytes: bytes.length
  };
  let result = await bridge(env, "media-upload-start", metadata);
  if (result.uploadComplete !== true) {
    const uploadUrl = secureUrl(result.uploadUrl, (host) => host === "www.googleapis.com");
    need(
      uploadUrl.pathname === "/upload/drive/v3/files" &&
        result.nextByte === 0 &&
        typeof result.chunkSizeBytes === "number" &&
        result.chunkSizeBytes >= bytes.length,
      502,
      "unexpected media upload contract"
    );
    result = await bridge(env, "media-upload-chunk", {
      ...metadata,
      uploadUrl: uploadUrl.href,
      chunkBase64: encodeBase64(bytes),
      startByte: 0,
      endByte: bytes.length - 1
    });
  }
  need(result.uploadComplete === true, 502, "media upload incomplete");
  const asset = object(result.asset);
  need(
    asset.id === id &&
      asset.type === "image" &&
      asset.mimeType === mime &&
      typeof asset.fileId === "string" &&
      /^[A-Za-z0-9_-]{10,200}$/.test(asset.fileId),
    422,
    "media receipt mismatch"
  );
  const fileId = asset.fileId;
  const driveUrl = `https://drive.google.com/file/d/${fileId}/view`;
  const preview = `https://drive.google.com/thumbnail?id=${fileId}&sz=w1200`;
  return {
    id,
    name: title,
    type: "image",
    size: String(bytes.length),
    owner: OWNER,
    drive_url: driveUrl,
    file_id: fileId,
    mime_type: mime,
    preview_url: preview,
    embed_url: `https://drive.google.com/file/d/${fileId}/preview`,
    thumbnail_url: preview,
    updated_at: now
  };
}
function replyError(error: unknown) {
  return error instanceof Refused
    ? jsonError(error.message, error.status)
    : jsonError("Facebook import unavailable", 502);
}
function requireNativeAccess(request: Request, scope: FacebookImportScope, access?: CloudflareAccessContext) {
  need(access?.aud === scope.accessAud, 403, "Access context refused");
  const cookie = request.headers.get("Cookie");
  if (cookie === null || cookie === "") return;

  // The caller never sends browser cookies. Only tolerate the exact edge-managed Access
  // application token, and only when the Worker runtime authenticated this invocation.
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  need(cookie.startsWith("CF_Authorization=") && !cookie.includes(";"), 403, "interactive cookie forbidden");
  need(
    assertion &&
      assertion.length <= 8192 &&
      /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(assertion) &&
      cookie === `CF_Authorization=${assertion}`,
    403,
    "Access cookie assertion refused"
  );
}

export async function handleFacebookImport(
  request: Request,
  env: Env,
  access?: CloudflareAccessContext
): Promise<Response> {
  const execute = async () => {
    need(request.method === "POST", 405, "method not allowed");
    need(!request.headers.has("Origin"), 403, "request origin forbidden");
    need(!new URL(request.url).search, 403, "query authentication forbidden");
    let scope: FacebookImportScope;
    try {
      scope = parseFacebookImportScope(env.FACEBOOK_IMPORT_SCOPE);
    } catch {
      throw new Refused(503, "Facebook import scope unavailable");
    }
    // Cloudflare native context is the authoritative exact application proof (Service Auth).
    // https://developers.cloudflare.com/workers/configuration/cloudflare-access/
    requireNativeAccess(request, scope, access);
    const configured = env.FACEBOOK_IMPORT_TOKEN_SHA256 || "";
    const expiry = Date.parse(env.FACEBOOK_IMPORT_EXPIRES_AT || "");
    need(
      env.FACEBOOK_IMPORT_ENABLED === "true" &&
        /^[a-f0-9]{64}$/.test(configured) &&
        expiry > Date.now() &&
        env.FACEBOOK_IMPORT_GRAPH_TOKEN &&
        env.FACEBOOK_IMPORT_MEDIA_BRIDGE_URL &&
        env.FACEBOOK_IMPORT_MEDIA_BRIDGE_TOKEN &&
        env.FACEBOOK_IMPORT_RATE_LIMITER &&
        env.DB,
      503,
      "Facebook import unavailable"
    );
    const token = /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(request.headers.get("Authorization") || "")?.[1];
    need(
      token && (await constantTimeTextEqual(await sha256(new TextEncoder().encode(token)), configured)),
      401,
      "invalid service authorization"
    );
    need((await env.FACEBOOK_IMPORT_RATE_LIMITER.limit({ key: ACTOR })).success, 429, "Facebook import rate limited");
    need(
      (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase() === "application/json",
      415,
      "JSON required"
    );
    const body = await parseJson(new Response(request.body, { headers: request.headers }), 1024);
    const isReel =
      Object.keys(body).sort().join(",") === "category,editorialReviewed,kind,pageId,postId,sourceDigest" &&
      body.kind === "reel" &&
      body.editorialReviewed === true &&
      typeof body.sourceDigest === "string" &&
      /^[a-f0-9]{64}$/.test(body.sourceDigest);
    need(
      (isReel || Object.keys(body).sort().join(",") === "category,pageId,postId") &&
        typeof body.pageId === "string" &&
        scope.pageIds.has(body.pageId) &&
        typeof body.postId === "string" &&
        FACEBOOK_ID.test(body.postId) &&
        typeof body.category === "string" &&
        FACEBOOK_IMPORT_CATEGORIES.has(body.category),
      422,
      "unsupported import scope"
    );
    const { pageId, postId, category } = body;
    const reelSource = isReel ? await graphReelSource(env, scope, postId) : null;
    const source = reelSource ?? (await graphSource(env, scope, pageId, postId));
    if (reelSource)
      need(
        (await facebookReelSourceDigest(postId, source.canonical, source.message, source.timestamp)) ===
          body.sourceDigest,
        422,
        "reviewed Reel source changed"
      );
    const canonicalPage = scope.pageId;
    const id = `facebook-post-${canonicalPage}-${postId}`;
    const slug = `facebook-${canonicalPage}-${postId}`;
    const bindings = duplicateBindings(id, slug, postId, source.canonical, source.alternative);
    const guard = reelSource
      ? reelDuplicateGuard(scope, postId, source.canonical, reelSource.legacyPostId)
      : {
          sql: `NOT EXISTS (SELECT 1 FROM contents WHERE ${duplicate}) AND NOT EXISTS (SELECT 1 FROM content_redirects WHERE old_slug = ?)`,
          params: [...bindings, slug]
        };
    const absence = guard.sql;
    const db = env.DB;
    need(
      !(await db
        .prepare(`SELECT 1 WHERE NOT (${absence})`)
        .bind(...guard.params)
        .first()),
      409,
      "source already exists or conflicts"
    );
    const now = new Date().toISOString();
    const title = titleFromMessage(source.message);
    const media = await prepareMedia(env, source.imageUrl, postId, title, now);
    const summary = [...source.message.trim()].slice(0, 500).join("");
    const content = {
      id,
      slug,
      type: "news",
      status: "published",
      title,
      summary,
      body_snapshot: source.message,
      category,
      tags_json: "[]",
      seo_title: title,
      seo_description: summary,
      canonical_url: source.canonical,
      featured: 0,
      reading_minutes: 1,
      template: "facebook-embed",
      body_doc_id: "",
      body_doc_url: "",
      featured_media_id: media.id,
      media_ids_json: JSON.stringify([media.id]),
      view_count: 0,
      last_viewed_at: "",
      updated_at: now,
      publish_at: source.timestamp,
      owner: OWNER,
      created_at: source.timestamp,
      deleted_at: "",
      created_by: ACTOR,
      updated_by: ACTOR,
      revision: 1
    };
    const results = await db.batch([
      db
        .prepare(
          `INSERT INTO media_assets (${MEDIA_ASSET_ROW_COLUMNS.join(",")}) SELECT ${MEDIA_ASSET_ROW_COLUMNS.map(() => "?").join(",")} WHERE ${absence} ON CONFLICT(id) DO NOTHING`
        )
        .bind(...MEDIA_ASSET_ROW_COLUMNS.map((column) => media[column]), ...guard.params),
      db
        .prepare(
          `INSERT INTO contents (${CONTENT_ADMIN_ROW_COLUMNS.join(",")}) SELECT ${CONTENT_ADMIN_ROW_COLUMNS.map(() => "?").join(",")} WHERE ${absence} AND EXISTS (SELECT 1 FROM media_assets WHERE id=? AND file_id=? AND mime_type=? AND owner=?) RETURNING id,slug,revision`
        )
        .bind(
          ...CONTENT_ADMIN_ROW_COLUMNS.map((column) => content[column]),
          ...guard.params,
          media.id,
          media.file_id,
          media.mime_type,
          OWNER
        )
    ]);
    // D1 meta.changes includes trigger writes, not just inserted content rows.
    const inserted = results[1]?.results;
    need(Array.isArray(inserted) && inserted.length === 1, 409, "source already exists or conflicts");
    const receipt = inserted[0] as { id?: unknown; slug?: unknown; revision?: unknown };
    need(receipt.id === id && receipt.slug === slug && receipt.revision === 1, 502, "Facebook import unavailable");
    const result = json({ id, slug, revision: 1 }, { status: 201 });
    try {
      await invalidatePublicReadCacheAfterAdminMutation(
        new Request(new URL("/api/admin/content", request.url), { method: "POST" }),
        env,
        result
      );
    } catch {
      // Existing public cache TTL remains as fallback for this committed import.
    }
    return result;
  };
  let response: Response;
  try {
    response = await execute();
  } catch (error) {
    response = replyError(error);
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}
