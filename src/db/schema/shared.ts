import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

/** Database check: only https links on drive.google.com. */
export const driveUrl = (column: SQLWrapper): SQL => sql`${column} ~ '^https://drive\\.google\\.com/[^[:space:]]+$'`;
