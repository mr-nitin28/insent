/**
 * Shared Supabase / PostgREST schema-mismatch error detection helpers
 * so new migration columns/tables degrade gracefully before migrations run.
 */

export function isMissingSchemaError(
  err: { message?: string; code?: string } | null | undefined,
): boolean {
  if (!err) return false;
  const msg = err.message ?? "";
  return (
    msg.includes("does not exist") ||
    msg.includes("schema cache") ||
    msg.includes("Could not find") ||
    err.code === "42703" ||
    err.code === "42P01" ||
    err.code === "PGRST200" ||
    err.code === "PGRST204" ||
    err.code === "PGRST205"
  );
}
