"use client";

import Image from "next/image";
import Link from "next/link";
import {
  startTransition,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RepoStatusSnapshot, RepositorySummary, WorkflowSnapshot } from "@/lib/dashboard-types";
import { LOCAL_TRACKED_REPOS_KEY } from "@/lib/local-client-storage";

type Session = {
  login: string;
  avatarUrl: string;
  name: string | null;
};

type FailureAlert = {
  id: string;
  repo: string;
  message: string;
  url: string | null;
};

type StreamState = "idle" | "connecting" | "live" | "degraded";

function readTrackedRepos() {
  const raw = window.localStorage.getItem(LOCAL_TRACKED_REPOS_KEY);

  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? [...new Set(parsed.filter(Boolean))].slice(0, 24) : [];
  } catch {
    window.localStorage.removeItem(LOCAL_TRACKED_REPOS_KEY);
    return [];
  }
}

function writeTrackedRepos(repos: string[]) {
  window.localStorage.setItem(LOCAL_TRACKED_REPOS_KEY, JSON.stringify(repos));
}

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

function stateStyles(state: WorkflowSnapshot["state"]) {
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

function priorityForStatus(status?: WorkflowSnapshot) {
  if (!status) {
    return 4;
  }

  if (status.state === "failed") {
    return 0;
  }

  if (status.state === "running") {
    return 1;
  }

  if (status.state === "cancelled") {
    return 2;
  }

  if (status.state === "success") {
    return 3;
  }

  return 4;
}

function getRepoLastRunTime(item: RepoStatusSnapshot | undefined, fallback: string) {
  const candidates = [
    item?.status?.updatedAt,
    item?.latestCompleted?.updatedAt,
    ...((item?.recentRuns ?? []).map((run) => run.updatedAt)),
    fallback,
  ].filter((value): value is string => Boolean(value));

  return Math.max(...candidates.map((value) => new Date(value).getTime()));
}

export function DashboardShell() {
  const [session, setSession] = useState<Session | null>(null);
  const [trackedRepos, setTrackedRepos] = useState<string[]>([]);
  const [availableRepos, setAvailableRepos] = useState<RepositorySummary[]>([]);
  const [statuses, setStatuses] = useState<Record<string, RepoStatusSnapshot>>({});
  const [addRepoStatuses, setAddRepoStatuses] = useState<Record<string, RepoStatusSnapshot>>({});
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [repoLoading, setRepoLoading] = useState(false);
  const [addRepoLoading, setAddRepoLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [streamState, setStreamState] = useState<StreamState>("idle");
  const [lastUpdateAt, setLastUpdateAt] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<FailureAlert[]>([]);
  const [error, setError] = useState<string | null>(null);
  const previousStatusesRef = useRef<Record<string, RepoStatusSnapshot>>({});
  const deferredSearchQuery = useDeferredValue(searchQuery);

  useEffect(() => {
    if (!isPickerOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsPickerOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isPickerOpen]);

  const addAlert = useEffectEvent((repo: string, status: WorkflowSnapshot) => {
    const alert: FailureAlert = {
      id: `${repo}-${status.runNumber ?? "unknown"}-${Date.now()}`,
      repo,
      message: `${repo} failed on ${status.workflow ?? "workflow"}${status.branch ? ` (${status.branch})` : ""}.`,
      url: status.url,
    };

    setAlerts((current) => [alert, ...current].slice(0, 4));

    window.setTimeout(() => {
      setAlerts((current) => current.filter((item) => item.id !== alert.id));
    }, 9000);

    if ("Notification" in window && Notification.permission === "granted") {
      const notification = new Notification(`Buildfjord: ${repo} failed`, {
        body: status.workflow ?? status.label,
      });

      notification.onclick = () => {
        if (status.url) {
          window.open(status.url, "_blank", "noopener,noreferrer");
        }
      };
    }
  });

  function dismissAlert(id: string) {
    setAlerts((current) => current.filter((item) => item.id !== id));
  }

  const applySnapshot = useEffectEvent((items: RepoStatusSnapshot[], sentAt?: string) => {
    const next: Record<string, RepoStatusSnapshot> = {};

    for (const item of items) {
      next[item.repo] = item;
      const previous = previousStatusesRef.current[item.repo]?.status;
      const current = item.status;

      if (
        current &&
        current.state === "failed" &&
        current.runNumber !== null &&
        (previous?.runNumber !== current.runNumber || previous.state !== "failed")
      ) {
        addAlert(item.repo, current);
      }
    }

    previousStatusesRef.current = next;
    setStatuses(next);
    setLastUpdateAt(sentAt ?? new Date().toISOString());
    setStatusLoading(false);
  });

  const fetchSnapshot = useEffectEvent(async (repos: string[]) => {
    if (repos.length === 0) {
      setStatuses({});
      setLastUpdateAt(null);
      setStatusLoading(false);
      return;
    }

    setStatusLoading(true);

    try {
      const query = new URLSearchParams({
        repos: repos.join(","),
      });
      const response = await fetch(`/api/github/status?${query.toString()}`, { cache: "no-store" });

      if (!response.ok) {
        throw new Error("Unable to load workflow statuses.");
      }

      const data = (await response.json()) as { items: RepoStatusSnapshot[] };
      applySnapshot(data.items);
    } catch (snapshotError) {
      setError(snapshotError instanceof Error ? snapshotError.message : "Unable to load workflow statuses.");
      setStatusLoading(false);
    }
  });

  useEffect(() => {
    const nextTrackedRepos = readTrackedRepos();
    setTrackedRepos(nextTrackedRepos);

    let cancelled = false;

    async function loadSession() {
      try {
        const response = await fetch("/api/session", { cache: "no-store" });

        if (response.status === 401) {
          if (!cancelled) {
            setSession(null);
          }

          return;
        }

        if (!response.ok) {
          throw new Error("Unable to load session.");
        }

        const data = (await response.json()) as { session: Session };

        if (!cancelled) {
          setSession(data.session);

          if ("Notification" in window && Notification.permission === "default") {
            void Notification.requestPermission();
          }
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
      setAvailableRepos([]);
      setStatuses({});
      setStreamState("idle");
      setIsPickerOpen(false);
      previousStatusesRef.current = {};
      return;
    }

    let cancelled = false;

    async function loadRepositories() {
      setRepoLoading(true);
      setError(null);

      try {
        const response = await fetch("/api/github/repos", { cache: "no-store" });

        if (!response.ok) {
          throw new Error("Unable to load repositories.");
        }

        const data = (await response.json()) as { repos: RepositorySummary[] };

        if (!cancelled) {
          setAvailableRepos(data.repos);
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

    void loadRepositories();

    return () => {
      cancelled = true;
    };
  }, [session]);

  useEffect(() => {
    if (!session) {
      return;
    }

    writeTrackedRepos(trackedRepos);
  }, [session, trackedRepos]);

  useEffect(() => {
    if (!session) {
      return;
    }

    if (trackedRepos.length === 0) {
      setStatuses({});
      setStreamState("idle");
      setStatusLoading(false);
      return;
    }

    const query = new URLSearchParams({
      repos: trackedRepos.join(","),
    });
    const eventSource = new EventSource(`/api/github/stream?${query.toString()}`);

    setStreamState("connecting");
    setStatusLoading(true);

    eventSource.addEventListener("open", () => {
      setStreamState("live");
      setError(null);
    });

    eventSource.addEventListener("snapshot", (event) => {
      const payload = JSON.parse((event as MessageEvent<string>).data) as {
        items: RepoStatusSnapshot[];
        sentAt: string;
      };

      applySnapshot(payload.items, payload.sentAt);
      setStreamState("live");
    });

    eventSource.addEventListener("error", () => {
      setStreamState("degraded");
      eventSource.close();
      void fetchSnapshot(trackedRepos);
    });

    return () => {
      eventSource.close();
    };
  }, [session, trackedRepos]);

  const reposToAdd = useMemo(
    () => availableRepos.filter((repo) => !trackedRepos.includes(repo.fullName)),
    [availableRepos, trackedRepos],
  );

  const filteredRepos = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase();

    const matchingRepos = query
      ? reposToAdd.filter((repo) => {
        const haystack = `${repo.fullName} ${repo.owner} ${repo.name}`.toLowerCase();
        return haystack.includes(query);
      })
      : reposToAdd;

    return [...matchingRepos]
      .sort((left, right) => {
        const leftTime = getRepoLastRunTime(addRepoStatuses[left.fullName], left.updatedAt);
        const rightTime = getRepoLastRunTime(addRepoStatuses[right.fullName], right.updatedAt);

        if (leftTime !== rightTime) {
          return rightTime - leftTime;
        }

        return left.fullName.localeCompare(right.fullName);
      })
      .slice(0, 12);
  }, [addRepoStatuses, deferredSearchQuery, reposToAdd]);

  useEffect(() => {
    if (!session || !isPickerOpen) {
      setAddRepoLoading(false);
      return;
    }

    const query = deferredSearchQuery.trim().toLowerCase();
    const matchingRepos = query
      ? reposToAdd.filter((repo) => {
          const haystack = `${repo.fullName} ${repo.owner} ${repo.name}`.toLowerCase();
          return haystack.includes(query);
        })
      : reposToAdd;
    const targetRepos = matchingRepos.slice(0, 24).map((repo) => repo.fullName);

    if (targetRepos.length === 0) {
      setAddRepoStatuses({});
      setAddRepoLoading(false);
      return;
    }

    let cancelled = false;

    async function loadAddRepoStatuses() {
      setAddRepoLoading(true);

      try {
        const params = new URLSearchParams({
          repos: targetRepos.join(","),
        });
        const response = await fetch(`/api/github/status?${params.toString()}`, { cache: "no-store" });

        if (!response.ok) {
          throw new Error("Unable to load repository activity.");
        }

        const data = (await response.json()) as { items: RepoStatusSnapshot[] };
        const next: Record<string, RepoStatusSnapshot> = {};

        for (const item of data.items) {
          next[item.repo] = item;
        }

        if (!cancelled) {
          setAddRepoStatuses(next);
        }
      } catch {
        if (!cancelled) {
          setAddRepoStatuses({});
        }
      } finally {
        if (!cancelled) {
          setAddRepoLoading(false);
        }
      }
    }

    void loadAddRepoStatuses();

    return () => {
      cancelled = true;
    };
  }, [deferredSearchQuery, isPickerOpen, reposToAdd, session]);

  const visibleRepoCards = useMemo(
    () =>
      trackedRepos
        .map((fullName) => availableRepos.find((repo) => repo.fullName === fullName))
        .filter((repo): repo is RepositorySummary => Boolean(repo))
        .sort((left, right) => {
          const leftTime = getRepoLastRunTime(statuses[left.fullName], left.updatedAt);
          const rightTime = getRepoLastRunTime(statuses[right.fullName], right.updatedAt);

          if (leftTime !== rightTime) {
            return rightTime - leftTime;
          }

          const leftPriority = priorityForStatus(statuses[left.fullName]?.status);
          const rightPriority = priorityForStatus(statuses[right.fullName]?.status);

          if (leftPriority !== rightPriority) {
            return leftPriority - rightPriority;
          }

          return left.fullName.localeCompare(right.fullName);
        }),
    [availableRepos, trackedRepos, statuses],
  );

  const failingRepos = visibleRepoCards.filter((repo) => statuses[repo.fullName]?.status?.state === "failed");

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
    <main className="relative mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 py-4 sm:px-6 sm:py-6 lg:px-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 h-56 w-56 rounded-full bg-orange-400/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-10 top-12 h-64 w-64 rounded-full bg-sky-400/10 blur-3xl"
      />

      <section className="panel relative overflow-hidden rounded-[2rem] px-5 py-5 sm:px-8 sm:py-8">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(20rem,31rem)] lg:items-start lg:gap-6">
          <div className="max-w-3xl lg:max-w-none lg:pr-4">
            {session ? (
              <>
                <p className="font-mono text-xs uppercase tracking-[0.35em] text-orange-200/75">
                  GitHub Actions radar
                </p>
                <h1 className="mt-3 text-4xl font-semibold tracking-[-0.04em] text-white sm:text-5xl">Buildfjord</h1>
                <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300 sm:text-base">
                  Watch active pipelines, spot failures early, and keep your key repositories in one focused board.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <span className="rounded-full border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-medium uppercase tracking-[0.2em] text-slate-300">
                    Local-first
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-medium uppercase tracking-[0.2em] text-slate-300">
                    Live workflow status
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-medium uppercase tracking-[0.2em] text-slate-300">
                    GitHub OAuth
                  </span>
                </div>
              </>
            ) : (
              <>
                <p className="font-mono text-xs uppercase tracking-[0.35em] text-orange-200/75">
                  GitHub Actions command center
                </p>
                <h1 className="mt-3 text-4xl font-semibold tracking-[-0.04em] text-white sm:text-6xl">
                  Keep your CI visible while the code keeps moving.
                </h1>
                <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300 sm:text-base">
                  Sign in with GitHub, keep credentials on the server, and use a focused board without adding a
                  database to get started.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <span className="rounded-full border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-medium uppercase tracking-[0.2em] text-slate-300">
                    No database
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-medium uppercase tracking-[0.2em] text-slate-300">
                    Server-managed token
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-medium uppercase tracking-[0.2em] text-slate-300">
                    Ready in minutes
                  </span>
                </div>
              </>
            )}
          </div>

          {session ? (
            <div className="grid items-stretch gap-4 sm:grid-cols-2">
              <div className="glass h-full rounded-3xl px-5 py-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-mono text-[11px] uppercase tracking-[0.32em] text-slate-400">Signal</p>
                  <span
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] ${
                      streamState === "live"
                        ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200"
                        : streamState === "degraded"
                          ? "border-amber-300/25 bg-amber-300/10 text-amber-100"
                          : "border-slate-400/20 bg-slate-400/10 text-slate-300"
                    }`}
                  >
                    {streamState}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div className="rounded-3xl border border-white/8 bg-black/15 px-4 py-3">
                    <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400">Tracked</p>
                    <p className="mt-2 text-3xl font-semibold leading-none text-white">{visibleRepoCards.length}</p>
                  </div>
                  <div className="rounded-3xl border border-white/8 bg-black/15 px-4 py-3">
                    <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400">Failures</p>
                    <p className="mt-2 text-3xl font-semibold leading-none text-rose-200">{failingRepos.length}</p>
                  </div>
                </div>
                <p className="mt-3 text-sm text-slate-300">
                  {statusLoading ? "Refreshing status..." : `Last update ${formatRelativeDate(lastUpdateAt)}`}
                </p>
              </div>

              <div className="glass flex h-full flex-col justify-between rounded-3xl px-5 py-4">
                <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.32em] text-slate-400">Connected</p>
                  <div className="mt-3 flex items-center gap-3">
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
                </div>
                <Link
                  className="mt-4 inline-flex rounded-full border border-white/10 px-4 py-2 text-xs font-medium text-slate-200 hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/5"
                  href="/api/auth/logout"
                >
                  Disconnect
                </Link>
              </div>
            </div>
          ) : (
            <a
              className="inline-flex items-center gap-3 self-start rounded-full border border-orange-300/25 bg-orange-400/14 px-5 py-3 text-sm font-semibold text-orange-50 shadow-[0_0_0_1px_rgba(251,146,60,0.12)] hover:-translate-y-0.5 hover:bg-orange-400/18"
              href="/api/auth/github/login"
            >
              Login With GitHub
              <span className="font-mono text-xs uppercase tracking-[0.25em] text-orange-100/70">OAuth app flow</span>
            </a>
          )}
        </div>
      </section>

      {alerts.length > 0 ? (
        <section className="pointer-events-none fixed inset-x-4 top-4 z-20 flex max-w-none flex-col gap-3 md:right-5 md:left-auto md:top-5 md:w-full md:max-w-sm">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className="pointer-events-auto rounded-3xl border border-rose-300/20 bg-rose-300/12 px-4 py-4 shadow-[0_22px_60px_rgba(15,23,42,0.45)] backdrop-blur"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-rose-100/75">Pipeline failure</p>
                <button
                  aria-label="Dismiss pipeline failure alert"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-rose-200/15 text-sm text-rose-100/80 hover:border-rose-200/25 hover:bg-rose-200/10 hover:text-rose-50"
                  onClick={() => dismissAlert(alert.id)}
                  type="button"
                >
                  X
                </button>
              </div>
              <p className="mt-2 text-sm text-rose-50">{alert.message}</p>
              {alert.url ? (
                <Link
                  className="mt-3 inline-flex text-xs font-semibold uppercase tracking-[0.22em] text-rose-100"
                  href={alert.url}
                  rel="noreferrer"
                  target="_blank"
                >
                  Open failing run
                </Link>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}

      {error ? (
        <div className="mt-6 rounded-3xl border border-rose-300/20 bg-rose-300/10 px-5 py-4 text-sm text-rose-100">
          {error}
        </div>
      ) : null}

      {session ? (
        <>
          <section className="mt-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.28em] text-slate-400">Pipeline board</p>
                <h2 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-white">Tracked repositories</h2>
              </div>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
                <div className="text-left sm:text-right">
                  <p className="text-xs text-slate-400">{repoLoading ? "Syncing repos..." : "Saved locally"}</p>
                  <p className="mt-1 text-xs text-slate-500">Tracked repos stay in this browser</p>
                </div>
                <button
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white hover:-translate-y-0.5 hover:border-white/20 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={repoLoading}
                  onClick={() => setIsPickerOpen(true)}
                  type="button"
                >
                  <span className="text-base leading-none">+</span>
                  Add repo
                </button>
              </div>
            </div>

            {failingRepos.length > 0 ? (
              <div className="mt-5 rounded-[1.5rem] border border-rose-300/18 bg-rose-300/8 px-5 py-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-rose-100/80">
                      Needs attention
                    </p>
                    <p className="mt-1 text-sm text-rose-50">
                      {failingRepos.length} {failingRepos.length === 1 ? "repository is" : "repositories are"} failing right now.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {failingRepos.slice(0, 4).map((repo) => (
                      <span
                        key={repo.fullName}
                        className="rounded-full border border-rose-300/20 bg-rose-300/10 px-3 py-2 text-xs font-medium text-rose-100"
                      >
                        {repo.fullName}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {visibleRepoCards.length === 0 ? (
              <div className="glass mt-5 rounded-[1.75rem] px-6 py-10 text-center text-slate-300">
                <p className="text-base text-slate-200">No repositories are tracked yet.</p>
                <p className="mt-2 text-sm text-slate-400">
                  Start with the repositories that break often or block releases.
                </p>
                <button
                  className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white hover:-translate-y-0.5 hover:border-white/20 hover:bg-white/10"
                  onClick={() => setIsPickerOpen(true)}
                  type="button"
                >
                  <span className="text-base leading-none">+</span>
                  Add first repo
                </button>
              </div>
            ) : (
              <div className="mt-5 grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
                {visibleRepoCards.map((repo) => {
                  const item = statuses[repo.fullName];
                  const status = item?.status;
                  const latestCompleted = item?.latestCompleted;
                  const recentRuns = item?.recentRuns ?? [];

                  return (
                    <article
                      key={repo.fullName}
                      className={`glass relative flex h-full flex-col rounded-[1.75rem] p-5 hover:-translate-y-1 hover:border-white/20 ${
                        status?.state === "failed" ? "ring-1 ring-rose-300/20" : ""
                      }`}
                    >
                      <div
                        className={`absolute inset-x-5 top-0 h-px ${
                          status?.state === "failed"
                            ? "bg-gradient-to-r from-transparent via-rose-300/80 to-transparent"
                            : status?.state === "running"
                              ? "bg-gradient-to-r from-transparent via-sky-300/75 to-transparent"
                              : "bg-gradient-to-r from-transparent via-white/20 to-transparent"
                        }`}
                      />
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-slate-500">
                            {repo.private ? "Private repo" : "Public repo"}
                          </p>
                          <h3 className="mt-3 text-2xl font-semibold tracking-[-0.03em] text-white">
                            <Link
                              className="transition-colors hover:text-orange-100"
                              href={repo.url}
                              rel="noreferrer"
                              target="_blank"
                            >
                              {repo.fullName}
                            </Link>
                          </h3>
                        </div>
                        <button
                          className="rounded-full border border-white/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-slate-300 hover:border-white/20 hover:bg-white/5"
                          onClick={() => {
                            const nextRepos = trackedRepos.filter((value) => value !== repo.fullName);

                            startTransition(() => {
                              setTrackedRepos(nextRepos);
                            });
                          }}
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
                            className={`mt-5 inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-2 text-xs font-semibold uppercase tracking-[0.22em] ${stateStyles(
                              status?.state ?? "idle",
                            )}`}
                          >
                            <span
                              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                status?.state === "running" ? "animate-pulse bg-sky-300" : "bg-current"
                              }`}
                            />
                            <span className="break-words text-left [overflow-wrap:anywhere]">
                              {status?.label ?? "Waiting for status"}
                            </span>
                          </div>

                          <div className="mt-5 space-y-3 text-sm text-slate-300">
                            <div className="flex items-start justify-between gap-3">
                              <span className="text-slate-500">Live workflow</span>
                              <span className="max-w-[68%] text-right text-white [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] [overflow-wrap:anywhere] overflow-hidden">
                                {status?.workflow ?? "No workflow run"}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-3">
                              <span className="text-slate-500">Branch</span>
                              <span className="max-w-[68%] text-right text-white [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] [overflow-wrap:anywhere] overflow-hidden">
                                {status?.branch ?? "No branch data"}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-3">
                              <span className="text-slate-500">Triggered by</span>
                              <span className="max-w-[68%] text-right text-white [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] [overflow-wrap:anywhere] overflow-hidden">
                                {status?.event ?? "N/A"}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-3">
                              <span className="text-slate-500">Updated</span>
                              <span className="max-w-[68%] text-right text-white">
                                {formatRelativeDate(status?.updatedAt ?? null)}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-3">
                              <span className="text-slate-500">Last finished</span>
                              <span className="max-w-[68%] text-right text-white [overflow-wrap:anywhere]">
                                {latestCompleted?.label ?? "No completed run"}
                              </span>
                            </div>
                          </div>

                          <div className="mt-5 flex min-h-[17.5rem] flex-1 flex-col rounded-3xl border border-white/8 bg-black/15 p-4">
                            <div className="flex items-center justify-between gap-3">
                              <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-slate-500">
                                Recent runs
                              </p>
                              {status?.url ? (
                                <Link
                                  className="text-xs font-semibold uppercase tracking-[0.18em] text-orange-200"
                                  href={status.url}
                                  rel="noreferrer"
                                  target="_blank"
                                >
                                  Open live run
                                </Link>
                              ) : null}
                            </div>
                            <div className="mt-3 flex-1 space-y-2">
                              {recentRuns.length > 0 ? (
                                recentRuns.slice(0, 3).map((run) => (
                                  <Link
                                    key={`${repo.fullName}-${run.id ?? run.runNumber ?? run.updatedAt ?? "run"}`}
                                    className="flex min-h-[5.25rem] items-start justify-between gap-3 rounded-2xl border border-white/6 px-3 py-3 hover:border-white/12 hover:bg-white/5"
                                    href={run.url ?? repo.url}
                                    rel="noreferrer"
                                    target="_blank"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-sm font-medium text-white">
                                        {run.workflow ?? "Unnamed workflow"}
                                      </p>
                                      <p
                                        className="mt-1 truncate text-xs leading-5 text-slate-400"
                                        title={`#${run.runNumber ?? "?"} • ${run.event ?? "manual"} • ${run.branch ?? "unknown"}`}
                                      >
                                        #{run.runNumber ?? "?"} • {run.event ?? "manual"} • {run.branch ?? "unknown"}
                                      </p>
                                    </div>
                                    <div className="min-w-[6.5rem] shrink-0 text-right">
                                      <span
                                        className={`inline-flex max-w-full justify-center rounded-full border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] ${stateStyles(
                                          run.state,
                                        )}`}
                                      >
                                        <span className="[overflow-wrap:anywhere]">{run.label}</span>
                                      </span>
                                      <p className="mt-1 text-[11px] text-slate-500">
                                        {formatRelativeDate(run.updatedAt)}
                                      </p>
                                    </div>
                                  </Link>
                                ))
                              ) : (
                                <p className="text-sm text-slate-400">No workflow history available yet.</p>
                              )}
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
                            {latestCompleted?.url ? (
                              <Link
                                className="text-sm font-medium text-slate-200 hover:text-white"
                                href={latestCompleted.url}
                                rel="noreferrer"
                                target="_blank"
                              >
                                Open last completed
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

          {isPickerOpen ? (
            <div
              aria-modal="true"
              className="fixed inset-0 z-30 flex items-end justify-center bg-slate-950/75 px-4 py-4 backdrop-blur md:items-center"
              onClick={() => setIsPickerOpen(false)}
              role="dialog"
            >
              <div
                className="panel w-full max-w-4xl rounded-[1.75rem] p-5 sm:p-6"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="sticky top-0 z-10 -mx-5 -mt-5 border-b border-white/8 bg-[rgba(15,23,42,0.94)] px-5 py-5 backdrop-blur sm:-mx-6 sm:-mt-6 sm:px-6 sm:py-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <p className="font-mono text-xs uppercase tracking-[0.28em] text-slate-400">Repo picker</p>
                      <p className="mt-2 text-2xl font-semibold text-white">Choose what stays on the wall</p>
                    </div>
                    <button
                      className="inline-flex rounded-full border border-white/10 px-4 py-2 text-xs font-medium uppercase tracking-[0.2em] text-slate-200 hover:border-white/20 hover:bg-white/5"
                      onClick={() => setIsPickerOpen(false)}
                      type="button"
                    >
                      Close
                    </button>
                  </div>
                </div>

                <div className="mt-5 rounded-3xl border border-white/8 bg-black/15 p-4">
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <label
                        className="font-mono text-[11px] uppercase tracking-[0.24em] text-slate-500"
                        htmlFor="repo-search"
                      >
                        Search repositories
                      </label>
                      <span className="text-xs text-slate-500">
                        {addRepoLoading ? "Loading activity..." : `${reposToAdd.length} available`}
                      </span>
                    </div>
                    <input
                      autoFocus
                      className="mt-3 min-h-12 w-full rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500"
                      id="repo-search"
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="owner/repo or partial name"
                      value={searchQuery}
                    />
                  </div>
                </div>

                <div className="mt-4 max-h-[60vh] overflow-y-auto pr-1">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {filteredRepos.length > 0 ? (
                      filteredRepos.map((repo) => (
                        <button
                          key={repo.fullName}
                          className="rounded-3xl border border-white/8 bg-black/15 px-4 py-4 text-left hover:-translate-y-0.5 hover:border-white/18"
                          onClick={() => {
                            const nextRepos = [...trackedRepos, repo.fullName];

                            startTransition(() => {
                              setTrackedRepos(nextRepos);
                              setIsPickerOpen(false);
                              setSearchQuery("");
                            });
                          }}
                          type="button"
                        >
                          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-slate-500">
                            {repo.private ? "Private" : "Public"}
                          </p>
                          <p className="mt-2 text-sm font-semibold text-white">{repo.fullName}</p>
                          <p className="mt-2 text-xs text-slate-400">Updated {formatRelativeDate(repo.updatedAt)}</p>
                        </button>
                      ))
                    ) : (
                      <div className="rounded-3xl border border-dashed border-white/10 px-4 py-6 text-sm text-slate-400 sm:col-span-2 xl:col-span-3">
                        No repositories match this filter.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <section className="glass mt-6 rounded-[1.75rem] px-6 py-10 sm:px-8">
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-slate-400">Setup</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-white">Connect your GitHub account</h2>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-3xl border border-white/8 bg-black/15 px-4 py-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-orange-200/80">Step 1</p>
              <p className="mt-2 text-sm font-semibold text-white">Create a GitHub OAuth app</p>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                In GitHub Developer Settings, register a new OAuth app for Buildfjord.
              </p>
            </div>
            <div className="rounded-3xl border border-white/8 bg-black/15 px-4 py-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-orange-200/80">Step 2</p>
              <p className="mt-2 text-sm font-semibold text-white">Set the callback URL</p>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                Use this callback URL:
              </p>
              <p className="mt-2 font-mono text-xs leading-6 text-orange-200 [overflow-wrap:anywhere]">
                http://localhost:3000/api/auth/github/callback
              </p>
            </div>
            <div className="rounded-3xl border border-white/8 bg-black/15 px-4 py-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-orange-200/80">Step 3</p>
              <p className="mt-2 text-sm font-semibold text-white">Add your client keys locally</p>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                Add these values to your local env, then log in.
              </p>
              <p className="mt-2 font-mono text-xs leading-6 text-orange-200 [overflow-wrap:anywhere]">
                GITHUB_CLIENT_ID
              </p>
              <p className="font-mono text-xs leading-6 text-orange-200 [overflow-wrap:anywhere]">
                GITHUB_CLIENT_SECRET
              </p>
            </div>
          </div>
          <p className="mt-5 max-w-3xl text-sm leading-7 text-slate-300 sm:text-base">
            Buildfjord keeps the GitHub token in a server-managed session, so your browser never stores the raw token.
          </p>
        </section>
      )}

      <footer className="mt-8 border-t border-white/8 px-1 py-8 text-slate-400">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-slate-500">Buildfjord</p>
            <p className="mt-3 text-sm leading-7 text-slate-300">
              Local-first workflow signal for GitHub Actions. No analytics tracking, no database, and a tighter path
              from broken pipeline to action.
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-sm text-slate-300">
              Made with ❤️ by{" "}
              <Link
                className="text-orange-200 hover:text-orange-100"
                href="https://adrianolisboa.com"
                rel="noreferrer"
                target="_blank"
              >
                Adriano Lisboa
              </Link>
            </p>
            <div className="mt-3 flex flex-wrap gap-3 text-xs sm:justify-end">
              <Link
                className="text-slate-400 hover:text-white"
                href="https://github.com/adrianolisboa/buildfjord"
                rel="noreferrer"
                target="_blank"
              >
                GitHub
              </Link>
              <Link className="text-slate-400 hover:text-white" href="/api/auth/github/login">
                Reconnect
              </Link>
              <span className="text-slate-500">© 2026</span>
            </div>
          </div>
        </div>
      </footer>
    </main>
  );
}
