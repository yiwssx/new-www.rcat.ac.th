function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

// ASVS 2.3.1, 8.2.2: cleanup must be limited to records attributable to this run.
// The CMS changes the slug to __deleted__:<id> on soft delete, but preserves created_by.
export function buildPhaseC3CleanupQueries({ userId, username, email, slug, title, actor }) {
  const identity = `id = ${sqlText(userId)} OR email = ${sqlText(email)} COLLATE NOCASE OR username = ${sqlText(username)} COLLATE NOCASE`;
  const contentNamespace = `slug = ${sqlText(slug)} OR created_by = ${sqlText(email)} COLLATE NOCASE`;
  const cleanupSql = `DELETE FROM contents
WHERE created_by = ${sqlText(email)} AND title = ${sqlText(title)}
  AND (slug = ${sqlText(slug)} OR (slug = '__deleted__:' || id AND COALESCE(deleted_at, '') <> ''));
DELETE FROM app_admin_users
WHERE id = ${sqlText(userId)} AND email = ${sqlText(email)} AND username = ${sqlText(username)}
  AND created_by = ${sqlText(actor)} AND role = 'editor' AND is_root = 0;
`;
  // Count the whole namespace, including unexpected and tombstoned records that
  // cleanup deliberately refuses to delete. Nonzero counts require reconciliation.
  const verifySql = `SELECT
  (SELECT COUNT(*) FROM app_admin_users WHERE ${identity}) AS qa_user_count,
  (SELECT COUNT(*) FROM admin_credentials WHERE user_id = ${sqlText(userId)}) AS qa_credential_count,
  (SELECT COUNT(*) FROM admin_sessions WHERE user_id = ${sqlText(userId)}) AS qa_session_count,
  (SELECT COUNT(*) FROM contents WHERE ${contentNamespace}) AS qa_content_count;
`;
  return { cleanupSql, verifySql };
}
