// One-time: get the Google Drive refresh token for the account whose Drive will hold
// the recordings. Run:  node --env-file=.env scripts/drive-auth.mjs
// Before that, in Google Cloud console -> your OAuth client -> add this Authorized
// redirect URI:  http://localhost:53682/callback   (and enable the "Google Drive API").
// Then paste the printed GOOGLE_DRIVE_REFRESH_TOKEN into .env and into the hosting env.
import http from "http";

const id = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET;
if (!id || !secret) throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET missing in .env");
const redirect = "http://localhost:53682/callback";
const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
  client_id: id, redirect_uri: redirect, response_type: "code", access_type: "offline", prompt: "consent",
  scope: "https://www.googleapis.com/auth/drive.file",
});
console.log("\nOpen this link, sign in with the Google account that should own the smjmun folder:\n\n" + url + "\n");
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, redirect);
  if (u.pathname !== "/callback") return res.end();
  const code = u.searchParams.get("code");
  if (!code) { res.end("No code. " + (u.searchParams.get("error") ?? "")); return; }
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const j = await r.json();
  res.end(j.refresh_token ? "Done. You can close this tab and go back to the terminal." : "Failed: " + JSON.stringify(j));
  console.log(j.refresh_token ? "\nGOOGLE_DRIVE_REFRESH_TOKEN=" + j.refresh_token + "\n" : "\nFailed: " + JSON.stringify(j));
  server.close();
});
server.listen(53682);
