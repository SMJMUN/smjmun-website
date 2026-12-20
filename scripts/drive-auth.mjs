// One-time: connect the Google account whose Drive will hold the recordings.
// Run:  node --env-file=.env scripts/drive-auth.mjs
//
// Needs GOOGLE_DRIVE_CLIENT_ID + GOOGLE_DRIVE_CLIENT_SECRET (or GOOGLE_CLIENT_ID +
// GOOGLE_CLIENT_SECRET) and the "Google Drive API" enabled on that Google Cloud project.
// The redirect address is GOOGLE_DRIVE_REDIRECT_URI if set (it must be a localhost /
// 127.0.0.1 address with a free port), else http://localhost:53682/callback. The same
// address must be listed on the OAuth client. It is only used by this script.
//
// GOOGLE_DRIVE_REFRESH_TOKEN is written into .env (never printed). Copy it, with the
// client id and secret, into the hosting env too.
import http from "http";
import { randomBytes } from "crypto";
import { readFileSync, writeFileSync } from "fs";

const e = process.env;
const [id, secret] = e.GOOGLE_DRIVE_CLIENT_ID && e.GOOGLE_DRIVE_CLIENT_SECRET
  ? [e.GOOGLE_DRIVE_CLIENT_ID, e.GOOGLE_DRIVE_CLIENT_SECRET]
  : [e.GOOGLE_CLIENT_ID, e.GOOGLE_CLIENT_SECRET];
if (!id || !secret) throw new Error("GOOGLE_DRIVE_CLIENT_ID / GOOGLE_DRIVE_CLIENT_SECRET missing in .env");
const redirect = e.GOOGLE_DRIVE_REDIRECT_URI || "http://localhost:53682/callback";
const back = new URL(redirect);
if (!["localhost", "127.0.0.1"].includes(back.hostname)) throw new Error("GOOGLE_DRIVE_REDIRECT_URI must be a localhost address for this script");
const state = randomBytes(16).toString("hex");
const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
  client_id: id, redirect_uri: redirect, response_type: "code", access_type: "offline", prompt: "consent",
  scope: "https://www.googleapis.com/auth/drive.file", state,
});

function saveToken(token) {
  const line = `GOOGLE_DRIVE_REFRESH_TOKEN="${token}"`;
  const old = readFileSync(".env", "utf8");
  const has = /^GOOGLE_DRIVE_REFRESH_TOKEN=.*$/m;
  writeFileSync(".env", has.test(old) ? old.replace(has, () => line) : old.replace(/\s*$/, "\n") + line + "\n");
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, redirect);
  if (u.pathname !== back.pathname) { res.statusCode = 404; return res.end(); }
  if (u.searchParams.get("state") !== state) { res.statusCode = 400; return res.end("This link is from another attempt. Open the newest link."); }
  const code = u.searchParams.get("code");
  if (!code) { res.end("Not connected: " + (u.searchParams.get("error") ?? "no code")); console.log("Not connected:", u.searchParams.get("error")); return server.close(); }
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const j = await r.json();
  if (j.refresh_token) saveToken(j.refresh_token);
  const msg = j.refresh_token ? "Google Drive is connected. You can close this tab." : `Failed: ${j.error ?? "no refresh token"} ${j.error_description ?? ""}`;
  res.end(msg);
  console.log(msg);
  server.close();
  server.closeAllConnections?.();
});
server.listen(Number(back.port) || 80, back.hostname, () => console.log("Open this link and sign in with the Google account that should own the smjmun folder:\n\n" + url + "\n"));
