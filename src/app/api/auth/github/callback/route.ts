import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSessionToken, oauthStateCookie, sessionCookie } from "@/lib/session";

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

export async function GET(request: Request) {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");

  if (!clientId || !clientSecret) {
    return NextResponse.json(
      { error: "Missing GITHUB_CLIENT_ID or GITHUB_CLIENT_SECRET." },
      { status: 500 },
    );
  }

  if (!code) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  const store = await cookies();
  const expectedState = store.get(oauthStateCookie.name)?.value;
  store.delete(oauthStateCookie.name);

  if (!returnedState || !expectedState || returnedState !== expectedState) {
    return NextResponse.json({ error: "Invalid GitHub OAuth state." }, { status: 400 });
  }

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
    }),
    cache: "no-store",
  });

  const tokenData = (await tokenResponse.json()) as GitHubTokenResponse;

  if (!tokenResponse.ok || !tokenData.access_token) {
    return NextResponse.json(
      {
        error: tokenData.error_description || tokenData.error || "Unable to complete GitHub OAuth exchange.",
      },
      { status: 500 },
    );
  }

  const userResponse = await fetch("https://api.github.com/user", {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${tokenData.access_token}`,
      "User-Agent": "ci-pulse-dashboard",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });

  if (!userResponse.ok) {
    return NextResponse.json({ error: "Unable to read GitHub user profile." }, { status: 500 });
  }

  const user = (await userResponse.json()) as GitHubUser;
  const session = createSessionToken({
    accessToken: tokenData.access_token,
    login: user.login,
    avatarUrl: user.avatar_url,
    name: user.name,
  });

  store.set(sessionCookie.name, session, {
    httpOnly: true,
    maxAge: sessionCookie.maxAge,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  return NextResponse.redirect(new URL("/", request.url));
}
