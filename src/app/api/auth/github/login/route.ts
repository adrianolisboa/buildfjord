import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createOauthState, oauthStateCookie } from "@/lib/session";

export async function GET() {
  const clientId = process.env.GITHUB_CLIENT_ID;

  if (!clientId) {
    return NextResponse.json(
      { error: "Missing GITHUB_CLIENT_ID environment variable." },
      { status: 500 },
    );
  }

  const state = createOauthState();
  const store = await cookies();
  store.set(oauthStateCookie.name, state, {
    httpOnly: true,
    maxAge: oauthStateCookie.maxAge,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  const params = new URLSearchParams({
    client_id: clientId,
    state,
    scope: "repo read:user",
  });

  return NextResponse.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
}
