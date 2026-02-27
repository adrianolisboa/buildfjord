import { NextResponse } from "next/server";
import { getGitHubSession, unauthorizedResponse } from "@/lib/github";

export async function GET() {
  const session = await getGitHubSession();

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
