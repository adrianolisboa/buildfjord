import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { deleteServerSession, sessionCookie } from "@/lib/server-session";

export async function GET(request: Request) {
  const store = await cookies();
  const sessionId = store.get(sessionCookie.name)?.value;

  await deleteServerSession(sessionId);
  store.delete(sessionCookie.name);

  return NextResponse.redirect(new URL("/", request.url));
}
