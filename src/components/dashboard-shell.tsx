"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useEffectEvent, useMemo, useState } from "react";

type Session = {
  login: string;
  avatarUrl: string;
  name: string | null;
};

type Repo = {
  id: string;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  url: string;
  updatedAt: string;
};

type Status = {
  state: "idle" | "running" | "success" | "failed" | "cancelled" | "neutral";
  label: string;
  workflow: string | null;
  url: string | null;
  updatedAt: string | null;
  branch: string | null;
  event: string | null;
  runNumber: number | null;
};

type StatusMap = Record<string, { status?: Status; latestCompleted?: Status; error?: string }>;

const STORAGE_KEY = "ci-pulse-dashboard:selected-repos";

function formatRelativeDate(value: string | null) {
  if (!value) {
    return "N/A";
  }

  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const target = new Date(value).getTime();
  const seconds = Math.round((target - Date.now()) / 1000);
  const abs = Math.abs(seconds);

  if (abs < 60) {
    return formatter.format(seconds, "second");
  }

  if (abs < 3600) {
    return formatter.format(Math.round(seconds / 60), "minute");
  }

  if (abs < 86400) {
    return formatter.format(Math.round(seconds / 3600), "hour");
  }

  return formatter.format(Math.round(seconds / 86400), "day");
}

function stateStyles(state: Status["state"]) {
  switch (state) {
    case "running":
      return "border-sky-400/30 bg-sky-400/10 text-sky-200";
    case "success":
      return "border-emerald-400/30 bg-emerald-400/10 text-emerald-200";
    case "failed":
      return "border-rose-400/30 bg-rose-400/10 text-rose-200";
    case "cancelled":
      return "border-amber-400/30 bg-amber-400/10 text-amber-100";
    case "idle":
      return "border-slate-500/30 bg-slate-500/10 text-slate-300";
    default:
      return "border-slate-400/30 bg-slate-400/10 text-slate-200";
  }
}

