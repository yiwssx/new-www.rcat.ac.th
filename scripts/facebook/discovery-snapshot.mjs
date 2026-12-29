import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { validateProductionDatabaseId } from "../../cloudflare/public-api/scripts/productionDeployGuard.mjs";
import { assertProductionDatabaseIdentity } from "../../cloudflare/public-api/scripts/worker-production-preflight.mjs";
import { boundedJson, reviewedScope } from "./graph-read-probe.mjs";

// ASVS 1.2.4: one fixed projection, including drafts, deletions and retired slugs.
// A redirect is a reserved slug even if its destination has since disappeared.
export const SNAPSHOT_SQL = `SELECT id, slug, canonical_url, COUNT(*) OVER() AS snapshot_total FROM (
  SELECT id, slug, canonical_url FROM contents
  UNION ALL
  SELECT 'redirect:' || old_slug, old_slug, '' FROM content_redirects
) LIMIT 10001`;

export async function readSnapshot(env, fetcher = fetch) {
  reviewedScope(env);
  const account = env.FACEBOOK_IMPORT_ACCOUNT_ID;
  const database = validateProductionDatabaseId(env.RCAT_PRODUCTION_D1_DATABASE_ID);
  const token = env.CLOUDFLARE_D1_READ_TOKEN;
  if (
    !["discovery", "reels-probe"].includes(env.FACEBOOK_IMPORT_OPERATION) ||
    !/^[a-f0-9]{32}$/.test(account || "") ||
    account !== env.CLOUDFLARE_ACCOUNT_ID ||
    !/^\S+$/.test(token || "")
  )
    throw new Error("SNAPSHOT_REFUSED");

  const base = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}`;
  async function read(query) {
    const response = await fetcher(query ? base + "/query" : base, {
      method: query ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      ...(query ? { body: JSON.stringify({ sql: SNAPSHOT_SQL }) } : {}),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("SNAPSHOT_REFUSED");
    const payload = await boundedJson(response, 8 * 1024 * 1024);
    if (payload?.success !== true) throw new Error("SNAPSHOT_REFUSED");
    return payload.result;
  }
  assertProductionDatabaseIdentity([await read(false)], database);
  const result = await read(true);
  if (
    !Array.isArray(result) ||
    result.length !== 1 ||
    result[0]?.success !== true ||
    result[0].meta?.rows_written !== 0 ||
    !Array.isArray(result[0].results) ||
    result[0].results.length > 10000
  )
    throw new Error("SNAPSHOT_REFUSED");
  return result[0].results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const rows = await readSnapshot(process.env);
    await writeFile(join(process.env.RUNNER_TEMP, "facebook-snapshot.json"), JSON.stringify(rows), {
      flag: "wx",
      mode: 0o600
    });
  } catch {
    console.error("FACEBOOK_SNAPSHOT_REFUSED");
    process.exitCode = 1;
  }
}
