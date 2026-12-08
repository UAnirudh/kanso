import { z } from "zod";
import { HttpError } from "./errors";
import { logServerError, newRequestId, runWithRequestId } from "./log";

export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function failure(body: Record<string, unknown>, status: number, requestId: string): Response {
  const response = json(body, status);
  // The header lets a tester's network tab and the log line be matched even when
  // the body is an ordinary validation error.
  response.headers.set("x-request-id", requestId);
  return response;
}

/**
 * Every API route funnels failures through here so clients always receive a
 * consistent, safe error envelope and internal details never leak. The request
 * also gets a short reference: a 5xx response carries it in the message and in
 * `x-request-id`, and the matching line in the server output carries the stack.
 */
export async function withApi(
  request: Request,
  handler: () => Promise<Response>,
): Promise<Response> {
  const requestId = newRequestId();
  const where = {
    method: request.method,
    path: new URL(request.url).pathname,
  };

  return runWithRequestId(requestId, async () => {
    try {
      return await handler();
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.status < 500) {
          return failure({ error: error.message, details: error.details }, error.status, requestId);
        }
        const reference = logServerError("api", error, { ...where, status: error.status });
        return failure(
          {
            error: `${error.message} Reference: ${reference}.`,
            details: error.details,
            requestId: reference,
          },
          error.status,
          reference,
        );
      }
      if (error instanceof z.ZodError) {
        return failure(
          {
            error: "Some fields need attention.",
            details: error.issues.map(
              (issue) => `${issue.path.join(".") || "field"}: ${issue.message}`,
            ),
          },
          400,
          requestId,
        );
      }
      const reference = logServerError("api", error, { ...where, status: 500 });
      return failure(
        {
          error: `Something went wrong on our side. Reference: ${reference}.`,
          requestId: reference,
        },
        500,
        reference,
      );
    }
  });
}

/**
 * Rejects state-changing requests that a browser on another site triggered.
 * Origin-less requests (server-side tools, same-origin form posts) are allowed.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = request.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Invalid origin.");
  }
  if (host && originHost !== host) {
    throw new HttpError(403, "Cross-origin request blocked.");
  }
}

export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, "Expected a JSON body.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(
      400,
      "Some fields need attention.",
      parsed.error.issues.map((issue) => `${issue.path.join(".") || "field"}: ${issue.message}`),
    );
  }
  return parsed.data;
}
