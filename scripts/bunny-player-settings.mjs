#!/usr/bin/env node
/**
 * Bunny Stream library settings needed by SMJMUN Courses.
 *
 *   node scripts/bunny-player-settings.mjs           # show current values (read-only)
 *   node scripts/bunny-player-settings.mjs --apply   # update the library
 *
 * Needs BUNNY_ACCOUNT_API_KEY (Account settings → API key; NOT the library's
 * Stream API key) and BUNNY_STREAM_LIBRARY_ID.
 *
 * Applies:
 *   - EnabledResolutions incl. 1080p (new uploads also send 1080p via TUS)
 *   - PlaybackSpeeds = 0.25, 1, 1.25 (matches lib/courses/player-rules.ts)
 *   - Controls       = play-large only (our control bar replaces the rest)
 *   - PlayerKeyColor = SMJMUN gold (replaces Bunny's default)
 *
 * Re-encoding: videos uploaded BEFORE 1080p was enabled stay at their old
 * resolutions. Re-upload the lesson video (Studio → lesson → Replace video)
 * to get a 1080p rendition.
 */

const WANT = {
  EnabledResolutions: "360p,480p,720p,1080p",
  PlaybackSpeeds: "0.25,1,1.25",
  Controls: "play-large",
  PlayerKeyColor: "#BB8B57",
};

const key = process.env.BUNNY_ACCOUNT_API_KEY;
const id = process.env.BUNNY_STREAM_LIBRARY_ID;
if (!key || !id) {
  console.error("Set BUNNY_ACCOUNT_API_KEY and BUNNY_STREAM_LIBRARY_ID first.");
  process.exit(1);
}
const url = `https://api.bunny.net/videolibrary/${encodeURIComponent(id)}`;
const headers = { AccessKey: key, accept: "application/json", "content-type": "application/json" };

const res = await fetch(url, { headers });
if (!res.ok) {
  console.error(`GET ${url} → ${res.status} ${await res.text()}`);
  process.exit(1);
}
const lib = await res.json();
console.log(`Library ${lib.Name ?? id}`);
for (const [k, v] of Object.entries(WANT)) {
  const cur = lib[k];
  console.log(`  ${k.padEnd(19)} current: ${JSON.stringify(cur)}${String(cur) === v ? "  ✓" : `  → want ${JSON.stringify(v)}`}`);
}

if (!process.argv.includes("--apply")) {
  console.log("\nRead-only. Re-run with --apply to update the library.");
  process.exit(0);
}
const up = await fetch(url, { method: "POST", headers, body: JSON.stringify(WANT) });
if (!up.ok) {
  console.error(`POST ${url} → ${up.status} ${await up.text()}`);
  console.error("If a field is rejected, set it in the dashboard: Stream → library → Player / Encoding.");
  process.exit(1);
}
console.log("\nUpdated. Check Stream → library → Player and Encoding in the dashboard.");
