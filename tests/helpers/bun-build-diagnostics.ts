/**
 * Shared formatter for `Bun.build` diagnostics (`result.logs`).
 *
 * Bun returns a mix of `BuildMessage` and `ResolveMessage` objects. Both
 * are declared as classes in `bun-types` (not `Error` subclasses) with
 * `{ level, message, name }` (plus more on ResolveMessage). A naive
 * `String(entry)` can collapse them to `"[object Object]"` and hide the
 * actual failure cause, so this formatter pulls `.level` / `.message` /
 * `.text` explicitly and only falls back to `JSON.stringify` / `String`
 * when nothing better is available.
 *
 * Used by the integration tests and the benchmark; extracted to keep the
 * two call sites from drifting.
 */

export function formatDiagnosticEntry(log: unknown): string {
  if (log instanceof Error) return `${log.name}: ${log.message}`;
  if (typeof log === "string") return log;
  if (log && typeof log === "object") {
    const record = log as { level?: unknown; message?: unknown; text?: unknown };
    const level = typeof record.level === "string" ? `${record.level}: ` : "";
    if (typeof record.message === "string") return `${level}${record.message}`;
    if (typeof record.text === "string") return `${level}${record.text}`;
    try {
      const json = JSON.stringify(log);
      if (typeof json === "string") return json;
    } catch {
      // fall through to String()
    }
  }
  return String(log);
}

export function formatBuildDiagnostics(logs: ReadonlyArray<unknown>): string {
  if (logs.length === 0) return "(no logs)";
  return logs.map(formatDiagnosticEntry).join("\n");
}
