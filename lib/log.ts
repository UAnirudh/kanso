import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Every failure a tester can hit leaves one JSON line in the process output,
 * tagged with a short reference. The reference is also shown in the message the
 * tester sees, so "it broke at 14:32" becomes "quote req_9f3a1c2b" and the line
 * is one grep away in `docker logs` or Render's log stream. No collector, no
 * account: the container's stdout is already the durable place.
 */
const requestContext = new AsyncLocalStorage<{ requestId: string }>();

export function newRequestId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

export function runWithRequestId<T>(requestId: string, run: () => T): T {
  return requestContext.run({ requestId }, run);
}

export function currentRequestId(): string | undefined {
  return requestContext.getStore()?.requestId;
}

type ErrorFields = Record<string, unknown>;

/**
 * Logs one structured line and returns the reference written into it. Callers
 * put that reference in the copy a person sees; anything deeper in the request
 * (the assistant pipeline, for example) inherits the same reference from the
 * context `withApi` establishes, so both lines can be found with one grep.
 */
export function logServerError(scope: string, error: unknown, fields: ErrorFields = {}): string {
  const { requestId: supplied, ...rest } = fields;
  const requestId =
    (typeof supplied === "string" ? supplied : undefined) ??
    currentRequestId() ??
    newRequestId();

  console.error(
    JSON.stringify({
      level: "error",
      at: new Date().toISOString(),
      scope,
      requestId,
      ...rest,
      error:
        error instanceof Error
          ? { name: error.name, message: error.message, stack: error.stack }
          : { message: String(error) },
    }),
  );
  return requestId;
}
