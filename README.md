# SMJMUN Platform - Developer Onboarding Guide

Welcome to the SMJMUN Platform! This document serves as the primary onboarding guide for new developers joining the team. It covers everything from local setup to the core architecture and schemas you need to understand to start contributing.

---

## 🚀 Getting Started (Local Development)

To run the project locally, follow these steps:

### 1. Prerequisites
- **Node.js** (v18+)
- **PostgreSQL** (or a Neon database instance)
- **Sanity CMS** account/project access

### 2. Installation
Clone the repository and install dependencies:
```bash
npm install
```

### 3. Environment Variables
Create a `.env.local` file in the root directory. Ask the team lead for the exact values, but the structure should be:
```env
# Database (PostgreSQL / Neon)
DATABASE_URL=your_postgres_url

# Sanity CMS
NEXT_PUBLIC_SANITY_PROJECT_ID=your_project_id
NEXT_PUBLIC_SANITY_DATASET=production
NEXT_PUBLIC_SANITY_API_VERSION=2023-05-03
SANITY_API_TOKEN=your_sanity_token

# Resend Email
RESEND_API_KEY=your_resend_key
EMAIL_FROM=onboarding@resend.dev
EMAIL_REPLY_TO=contact@yourdomain.com
EMAIL_MODE=test # Set to test for local development

# HDFC Payments
HDFC_MERCHANT_ID=
HDFC_KEY_UUID=
HDFC_PAYMENT_PAGE_CLIENT_ID=
HDFC_BASE_URL=https://smartgateway.hdfcbank.com
APP_URL=http://localhost:3000
```

### 4. Database Setup
Generate the Prisma client and push the schema to your local/dev database:
```bash
npm run db:generate
npm run db:push
```

*(Note: Use `npm run db:studio` to open a local UI to view your database records)*

