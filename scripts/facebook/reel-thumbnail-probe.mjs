import { pathToFileURL } from "node:url";
import {
  FACEBOOK_ID,
  FACEBOOK_REEL_IMPORT_FIELDS,
  verifiedFacebookReelSource
} from "../../shared/facebookImportScope.ts";
import { selectFacebookReelRaster } from "../../shared/facebookReelRaster.ts";
import { graphRead, reviewedScope } from "./graph-read-probe.mjs";

export async function probeReelThumbnail(env, fetcher = fetch, log = console.log) {
  const scope = reviewedScope(env);
  const id = env.FACEBOOK_IMPORT_POST_ID;
  const token = env.FACEBOOK_IMPORT_GRAPH_TOKEN;
  if (
    env.FACEBOOK_IMPORT_OPERATION !== "reel-thumbnail-probe" ||
    !FACEBOOK_ID.test(id || "") ||
    !/^\S+$/.test(token || "")
  )
    throw new Error("REEL_THUMBNAIL_REFUSED");
  const me = await graphRead(fetcher, token, "me", "id", "ME");
  log(me.diagnostic);
  if (me.value?.id !== scope.pageId) throw new Error("REEL_THUMBNAIL_REFUSED");
  const detail = await graphRead(fetcher, token, id, FACEBOOK_REEL_IMPORT_FIELDS, "REEL_DETAIL");
  log(detail.diagnostic);
  const source = verifiedFacebookReelSource(scope, id, detail.value, token);
  const selected = await selectFacebookReelRaster(
    id,
    source.imageUrl,
    token,
    fetcher,
    (value) => log("REEL_THUMBNAIL=" + JSON.stringify(value)),
    { scope, postId: source.legacyPostId }
  );
  log("REEL_THUMBNAIL=" + (selected ? "PASS" : "REFUSED") + "; NO_WRITES");
  return Boolean(selected);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (!(await probeReelThumbnail(process.env))) process.exitCode = 1;
  } catch {
    console.error("REEL_THUMBNAIL=REFUSED; NO_WRITES");
    process.exitCode = 1;
  }
}
