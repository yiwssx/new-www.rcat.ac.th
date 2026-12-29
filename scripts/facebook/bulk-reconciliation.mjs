// Read-only bulk reconciliation. Take one authoritative, narrowly projected
// snapshot; match historic permalink aliases locally rather than evaluating
// an incoming-list × contents join against the production D1 budget.
export const FACEBOOK_RECONCILIATION_SNAPSHOT_SQL =
  "SELECT id, slug, canonical_url, status, deleted_at, revision, updated_at, COUNT(*) OVER() AS snapshot_total FROM contents";

const MAX_BATCH = 200;
const MAX_SOURCE_KEY_LENGTH = 256;

function requiredText(value, field, max = 2048) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`Invalid ${field}`);
  return value;
}

function validatedBatch(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_BATCH) {
    throw new Error(`Expected 1-${MAX_BATCH} manifest records`);
  }
  const ids = new Set();
  for (const row of rows) {
    const id = requiredText(row?.id, "content id");
    if (ids.has(id)) throw new Error("Duplicate manifest content id");
    ids.add(id);
  }
  return rows;
}

export function validateFacebookSnapshot(snapshot) {
  if (!Array.isArray(snapshot) || !snapshot.length || snapshot.some((row) => row?.snapshot_total !== snapshot.length)) {
    throw new Error("Expected a complete authoritative contents snapshot");
  }
  const seenSnapshotIds = new Set();
  for (const row of snapshot) {
    const id = requiredText(row?.id, "snapshot content id");
    if (seenSnapshotIds.has(id)) throw new Error("Duplicate snapshot content id");
    seenSnapshotIds.add(id);
    if (typeof row.slug !== "string" || typeof row.canonical_url !== "string") {
      throw new Error("Snapshot is missing reconciliation columns");
    }
  }
}
export function reconcileFacebookCandidates(snapshot, candidates) {
  validateFacebookSnapshot(snapshot);
  const seenSlugs = new Set();
  const seenUrls = new Set();
  const seenSourceKeys = new Set();
  return validatedBatch(candidates).map((candidate) => {
    const slug = requiredText(candidate.slug, "candidate slug");
    const postId = requiredText(candidate.postId, "post id", MAX_SOURCE_KEY_LENGTH);
    if (
      !Array.isArray(candidate.canonicalUrls) ||
      !candidate.canonicalUrls.length ||
      candidate.canonicalUrls.length > 8
    ) {
      throw new Error("Expected all reviewed canonical URL aliases");
    }
    const urls = new Set(candidate.canonicalUrls.map((url) => requiredText(url, "canonical URL")));
    const sourceKeys = [postId];
    if (candidate.postKey != null) sourceKeys.push(requiredText(candidate.postKey, "post key", MAX_SOURCE_KEY_LENGTH));
    if (
      seenSlugs.has(slug) ||
      [...urls].some((url) => seenUrls.has(url)) ||
      sourceKeys.some((key) => seenSourceKeys.has(key.toLowerCase()))
    ) {
      throw new Error("Duplicate candidate slug or source identity");
    }
    seenSlugs.add(slug);
    urls.forEach((url) => seenUrls.add(url));
    sourceKeys.forEach((key) => seenSourceKeys.add(key.toLowerCase()));
    const matches = snapshot.filter((row) => {
      // Preserve the conservative historic id/slug/exact-alias/suffix and
      // embedded source-key checks. False positives require review, never
      // automatic dismissal. Deleted/draft rows are deliberately included.
      return (
        row.id === candidate.id ||
        row.slug === slug ||
        sourceKeys.some((key) =>
          [row.id, row.slug].some((value) => value.toLowerCase().endsWith(`-${key.toLowerCase()}`))
        ) ||
        urls.has(row.canonical_url) ||
        row.canonical_url.toLowerCase().includes(`/posts/${postId.toLowerCase()}`) ||
        sourceKeys.some((key) => key.length > 5 && row.canonical_url.includes(key))
      );
    });
    return { id: candidate.id, matches };
  });
}

// ASVS 1.2.4: bind a single validated manifest parameter. The manifest must
// be the outer loop; each expected row is verified by the contents primary key.
export const FACEBOOK_PUBLICATION_VERIFICATION_SQL = `WITH expected AS MATERIALIZED (
  SELECT json_extract(value, '$.id') AS id,
         json_extract(value, '$.revision') AS revision,
         json_extract(value, '$.updated_at') AS updated_at
  FROM json_each(?)
)
SELECT COUNT(*) AS matching, (SELECT COUNT(*) FROM expected) AS expected
FROM expected CROSS JOIN contents c ON c.id = expected.id
WHERE c.revision = expected.revision AND c.updated_at = expected.updated_at
  AND c.status = 'published' AND c.template = 'facebook-embed'
  AND COALESCE(c.deleted_at, '') = ''`;

export function createFacebookPublicationVerification(rows) {
  const bindings = [
    JSON.stringify(
      validatedBatch(rows).map((row) => {
        if (!Number.isSafeInteger(row.revision) || row.revision < 0) throw new Error("Invalid expected revision");
        return {
          id: requiredText(row.id, "content id"),
          revision: row.revision,
          updated_at: requiredText(row.updated_at, "expected update timestamp")
        };
      })
    )
  ];
  return { sql: FACEBOOK_PUBLICATION_VERIFICATION_SQL, bindings };
}
