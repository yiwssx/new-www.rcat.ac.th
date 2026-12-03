-- Derived tag membership for indexed public archive reads. The canonical
-- contents row remains authoritative for status, visibility and response data.
-- No source row is rewritten; rollback to the old Worker remains compatible.
CREATE TABLE content_archive_tags (
  tag_key TEXT COLLATE NOCASE NOT NULL,
  content_type TEXT NOT NULL,
  content_id TEXT NOT NULL REFERENCES contents(id) ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY (tag_key, content_type, content_id)
) WITHOUT ROWID;

CREATE INDEX idx_content_archive_tags_content
  ON content_archive_tags (content_id);

-- JSON quote preserves the serialized token contract, including quotes,
-- backslashes and control characters. NOCASE matches SQLite LIKE's ASCII fold.
-- Invalid or non-array legacy payloads are treated as having no tags.
INSERT OR IGNORE INTO content_archive_tags (tag_key, content_type, content_id)
SELECT json_quote(tag.value), c.type, c.id
FROM contents c
CROSS JOIN json_each(CASE WHEN json_valid(c.tags_json) THEN
  CASE WHEN json_type(c.tags_json) = 'array' THEN c.tags_json ELSE '[]' END
  ELSE '[]' END) tag
WHERE c.status = 'published' AND COALESCE(c.deleted_at, '') = ''
  AND c.type IN ('news', 'announcement', 'blog') AND tag.type = 'text';

CREATE TRIGGER trg_content_archive_tags_insert
AFTER INSERT ON contents
WHEN NEW.status = 'published' AND COALESCE(NEW.deleted_at, '') = ''
  AND NEW.type IN ('news', 'announcement', 'blog')
BEGIN
  INSERT OR IGNORE INTO content_archive_tags (tag_key, content_type, content_id)
  SELECT json_quote(tag.value), NEW.type, NEW.id
  FROM json_each(CASE WHEN json_valid(NEW.tags_json) THEN
    CASE WHEN json_type(NEW.tags_json) = 'array' THEN NEW.tags_json ELSE '[]' END
    ELSE '[]' END) tag
  WHERE tag.type = 'text';
END;

-- Only membership-changing writes rebuild the index; analytics view updates
-- and ordinary edits that leave membership unchanged do not amplify writes.
CREATE TRIGGER trg_content_archive_tags_update
AFTER UPDATE OF id, type, status, deleted_at, tags_json ON contents
WHEN OLD.id IS NOT NEW.id OR OLD.type IS NOT NEW.type
  OR OLD.status IS NOT NEW.status OR OLD.deleted_at IS NOT NEW.deleted_at
  OR OLD.tags_json IS NOT NEW.tags_json
BEGIN
  DELETE FROM content_archive_tags WHERE content_id = OLD.id OR content_id = NEW.id;
  INSERT OR IGNORE INTO content_archive_tags (tag_key, content_type, content_id)
  SELECT json_quote(tag.value), NEW.type, NEW.id
  FROM json_each(CASE WHEN json_valid(NEW.tags_json) THEN
    CASE WHEN json_type(NEW.tags_json) = 'array' THEN NEW.tags_json ELSE '[]' END
    ELSE '[]' END) tag
  WHERE NEW.status = 'published' AND COALESCE(NEW.deleted_at, '') = ''
    AND NEW.type IN ('news', 'announcement', 'blog') AND tag.type = 'text';
END;

CREATE TRIGGER trg_content_archive_tags_delete
AFTER DELETE ON contents
BEGIN
  DELETE FROM content_archive_tags WHERE content_id = OLD.id;
END;
