import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { oauthStateCookie } from "@/lib/oauth-state";
import { createServerSession, sessionCookie } from "@/lib/server-session";

type GitHubTokenResponse = {
  access_token?: string;
  error?: string;
  error_description?: string;
};

type GitHubUser = {
  login: string;
  avatar_url: string;
  name: string | null;
};

function htmlResponse(markup: string, status = 200) {
  return new NextResponse(markup, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");

  if (!clientId || !clientSecret) {
    return htmlResponse("Missing GitHub OAuth configuration.", 500);
  }

  if (!code) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  const store = await cookies();
  const expectedState = store.get(oauthStateCookie.name)?.value;
  store.delete(oauthStateCookie.name);

  if (!returnedState || !expectedState || returnedState !== expectedState) {
    return htmlResponse("Invalid OAuth state. Please try signing in again.", 400);
  }

  const callbackUrl = new URL("/api/auth/github/callback", request.url);
  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: callbackUrl.toString(),
    }),
    cache: "no-store",
  });

  const tokenData = (await tokenResponse.json()) as GitHubTokenResponse;

  if (!tokenResponse.ok || !tokenData.access_token) {
    return htmlResponse(tokenData.error_description || tokenData.error || "Unable to complete OAuth login.", 500);
  }

  const userResponse = await fetch("https://api.github.com/user", {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${tokenData.access_token}`,
      "User-Agent": "buildfjord",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });

  if (!userResponse.ok) {
    return htmlResponse("Unable to load the authenticated GitHub profile.", 500);
  }

  const user = (await userResponse.json()) as GitHubUser;
  const sessionId = await createServerSession({
    accessToken: tokenData.access_token,
    login: user.login,
    avatarUrl: user.avatar_url,
    name: user.name,
  });

  store.set(sessionCookie.name, sessionId, {
    httpOnly: true,
    maxAge: sessionCookie.maxAgeSeconds,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  return NextResponse.redirect(new URL("/", request.url));
}
