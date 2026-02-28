import { NextResponse } from "next/server";
import { listRepositories, requireGitHubSession, unauthorizedResponse } from "@/lib/github";

export async function GET(request: Request) {
  const session = await requireGitHubSession(request);

  if (!session) {
    return unauthorizedResponse();
  }

  const repos = await listRepositories(session.accessToken);

  return NextResponse.json({ repos });
}
