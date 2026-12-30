import { pathToFileURL } from "node:url";
import { FACEBOOK_ID, FACEBOOK_REEL_FIELDS } from "../../shared/facebookImportScope.ts";
import { CALLER_FIELDS, PAGE_LIMIT, exactPost, graphRead, publicSource, reviewedScope } from "./graph-read-probe.mjs";

const ATTACHMENTS = ",attachments{type,target{id,url},media{image}}";
const WRAPPERS = CALLER_FIELDS + ",parent_id" + ATTACHMENTS;
const ORIGIN_POST = CALLER_FIELDS + ATTACHMENTS;
const MAX_ORIGINS = 8;
const COMPOUND_ID = /^\d{8,25}_\d{8,25}$/;

function present(raw, token) {
  return (
    typeof raw === "string" &&
    raw.length <= 12000 &&
    Boolean(raw.trim()) &&
    !raw.includes(token) &&
    !/EA[A-Za-z0-9_-]{25,}|access_token|##\[|::/i.test(raw) &&
    !/จดหมายข่าว|newsletter/i.test(raw.normalize("NFKC").replace(/[\s\p{Cf}_-]/gu, ""))
  );
}

function facebookPath(raw) {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.hash ||
      url.search ||
      !["www.facebook.com", "facebook.com", "m.facebook.com", "web.facebook.com"].includes(url.hostname) ||
      raw !== url.origin + url.pathname
    )
      return null;
    return url.pathname;
  } catch {
    return null;
  }
}

function videoPath(raw, id) {
  const path = facebookPath(raw) || (typeof raw === "string" && raw.startsWith("/") ? raw : "");
  const parts = path.endsWith("/") ? path.slice(0, -1).split("/") : path.split("/");
  const video =
    parts.length === 4 &&
    parts[0] === "" &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(parts[1]) &&
    parts[2] === "videos" &&
    parts[3] === id;
  return path === "/reel/" + id || path === "/reel/" + id + "/" || video;
}

function attachments(row) {
  const data = row?.attachments?.data;
  return Array.isArray(data) && data.length <= 20 ? data : [];
}

// A parent is a provider relationship, not a user-supplied URL. A video is
// investigated only when the provider's attachment target and exact URL agree.
// These signals are diagnostic; they never confer publishing authority.
function relationship(row, scope) {
  if (row.parent_id != null && row.parent_id !== "") {
    if (
      typeof row.parent_id !== "string" ||
      !COMPOUND_ID.test(row.parent_id) ||
      scope.permalinkIds.has(row.parent_id.split("_")[0])
    )
      return { state: "PARENT_UNVERIFIED" };
    return { kind: "post", id: row.parent_id, state: "PARENT" };
  }
  const data = attachments(row);
  if (data.length !== 1) return { state: "ATTACHMENT_UNRESOLVED" };
  const target = data[0]?.target;
  const id = target?.id;
  if (
    typeof id === "string" &&
    FACEBOOK_ID.test(id) &&
    videoPath(target.url, id) &&
    ["share", "video", "video_inline", "video_autoplay", "reel"].includes(data[0]?.type)
  )
    return { kind: "video", id, state: "VIDEO_TARGET" };
  return { state: "ATTACHMENT_UNRESOLVED" };
}

function originEvidence(scope, relation, row, token) {
  if (!row) return { readable: false };
  const owner = row.from?.id;
  const author = typeof owner === "string" && FACEBOOK_ID.test(owner) && !scope.permalinkIds.has(owner);
  const exact = row.id === relation.id;
  const foreign = { pageId: owner, pageIds: new Set([owner]), permalinkIds: new Set([owner]) };
  const published = relation.kind === "post" ? row.is_published : row.published;
  const publicProof = author && exact && publicSource(foreign, row, published);
  const permalink =
    relation.kind === "post"
      ? Boolean(author && exactPost(foreign, row, relation.id.split("_")[1]))
      : videoPath(row.permalink_url, relation.id);
  // Only field presence; preview bytes and original content must be separately verified.
  const caption = present(relation.kind === "post" ? row.message : row.description, token);
  const media =
    relation.kind === "post"
      ? attachments(row).some((a) => typeof a?.media?.image?.src === "string")
      : typeof row.picture === "string" && Boolean(row.picture);
  return { readable: true, exact, author, publicProof, permalink, caption, media };
}

