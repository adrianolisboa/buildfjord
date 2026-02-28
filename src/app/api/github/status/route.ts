import { NextResponse } from "next/server";
import { getRepositoryStatuses, requireGitHubSession, unauthorizedResponse } from "@/lib/github";

export async function GET(request: Request) {
  const session = await requireGitHubSession(request);

  if (!session) {
    return unauthorizedResponse();
  }

  const url = new URL(request.url);
  const repos = (url.searchParams.get("repos") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (repos.length === 0) {
    return NextResponse.json({ items: [] });
  }

  const items = await getRepositoryStatuses(session.accessToken, repos);

  return NextResponse.json({ items });
}
