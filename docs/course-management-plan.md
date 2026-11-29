# SMJMUN Courses: plan for course management and video delivery

**Status:** Plan v1 · 25 Nov 2026 · **Phases 1–4 implemented** (see §11 for what is built, how it was tested and what still needs real accounts)
**Stack:** Next.js 16 on Vercel · Prisma + Postgres (Neon) · Bunny Stream · HDFC SmartGateway (existing) · Resend (existing)
**Owner:** one developer, so every choice below favours *nothing to run or maintain*.

---

## 0. Goals and non-goals

**Goals (v1)**
- Admins create courses (MUN topics), arrange lessons and upload videos.
- Students browse `/courses`, watch free preview lessons, buy a **time-limited plan** (for example 7, 30 or 90 days, set by an admin), then watch.
- Videos can't be downloaded or played outside smjmun.com, and every frame carries the student's identity as a moving watermark.
- **One account = one device signed in at a time.** A new sign-in logs the previous device out.
- The video pipeline needs no server and no FFmpeg. Bunny does storage, encoding, CDN and the player.

**Non-goals (v1)**: commercial DRM (black screen when recording), coupons, certificates, quizzes, phone OTP, GST invoices, native apps. These are all listed in Phase 5.

**What to tell the client:** downloads are blocked and leaks can be traced through the watermark. Screen recording is **not** blocked until Bunny Enterprise DRM is switched on ($99/month), and a phone camera pointed at the screen can never be blocked.

---

## 1. Architecture

```
ADMIN UPLOAD
 Admin UI ─(1) POST /api/courses/admin/lessons/:id/video ─▶ Vercel
           Vercel ─ POST video.bunnycdn.com/library/{lib}/videos ─▶ Bunny  (returns guid)
           Vercel ─ returns { guid, libraryId, signature, expire } ─▶ Admin UI
 Admin UI ─(2) TUS upload (tus-js-client) directly ─▶ video.bunnycdn.com/tusupload
 Bunny encodes 360/480/720p ─(3) signed webhook ─▶ /api/webhooks/bunny ─▶ Video.status = READY

STUDENT PLAYBACK
 Learner ─ POST /api/courses/lessons/:id/playback ─▶ Vercel
           checks: session active (not replaced) → lesson published → video READY →
                   (preview OR enrollment active and not expired)
           returns { embedUrl (signed, short-lived), watermark, resumeAt }
 Page renders Bunny <iframe> + watermark overlay inside our own fullscreen container
 Every 30s: POST /api/courses/heartbeat (saves progress, re-checks session and expiry)
           → if { kick } : remove the iframe and show the reason

PAYMENT
 Learner ─ POST /api/courses/orders ─▶ CourseOrder (price snapshot) + HDFC session ─▶ HDFC page
 HDFC ─ redirect ─▶ /courses/checkout/:orderId ─ POST verify ─▶ check HDFC order status
       → PAID → one transaction: mark order PAID + grant or extend Enrollment (idempotent)
 Cron (daily) reconciles PENDING orders in case the user closed the tab.
```

Vercel's only jobs are signing small tokens, running database queries and calling the Bunny and HDFC APIs. Video bytes never pass through Vercel.

---

## 2. Bunny Stream reference (checked against bunny.net docs, Nov 2026)

Base URL: `https://video.bunnycdn.com`, auth header `AccessKey: <library API key>`.

| Purpose | Call |
|---|---|
| Create video | `POST /library/{libraryId}/videos` body `{ title, collectionId?, thumbnailTime? }` → returns `guid` |
| Resumable upload (TUS) | endpoint `https://video.bunnycdn.com/tusupload`; headers `AuthorizationSignature`, `AuthorizationExpire` (unix seconds), `VideoId`, `LibraryId`; metadata `{ filetype, title, collection? }`; optional headers `EnabledResolutions: "360p,480p,720p"` (send on every request) |
| TUS signature | `sha256_hex(libraryId + apiKey + expire + videoId)`, computed **server-side only** |
| Direct upload (server) | `PUT /library/{libraryId}/videos/{videoId}`, raw bytes. Not used, because of the Vercel body limit. |
| Get video | `GET /library/{libraryId}/videos/{videoId}` → `status, length (sec), encodeProgress, availableResolutions, storageSize, transcodingMessages, thumbnailFileName` |
| Update title / collection | `POST /library/{libraryId}/videos/{videoId}` body `{ title?, collectionId? }` |
| Delete video | `DELETE /library/{libraryId}/videos/{videoId}` (playback may keep working briefly) |
| List videos | `GET /library/{libraryId}/videos?page&itemsPerPage&search&collection&orderBy` |
| Collections | `POST/GET/DELETE /library/{libraryId}/collections[/{id}]`. ⚠ **Deleting a collection deletes every video in it.** The app must never call it. |
| Statistics / heatmap | `GET /library/{libraryId}/statistics?dateFrom&dateTo&videoGuid`, `GET /library/{libraryId}/videos/{id}/heatmap` |
| Embed (player) | `https://player.mediadelivery.net/embed/{libraryId}/{videoId}?token=…&expires=…` |
| Embed token | `sha256_hex(tokenSecurityKey + videoId + expires)`, where `expires` is unix **seconds** and the key is the library's *Token authentication key* (not the API key) |
| Player params used | `autoplay=false&preload=true&t=<resumeSec>&playsinline=true&disableIosPlayer=true&showSpeed=true&rememberPosition=false&chromecast=false&disableAirPlay=true` |
| Player events | `playerjs` (`//assets.mediadelivery.net/playerjs/playerjs-latest.min.js`): `ready, play, pause, timeupdate{seconds,duration}, ended, error`; methods `pause()`, `setCurrentTime()`, `getCurrentTime()` |

### Two different status enums (a common bug)