export function DashboardShell() {
  const [session, setSession] = useState<Session | null>(null);
  const [selectedRepos, setSelectedRepos] = useState<string[]>([]);
  const [availableRepos, setAvailableRepos] = useState<Repo[]>([]);
  const [statuses, setStatuses] = useState<StatusMap>({});
  const [selectedToAdd, setSelectedToAdd] = useState("");
  const [loading, setLoading] = useState(true);
  const [repoLoading, setRepoLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);

    if (stored) {
      try {
        const parsed = JSON.parse(stored) as string[];

        if (Array.isArray(parsed)) {
          setSelectedRepos(parsed);
        }
      } catch {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(selectedRepos));
  }, [selectedRepos]);

  useEffect(() => {
    let cancelled = false;

    async function loadSession() {
      setLoading(true);

      try {
        const response = await fetch("/api/session", { cache: "no-store" });

        if (response.status === 401) {
          if (!cancelled) {
            setSession(null);
          }

          return;
        }

        if (!response.ok) {
          throw new Error("Failed to load session.");
        }

        const data = (await response.json()) as { session: Session };

        if (!cancelled) {
          setSession(data.session);
        }
      } catch (sessionError) {
        if (!cancelled) {
          setError(sessionError instanceof Error ? sessionError.message : "Unable to load session.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadSession();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!session) {
      return;
    }

    let cancelled = false;

    async function loadRepos() {
      setRepoLoading(true);

      try {
        const response = await fetch("/api/github/repos", { cache: "no-store" });

        if (!response.ok) {
          throw new Error("Unable to load repositories.");
        }

        const data = (await response.json()) as { repos: Repo[] };

        if (!cancelled) {
          setAvailableRepos(data.repos);
          const nextPick = data.repos.find((repo) => !selectedRepos.includes(repo.fullName))?.fullName ?? "";
          setSelectedToAdd((current) =>
            current && data.repos.some((repo) => repo.fullName === current) ? current : nextPick,
          );
        }
      } catch (repoError) {
        if (!cancelled) {
          setError(repoError instanceof Error ? repoError.message : "Unable to load repositories.");
        }
      } finally {
        if (!cancelled) {
          setRepoLoading(false);
        }
      }
    }

    void loadRepos();

    return () => {
      cancelled = true;
    };
  }, [selectedRepos, session]);

  const fetchStatuses = useEffectEvent(async () => {
    if (!session || selectedRepos.length === 0) {
      setStatuses({});
      return;
    }

    setStatusLoading(true);

    try {
      const query = new URLSearchParams({ repos: selectedRepos.join(",") });
      const response = await fetch(`/api/github/status?${query.toString()}`, {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("Unable to load workflow statuses.");
      }

      const data = (await response.json()) as {
        items: Array<{ repo: string; status?: Status; latestCompleted?: Status; error?: string }>;
      };

      const next: StatusMap = {};

      for (const item of data.items) {
        next[item.repo] = {
          status: item.status,
          latestCompleted: item.latestCompleted,
          error: item.error,
        };
      }

      setStatuses(next);
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Unable to load workflow statuses.");
    } finally {
      setStatusLoading(false);
    }
  });

  useEffect(() => {
    void fetchStatuses();
  }, [selectedRepos, session]);

  useEffect(() => {
    if (!session || selectedRepos.length === 0) {
      return;
    }

    const interval = window.setInterval(() => {
      void fetchStatuses();
    }, 10000);

    return () => {
      window.clearInterval(interval);
    };
  }, [selectedRepos, session]);

  const selectedRepoCards = useMemo(
    () =>
      selectedRepos
        .map((fullName) => availableRepos.find((repo) => repo.fullName === fullName))
        .filter((repo): repo is Repo => Boolean(repo)),
    [availableRepos, selectedRepos],
  );

  const reposToAdd = availableRepos.filter((repo) => !selectedRepos.includes(repo.fullName));

  useEffect(() => {
    if (reposToAdd.length === 0) {
      if (selectedToAdd) {
        setSelectedToAdd("");
      }

      return;
    }

    if (!reposToAdd.some((repo) => repo.fullName === selectedToAdd)) {
      setSelectedToAdd(reposToAdd[0].fullName);
    }
  }, [reposToAdd, selectedToAdd]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 py-12 text-slate-200">
        <div className="panel rounded-[2rem] px-8 py-6 text-sm uppercase tracking-[0.35em]">
          Loading dashboard
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-5 py-6 sm:px-8 lg:px-10">
      <section className="panel relative overflow-hidden rounded-[2rem] px-6 py-6 sm:px-8 sm:py-8">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <p className="font-mono text-xs uppercase tracking-[0.35em] text-orange-200/75">
              GitHub Actions command center
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-[-0.04em] text-white sm:text-6xl">
              Keep your CI visible while the code keeps moving.
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-300 sm:text-base">
              Authenticate with GitHub, pick the repositories that matter right now, and track running
              workflows with automatic refresh every 10 seconds.
            </p>
          </div>

          {session ? (
            <div className="glass rounded-3xl px-5 py-4 text-right">
              <p className="font-mono text-[11px] uppercase tracking-[0.32em] text-slate-400">Connected</p>
              <div className="mt-3 flex items-center justify-end gap-3">
                <Image
                  alt={session.login}
                  className="h-11 w-11 rounded-2xl border border-white/10"
                  height={44}
                  src={session.avatarUrl}
                  width={44}
                />
                <div>
                  <p className="text-sm font-medium text-white">{session.name ?? session.login}</p>
                  <p className="text-xs text-slate-400">@{session.login}</p>
                </div>
              </div>
              <Link
                className="mt-4 inline-flex rounded-full border border-white/10 px-4 py-2 text-xs font-medium text-slate-200 hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/5"
                href="/api/auth/logout"
              >
                Disconnect
              </Link>
            </div>
          ) : (
            <a
              className="inline-flex items-center gap-3 rounded-full border border-orange-300/25 bg-orange-400/14 px-5 py-3 text-sm font-semibold text-orange-50 shadow-[0_0_0_1px_rgba(251,146,60,0.12)] hover:-translate-y-0.5 hover:bg-orange-400/18"
              href="/api/auth/github/login"
            >
              Connect GitHub
              <span className="font-mono text-xs uppercase tracking-[0.25em] text-orange-100/70">OAuth</span>
            </a>
          )}
        </div>
      </section>

      {error ? (
        <div className="mt-6 rounded-3xl border border-rose-300/20 bg-rose-300/10 px-5 py-4 text-sm text-rose-100">
          {error}
        </div>
      ) : null}

      {session ? (
        <>
          <section className="mt-6 grid gap-5 lg:grid-cols-[1.25fr_0.75fr]">
            <div className="glass rounded-[1.75rem] p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.28em] text-slate-400">Repo picker</p>
                  <p className="mt-2 text-2xl font-semibold text-white">Choose what stays on the wall</p>
                </div>
                {repoLoading ? <span className="text-xs text-slate-400">Syncing repos...</span> : null}
              </div>

              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <select
                  className="min-h-12 flex-1 rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-slate-100 outline-none"
                  disabled={reposToAdd.length === 0}
                  onChange={(event) => setSelectedToAdd(event.target.value)}
                  value={selectedToAdd}
                >
                  {reposToAdd.length === 0 ? (
                    <option value="">All available repos are already on the dashboard</option>
                  ) : (
                    reposToAdd.map((repo) => (
                      <option key={repo.fullName} value={repo.fullName}>
                        {repo.fullName}
                      </option>
                    ))
                  )}
                </select>

                <button
                  className="min-h-12 rounded-2xl bg-white px-5 py-3 text-sm font-semibold text-slate-950 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!selectedToAdd || reposToAdd.length === 0}
                  onClick={() => {
                    if (!selectedToAdd) {
                      return;
                    }

                    setSelectedRepos((current) => [...current, selectedToAdd]);
                    const nextSelection = reposToAdd.find((repo) => repo.fullName !== selectedToAdd)?.fullName ?? "";
                    setSelectedToAdd(nextSelection);
                  }}
                  type="button"
                >
                  Add repo
                </button>
              </div>

              <p className="mt-4 text-sm text-slate-400">
                Repositories are loaded from your GitHub account using the authenticated session. Selections are
                stored in this browser so you can keep a focused dashboard without adding a database first.
              </p>
            </div>

            <div className="glass rounded-[1.75rem] p-5">
              <p className="font-mono text-xs uppercase tracking-[0.28em] text-slate-400">Dashboard signal</p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-3xl border border-white/8 bg-black/15 p-4">
                  <p className="text-xs uppercase tracking-[0.24em] text-slate-400">Tracked repos</p>
                  <p className="mt-3 text-3xl font-semibold text-white">{selectedRepoCards.length}</p>
                </div>
                <div className="rounded-3xl border border-white/8 bg-black/15 p-4">
                  <p className="text-xs uppercase tracking-[0.24em] text-slate-400">Live refresh</p>
                  <p className="mt-3 text-3xl font-semibold text-white">10s</p>
                </div>
              </div>
              <p className="mt-4 text-sm text-slate-400">
                {statusLoading ? "Refreshing workflow status now." : "Polling stays active while the page is open."}
              </p>
            </div>
          </section>

          <section className="mt-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.28em] text-slate-400">Pipeline board</p>
                <h2 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-white">Selected repositories</h2>
              </div>
            </div>

            {selectedRepoCards.length === 0 ? (
              <div className="glass mt-5 rounded-[1.75rem] px-6 py-8 text-center text-slate-300">
                Add one or more repositories to start tracking CI runs.
              </div>
            ) : (
              <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {selectedRepoCards.map((repo) => {
                  const item = statuses[repo.fullName];
                  const status = item?.status;

                  return (
                    <article
                      key={repo.fullName}
                      className="glass rounded-[1.75rem] p-5 hover:-translate-y-1 hover:border-white/20"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-slate-500">
                            {repo.private ? "Private repo" : "Public repo"}
                          </p>
                          <h3 className="mt-3 text-2xl font-semibold tracking-[-0.03em] text-white">
                            {repo.fullName}
                          </h3>
                        </div>
                        <button
                          className="rounded-full border border-white/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-slate-300 hover:border-white/20 hover:bg-white/5"
                          onClick={() =>
                            setSelectedRepos((current) => current.filter((value) => value !== repo.fullName))
                          }
                          type="button"
                        >
                          Remove
                        </button>
                      </div>

                      {item?.error ? (
                        <div className="mt-5 rounded-3xl border border-rose-300/15 bg-rose-300/10 px-4 py-3 text-sm text-rose-100">
                          {item.error}
                        </div>
                      ) : (
                        <>
                          <div
                            className={`mt-5 inline-flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-semibold uppercase tracking-[0.22em] ${stateStyles(
                              status?.state ?? "idle",
                            )}`}
                          >
                            <span
                              className={`h-2.5 w-2.5 rounded-full ${
                                status?.state === "running" ? "animate-pulse bg-sky-300" : "bg-current"
                              }`}
                            />
                            {status?.label ?? "Waiting for status"}
                          </div>

                          <div className="mt-5 space-y-3 text-sm text-slate-300">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-slate-500">Workflow</span>
                              <span className="max-w-[65%] text-right text-white">
                                {status?.workflow ?? "No workflow run"}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-slate-500">Branch</span>
                              <span className="max-w-[65%] text-right text-white">
                                {status?.branch ?? "No branch data"}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-slate-500">Updated</span>
                              <span className="max-w-[65%] text-right text-white">
                                {formatRelativeDate(status?.updatedAt ?? null)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-slate-500">Event</span>
                              <span className="max-w-[65%] text-right text-white">
                                {status?.event ?? "N/A"}
                              </span>
                            </div>
                          </div>

                          <div className="mt-6 flex items-center justify-between gap-3">
                            <Link
                              className="text-sm font-medium text-orange-200 hover:text-orange-100"
                              href={repo.url}
                              rel="noreferrer"
                              target="_blank"
                            >
                              Open repo
                            </Link>
                            {status?.url ? (
                              <Link
                                className="text-sm font-medium text-slate-200 hover:text-white"
                                href={status.url}
                                rel="noreferrer"
                                target="_blank"
                              >
                                Open run #{status.runNumber}
                              </Link>
                            ) : null}
                          </div>
                        </>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : (
        <section className="glass mt-6 rounded-[1.75rem] px-6 py-10 sm:px-8">
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-slate-400">Setup</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-white">Add your GitHub OAuth app keys</h2>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300 sm:text-base">
            This project uses your own GitHub OAuth app. Create one in GitHub developer settings, set the callback URL
            to <span className="font-mono text-orange-200">http://localhost:3000/api/auth/github/callback</span>,
            then add <span className="font-mono text-orange-200">GITHUB_CLIENT_ID</span>,{" "}
            <span className="font-mono text-orange-200">GITHUB_CLIENT_SECRET</span>, and{" "}
            <span className="font-mono text-orange-200">SESSION_SECRET</span> in your environment.
          </p>
        </section>
      )}
    </main>
  );
}
