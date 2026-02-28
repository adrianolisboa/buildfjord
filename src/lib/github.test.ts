import { afterEach, describe, expect, it, vi } from "vitest";
import { getRepositoryStatuses, listRepositories, requireGitHubSession } from "@/lib/github";

describe("requireGitHubSession", () => {
  it("reads the bearer token from the authorization header", async () => {
    const request = new Request("http://localhost/api/github/repos", {
      headers: {
        Authorization: "Bearer test-token",
      },
    });

    await expect(requireGitHubSession(request)).resolves.toEqual({
      accessToken: "test-token",
    });
  });

  it("falls back to the token query parameter", async () => {
    const request = new Request("http://localhost/api/github/stream?token=query-token");

    await expect(requireGitHubSession(request)).resolves.toEqual({
      accessToken: "query-token",
    });
  });

  it("returns null when no token is present", async () => {
    const request = new Request("http://localhost/api/github/status");

    await expect(requireGitHubSession(request)).resolves.toBeNull();
  });
});

describe("listRepositories", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("maps the GitHub repository response into UI repository summaries", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            full_name: "acme/buildfjord",
            html_url: "https://github.com/acme/buildfjord",
            private: true,
            updated_at: "2026-02-28T12:00:00.000Z",
            owner: {
              login: "acme",
            },
            name: "buildfjord",
          },
        ]),
      ),
    );

    vi.stubGlobal("fetch", fetchMock);

    await expect(listRepositories("secret-token")).resolves.toEqual([
      {
        id: "acme/buildfjord",
        name: "buildfjord",
        fullName: "acme/buildfjord",
        owner: "acme",
        private: true,
        url: "https://github.com/acme/buildfjord",
        updatedAt: "2026-02-28T12:00:00.000Z",
      },
    ]);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.github.com/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member",
      expect.objectContaining({
        cache: "no-store",
        headers: expect.objectContaining({
          Authorization: "Bearer secret-token",
          "User-Agent": "buildfjord",
        }),
      }),
    );
  });
});

describe("getRepositoryStatuses", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("prefers an active workflow run and keeps the last completed result", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          workflow_runs: [
            {
              id: 101,
              html_url: "https://github.com/acme/buildfjord/actions/runs/101",
              name: "CI",
              display_title: "CI",
              status: "completed",
              conclusion: "failure",
              run_number: 21,
              event: "push",
              created_at: "2026-02-28T12:00:00.000Z",
              updated_at: "2026-02-28T12:02:00.000Z",
              head_branch: "main",
            },
            {
              id: 102,
              html_url: "https://github.com/acme/buildfjord/actions/runs/102",
              name: "CI",
              display_title: "CI",
              status: "in_progress",
              conclusion: null,
              run_number: 22,
              event: "pull_request",
              created_at: "2026-02-28T12:03:00.000Z",
              updated_at: "2026-02-28T12:04:00.000Z",
              head_branch: "feature/live-status",
            },
          ],
        }),
      ),
    );

    vi.stubGlobal("fetch", fetchMock);

    const [status] = await getRepositoryStatuses("secret-token", ["acme/buildfjord"]);

    expect(status).toMatchObject({
      repo: "acme/buildfjord",
      status: {
        id: 102,
        state: "running",
        label: "Running · in progress",
        runNumber: 22,
        branch: "feature/live-status",
        event: "pull_request",
        isRunning: true,
      },
      latestCompleted: {
        id: 101,
        state: "failed",
        label: "failure",
        runNumber: 21,
        branch: "main",
      },
    });

    expect(status.recentRuns).toHaveLength(2);
  });

  it("returns a validation error without calling GitHub for malformed repo names", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const [status] = await getRepositoryStatuses("secret-token", ["invalid-repo-name"]);

    expect(status).toEqual({
      repo: "invalid-repo-name",
      error: "Invalid repository name.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