| Value | **GET video** `status` | **Webhook** `Status` |
|---|---|---|
| 0 | Created | Queued |
| 1 | Uploaded | Processing |
| 2 | Processing | Encoding |
| 3 | Transcoding | **Finished** |
| 4 | **Finished** | Resolution finished (first one = playable) |
| 5 | Error | Failed |
| 6 | UploadFailed | PresignedUploadStarted |
| 7 / 8 | JitSegmenting / JitPlaylistsCreated | PresignedUploadFinished / Failed |
| 32 | (none) | VideoDeleted |

Keep two separate mapping functions: `mapApiStatus()` and `mapWebhookStatus()`.

### Webhooks
- The body is `{ VideoLibraryId, VideoGuid, Status, EventId, Timestamp, IsLiveStreamWebhook, Reason? }`.
- Requests are signed:
  - Header `X-BunnyStream-Signature` = hex HMAC-SHA256 of the **raw body**, keyed with the library's **Read-Only API key**.
  - Also sent: `X-BunnyStream-Signature-Version: v1` and `X-BunnyStream-Signature-Algorithm: hmac-sha256`.
  - Verify with `timingSafeEqual` against `await req.text()`. Never parse the JSON and re-serialize it before checking.
- Failed deliveries (network errors, 408, 429, 5xx) are retried after 30s, 2m, 10m, 30m, 1h and 2h. `EventId` stays the same across retries, so use it to drop duplicates.

