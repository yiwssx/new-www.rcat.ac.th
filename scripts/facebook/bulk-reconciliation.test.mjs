// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  FACEBOOK_RECONCILIATION_SNAPSHOT_SQL,
  createFacebookPublicationVerification,
  reconcileFacebookCandidates
} from "./bulk-reconciliation.mjs";

const source = {
  id: "new",
  slug: "facebook-page-123456",
  postId: "123456",
  postKey: "pfbidAbcdef",
  canonicalUrls: ["https://facebook.com/page/posts/123456", "https://facebook.com/reel/987654"]
};

describe("bounded Facebook bulk reconciliation", () => {
  it("retains historical aliases and all lifecycle states without querying D1 per candidate", () => {
    const rows = [
      { id: "id", slug: "old-123456", canonical_url: "", status: "draft" },
      { id: "new", slug: "another", canonical_url: "", status: "draft" },
      { id: "slug", slug: source.slug, canonical_url: "", status: "archived" },
      { id: "canonical", slug: "other", canonical_url: "https://facebook.com/reel/987654", deleted_at: "old" },
      { id: "oldalias", slug: "older", canonical_url: "https://facebook.com/old/posts/123456?source=1" },
      { id: "key", slug: "key", canonical_url: "https://facebook.com/story.php?story_fbid=pfbidAbcdef" },
      { id: "different", slug: "different", canonical_url: "https://facebook.com/page/posts/987" }
    ];
    const snapshot = rows.map((row) => ({ ...row, snapshot_total: rows.length }));
    expect(reconcileFacebookCandidates(snapshot, [source])[0].matches.map((row) => row.id)).toEqual([
      "id",
      "new",
      "slug",
      "canonical",
      "oldalias",
      "key"
    ]);
    expect(FACEBOOK_RECONCILIATION_SNAPSHOT_SQL).not.toMatch(/JOIN|SELECT \*/i);
  });

  it("fails closed on duplicate/incomplete manifests and snapshots", () => {
    const snapshot = [{ id: "old", slug: "old", canonical_url: "", snapshot_total: 1 }];
    expect(() => reconcileFacebookCandidates(snapshot, [source, source])).toThrow("Duplicate manifest");
    expect(() => reconcileFacebookCandidates(snapshot, [source, { ...source, id: "different" }])).toThrow(
      "Duplicate candidate"
    );
    expect(() => reconcileFacebookCandidates([], [source])).toThrow("complete authoritative");
    expect(() => reconcileFacebookCandidates([{ ...snapshot[0], snapshot_total: 2 }], [source])).toThrow(
      "complete authoritative"
    );
    expect(() => reconcileFacebookCandidates([{ id: "missing", snapshot_total: 1 }], [source])).toThrow(
      "missing reconciliation"
    );
    expect(() => reconcileFacebookCandidates(snapshot, [{ ...source, canonicalUrls: [] }])).toThrow(
      "canonical URL aliases"
    );
    expect(() => createFacebookPublicationVerification([{ id: "x", revision: -1, updated_at: "now" }])).toThrow(
      "Invalid expected revision"
    );
  });

  it("verifies expected revision and timestamp using an indexed outer manifest loop", () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(`CREATE TABLE contents (
        id TEXT PRIMARY KEY, slug TEXT, canonical_url TEXT, revision INTEGER, updated_at TEXT,
        status TEXT, template TEXT, deleted_at TEXT
      );`);
      const insert = db.prepare("INSERT INTO contents VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      for (let i = 0; i < 2000; i += 1) {
        insert.run(`row-${i}`, "", "", 1, "2026-12-03", "published", "facebook-embed", "");
      }
      db.exec("UPDATE contents SET status='draft' WHERE id='row-1'");
      const rows = [
        { id: "row-0", revision: 1, updated_at: "2026-12-03" },
        { id: "row-1", revision: 1, updated_at: "2026-12-03" },
        { id: "row-2", revision: 2, updated_at: "2026-12-03" },
        { id: "missing", revision: 1, updated_at: "2026-12-03" },
        { id: "row-3", revision: 1, updated_at: "wrong" }
      ];
      const { sql, bindings } = createFacebookPublicationVerification(rows);
      expect({ ...db.prepare(sql).get(...bindings) }).toEqual({ matching: 1, expected: 5 });
      const plan = db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...bindings)
        .map((row) => row.detail)
        .join("\n");
      expect(plan).toMatch(/SCAN expected/);
      expect(plan).toMatch(/SEARCH c USING INDEX .*\(id=\?\)/);
      expect(plan).not.toMatch(/SCAN c\b/);
    } finally {
      db.close();
    }
  });
});
