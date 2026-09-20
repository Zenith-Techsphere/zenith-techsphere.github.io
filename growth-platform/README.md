# Zenith Growth Platform

This directory is the first runnable vertical slice of the reusable acquisition platform. It is deliberately separate from the public GitHub Pages deployment.

Increment 4 provides one production-capable, testable funnel for **CRM + WhatsApp Workflow Automation** and a human-controlled organic acquisition operating layer:

- tenant-scoped organizations and budget settings
- an initial Zenith monthly acquisition budget of ₹0
- read-only actual spend, sourced only from `ad_spend_daily`
- audited budget changes with optimistic locking
- a local platform screen for viewing and updating approved budget
- no dependency on an advertising account and no ability to launch ads
- one active offer and funnel; the MVP offer remains a draft
- a focused landing page and qualification form at `/solutions/whatsapp-crm-workflow/`
- tenant-scoped lead capture with idempotency and exact email/phone contact matching
- immutable first-touch and submission-time UTM/click-ID snapshots
- explicit, versioned data-processing, phone/email, and optional WhatsApp consent
- deterministic, database-configurable qualification scoring with stored reasons
- a lead list/detail CRM at `/crm/`, filters, follow-up queue, and auditable pipeline movement
- pending internal outbox records only; no provider sends or campaign activation
- explicit organic, outreach, community, referral, search and paid acquisition channels
- a seeded 30-day Client Zero campaign with 14 publish-ready content assets and 16 planned distributions
- manual content approval/publication state, UTM link generation and distribution history
- campaign business-funnel reporting, optional effort tracking and deliberate one-to-one outreach records
- no social publishing, automated outreach or paid-media integration
- password-hashed admin/member accounts, expiring sessions, CSRF protection and server-side tenant authorization
- separate public/private production hosts, request rate limits and structured PII-safe logs
- separate phone, email and WhatsApp consent plus a public privacy notice
- first-party visits and form starts without advertising pixels
- editable drafts, a seven-day operating sequence, weekly outcomes and expected/actual won revenue
- container packaging, validated environment configuration and online, compressed, checksummed backup/restore tooling
- static Pages delivery for the offer and privacy assets, with only lead/event requests reaching the backend
- Cloudflare Turnstile verification on public lead capture

## Run locally

Node.js 22.5 or later is required.

```bash
cd growth-platform
npm test
GROWTH_ADMIN_USERNAME=owner \
GROWTH_ADMIN_PASSWORD='use-a-unique-12-plus-character-password' npm start
```

Open `http://127.0.0.1:4100/login`. Bootstrap credentials create the first admin only when the user table is empty.

- CRM: `http://127.0.0.1:4100/crm/`
- Campaign operations: `http://127.0.0.1:4100/campaigns/`
- Landing page: `http://127.0.0.1:4100/solutions/whatsapp-crm-workflow/`
- Budget: `http://127.0.0.1:4100/`

To seed five clearly labelled synthetic leads, use a disposable database:

```bash
GROWTH_PLATFORM_DB_PATH=/tmp/zenith-growth-demo.sqlite \
GROWTH_PLATFORM_DEMO_DATA=1 npm start
```

The seed is idempotent and includes highly qualified, early-stage, low-budget, unclear-requirement and high-intent examples. Demo records contain `[DEMO]` in the contact and company names and use reserved `example.test` email addresses. Do not enable demo seeding against production data.

The real Client Zero campaign and draft content plan are seeded in every environment because they are configuration, not fabricated performance data. Leads and metrics are not seeded unless explicit demo mode is enabled.

## Architecture and data flow

```text
Offer landing page
  -> validated/idempotent public capture API
  -> contact + lead + immutable attribution snapshot + consent records
  -> deterministic qualification result and reasons
  -> follow-up tasks + internal outbox drafts
  -> private lead list/detail and audited pipeline changes

Organic campaign operations
  -> draft content + distribution plan
  -> human approval and manual publication
  -> tagged landing-page link + recorded distribution
  -> immutable lead attribution
  -> qualified lead / meeting / proposal / won funnel
```

