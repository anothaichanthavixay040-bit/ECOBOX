import { NextResponse, type NextRequest } from "next/server";

// Makes the browser show its login prompt on /dashboard, so the credentials are cached
// before the page calls /api. The page itself holds no data: NestJS checks the password on every API call.
export function proxy(req: NextRequest) {
  if (req.headers.get("authorization")?.startsWith("Basic ")) return NextResponse.next();
  return new NextResponse("Login required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="ECOBOX"' } });
}

export const config = { matcher: "/dashboard" };
