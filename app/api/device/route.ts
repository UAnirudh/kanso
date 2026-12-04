import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import {
  DEVICE_COOKIE,
  DEVICE_COOKIE_MAX_AGE,
  isDeviceId,
  newDeviceId,
  safeNextPath,
} from "@/lib/identity";

export const dynamic = "force-dynamic";

/**
 * The only route that writes the device cookie. Server Components cannot set
 * cookies while rendering, so `/` and every guarded page redirect a cookieless
 * browser here, and the response carries the identity forward.
 */
export async function GET(request: NextRequest) {
  const jar = await cookies();
  const current = jar.get(DEVICE_COOKIE)?.value;
  const deviceId = isDeviceId(current) ? current : newDeviceId();
  // A guarded page that was reached directly — a shared `/apps/<id>` link opened in a private
  // window — asks to be returned to itself. `safeNextPath` keeps that same-origin.
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));

  // A relative Location keeps the origin the browser actually used. Building an
  // absolute URL from request.url can normalise `127.0.0.1` to `localhost`
  // (dev server) or to an internal host behind a proxy, which would mint the
  // cookie for a different origin than the page the user is on.
  const response = new NextResponse(null, {
    status: 307,
    headers: { location: next },
  });
  response.cookies.set({
    name: DEVICE_COOKIE,
    value: deviceId,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE,
  });
  return response;
}
