import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { readSessionToken, sessionCookie } from "@/lib/session";

type GitHubRepo = {
  full_name: string;
  html_url: string;
  private: boolean;
  updated_at: string;
  owner: {
    login: string;
  };
  name: string;
};

type WorkflowRun = {
  id: number;
  html_url: string;
  name: string | null;
  display_title: string;
  status: string;
  conclusion: string | null;
  run_number: number;
  event: string;
  created_at: string;
  updated_at: string;
  head_branch: string | null;
};

export async function getGitHubSession() {
  const store = await cookies();
  const token = store.get(sessionCookie.name)?.value;

  return readSessionToken(token);
}

export async function githubRequest<T>(path: string, token: string) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "ci-pulse-dashboard",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`GitHub API ${response.status}: ${details}`);
  }

  return (await response.json()) as T;
}

export async function requireGitHubSession() {
  const session = await getGitHubSession();

  if (!session) {
    return null;
  }

  return session;
}

export function unauthorizedResponse() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export async function listRepositories(token: string) {
  const repos = await githubRequest<GitHubRepo[]>(
    "/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member",
    token,
  );

  return repos.map((repo) => ({
    id: repo.full_name,
    name: repo.name,
    fullName: repo.full_name,
    owner: repo.owner.login,
    private: repo.private,
    url: repo.html_url,
    updatedAt: repo.updated_at,
  }));
}

function isActiveStatus(status: string) {
  return ["queued", "in_progress", "pending", "requested", "waiting"].includes(status);
}

function toUiStatus(run: WorkflowRun | null) {
  if (!run) {
    return {
      state: "idle" as const,
      label: "No runs found",
      workflow: null,
      url: null,
      updatedAt: null,
      branch: null,
      event: null,
      runNumber: null,
    };
  }

  const isRunning = isActiveStatus(run.status);
  const state = isRunning
    ? "running"
    : run.conclusion === "success"
      ? "success"
      : run.conclusion === "failure" || run.conclusion === "timed_out" || run.conclusion === "startup_failure"
        ? "failed"
        : run.conclusion === "cancelled" || run.conclusion === "stale"
          ? "cancelled"
          : "neutral";

  return {
    state,
    label: isRunning
      ? `Running · ${run.status.replace("_", " ")}`
      : run.conclusion
        ? run.conclusion.replace("_", " ")
        : run.status.replace("_", " "),
    workflow: run.name ?? run.display_title,
    url: run.html_url,
    updatedAt: run.updated_at,
    branch: run.head_branch,
    event: run.event,
    runNumber: run.run_number,
  };
}

export async function getRepositoryStatuses(token: string, repos: string[]) {
  const uniqueRepos = [...new Set(repos.filter(Boolean))].slice(0, 24);

  const results = await Promise.all(
    uniqueRepos.map(async (repoFullName) => {
      const [owner, repo] = repoFullName.split("/");

      if (!owner || !repo) {
        return {
          repo: repoFullName,
          error: "Invalid repository name.",
        };
      }

      try {
        const data = await githubRequest<{ workflow_runs: WorkflowRun[] }>(
          `/repos/${owner}/${repo}/actions/runs?per_page=8`,
          token,
        );
        const latest = data.workflow_runs[0] ?? null;
        const activeRun = data.workflow_runs.find((run) => isActiveStatus(run.status)) ?? latest;

        return {
          repo: repoFullName,
          status: toUiStatus(activeRun),
          latestCompleted: toUiStatus(latest),
        };
      } catch (error) {
        return {
          repo: repoFullName,
          error: error instanceof Error ? error.message : "Unable to load workflow runs.",
        };
      }
    }),
  );

  return results;
}
