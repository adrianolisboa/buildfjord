import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

type SessionPayload = {
  accessToken: string;
  login: string;
  avatarUrl: string;
  name: string | null;
};

const SESSION_COOKIE = "ci-pulse-session";
const OAUTH_STATE_COOKIE = "ci-pulse-oauth-state";
const SESSION_TTL_SECONDS = 60 * 60 * 8;
const OAUTH_STATE_TTL_SECONDS = 60 * 10;

function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;

  if (!secret) {
    throw new Error("Missing SESSION_SECRET environment variable.");
  }

  return secret;
}

function toBase64Url(value: string) {
  return Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));

  return Buffer.from(normalized + padding, "base64").toString("utf8");
}

function sign(value: string) {
  return createHmac("sha256", getSessionSecret()).update(value).digest("base64url");
}

export function createSessionToken(payload: SessionPayload) {
  const body = toBase64Url(
    JSON.stringify({
      ...payload,
      expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
    }),
  );
  const signature = sign(body);

  return `${body}.${signature}`;
}

export function readSessionToken(token?: string) {
  if (!token) {
    return null;
  }

  const [body, signature] = token.split(".");

  if (!body || !signature) {
    return null;
  }

  const expected = sign(body);

  if (signature.length !== expected.length) {
    return null;
  }

  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(body)) as SessionPayload & { expiresAt: number };

    if (Date.now() >= parsed.expiresAt) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export const sessionCookie = {
  maxAge: SESSION_TTL_SECONDS,
  name: SESSION_COOKIE,
};

export function createOauthState() {
  return randomBytes(24).toString("base64url");
}

export const oauthStateCookie = {
  maxAge: OAUTH_STATE_TTL_SECONDS,
  name: OAUTH_STATE_COOKIE,
};

export type { SessionPayload };
