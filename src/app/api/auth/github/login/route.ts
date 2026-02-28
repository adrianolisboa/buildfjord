import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { LOCAL_GITHUB_SESSION_KEY } from "@/lib/local-client-storage";

const execFileAsync = promisify(execFile);

type GitHubUser = {
  login: string;
  avatar_url: string;
  name: string | null;
};

export const runtime = "nodejs";

function htmlResponse(markup: string, status = 200) {
  return new NextResponse(markup, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function GET() {
  let token = "";

  try {
    const result = await execFileAsync("gh", ["auth", "token"]);
    token = result.stdout.trim();
  } catch {
    return htmlResponse(
      `<!doctype html>
      <html lang="en">
        <body style="font-family: sans-serif; background:#020617; color:#e2e8f0; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0;">
          <main style="max-width:560px; padding:32px; border:1px solid rgba(148,163,184,.2); border-radius:24px; background:rgba(15,23,42,.92);">
            <p style="letter-spacing:.24em; text-transform:uppercase; font-size:12px; color:#94a3b8;">GitHub login</p>
            <h1 style="font-size:32px; line-height:1.1; margin:12px 0 0;">GitHub CLI is not authenticated.</h1>
            <p style="line-height:1.7; color:#cbd5e1; margin-top:16px;">
              Buildfjord now uses your local GitHub CLI session instead of manual env tokens. Run <code>gh auth login</code>
              in a terminal, then click the login button again.
            </p>
            <a href="/" style="display:inline-block; margin-top:20px; color:#fdba74;">Return to dashboard</a>
          </main>
        </body>
      </html>`,
      401,
    );
  }

  if (!token) {
    return htmlResponse("Unable to read GitHub token.", 500);
  }

  const userResponse = await fetch("https://api.github.com/user", {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "buildfjord",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });

  if (!userResponse.ok) {
    return htmlResponse("Unable to read GitHub profile from the local GitHub CLI token.", 500);
  }

  const user = (await userResponse.json()) as GitHubUser;
  const session = JSON.stringify({
    accessToken: token,
    login: user.login,
    avatarUrl: user.avatar_url,
    name: user.name,
  }).replace(/</g, "\\u003c");

  return htmlResponse(`<!doctype html>
    <html lang="en">
      <body style="font-family: sans-serif; background:#020617; color:#e2e8f0; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0;">
        <main style="max-width:560px; padding:32px; border:1px solid rgba(148,163,184,.2); border-radius:24px; background:rgba(15,23,42,.92);">
          <p style="letter-spacing:.24em; text-transform:uppercase; font-size:12px; color:#94a3b8;">GitHub login</p>
          <h1 style="font-size:32px; line-height:1.1; margin:12px 0 0;">Signing you into Buildfjord.</h1>
          <p style="line-height:1.7; color:#cbd5e1; margin-top:16px;">
            Your existing local GitHub session was detected. Buildfjord is storing that token in this browser now.
          </p>
        </main>
        <script>
          window.localStorage.setItem(${JSON.stringify(LOCAL_GITHUB_SESSION_KEY)}, ${JSON.stringify(session)});
          window.location.replace("/");
        </script>
      </body>
    </html>`);
}
