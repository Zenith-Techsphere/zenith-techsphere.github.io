# Deployment and security boundary

> Increment 4 implements the production boundary. Use `PRODUCTION_DEPLOYMENT_PLAN.md` and `PRODUCTION_RUNBOOK.md` for the current single-instance release. PostgreSQL is a later multi-instance scale-out path, not a Client Zero launch prerequisite.

Client Zero deliberately uses one Node/Docker instance and SQLite on a separate persistent disk. The existing GitHub Pages site serves only the allowlisted public offer/privacy assets; the backend and private application are never included in the Pages artifact.

## Recommended production shape

Separate the public acquisition surface from the private operating surface:

```text
Public landing page
  -> rate-limited public lead API
  -> SQLite transaction on the single authoritative instance
  -> internal outbox (no provider credentials in the web process)

Authenticated CRM
  -> organization membership + role checks
  -> organization-scoped API
  -> server-side organization scope and role checks

Background workers (future)
  -> explicit provider connection per organization
  -> consent and suppression check
  -> email / WhatsApp / ad conversion provider
  -> delivery result recorded as an activity
```

The public frontend may be hosted as static assets. The API and CRM must be deployed behind TLS on an application host. Do not expose the current localhost service by changing `GROWTH_PLATFORM_HOST`; it has no authentication yet.

## Required controls before public launch

- Run exactly one application instance against SQLite. Move to managed PostgreSQL before multiple instances or material external-client volume.
- Keep Cloudflare Access in front of the private hostname and retain the application login. Authorize every list, detail and mutation server-side.
- Keep public capture unauthenticated but narrowly scoped. Apply per-IP and per-organization rate limits, request-size limits, the existing honeypot, and monitoring. Add a privacy-preserving CAPTCHA only when abuse justifies the conversion cost.
- Use an exact CORS allowlist for approved landing-page origins. Do not use wildcard origins. The current same-origin local setup does not require CORS.
- Keep cookie-based CRM sessions `HttpOnly`, `Secure` and `SameSite=Lax` or stricter. Require anti-CSRF tokens for state-changing authenticated requests. The public lead endpoint should not use ambient cookie authority.
- Validate all bodies against a versioned server-side schema. Preserve the existing allowlists, lengths, E.164 phone validation, normalized email, body-size limit and idempotency contract.
- Keep the public response opaque. Never return an internal lead/contact ID, score, owner, tenant identifier or provider detail.
- Store the tunnel token and application secrets in root-readable VM files with narrow service access. Never store them in the repository, browser bundle or ordinary application logs. Revisit managed secret storage when the platform has multiple clients or operators.
- Make logs PII-safe: use request/correlation IDs and public lead references; redact phones, emails, form text, click IDs and message bodies. Restrict database and support access and record privileged access.
- Encrypt traffic and managed storage. Define data-retention, deletion, consent withdrawal and suppression procedures before provider automation is enabled.
- Take online SQLite backups, verify integrity, compress, checksum and copy to the private GCS bucket with 7 daily and 4 weekly retention. Test restore into an isolated path; a backup is not proven until restore succeeds.
- Monitor capture error rate, duplicate/conflict rate, queue age, provider failures (when implemented), stale follow-ups, authorization failures and audit-log integrity.

## Automation safety gate

The current outbox has no consumer by design. Before implementing a worker:

1. Define templates and their approved transactional purpose.
2. Check the latest channel-specific consent and suppression state immediately before every send.
3. Add per-contact frequency limits, quiet hours and a manual pause switch.
4. Make provider sends idempotent and record provider message IDs and delivery outcomes.
5. Test with internal recipients, then a small manually approved group.

WhatsApp consent is never inferred from possession of a mobile number or from phone/email consent. A landing-page acknowledgement must not become a marketing subscription.

## Advertising safety gate

Budget and campaign records are planning data. The platform has no Meta, Google or LinkedIn write integration. Do not add campaign activation until the offer, form, CRM, follow-up and attribution have passed internal test leads. A non-zero budget must remain distinct from authorization to launch or change an advertising campaign.

Organic content status and distribution records are also internal records only. A `published` asset means a human confirmed publication; it is not permission for a worker to publish, message contacts or join communities. If social integrations are ever added, require per-action human approval, narrowly scoped provider credentials and a provider audit record.

## Multi-tenant migration notes

- Retain globally opaque IDs and organization-scoped unique indexes.
- Use organization-scoped provider connections, templates, funnel versions, scoring rules and pipelines.
- Resolve organization context from authenticated membership or a signed public form configuration—not from an untrusted organization slug alone.
- Add tenant-bound object storage paths and encryption context for attachments when introduced.
- Run automated cross-tenant negative tests for every endpoint and background job.