The service layer owns validation, tenant scope, qualification and transactions. SQLite is the Client Zero production system of record on one persistent disk. The browser never supplies a score or pipeline identifier, and the public response receives only an opaque lead reference. `PRODUCTION_DEPLOYMENT_PLAN.md` defines the single-VM production boundary; PostgreSQL is deferred until multi-instance or material external-client scale.

## Qualification rules

Rules live as versioned JSON in `qualification_rule_sets`, not in the form UI. Version 1 weights enquiry volume, readiness, budget band, team size, disconnected/manual tools, an existing CRM, stated operational problems and a sufficiently clear requirement. Thresholds produce `low_fit`, `potential_fit`, `qualified` or `high_intent`; `unreviewed` remains available for records not yet evaluated. Each non-zero contribution is stored with a reason. Low-fit leads remain in the CRM and receive a review task.

## Consent and attribution

- Data processing and phone response are separate required consent records.
- Email and WhatsApp response are optional, separate records and required only when that channel is selected as the preferred response.
- A mobile number never implies WhatsApp consent.
- The capture stores landing page, referrer, UTM values, supported click IDs, self-reported source, derived traffic source and submission time.
- `first_touch_json` is written once with the capture snapshot. Pipeline changes and later activity do not mutate it.
- Tagged organic links resolve campaign, content asset and an optional distribution token server-side. First-touch campaign data receives attribution credit when a later direct visit submits the form.

## Organic campaign model

`acquisition_channels` separates organic social, direct outreach, community, referral, organic search, paid social and paid search. Organic campaign operations use `content_assets`, planned distributions, actual `distribution_activities`, effort records and outreach prospects. Their metrics do not write to `ad_spend_daily` or the organization budget.

The seeded campaign is **Zenith Business Automation — Workflow Assessment**. It runs from 21 September through 20 October 2026, has ₹0 media budget and ₹0 actual media spend, and contains:

- 3 founder LinkedIn posts
- 2 Zenith company posts
- 2 carousel concepts with slide copy
- 2 Instagram/Reel concepts
- 2 Facebook/community posts
- 2 WhatsApp Status variants
- 1 direct-outreach template

Every asset starts in `draft`. Moving it to `approved` or `published` is an auditable local record only. Recording a distribution requires the asset to have been manually marked published and still does not call a social network.

The SQLite database is created at `growth-platform/data/growth-platform.sqlite` and is ignored by Git. To use another path:

```bash
GROWTH_PLATFORM_DB_PATH=/absolute/path/growth-platform.sqlite npm start
```

## Budget semantics

- `monthly_budget_minor` is the approved planning ceiling in the organization's currency. Zenith starts at `0` paise.
- `actual_spend_minor` is aggregated from imported daily spend records. Editing a budget never changes spend.
- Every edit records old and new values, actor, timestamp, and version.
- A stale browser cannot overwrite a newer edit because the API requires `expectedVersion`.

## API

```text
GET   /health
POST  /api/v1/auth/login
GET   /api/v1/auth/session
POST  /api/v1/auth/logout
GET   /api/v1/organizations/:slug/budget?month=YYYY-MM
PATCH /api/v1/organizations/:slug/budget?month=YYYY-MM
GET   /api/v1/organizations/:slug/leads?limit=50
GET   /api/v1/organizations/:slug/leads/:leadId
GET   /api/v1/organizations/:slug/crm-options
PATCH /api/v1/organizations/:slug/leads/:leadId/stage
POST  /api/v1/organizations/:slug/leads/:leadId/revenue
GET   /api/v1/organizations/:slug/campaigns
POST  /api/v1/organizations/:slug/campaigns
GET   /api/v1/organizations/:slug/campaigns/:campaignId
POST  /api/v1/organizations/:slug/campaigns/:campaignId/links
PATCH /api/v1/organizations/:slug/campaigns/:campaignId/assets/:assetId
PATCH /api/v1/organizations/:slug/campaigns/:campaignId/assets/:assetId/status
POST  /api/v1/organizations/:slug/campaigns/:campaignId/distributions
PATCH /api/v1/organizations/:slug/campaigns/:campaignId/distributions/:distributionId
POST  /api/v1/organizations/:slug/campaigns/:campaignId/effort
POST  /api/v1/organizations/:slug/campaigns/:campaignId/outreach
PATCH /api/v1/organizations/:slug/campaigns/:campaignId/outreach/:prospectId
POST  /api/v1/public/leads
POST  /api/v1/public/analytics
```

