import { NextResponse } from "next/server";
import { listRepositories, requireGitHubSession, unauthorizedResponse } from "@/lib/github";

export async function GET() {
  const session = await requireGitHubSession();

  if (!session) {
    return unauthorizedResponse();
  }

  const repos = await listRepositories(session.accessToken);

  return NextResponse.json({ repos });
}
