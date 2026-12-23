import { NextResponse, type NextRequest } from "next/server";

const privatePages = ["/login", "/account", "/collector", "/dashboard", "/verify-email"];
const privateApiPrefixes = [
  "/api/auth",
  "/api/collector",
  "/api/dashboard",
  "/api/admin",
  "/api/partners",
  "/api/transfers",
  "/api/inspections",
  "/api/push",
];

// Makes the browser show its login prompt on /dashboard, so the credentials are cached
// before the page calls /api. The page itself holds no data: NestJS checks the password on every API call.
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (process.env.ECOBOX_PUBLIC_SHARE_MODE === "1") {
    const isPrivatePage = privatePages.some((path) => pathname === path || pathname.startsWith(`${path}/`));
    const isPrivateApi = privateApiPrefixes.some((path) => pathname === path || pathname.startsWith(`${path}/`));
    const isPublicCardCreation = pathname === "/api/users" && req.method === "POST";
    const isUnsafeApiRequest = pathname.startsWith("/api/") &&
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      !isPublicCardCreation;

    if (isPrivatePage || isPrivateApi || isUnsafeApiRequest) {
      return new NextResponse("Not found", { status: 404 });
    }
  }

  if (pathname !== "/dashboard") return NextResponse.next();
  if (req.headers.get("authorization")?.startsWith("Basic ")) return NextResponse.next();
  return new NextResponse("Login required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="ECOBOX"' } });
}

export const config = {
  matcher: ["/dashboard", "/login", "/account/:path*", "/collector/:path*", "/verify-email", "/api/:path*"],
};
