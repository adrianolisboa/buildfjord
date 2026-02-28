import { NextResponse } from "next/server";
import { requireGitHubSession, unauthorizedResponse } from "@/lib/github";

export async function GET() {
  const session = await requireGitHubSession();

  if (!session) {
    return unauthorizedResponse();
  }

  return NextResponse.json({
    session: {
      login: session.login,
      avatarUrl: session.avatarUrl,
      name: session.name,
    },
  });
}
