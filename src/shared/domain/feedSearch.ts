// Creator handles are stored without the leading "@" (see the
// creator_handles_handle_format check: ^[a-z0-9][a-z0-9._-]{0,63}$), while the
// search box invites "@handle" input. Strip a single leading "@" only when the
// whole query is one handle-shaped token, so title searches stay untouched and
// a bare "@" never collapses into an unfiltered query.
const HANDLE_QUERY = /^@([A-Za-z0-9][A-Za-z0-9._-]*)$/;

export const normalizeFeedSearchQuery = (raw?: string | null): string => {
  const trimmed = (raw ?? "").trim();
  const handle = HANDLE_QUERY.exec(trimmed);
  return handle ? handle[1] : trimmed;
};