Lead capture requires an `Idempotency-Key` header and a JSON body:

```json
{
  "organizationSlug": "zenith-techsphere",
  "offerSlug": "whatsapp-crm-workflow",
  "formVersion": "whatsapp-crm-v1",
  "contact": {
    "fullName": "Asha Rao",
    "email": "asha@example.com",
    "phone": "+919876543210",
    "companyName": "Rao Services",
    "city": "Lucknow",
    "roleTitle": "Founder",
    "preferredChannel": "whatsapp"
  },
  "qualificationAnswers": {
    "industry": "Distribution",
    "teamSize": "6-20",
    "enquiryVolume": "30-100",
    "currentProcesses": ["whatsapp", "excel-sheets"],
    "problems": ["leads-not-followed-up", "no-clear-pipeline"],
    "requirement": "Assign enquiries and show every pending follow-up in one place.",
    "buyingReadiness": "actively-looking",
    "budgetBand": "75000-200000"
  },
  "attribution": {
    "landingPage": "https://zenith-techsphere.com/solutions/whatsapp-crm-workflow/",
    "utmSource": "google",
    "utmMedium": "cpc",
    "utmCampaign": "in_whatsapp_crm_search_202609",
    "gclid": "example-click-id"
  },
  "consents": {
    "dataProcessing": { "granted": true, "textVersion": "workflow-data-processing-v1" },
    "phone": { "granted": true, "textVersion": "workflow-phone-response-v2" },
    "email": { "granted": false, "textVersion": "workflow-email-response-v2" },
    "whatsapp": {
      "granted": true,
      "textVersion": "workflow-whatsapp-response-v1"
    }
  }
}
```

The public response contains an opaque reference, never the internal lead ID. Capturing a lead creates pending draft/internal outbox events only. No email, WhatsApp message, ad-platform event, or owner notification is sent because there is no worker or provider integration.

PATCH body:

```json
{
  "monthlyBudgetMinor": 0,
  "currency": "INR",
  "expectedVersion": 1
}
```

## Deployment boundary

Development binds to `127.0.0.1`. Production requires HTTPS origins, secure cookies, distinct public/private hosts, persistent storage and a strong session secret. Do not add the private application to GitHub Pages. Use `PRODUCTION_RUNBOOK.md` and the provided container.

The existing `scripts/prepare_site.py` copies only the offer, privacy and browser assets into `_site`; backend source, private screens and data remain excluded.

## Tests

```bash
npm test
```

The suite covers all prior budget and lead behavior plus organic campaign creation, zero-spend isolation, seeded content, tenant ownership, UTM generation, publication auditing, manual distribution, immutable organic attribution, outreach transitions, effort, funnel calculations, absence of automatic publishing/messages and zero ad-spend mutation.

## Known limitations and next steps

- SQLite production operation is limited to one instance; scale-out requires managed PostgreSQL and tenant row-level policies.
- Follow-ups cannot yet be completed or reassigned in the UI.
- Distribution metrics are manually supplied; the platform does not fetch platform analytics.
- Seeded content can be edited as a draft; published assets are immutable and net-new authoring remains future work.
- Outreach records intentionally contain no scraper or sender.
- The outbox has no consumer; acknowledgements and owner notifications are intentionally unsent drafts.
- No Meta Pixel, Conversions API, email, WhatsApp, calendar or advertising provider is connected.
- Before paid testing: run the organic plan manually, learn which content produces qualified conversations, deploy the secure production boundary, add authenticated CRM access, define follow-up ownership/SLA, and verify attribution and consent end to end. Keep paid budget at ₹0 until those gates pass.
