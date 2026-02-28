import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { RepoStatusSnapshot, RepositorySummary, WorkflowSnapshot } from "@/lib/dashboard-types";
import { getServerSession, sessionCookie } from "@/lib/server-session";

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

type AuthenticatedSession = {
  accessToken: string;
  login: string;
  avatarUrl: string;
  name: string | null;
};

export async function githubRequest<T>(path: string, token: string) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "buildfjord",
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

export async function requireGitHubSession(): Promise<AuthenticatedSession | null> {
  const store = await cookies();
  const sessionId = store.get(sessionCookie.name)?.value;
  const session = await getServerSession(sessionId);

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

  return repos.map((repo): RepositorySummary => ({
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

function isFailedConclusion(conclusion: string | null) {
  return ["failure", "timed_out", "startup_failure", "action_required"].includes(conclusion ?? "");
}

function isCancelledConclusion(conclusion: string | null) {
  return ["cancelled", "stale", "skipped"].includes(conclusion ?? "");
}

function toUiStatus(run: WorkflowRun | null): WorkflowSnapshot {
  if (!run) {
    return {
      id: null,
      state: "idle" as const,
      label: "No runs found",
      workflow: null,
      url: null,
      updatedAt: null,
      createdAt: null,
      branch: null,
      event: null,
      runNumber: null,
      isRunning: false,
    };
  }

  const isRunning = isActiveStatus(run.status);
  const state = isRunning
    ? "running"
    : run.conclusion === "success"
      ? "success"
      : isFailedConclusion(run.conclusion)
        ? "failed"
        : isCancelledConclusion(run.conclusion)
          ? "cancelled"
          : "neutral";

  return {
    id: run.id,
    state,
    label: isRunning
      ? `Running · ${run.status.replace("_", " ")}`
      : run.conclusion
        ? run.conclusion.replace("_", " ")
        : run.status.replace("_", " "),
    workflow: run.name ?? run.display_title,
    url: run.html_url,
    updatedAt: run.updated_at,
    createdAt: run.created_at,
    branch: run.head_branch,
    event: run.event,
    runNumber: run.run_number,
    isRunning,
  };
}

function getLatestCompletedRun(runs: WorkflowRun[]) {
  return runs.find((run) => !isActiveStatus(run.status)) ?? null;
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
          `/repos/${owner}/${repo}/actions/runs?per_page=12`,
          token,
        );
        const latest = data.workflow_runs[0] ?? null;
        const activeRun = data.workflow_runs.find((run) => isActiveStatus(run.status)) ?? latest;
        const latestCompleted = getLatestCompletedRun(data.workflow_runs);
        const recentRuns = data.workflow_runs.slice(0, 5).map((run) => toUiStatus(run));

        return {
          repo: repoFullName,
          status: toUiStatus(activeRun),
          latestCompleted: toUiStatus(latestCompleted),
          recentRuns,
        } satisfies RepoStatusSnapshot;
      } catch (error) {
        return {
          repo: repoFullName,
          error: error instanceof Error ? error.message : "Unable to load workflow runs.",
        } satisfies RepoStatusSnapshot;
      }
    }),
  );

  return results;
}
