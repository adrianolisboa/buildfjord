// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardShell } from "@/components/dashboard-shell";

function jsonResponse(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json",
    },
    ...init,
  });
}

describe("DashboardShell", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("shows the login CTA when the user is not authenticated", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 401 })),
    );

    render(<DashboardShell />);

    expect(await screen.findByRole("link", { name: /login with github/i })).toBeTruthy();
    expect(screen.getByText(/keep your ci visible while the code keeps moving/i)).toBeTruthy();
  });

  it("loads repositories for an authenticated session and opens the repo picker modal", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);

      if (url === "/api/session") {
        return Promise.resolve(
          jsonResponse({
            session: {
              login: "adrianolisboa",
              avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
              name: "Adriano Lisboa",
            },
          }),
        );
      }

      if (url === "/api/github/repos") {
        return Promise.resolve(
          jsonResponse({
            repos: [
              {
                id: "acme/buildfjord",
                name: "buildfjord",
                fullName: "acme/buildfjord",
                owner: "acme",
                private: true,
                url: "https://github.com/acme/buildfjord",
                updatedAt: "2026-02-28T12:00:00.000Z",
              },
            ],
          }),
        );
      }

      if (url.startsWith("/api/github/status?")) {
        return Promise.resolve(jsonResponse({ items: [] }));
      }

      return Promise.reject(new Error(`Unhandled fetch: ${url}`));
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<DashboardShell />);

    expect(await screen.findByRole("heading", { name: "Buildfjord" })).toBeTruthy();

    const addRepoButton = await screen.findByRole("button", { name: /add repo/i });
    fireEvent.click(addRepoButton);

    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/choose what stays on the wall/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /acme\/buildfjord/i })).toBeTruthy();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
  });
});