export async function runSharedProbe(env, fetcher = fetch, log = console.log) {
  const scope = reviewedScope(env);
  const token = env.FACEBOOK_IMPORT_GRAPH_TOKEN;
  if (env.FACEBOOK_IMPORT_OPERATION !== "shared-probe" || !/^\S+$/.test(token || ""))
    throw new Error("SHARED_PROBE_REFUSED");
  async function read(path, fields, label, limit) {
    const r = await graphRead(fetcher, token, path, fields, label, limit);
    log(r.diagnostic);
    return r;
  }
  const me = await read("me", "id", "ME");
  if (me.value?.id !== scope.pageId) throw new Error("GRAPH_PAGE_IDENTITY_REFUSED");
  const counts = { posts: 0, feed: 0, ownPublic: 0, excluded: 0, unresolved: 0, parents: 0, videos: 0, probed: 0 };
  const seen = new Set();
  const observed = new Set();
  let available = 0;
  for (const [edge, label] of [
    ["posts", "SHARED_POSTS"],
    ["feed", "SHARED_FEED"]
  ]) {
    let result = await read(scope.pageId + "/" + edge, WRAPPERS, label, PAGE_LIMIT);
    if (!result.value && result.diagnostic.includes("KIND=HTTP; HTTP=400; META_CODE=100;")) {
      log("SHARED_PARENT_FIELD_UNAVAILABLE");
      result = await read(scope.pageId + "/" + edge, CALLER_FIELDS + ATTACHMENTS, label, PAGE_LIMIT);
    }
    const rows = result.value?.data;
    if (!Array.isArray(rows) || rows.length > PAGE_LIMIT) continue;
    available++;
    counts[edge] = rows.length;
    for (const row of rows) {
      const wrapper = typeof row?.id === "string" ? row.id.split("_")[1] : "";
      if (!FACEBOOK_ID.test(wrapper) || !exactPost(scope, row, wrapper)) {
        counts.excluded++;
        continue;
      }
      if (!seen.has(wrapper)) {
        seen.add(wrapper);
        counts.ownPublic++;
      }
      const rel = relationship(row, scope);
      const observation = JSON.stringify([wrapper, rel.state, rel.id]);
      if (observed.has(observation)) continue;
      observed.add(observation);
      if (!rel.kind) {
        // Ordinary posts with no parent and no shared/video signal are not reported.
        if (!row.parent_id && present(row.message, token) && !attachments(row).some((a) => a?.type === "share"))
          continue;
        counts.unresolved++;
        log(
          "SHARED_REVIEW=" + JSON.stringify({ wrapper, edge, relationship: rel.state, publication: "NOT_AUTHORIZED" })
        );
        continue;
      }
      if (rel.kind === "post") counts.parents++;
      else counts.videos++;
      if (counts.probed >= MAX_ORIGINS) {
        counts.unresolved++;
        continue;
      }
      counts.probed++;
      const result = await read(
        rel.id,
        rel.kind === "post" ? ORIGIN_POST : FACEBOOK_REEL_FIELDS,
        rel.kind === "post" ? "SHARED_ORIGIN_POST" : "SHARED_ORIGIN_VIDEO"
      );
      const evidence = originEvidence(scope, rel, result.value, token);
      log(
        "SHARED_REVIEW=" +
          JSON.stringify({
            wrapper,
            edge,
            relationship: rel.state,
            ...(evidence.publicProof && evidence.permalink ? { originId: rel.id } : {}),
            evidence,
            publication: "NOT_AUTHORIZED"
          })
      );
    }
  }
  log("SHARED_PROBE=" + JSON.stringify({ ...counts, available }) + "; NO_WRITES");
  if (!available) throw new Error("SHARED_PROBE_UNAVAILABLE");
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await runSharedProbe(process.env);
  } catch {
    console.error("SHARED_PROBE=REFUSED; NO_WRITES");
    process.exitCode = 1;
  }
}