### 5. Run the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) to view the application.
You can access the embedded Sanity Studio at [http://localhost:3000/studio](http://localhost:3000/studio).

---

## 🛠 Tech Stack

- **Framework**: Next.js 16 (App Router)
- **Language**: TypeScript, React 19
- **Styling**: Tailwind CSS v4, Framer Motion
- **Database**: PostgreSQL (hosted on Neon)
- **ORM**: Prisma v7.8
- **CMS**: Sanity v3 (Embedded Studio)
- **Payments**: HDFC SmartGateway / Juspay SDK
- **Email Automation**: Resend

---

## 📂 Project Structure

A quick guide to navigating the codebase:

- `/app`: Contains all Next.js App Router routes (`/conferences`, `/register`, `/blogs`, etc.). Also houses the `/api` endpoints and `/(studio)` embedded CMS routes.
- `/components`: Reusable UI components (buttons, forms, layouts).
- `/lib`: Core backend logic. This is where the heavy lifting happens: HDFC payment integrations, Resend email logic, Prisma client initialization, and OTP verification logic.
- `/prisma`: Contains `schema.prisma` which defines our PostgreSQL database structure.
- `/sanity`: Configuration and schema definitions for Sanity CMS.

---

## 🗄️ Database Schemas (Prisma)

Our PostgreSQL database is managed via Prisma. Here are the core models every developer should know when working on the backend:
 
### 1. Registration (`Registration`)
The core model tracking a user's conference registration.
- **Key Fields**: `email`, `firstName`, `lastName`, `conferenceId`, `conferenceFee`
- **Status Enum**: `PENDING_OTP`, `PENDING_PAYMENT`, `PAID`, `PAYMENT_FAILED`, `CANCELLED`
- **Payment Fields**: `hdfcOrderId`, `paymentId` (Updated securely by the backend, never trust frontend status)
- **Constraint**: Unique on `[email, conferenceId]` so users can't register twice for the same event.

### 2. Registration Draft (`RegistrationDraft`)
Temporary storage for users who have submitted the form but haven't verified their email yet. Deleted once the OTP is verified.

### 3. OTP Verification (`OtpVerification`)
Handles email verification during the registration process.
- **Key Fields**: `email`, `otpHash` (SHA-256), `expiresAt`, `attempts`
- **Security**: Raw OTPs are **never** stored in the database. We only store the hash.

### 4. Forms & Inquiries
We have several models for handling user submissions:
- `ContactInquiry`: General contact form submissions (`NEW`, `CONTACTED`, `CLOSED`).
- `PartnershipInquiry`: Institutional partnership requests.
- `VolunteerApplication` & `ExecutiveBoardApplication`: Recruitment forms.
- `NewsletterSubscriber`: Newsletter signups tracking the `source` (Footer, Blog, Popup, etc).

---

## 🗃️ CMS Structure (Sanity)

Sanity manages all dynamic content on the platform.

- **Conferences**: Stores dates, venues, capacity, committees, fees, and the conference agenda. 
- **Blogs**: Portable Text content for news and strategies.
- **Media & Gallery**: Image assets and external press links.

---

## 🔄 Core Architecture Flows

### 1. The Registration & OTP Flow
1. User submits registration at `/register/[slug]`.
2. Data saved temporarily to `RegistrationDraft`.
3. 6-digit OTP generated, hashed via SHA-256, saved to `OtpVerification`, and emailed to the user via Resend.
4. User enters OTP. System validates hash and expiration limits.
5. If valid, data moves from `RegistrationDraft` to the main `Registration` table with status `PENDING_PAYMENT`.

### 2. The Payment Flow (HDFC)
1. User with `PENDING_PAYMENT` initiates checkout.
2. Backend (`/lib/hdfc`) generates an HDFC Order ID and redirects the user to HDFC SmartGateway.
3. User completes payment.
4. User returns to platform. *Crucially, the frontend **does not** mark the user as paid.*
5. Backend verifies the order status securely with the HDFC API. If the status is `CHARGED`, the Registration status updates to `PAID`.
6. Automated confirmation email sent via Resend.

### 3. SMJ Live Command (`/session`)
Conference operations platform used after registration/payment. Code: `app/session/`, `app/api/session/`, `lib/live-command/`. Data lives in the `Lc*` Prisma models, linked to `Registration.id`; the `Registration` table is only ever **read**.

- **Roles:** Platform admin (env `LIVE_COMMAND_ADMIN_EMAILS`, comma-separated) → opens conference workspaces and has Organizer access. **Organizer** → imports participants, committees, allocation, staff, reports. **Committee Head** → supervises assigned committees (verify roster, flag issues, review documents, reports). **Chairperson** → runs live proceedings. **Delegate** → signs in with their registration email (only verified `PAID` registrations, or Organizer-approved VIP/complimentary/press entries).
- **Sign-in:** emailed 6-digit code (via the existing Resend setup) → httpOnly session cookie (hashed in `LcAuthSession`, 14 days). Only emails that have a role can receive a code.
- **Live updates:** clients poll `GET /api/session/committees/:id?since=<version>` every 2s; the response is tiny when nothing changed. Timers are server-authoritative. This works on Vercel serverless with no extra infrastructure.
- **Documents:** stored in Postgres (max 4 MB; PDF/Word/ODT/RTF/PPTX/TXT), served only through permission-checked routes.
- **Dev helper:** with `SESSION_AUTH_BYPASS=true` *and not in production*, the sign-in code is returned to the login screen so you can test without a mailbox. It is always disabled in production.

**Deploying:** add the new tables with `npm run db:push` (purely additive: new `Lc*` tables/enums only), set `LIVE_COMMAND_ADMIN_EMAILS` in Vercel, then sign in at `/session` with an admin email and open a conference workspace.

### 4. SMJMUN Courses (`/courses`)
Paid video courses with time-limited access. Full design: [docs/course-management-plan.md](docs/course-management-plan.md). Code: `app/courses/`, `app/api/courses/`, `app/api/webhooks/bunny/`, `app/api/cron/courses/`, `lib/courses/`. Data: the `Course*`, `Lesson*`, `Video`, `Learner*`, `Enrollment`, `CoursePlan`, `CourseOrder`, `BunnyWebhookEvent` and `CourseAuditLog` models.

- **Learners** sign in with an emailed 6-digit code (cookie `smj_learner`, 30 days, separate from Live Command). **One account = one device**: a new sign-in signs the previous device out; more than 4 such switches in 24 h locks the account for a day (admins can unlock).
- **Admins** are learners whose email is in `COURSE_ADMIN_EMAILS`. They build courses at `/courses/admin` (curriculum, video upload, plans, learners, orders).
- **Video**: the admin's browser uploads straight to Bunny Stream over TUS; Vercel only signs. Playback uses short-lived signed embed URLs, a moving watermark (name, masked email, learner ID) and our own fullscreen container. `lib/courses/access.ts › canWatch()` is the only access rule.
- **Payments** reuse the HDFC helpers. Orders store a price/duration snapshot; `markPaidAndEnroll()` is idempotent. Access always ends 23:59:59 IST; renewing early stacks days.
- **Cron**: `/api/cron/courses` (daily in `vercel.json`, needs `CRON_SECRET`) reconciles unpaid orders, syncs/cleans videos and sends expiry reminders. `/courses/my` and the checkout page also reconcile, because Hobby cron runs only once a day.

```env
BUNNY_STREAM_LIBRARY_ID=
BUNNY_STREAM_API_KEY=          # server only
BUNNY_STREAM_READONLY_KEY=     # server only, webhook HMAC
BUNNY_STREAM_TOKEN_KEY=        # server only, embed token signing
BUNNY_STREAM_CDN_HOSTNAME=     # e.g. vz-xxxx.b-cdn.net (thumbnails)
COURSE_ADMIN_EMAILS=           # comma separated
CRON_SECRET=                   # already used by the blog cron
# Local development without Bunny / HDFC (refused when NODE_ENV=production):
COURSE_VIDEO_PROVIDER=mock     # simulated upload + player
COURSE_PAYMENT_PROVIDER=mock   # /courses/checkout/<id>/mock-pay instead of HDFC
```

**Testing:** `scripts/courses-e2e.mjs` runs ~90 checks covering the plan's §7 edge cases against a dev server using the mock providers and a throwaway Docker Postgres (setup steps are at the top of the script). Never point it at a real database.

**Deploying:** `npm run db:push` (additive: new tables/enums only), set the env vars above, apply the Bunny library checklist in the plan (§2), set the webhook URL to `https://smjmun.com/api/webhooks/bunny`, then sign in at `/courses/admin`.

---

This guide should give you the high-level understanding needed to start contributing. Welcome to the team!
