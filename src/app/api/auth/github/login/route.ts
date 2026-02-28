import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createOauthState, oauthStateCookie } from "@/lib/oauth-state";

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

  if (!clientId) {
    return htmlResponse(
      `<!doctype html>
      <html lang="en">
        <body style="font-family: sans-serif; background:#020617; color:#e2e8f0; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0;">
          <main style="max-width:560px; padding:32px; border:1px solid rgba(148,163,184,.2); border-radius:24px; background:rgba(15,23,42,.92);">
            <p style="letter-spacing:.24em; text-transform:uppercase; font-size:12px; color:#94a3b8;">GitHub login</p>
            <h1 style="font-size:32px; line-height:1.1; margin:12px 0 0;">GitHub OAuth is not configured.</h1>
            <p style="line-height:1.7; color:#cbd5e1; margin-top:16px;">
              Set <code>GITHUB_CLIENT_ID</code> and <code>GITHUB_CLIENT_SECRET</code> in your environment, then try the
              login flow again.
            </p>
            <a href="/" style="display:inline-block; margin-top:20px; color:#fdba74;">Return to dashboard</a>
          </main>
        </body>
      </html>`,
      500,
    );
  }

  const state = createOauthState();
  const store = await cookies();
  store.set(oauthStateCookie.name, state, {
    httpOnly: true,
    maxAge: oauthStateCookie.maxAgeSeconds,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  const callbackUrl = new URL("/api/auth/github/callback", request.url);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl.toString(),
    scope: "read:user repo",
    state,
  });

  return NextResponse.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
}
