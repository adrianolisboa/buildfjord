import { randomBytes } from "node:crypto";

export const oauthStateCookie = {
  maxAgeSeconds: 60 * 10,
  name: "buildfjord-oauth-state",
};

export function createOauthState() {
  return randomBytes(24).toString("base64url");
}
