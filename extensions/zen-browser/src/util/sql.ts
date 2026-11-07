// SQLite string literals escape a single quote by doubling it.
export function escapeSqlString(s: string): string {
  return s.replace(/'/g, "''");
}
