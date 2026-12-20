// Checks the real Google Drive connection: uploads a small file in pieces (the way a
// recording is sent), downloads it, compares, and deletes it again.
// Run: npx tsx --env-file=.env scripts/drive-check.ts
import { randomBytes } from "crypto";
import { DRIVE_BLOCK, driveEnabled, driveFetch, driveMockDir, ensurePath, sendRange, startResumable, uploadStatus } from "../lib/dais/drive";

(async () => {
  if (driveMockDir()) throw new Error("Unset DRIVE_MOCK_DIR: this checks the real Drive");
  if (!driveEnabled()) throw new Error("Google Drive is not connected (see scripts/drive-auth.mjs)");
  const ok = (c: boolean, m: string) => { console.log(c ? "ok  " : "FAIL", m); if (!c) process.exitCode = 1; };
  const data = randomBytes(DRIVE_BLOCK + 5000);
  const folder = await ensurePath(["Connection test"]);
  const session = await startResumable(folder, "connection-test.bin", "application/octet-stream");
  const a = await sendRange(session, data.subarray(0, DRIVE_BLOCK), 0, null);
  ok(a.received === DRIVE_BLOCK && !a.file, "first piece accepted");
  ok((await uploadStatus(session)).received === DRIVE_BLOCK, "Drive reports how much it has");
  const b = await sendRange(session, data.subarray(DRIVE_BLOCK), DRIVE_BLOCK, data.length);
  ok(!!b.file, "last piece completes the file");
  ok((await uploadStatus(session)).file?.id === b.file?.id, "a lost reply can be recovered");
  const api = "https://www.googleapis.com/drive/v3/files/";
  const back = Buffer.from(await (await driveFetch(`${api}${b.file!.id}?alt=media`)).arrayBuffer());
  ok(back.equals(data), "downloaded file is identical");
  await driveFetch(api + b.file!.id, { method: "DELETE" });
  await driveFetch(api + folder, { method: "DELETE" });
  console.log("test file and folder removed");
  process.exit();
})().catch((e) => { console.error("FAIL", (e as Error).message); process.exit(1); });
