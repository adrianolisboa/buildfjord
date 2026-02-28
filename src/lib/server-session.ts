import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

type StoredSession = {
  accessToken: string;
  login: string;
  avatarUrl: string;
  name: string | null;
  expiresAt: number;
};

type SessionStore = {
  sessions: Record<string, StoredSession>;
};

const DATA_DIR = path.join(process.cwd(), "data");
const STORE_PATH = path.join(DATA_DIR, "sessions.json");
const SESSION_TTL_MS = 1000 * 60 * 60 * 8;

export const sessionCookie = {
  maxAgeSeconds: SESSION_TTL_MS / 1000,
  name: "buildfjord-session",
};

async function loadStore() {
  await mkdir(DATA_DIR, { recursive: true });

  try {
    const raw = await readFile(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<SessionStore>;

    return {
      sessions: parsed.sessions ?? {},
    };
  } catch {
    const initial: SessionStore = { sessions: {} };
    await writeFile(STORE_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
}

async function saveStore(store: SessionStore) {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(STORE_PATH, JSON.stringify(store, null, 2));
}

function pruneExpired(store: SessionStore) {
  const now = Date.now();
  const nextSessions = Object.fromEntries(
    Object.entries(store.sessions).filter(([, session]) => session.expiresAt > now),
  );

  return {
    sessions: nextSessions,
  };
}

export async function createServerSession(session: Omit<StoredSession, "expiresAt">) {
  const store = pruneExpired(await loadStore());
  const sessionId = randomUUID();

  store.sessions[sessionId] = {
    ...session,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };

  await saveStore(store);

  return sessionId;
}

export async function getServerSession(sessionId?: string | null) {
  if (!sessionId) {
    return null;
  }

  const store = pruneExpired(await loadStore());
  const session = store.sessions[sessionId] ?? null;

  await saveStore(store);

  return session;
}

export async function deleteServerSession(sessionId?: string | null) {
  if (!sessionId) {
    return;
  }

  const store = await loadStore();

  if (!(sessionId in store.sessions)) {
    return;
  }

  delete store.sessions[sessionId];
  await saveStore(store);
}
