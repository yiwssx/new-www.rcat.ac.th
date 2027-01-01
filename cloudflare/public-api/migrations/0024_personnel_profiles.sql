-- One optional current classification per person. No inferred backfill.
-- Absent rows retain the exact legacy projection, including local group labels.
-- The parent personnel revision is the single optimistic lock for both records.
CREATE TABLE IF NOT EXISTS personnel_profiles (
  personnel_id TEXT PRIMARY KEY NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
  legal_employment_status TEXT,
  legal_employment_status_state TEXT NOT NULL DEFAULT 'unknown'
    CHECK (legal_employment_status_state IN ('unknown','not_applicable','none_confirmed','verified')
      AND ((legal_employment_status_state = 'verified' AND legal_employment_status IS NOT NULL AND length(trim(legal_employment_status)) BETWEEN 1 AND 160)
        OR (legal_employment_status_state <> 'verified' AND legal_employment_status IS NULL))),
  personnel_group TEXT,
  personnel_group_state TEXT NOT NULL DEFAULT 'unknown'
    CHECK (personnel_group_state IN ('unknown','not_applicable','none_confirmed','verified')
      AND ((personnel_group_state = 'verified' AND personnel_group IS NOT NULL AND length(trim(personnel_group)) BETWEEN 1 AND 160)
        OR (personnel_group_state <> 'verified' AND personnel_group IS NULL))),
  formal_position TEXT,
  formal_position_state TEXT NOT NULL DEFAULT 'unknown'
    CHECK (formal_position_state IN ('unknown','not_applicable','none_confirmed','verified')
      AND ((formal_position_state = 'verified' AND formal_position IS NOT NULL AND length(trim(formal_position)) BETWEEN 1 AND 160)
        OR (formal_position_state <> 'verified' AND formal_position IS NULL))),
  academic_rank TEXT,
  academic_rank_state TEXT NOT NULL DEFAULT 'unknown'
    CHECK (academic_rank_state IN ('unknown','not_applicable','none_confirmed','verified')
      AND ((academic_rank_state = 'verified' AND academic_rank IS NOT NULL AND length(trim(academic_rank)) BETWEEN 1 AND 160)
        OR (academic_rank_state <> 'verified' AND academic_rank IS NULL))),
  position_level TEXT,
  position_level_state TEXT NOT NULL DEFAULT 'unknown'
    CHECK (position_level_state IN ('unknown','not_applicable','none_confirmed','verified')
      AND ((position_level_state = 'verified' AND position_level IS NOT NULL AND length(trim(position_level)) BETWEEN 1 AND 160)
        OR (position_level_state <> 'verified' AND position_level IS NULL))),
  publish INTEGER NOT NULL DEFAULT 0 CHECK (publish IN (0,1)),
  review_required INTEGER NOT NULL DEFAULT 0 CHECK (review_required IN (0,1)),
  CHECK (publish = 0 OR (review_required = 0 AND (formal_position IS NOT NULL OR personnel_group IS NOT NULL)))
) WITHOUT ROWID;

-- An older Worker or editor can change identity without knowing about profiles.
-- Suspend the projection until an authorized operator reviews it again.
CREATE TRIGGER IF NOT EXISTS trg_personnel_profile_review
AFTER UPDATE ON personnel
WHEN OLD.display_name <> NEW.display_name OR OLD.personnel_type <> NEW.personnel_type
  OR OLD.employment_position <> NEW.employment_position OR OLD.active <> NEW.active
BEGIN
  UPDATE personnel_profiles SET publish = 0, review_required = 1 WHERE personnel_id = NEW.id;
END;
