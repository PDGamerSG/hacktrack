import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, isAuthenticated } from "@/lib/auth";

/** Every page and API needs the shared site password, except login, cron and static files. */
export async function proxy(request: NextRequest) {
  if (await isAuthenticated(request.cookies.get(AUTH_COOKIE)?.value)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/"))
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const login = new URL("/login", request.url);
  if (request.nextUrl.pathname !== "/") login.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: [
    "/((?!login|api/login|api/cron|api/health|_next/static|_next/image|sw\\.js|manifest\\.webmanifest|icon\\.svg|icons/|favicon\\.ico).*)",
  ],
};
