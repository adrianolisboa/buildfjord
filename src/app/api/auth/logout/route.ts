import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { sessionCookie } from "@/lib/session";

export async function GET(request: Request) {
  const store = await cookies();
  store.delete(sessionCookie.name);

  return NextResponse.redirect(new URL("/", request.url));
}