### Library settings (dashboard checklist, for both `smjmun-dev` and `smjmun-prod`)
- [ ] **Encoding:** resolutions 360p, 480p, 720p (1080p optional; it adds about 40% storage and data). **MP4 fallback OFF** (it would create downloadable `.mp4` files). Turn "keep original" off and keep master files in Google Drive.
- [ ] **Security:** **Embed token authentication ON**.
- [ ] **Security:** **Allowed domains** = `smjmun.com`, `www.smjmun.com` (prod). For dev: `localhost` and your Vercel preview domain.
- [ ] **Security:** **Block direct URL file access ON**.
- [ ] **Security:** **MediaCage Basic ON**.
- [ ] **Webhook URL:** `https://smjmun.com/api/webhooks/bunny` (dev: a cloudflared tunnel URL).
- [ ] **Storage:** add an Asia replication region if one is offered (it can't be removed later).
- [ ] Copy the **Library ID**, **API key**, **Read-Only API key**, **Token authentication key** and **CDN hostname**.

### Environment variables
```
BUNNY_STREAM_LIBRARY_ID=
BUNNY_STREAM_API_KEY=            # server only; create, upload signing, delete
BUNNY_STREAM_READONLY_KEY=       # server only; webhook HMAC verification
BUNNY_STREAM_TOKEN_KEY=          # server only; embed token signing
BUNNY_STREAM_CDN_HOSTNAME=       # e.g. vz-xxxx.b-cdn.net (thumbnails)
COURSE_ADMIN_EMAILS=             # comma separated; course admins
COURSE_VIDEO_PROVIDER=bunny      # "mock" for local dev without Bunny
COURSE_FEEDBACK_EMAILS=          # founder/owner; learner feedback is emailed here (falls back to COURSE_ADMIN_EMAILS)
GOOGLE_CLIENT_ID=                # optional: "Continue with Google" + profile photos on comments
GOOGLE_CLIENT_SECRET=            #   redirect URI: {APP_URL}/api/courses/auth/google/callback
BUNNY_ACCOUNT_API_KEY=           # only for scripts/bunny-player-settings.mjs (library settings), not the app
```
None of these get a `NEXT_PUBLIC_` prefix.

---

## 3. Database schema (Prisma, new tables only)

Design rules:
- **Don't reuse `LcUser` / `LcAuthSession`.** Live Command's sign-in is limited to staff and delegates, and its scope is locked by the client. Courses get their own `Learner*` tables, built on the same OTP pattern and helper functions.
- Money is stored as **integer paise**, never Float.
- Orders keep a **snapshot** of price and duration, so later admin edits never change what someone already bought.
- `Video` is separate from `Lesson`, so a lesson's video can be replaced without losing progress.
- `provider` is stored on each video, so moving to Enterprise DRM or another provider later is a data migration, not a rewrite.

```prisma
// ─── Courses: content ──────────────────────────────────────────────

enum CourseStatus { DRAFT PUBLISHED ARCHIVED }
enum LessonStatus { DRAFT PUBLISHED }
enum VideoStatus  { AWAITING_UPLOAD UPLOADING PROCESSING PLAYABLE READY FAILED DELETED }

model Course {
  id               String       @id @default(cuid())
  slug             String       @unique
  title            String
  subtitle         String?
  description      String       @db.Text
  coverImageUrl    String?
  level            String?      // "Beginner", "Advanced", ...
  status           CourseStatus @default(DRAFT)
  bunnyCollectionId String?     // optional grouping in the Bunny dashboard
  sortOrder        Int          @default(0)
  publishedAt      DateTime?
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt

  modules     CourseModule[]
  lessons     Lesson[]
  plans       CoursePlan[]
  enrollments Enrollment[]
  orders      CourseOrder[]

  @@index([status, sortOrder])
}

model CourseModule {               // a "section" of lessons
  id        String   @id @default(cuid())
  courseId  String
  course    Course   @relation(fields: [courseId], references: [id], onDelete: Cascade)
  title     String
  sortOrder Int      @default(0)
  lessons   Lesson[]

  @@index([courseId, sortOrder])
}

model Lesson {
  id          String        @id @default(cuid())
  courseId    String
  course      Course        @relation(fields: [courseId], references: [id], onDelete: Cascade)
  moduleId    String?
  module      CourseModule? @relation(fields: [moduleId], references: [id], onDelete: SetNull)
  title       String
  description String?       @db.Text
  sortOrder   Int           @default(0)
  isPreview   Boolean       @default(false)   // free sample lesson
  status      LessonStatus  @default(DRAFT)
  videoId     String?       @unique
  video       Video?        @relation(fields: [videoId], references: [id], onDelete: SetNull)
  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @updatedAt

  progress LessonProgress[]

  @@index([courseId, sortOrder])
}

model Video {
  id                   String      @id @default(cuid())
  provider             String      @default("bunny")   // "bunny" | "mock" | later "bunny-drm"
  providerVideoId      String      @unique             // Bunny guid
  providerLibraryId    String
  title                String
  status               VideoStatus @default(AWAITING_UPLOAD)
  durationSec          Int?
  encodeProgress       Int         @default(0)
  availableResolutions String?
  thumbnailUrl         String?
  errorMessage         String?
  uploadedByEmail      String
  lastEventAt          DateTime?   // Bunny webhook Timestamp, used to ignore stale events
  createdAt            DateTime    @default(now())
  updatedAt            DateTime    @updatedAt

  lesson Lesson?

  @@index([status, createdAt])
}

model BunnyWebhookEvent {          // dedupe of retried webhooks
  eventId    String   @id
  videoGuid  String
  status     Int
  receivedAt DateTime @default(now())
}

// ─── Courses: commerce ─────────────────────────────────────────────

model CoursePlan {
  id            String   @id @default(cuid())
  courseId      String
  course        Course   @relation(fields: [courseId], references: [id], onDelete: Cascade)
  name          String   // "1 Week", "1 Month", "Lifetime"
  pricePaise    Int      // 49900 = ₹499
  currency      String   @default("INR")
  durationDays  Int?     // null = lifetime
  isActive      Boolean  @default(true)
  sortOrder     Int      @default(0)
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  orders CourseOrder[]

  @@index([courseId, isActive])
}

enum CourseOrderStatus { CREATED PENDING PAID FAILED REFUNDED ABANDONED }

model CourseOrder {
  id                   String            @id @default(cuid())
  learnerId            String
  learner              Learner           @relation(fields: [learnerId], references: [id])
  courseId             String
  course               Course            @relation(fields: [courseId], references: [id])
  planId               String
  plan                 CoursePlan        @relation(fields: [planId], references: [id])
  // snapshots: never read price/duration from the plan after creation
  amountPaise          Int
  currency             String
  durationDaysSnapshot Int?
  planNameSnapshot     String
  hdfcOrderId          String            @unique
  status               CourseOrderStatus @default(CREATED)
  hdfcStatus           String?
  paymentId            String?
  paidAt               DateTime?
  flaggedReason        String?           // amount mismatch, duplicate payment, ...
  createdAt            DateTime          @default(now())
  updatedAt            DateTime          @updatedAt

  @@index([learnerId, createdAt])
  @@index([status, createdAt])
}

enum EnrollmentSource { PURCHASE ADMIN_GRANT }

model Enrollment {                 // ONE row per learner+course; extended on renewal
  id            String           @id @default(cuid())
  learnerId     String
  learner       Learner          @relation(fields: [learnerId], references: [id], onDelete: Cascade)
  courseId      String
  course        Course           @relation(fields: [courseId], references: [id])
  startsAt      DateTime
  expiresAt     DateTime?        // null = lifetime
  source        EnrollmentSource
  revokedAt     DateTime?
  revokedReason String?
  remindedAt    DateTime?        // expiry reminder sent for the current expiresAt
  createdAt     DateTime         @default(now())
  updatedAt     DateTime         @updatedAt

  @@unique([learnerId, courseId])
  @@index([expiresAt])
}

// ─── Courses: identity ─────────────────────────────────────────────

model Learner {
  id            String    @id @default(cuid())
  email         String    @unique
  name          String?
  phone         String?
  lockedUntil   DateTime? // set when device switching looks like account sharing
  lastLoginAt   DateTime?
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt

  sessions    LearnerSession[]
  enrollments Enrollment[]
  orders      CourseOrder[]
  progress    LessonProgress[]
}

model LearnerSession {
  id            String    @id @default(cuid())
  learnerId     String
  learner       Learner   @relation(fields: [learnerId], references: [id], onDelete: Cascade)
  tokenHash     String    @unique
  userAgent     String?
  ipHash        String?
  createdAt     DateTime  @default(now())
  lastSeenAt    DateTime  @default(now())
  expiresAt     DateTime
  revokedAt     DateTime?
  revokedReason String?   // SIGNED_IN_ELSEWHERE | LOGOUT | ADMIN | EXPIRED

  @@index([learnerId, revokedAt])
}

model LearnerLoginCode {
  id        String   @id @default(cuid())
  email     String
  codeHash  String
  expiresAt DateTime
  attempts  Int      @default(0)
  consumed  Boolean  @default(false)
  createdAt DateTime @default(now())

  @@index([email, createdAt])
}

model LessonProgress {
  learnerId   String
  learner     Learner  @relation(fields: [learnerId], references: [id], onDelete: Cascade)
  lessonId    String
  lesson      Lesson   @relation(fields: [lessonId], references: [id], onDelete: Cascade)
  positionSec Int      @default(0)
  watchedSec  Int      @default(0)
  completed   Boolean  @default(false)
  updatedAt   DateTime @updatedAt

  @@id([learnerId, lessonId])
}

model CourseAuditLog {
  id         String   @id @default(cuid())
  actorEmail String
  action     String   // COURSE_PUBLISH, VIDEO_DELETE, ENROLLMENT_GRANT, ENROLLMENT_REVOKE, ORDER_REFUND, ...
  entityType String
  entityId   String
  meta       Json?
  createdAt  DateTime @default(now())

  @@index([entityType, entityId])
}
```

**Access rule.** This is the only definition of "may watch". It lives in `lib/courses/access.ts`, and every route calls it:
```
canWatch(learner, lesson) =
  lesson.status == PUBLISHED && lesson.video.status in (PLAYABLE, READY) &&
  course.status in (PUBLISHED, ARCHIVED) &&
  ( lesson.isPreview ||
    enrollment exists && enrollment.revokedAt == null &&
    (enrollment.expiresAt == null || enrollment.expiresAt > now()) )
```
ARCHIVED courses stay watchable for students who are already enrolled, but can't be bought.

---

## 4. Server code layout

```
lib/courses/
  bunny.ts          Bunny API client: createVideo, getVideo, deleteVideo, updateVideo,
                    tusSignature, embedUrl, verifyWebhook, mapApiStatus, mapWebhookStatus
  provider.ts       VideoProvider interface + "bunny" and "mock" implementations
  auth.ts           learner OTP request/verify, single-session login, getLearner()
  admin.ts          requireCourseAdmin() using COURSE_ADMIN_EMAILS
  access.ts         canWatch(), getEnrollmentState()
  playback.ts       issuePlayback(): access check → signed embed URL + watermark + resume
  orders.ts         createOrder(), verifyOrder(), markPaidAndEnroll() (idempotent)
  enrollment.ts     computeNewExpiry(), grant(), extend(), revoke()
  progress.ts       saveHeartbeat()
  emails.ts         purchase receipt, expiry reminder, signed-in-elsewhere notice
  validations.ts    zod schemas for every request body
  http.ts           error type + JSON responses (same pattern as lib/live-command/http.ts)
```

### API routes

| Route | Who | Purpose |
|---|---|---|
| `POST /api/courses/auth/request-code` | public | Email OTP (rate-limited, generic response) |
| `POST /api/courses/auth/verify` | public | Verify OTP, **revoke all other sessions**, set `smj_learner` cookie |
| `POST /api/courses/auth/logout` | learner | Revoke the current session |
| `GET  /api/courses/auth/me` | learner | Profile + enrollments |
| `POST /api/courses/orders` | learner | `{ courseId, planId }` → order + HDFC payment URL |
| `POST /api/courses/orders/[orderId]/verify` | learner | Check HDFC status → PAID → enroll |
| `POST /api/courses/lessons/[lessonId]/playback` | learner / anyone for previews | Signed embed URL, watermark text, resume position |
| `POST /api/courses/heartbeat` | learner | `{ lessonId, positionSec, tabId }` → save progress, return `ok` or `kick` |
| `POST /api/courses/lessons/[lessonId]/complete` | learner | Mark the lesson complete (on `ended`) |
| `POST /api/webhooks/bunny` | Bunny | HMAC-verified encoding status |
| `GET  /api/cron/courses` | Vercel Cron | Reconcile orders and videos, clean up, send expiry reminders |
| `/api/courses/admin/courses[/id]` | admin | CRUD; publish, unpublish and archive |
| `/api/courses/admin/modules[/id]`, `/lessons[/id]`, `/reorder` | admin | Curriculum |
| `/api/courses/admin/plans[/id]` | admin | Price, duration, active flag |
| `POST /api/courses/admin/lessons/[id]/video` | admin | Create Bunny video + return TUS signature |
| `POST /api/courses/admin/videos/[id]/sync` | admin | Pull status from Bunny (manual retry) |
| `DELETE /api/courses/admin/videos/[id]` | admin | Delete in Bunny + mark DELETED |
| `/api/courses/admin/enrollments` | admin | Grant, extend or revoke; reset sessions; unlock learner |
| `/api/courses/admin/orders/[id]` | admin | View, reconcile, mark refunded |

**Next.js 16 note:** read `node_modules/next/dist/docs/` before writing route handlers (the project's AGENTS.md requires it). Protect every route **inside the handler** (`getLearner()` / `requireCourseAdmin()`); never rely only on `proxy.ts`.

---

## 5. Frontend

### Student pages
| Path | Contents |
|---|---|
| `/courses` | Catalog grid: cover, title, number of lessons, total duration, "from ₹X". Signed-in users also see badges: *Enrolled · 12 days left* / *Expired*. |
| `/courses/[slug]` | Landing page: description, curriculum (modules → lessons, durations, 🔒 or ▶ Preview), plan picker (radio cards with price and duration), **Buy** / **Extend** / **Continue learning** button. |
| `/courses/[slug]/learn/[lessonId]` | Player page: video + watermark, curriculum sidebar with ✓ for completed lessons, Previous/Next, "Access until 25 Dec 2026". |
| `/courses/my` | My courses: progress bar, expiry date, Renew button for expired ones. |
| `/courses/login` | Email → 6-digit code. Shows the warning "Signing in here will sign you out on your other device." |
| `/courses/checkout/[orderId]` | After the HDFC redirect: polls verify, shows Paid / Pending / Failed + retry. |

### Admin pages (`/courses/admin`, server-checked with `requireCourseAdmin()`)
| Path | Contents |
|---|---|
| `/courses/admin` | Course list with status, enrollments, revenue this month; **New course** button. |
| `/courses/admin/[courseId]` | Tabs: **Details** (title, slug, description, cover, publish) · **Curriculum** (modules and lessons, drag to reorder, video upload per lesson with progress bar and a status chip *Uploading 42% → Processing → Ready / Failed – retry*, preview toggle) · **Plans** · **Learners** (search, grant, extend, revoke, sign out device, unlock) · **Orders**. |

### The player component (`<SecurePlayer>`)
- Wrapper `div#player-shell` (position relative), which contains:
  - the Bunny `<iframe allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin">`. **No `fullscreen` permission.**
  - a watermark `div` (pointer-events none). It shows the name, masked email (`aa***@gmail.com`) and short learner code, at about 15% opacity, and jumps to a random position every 20–30s.
  - our own **fullscreen button**, which calls `requestFullscreen()` on `#player-shell`, so the watermark stays visible in fullscreen. On iPhone (no element fullscreen) it falls back to a CSS fixed overlay at `100dvh` with a "rotate your phone" hint.
- `disableIosPlayer=true`, so iOS can't switch to its native fullscreen player, which would hide the watermark.
- A `MutationObserver` on the watermark: if it's removed or hidden, call `player.pause()` and show "Playback paused."
- playerjs events:
  - `timeupdate` → keep the current position in a ref
  - `ended` → `/complete`, then offer the next lesson
  - `error` → show the error state with a Retry button
- A heartbeat every 30s (and on `visibilitychange` / `pagehide` via `sendBeacon`) sends the position. On `kick`, remove the iframe and show the matching screen:
  - `SIGNED_IN_ELSEWHERE` → "Your account was signed in on another device." Shows a Sign in again button.
  - `EXPIRED` → "Your access ended on …" Shows a Renew button.
  - `REVOKED` → "Access removed. Contact support."
- Before the embed token expires, fetch a fresh playback URL quietly and continue from `t=<position>`.

---

## 6. Core flows in detail

### 6.1 Login and single device
1. `request-code`: same rules as Live Command (5 codes per 15 minutes, 10-minute expiry, 5 attempts, generic response). Any email may sign up.
2. `verify`: in **one transaction**:
   - create the new session
   - `updateMany` all other active sessions of this learner → `revokedAt=now, revokedReason=SIGNED_IN_ELSEWHERE`
3. **Device-switch cap:** count `SIGNED_IN_ELSEWHERE` revocations in the last 24h. If there are more than 4, set `lockedUntil = now + 24h` and email the learner. Admins can unlock. This stops two people sharing one account and kicking each other out all day.
4. Every learner request runs `getLearner()`: token hash lookup, plus `revokedAt IS NULL`, `expiresAt > now` and the learner not locked. Session lifetime is 30 days, extended as long as it's used (`lastSeenAt` is updated at most every 5 minutes, to save database round trips).
5. Cookie `smj_learner`: httpOnly, secure, sameSite=lax. It's separate from Live Command's `lc_session`.

### 6.2 Admin upload
1. Admin chooses a file in the Curriculum tab → `POST /admin/lessons/:id/video`. The server:
   - checks there's no in-progress upload for this lesson
   - calls Bunny `createVideo({ title: "<course> · <lesson>", collectionId })`
   - inserts `Video(AWAITING_UPLOAD)`
   - returns `{ videoId: guid, libraryId, signature, expire: now+24h }`
2. The browser runs `tus-js-client` with `EnabledResolutions` set, `retryDelays: [0, 3000, 10000, 30000]`, and fingerprint-based resume. It reports progress to the UI. On first progress, PATCH → `UPLOADING`.
3. When the upload finishes → `PROCESSING`. The webhook updates progress:
   - webhook `4` (first resolution) → `PLAYABLE`
   - webhook `3` → `READY` (fetch `length` and `availableResolutions` with GET video)
   - webhook `5` → `FAILED` (store `transcodingMessages`)
4. **Replacing a video:** upload a new `Video` first and switch `lesson.videoId` only when it reaches PLAYABLE or READY. Delete the old Bunny video 7 days later through the cron, so students in the middle of watching aren't cut off.
5. The lesson can only be **published** once its video is PLAYABLE or READY.

### 6.3 Webhook handler (`/api/webhooks/bunny`)
```
raw = await req.text()
verify HMAC(raw, BUNNY_STREAM_READONLY_KEY) == header X-BunnyStream-Signature  → else 401
body = JSON.parse(raw)
if body.VideoLibraryId != env library → 200 (ignore)
insert BunnyWebhookEvent(eventId)  → unique violation = duplicate → 200
video = find by providerVideoId; if none → 200 (video deleted or from another environment)
if body.Timestamp < video.lastEventAt → 200 (stale, never move status backwards)
apply mapWebhookStatus(); for Finished, call GET video for length/resolutions
return 200 quickly (Bunny retries on 5xx/timeout)
```

### 6.4 Purchase
1. `POST /orders {courseId, planId}`:
   - Learner must be signed in.
   - Course must be PUBLISHED and the plan active.
   - **Reuse** this learner's CREATED or PENDING order for the same plan if it's less than 30 minutes old (protects against double clicks).
   - Otherwise create a `CourseOrder` with **snapshots** and an `hdfcOrderId` from the existing `generateHdfcOrderId()`.
   - Call the existing `createHdfcOrder()` with `returnUrl = /courses/checkout/:orderId`.
2. Return page → `POST /orders/:id/verify`. This uses the existing `checkHdfcOrderStatus()`, and must check that the order belongs to the learner and that the amount matches.
3. `markPaidAndEnroll(orderId)` runs in **one transaction**:
   ```
   n = updateMany(CourseOrder where id=? and status != PAID → status=PAID, paidAt, paymentId)
   if n == 0 → already processed → return current enrollment (idempotent)
   e = enrollment(learner, course)
   base = (e && !e.revokedAt && e.expiresAt > now) ? e.expiresAt : now
   newExpiry = durationDays == null ? null : endOfDayIST(base + durationDays)
   upsert Enrollment { startsAt: e?.startsAt ?? now, expiresAt: newExpiry, revokedAt: null, remindedAt: null }
   ```
   Then send the receipt email (outside the transaction).
4. If the amount doesn't match: **don't** enroll, set `flaggedReason`, and show the order in admin as a red row.
5. Cron reconciles CREATED or PENDING orders older than 15 minutes using the same `verify` logic. After 24h with no payment, mark them `ABANDONED`.

### 6.5 Playback token
- `expires = now + clamp(videoDuration − resumeAt + 15 min, 20 min, 3 h)`.
- The player refreshes the URL before expiry while the page is open (§5).
- Every token request is checked against `canWatch()` and the active session.

---

## 7. Edge cases (each gets a test or a manual QA item)

### Upload and encoding
| # | Case | Handling |
|---|---|---|
| U1 | Admin closes the tab during a 2 GB upload | TUS resumes from the localStorage fingerprint when the same file is chosen again (signature valid 24h). Otherwise the cron deletes `AWAITING_UPLOAD`/`UPLOADING` videos older than 48h, both in Bunny and in the database. |
| U2 | Upload finishes but no webhook arrives | Cron and the admin "Sync" button call GET video and map it with `mapApiStatus`. |
| U3 | Corrupt or unsupported file | Webhook 5 → FAILED with Bunny's message. Admin sees *Failed – upload again*. |
| U4 | Webhooks arrive twice or out of order | Dedupe on `EventId`. Ignore events older than `lastEventAt`. Status never moves backwards. |
| U5 | Webhook from the dev library hits prod (or the reverse) | Check `VideoLibraryId` and ignore mismatches. |
| U6 | Forged webhook | HMAC on the raw body, constant-time compare, 401 on mismatch. |
| U7 | Admin uploads to the wrong lesson | Replace flow (§6.2.4). The old video is deleted after a 7-day grace period. |
| U8 | Someone outside admin calls the signing endpoint | `requireCourseAdmin()`. A leaked signature only works for that one video guid until it expires. |
| U9 | Lesson published with no ready video | Blocked by the API, and the UI hides the button. |
| U10 | Bunny collection deleted | The app never calls collection delete. This is documented in `bunny.ts`. |
| U11 | Two admins upload to the same lesson | Reject while the lesson has a video in AWAITING_UPLOAD/UPLOADING/PROCESSING, unless "replace" is chosen. |

### Playback and protection
| # | Case | Handling |
|---|---|---|
| P1 | Embed URL copied and shared | Expires within hours. Allowed domains blocks other sites. Opening the raw URL is blocked by referrer checks. |
| P2 | Download tools (IDM, yt-dlp) | MediaCage Basic, block direct file access, no MP4 fallback. A determined attacker can still capture the stream; the watermark makes them traceable. |
| P3 | Screen recording | **Not blocked in v1** (stated in the terms). The watermark identifies the leaker. Bunny Enterprise DRM comes in Phase 5. |
| P4 | Fullscreen hides the watermark | Iframe has no fullscreen permission; we make our own container fullscreen instead. iOS uses the CSS fallback and `disableIosPlayer=true`. |
| P5 | Watermark removed with devtools | A MutationObserver pauses playback. Accepted as a deterrent only. |
| P6 | Access expires mid-video | The next heartbeat (≤30s) returns `EXPIRED`, the iframe is removed and a Renew button is shown. |
| P7 | Admin revokes access or refunds | The next heartbeat returns `REVOKED`. |
| P8 | Token expires during a long pause | Refresh it before expiry; if the refresh fails, show "Reload to continue" and resume from the saved position. |
| P9 | Same account in two tabs on one device | Allowed (same session). Heartbeat `tabId`: the most recently active tab plays and the other is paused with "Playing in another tab." |
| P10 | Device clock is wrong | Expiry and token times always come from the server. |
| P11 | Bunny outage or player error | Error state with Retry. The heartbeat keeps the last position. |
| P12 | Preview lesson | Playable without sign-in. Watermark says "Preview". Same signed-token flow. |
| P13 | Brave or privacy settings strip the referrer | `referrerpolicy="strict-origin-when-cross-origin"` on the iframe. Keep the site's Referrer-Policy at the default or stricter, never `no-referrer`. |
| P14 | Course archived | Enrolled learners keep watching until expiry. Buying is disabled. Hidden from `/courses`. |

### Sessions and accounts
| # | Case | Handling |
|---|---|---|
| S1 | Signs in on a phone while watching on a laptop | The laptop is kicked within 30s with "Signed in on another device" (plus an email notice). |
| S2 | Two people share one account and keep kicking each other | Device-switch cap → `lockedUntil` 24h + email. Admin can unlock. |
| S3 | Cookie stolen | The session dies on the next sign-in anywhere. The admin "Sign out all devices" button works too. |
| S4 | Learner loses access to their email | Admin changes the email after manual verification (logged in the audit log). |
| S5 | Live Command delegate buys a course | A separate Learner account with the same email is fine. No coupling to `LcUser`. |
| S6 | Logout | Revokes only the current session. |

### Payments and time
| # | Case | Handling |
|---|---|---|
| T1 | Double-click on Buy | Reuse the open order (§6.4.1). |
| T2 | Paid, but tab closed before the redirect | Cron reconciliation + "Check payment" on `/courses/my`. |
| T3 | Verify called twice at the same moment (redirect and cron) | `updateMany … status != PAID` gate → only one extends the access. |
| T4 | Paid twice in two tabs | Both are PAID and both extend the access (they paid). The second is flagged `DUPLICATE` for admin to refund if asked. |
| T5 | Amount mismatch or tampering | Price only from the snapshot. A mismatch → flagged, no access. |
| T6 | Admin changes the price or duration after purchase | Snapshots protect existing buyers. New buyers get the new terms. |
| T7 | Plan deactivated while an order is pending | The order is still honoured from its snapshot. |
| T8 | Renewal before expiry | New expiry = old expiry + days (no lost days). |
| T9 | Renewal after expiry | New expiry = today + days. Progress is kept. |
| T10 | Lifetime plan | `durationDays = null` → `expiresAt = null`. |
| T11 | Refund (done manually in HDFC) | Admin marks the order REFUNDED → enrollment revoked or reduced (admin chooses). Audit log entry. |
| T12 | Expiry time is confusing | Always expire at **23:59:59 IST** of the last day. Show "Access until 25 Dec 2026". |
| T13 | Payment stays PENDING_VBV for hours | Show "Payment pending" on the checkout page. Cron keeps checking for up to 24h, then ABANDONED. |
| T14 | Course deleted with enrollments | Not allowed. Archive it instead. |

### Admin and content
| # | Case | Handling |
|---|---|---|
| A1 | Lesson reordered or moved between modules | `sortOrder` with a reorder endpoint in one transaction. |
| A2 | Lesson deleted | Soft path: unpublish first. A hard delete cascades progress. The Bunny video is deleted through the grace queue. |
| A3 | Slug changed | Old slug kept in a redirect table, or the slug is locked after publish (simpler: lock it). |
| A4 | Admin grants free access (scholarship or EB) | `Enrollment.source = ADMIN_GRANT` with any expiry. Audit log. |
| A5 | Admin email removed from env | Loses admin access on the next request. |

---

## 8. Phases

### Phase 0: setup and spike (1–2 days)
- Create the Bunny account (14-day trial) and the `smjmun-dev` library. Apply the §2 checklist.
- `lib/courses/bunny.ts` with create, sign, get and embedUrl, plus a throwaway `/courses/_spike` page.
- **Check on real devices** (Android Chrome, iPhone Safari, Windows Chrome):
  - [ ] the embed token works, and what happens when `expires` passes mid-playback
  - [ ] allowed domains work on localhost and preview domains
  - [ ] playerjs events fire through the iframe
  - [ ] our container fullscreen keeps the watermark on every device; `disableIosPlayer` works
  - [ ] the webhook arrives through a `cloudflared` tunnel and the HMAC verifies
  - [ ] MediaCage Basic + direct-access block stop a plain `yt-dlp` of the page
- **Exit:** the spike results are written into this doc. Adjust §6.5 if the token behaviour is different.

### Phase 1: data, learner auth, admin content (4–6 days)
- Prisma models (§3), `db:migrate` against the test database.
- `lib/courses/{auth,admin,provider,bunny,validations,http}.ts`. Mock provider for offline development.
- Learner OTP login, single-session revocation, device-switch cap.
- Admin: course CRUD, modules and lessons with reorder, plans, **TUS upload with progress**, webhook route, Sync button, replace flow.
- **Exit:** an admin can build a full course with ready videos in the dev library.

### Phase 2: student experience without payments (4–5 days)
- `/courses`, `/courses/[slug]`, `/courses/[slug]/learn/[lessonId]`, `/courses/my`, `/courses/login`.
- `<SecurePlayer>`: signed embed, watermark, own fullscreen, playerjs, heartbeat, kick screens, resume, completion.
- Admin "Grant access" so testing doesn't need payments.
- Add `/courses` to the site nav. Decide the LayoutWrapper treatment (full site chrome on the catalog, minimal chrome on the learn page).
- **Exit:** a granted learner watches, resumes, gets kicked by a second sign-in, and loses access at expiry.

### Phase 3: payments and enrollment (3–4 days)
- `CourseOrder` flow on the existing `lib/hdfc/*` helpers. Checkout return page.
- `markPaidAndEnroll()` with the idempotency gate. Renewal and extension logic. Receipt email.
- `/api/cron/courses` in `vercel.json`. **Vercel Hobby runs cron only once a day**, so also reconcile when a learner opens `/courses/my` or the checkout page. On Pro, run it every 15 minutes.
- Admin Orders tab, flags, mark refunded.
- **Exit:** a real ₹1 test payment on HDFC test credentials grants access; closing the tab still grants it after reconciliation.

### Phase 4: hardening and launch (3–4 days)
- Expiry reminder emails (3 days before and on the day). Admin Learners tab (search, extend, revoke, unlock, sign out).
- Audit log everywhere. Rate limits on playback and heartbeat.
- Terms and refund policy pages (state the watermark and no-recording policy, single device and refunds).
- End-to-end script covering every §7 row that can be automated (reuse the Live Command Docker Postgres setup).
- Create the `smjmun-prod` library and production environment variables; run a smoke test on the production domain.
- **Exit:** launch checklist signed off by the client.

### Phase 5: later, when revenue justifies it
- Bunny **MediaCage Enterprise DRM** ($99/month): switch on in the library, and the player stays the same. This gives the black screen when recording on DRM-capable devices.
- Coupons and discounts, bundles, certificates on completion, quizzes, phone OTP login, GST invoices, analytics dashboard (Bunny statistics and heatmap API).

**Total for v1: about 3–4 weeks for one developer.**

---

## 9. Costs (Bunny, without DRM)
- Upload and encoding are free.
- Storage is $0.01 per GB per month.
- Delivery in Asia is $0.03 per GB.
- The monthly minimum is $1.

Example: one 100-minute course watched by 10 learners comes to about $0.55 of usage, so you pay the **$1 minimum (≈ ₹88)**. See the pricing discussion for larger scenarios.

## 10. Questions for the client before Phase 3
1. Plans and prices per course (for example 7 days ₹199, 30 days ₹499, lifetime?).
2. Refund policy: none, or within X days if under Y% watched?
3. Does GST need to be charged and invoiced?
4. Free access for SMJMUN delegates or EB members? (This would need admin grant or bulk grant.)
5. Is it acceptable that screen recording isn't blocked in v1?
6. Is email-only login fine, or is phone OTP needed?

---

## 11. Implementation status (25 Nov 2026)

### Built
| Area | Where |
|---|---|
| Schema (§3) + 4 extra fields: `Video.pendingLessonId` / `detachedAt` (replace flow and 7-day grace), `LearnerSession.activeTabId` / `activeTabAt` (P9), `Enrollment.expiredNoticeAt` (second reminder), `CourseOrder.paymentUrl` (order reuse) | `prisma/schema.prisma` |
| Server library (§4), plus `catalog.ts`, `content.ts`, `videos.ts`, `cron.ts`, `admin-data.ts`, `admin-actions.ts`, `format.ts`, `rate-limit.ts` | `lib/courses/` |
| Every API route in §4, plus the dev-only `mock-player` and `mock-pay` | `app/api/courses/`, `app/api/webhooks/bunny/`, `app/api/cron/courses/` |
| Student pages (§5): catalog, landing + plan picker, learn page, My courses, login, checkout, terms | `app/courses/` |
| `<SecurePlayer>` (§5): signed embed, moving watermark + MutationObserver guard, own fullscreen (iOS CSS fallback), player.js events, heartbeat + `sendBeacon`, kick screens, other-tab pause, token refresh, resume, completion | `app/courses/_components/SecurePlayer.tsx` |
| Admin (§5): course list with revenue, editor tabs Curriculum (drag/↑↓ reorder, TUS upload with progress + resume, status chips, Sync, replace) · Details · Plans · Learners · Orders | `app/courses/admin/` |
| Nav link, own shell (like `/session`), daily cron in `vercel.json` (08:00 IST) | |

### Decisions made while building
- **Admins** sign in through the learner OTP; access = email in `COURSE_ADMIN_EMAILS`, re-checked every request. Admins are exempt from the device-switch lock.
- **Device-switch cap**: the lock triggers on the sign-in that would make the 5th "signed in elsewhere" kick within 24 h; that sign-in is refused (423) and all sessions are revoked.
- **Moving a course back to Draft** blocks enrolled learners too (only PUBLISHED/ARCHIVED are watchable, per §3). The UI warns before doing it.
- **Reserved slugs**: `my`, `login`, `admin`, `terms`, `checkout`, `learn`, `api`.
- **Refund policy text** on `/courses/terms` is a placeholder (7 days, < 20% watched) until §10 question 2 is answered: edit `REFUND_POLICY` in `app/courses/terms/page.tsx`.
- **Rate limits** on playback, heartbeat, sign-in and orders are per server instance (in memory): a brake against runaway clients, not a global quota.

### How it was tested
- `scripts/courses-e2e.mjs`: **91/91 checks pass** against a dev server with `COURSE_VIDEO_PROVIDER=mock`, `COURSE_PAYMENT_PROVIDER=mock` and a disposable Docker Postgres. It covers U1, U3–U9, U11, P1, P6, P7, P9, P10, P12, P14, S1, S2, S6, T1–T6, T8, T9, T11–T14, A1–A4 plus the webhook and cron paths.
- A headless-Chrome run of the real UI (19/19): admin builds and publishes a course, a student buys it through the mock gateway, plays the lesson (player.js events through the iframe), watermark, container fullscreen, watermark tampering stops playback, a second sign-in kicks the first device, phone layout has no horizontal scroll, admin Learners/Orders tabs.
- `next build`, `tsc` and ESLint pass.

### Not yet verified (needs real accounts: Phase 0 spike)
- Everything Bunny-specific against a **real library**: TUS upload headers, embed-token behaviour when `expires` passes mid-playback, allowed domains, MediaCage, real webhook delivery and HMAC, and `disableIosPlayer` on an actual iPhone. The code follows §2 exactly, but only the mock provider has been exercised.
- A real HDFC test payment (`COURSE_PAYMENT_PROVIDER` unset → HDFC). The HDFC calls reuse the existing, working registration helpers; amounts are sent in rupees (`amountPaise / 100`).
- Real email delivery (tests ran with `EMAIL_MODE=test`).

## 12. Course audit changes (26 Nov 2026)

- **Playback speeds:** only 0.25×, 1× and 1.25× (`lib/courses/player-rules.ts` `PLAYBACK_SPEEDS`). Our own control bar sets them via player.js `setPlaybackRate`; a watchdog resets any other rate.
- **No skipping ahead:** a click shield covers the Bunny iframe so its native controls can't be used; our bar can rewind freely and return up to the furthest watched point (`LessonProgress.maxPositionSec`), never past it. Jumps past it snap back in the player, and the server clamps saved positions to what could have been watched since the last save at 1.25× (+15 s), so forged heartbeats/complete calls can't unlock a lesson. Admins seek freely.
- **1080p:** uploads send `EnabledResolutions` incl. 1080p. The Bunny library must also allow 1080p, and existing videos need re-uploading to gain it. `node scripts/bunny-player-settings.mjs [--apply]` sets resolutions, speeds, minimal native controls and the SMJMUN gold key colour.
- **All-courses sales table** on the Studio home (sold, revenue, this month, learners, rating, last sale; best seller first) plus a recent-feedback panel.
- **Lesson discussion:** comments, likes, one level of replies, Instructor badge for admins, delete (own / admin). Only name + photo are shown, never emails.
- **Google sign-in** for learners (stores the profile photo shown on comments); email OTP still works.
- **Feedback:** 1–5 stars + note per lesson or course → `CourseFeedback`, emailed to `COURSE_FEEDBACK_EMAILS` (reply-to = learner), and listed with the learner's email in Studio → course → Feedback.
- **UI:** Courses has its own UI kit in the SMJMUN theme (black, maroon #83090E, gold #BB8B57; an indigo trial was rejected by the client); "diplomacy" wording removed from Courses pages and metadata.
- **Tests:** e2e now 119/119 (needs `COURSE_MOCK_DURATION_SEC=60` on the dev server); a headless-Chrome run (14/14) covered speeds, skip blocking, rewind, the shield, discussion, feedback, the Studio tab and the phone layout.

