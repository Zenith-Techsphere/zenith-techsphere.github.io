# Increment 4 production runbook

## Chosen architecture

Client Zero uses one Node.js 22 application instance and SQLite on an encrypted persistent volume. This deliberately minimizes moving parts for the current low-volume, single-team phase while preserving transactions, tenant keys, migrations, WAL safety and portable backups. Do not run multiple replicas against the same SQLite file. Move to managed PostgreSQL before multi-instance scaling or material external-client volume.

The process serves two backend hostnames behind TLS, while the landing and privacy pages stay on GitHub Pages:

- Public site: `https://zenith-techsphere.com` serves static landing assets.
- Public API: `https://automation.zenith-techsphere.com` accepts public lead capture and privacy-conscious analytics only.
- Private origin: `https://growth.zenith-techsphere.com` serves login, CRM, campaign operations, budget/revenue controls and tenant-scoped APIs.

Production host checks reject private routes on the public hostname and public marketing pages on the private hostname. The reverse proxy must preserve `Host`/`X-Forwarded-Host`, terminate TLS and set `X-Forwarded-For`. GitHub Pages continues to host the corporate site and excludes `growth-platform/`.

Authentication is isolated in `auth-service.js`: the application stores scrypt password hashes and opaque session hashes, while authorization consumes a small session principal (`organization`, `user`, `role`). A later OIDC/managed-identity adapter can replace credential verification and session issuance without changing tenant checks in campaign, CRM or budget services.

## Configuration and release

Copy `.env.example` into the deployment platform’s encrypted configuration. Never commit real values. Generate the session secret and admin password with a password manager. Bootstrap credentials are used only while `auth_users` is empty; remove them after first startup.

```bash
npm run config:check
npm test
```

All three origins must be real HTTPS origins. The public API and private host are not live until Cloudflare Tunnel routes and Access policy are configured.

Build `Dockerfile` from an exact Git SHA, mount the separate durable disk at `/data`, and run exactly one replica. On the IPv6-only Client Zero VM, use host networking so server-side Turnstile verification has IPv6 egress, while `GROWTH_PLATFORM_HOST=127.0.0.1` keeps port 4100 on VM loopback only. Keep the image filesystem read-only except `/data`, `/backups`, and a small temporary filesystem. The process runs as the unprivileged `node` user.

Before a release with migrations:

1. Stop inbound writes or enter maintenance mode.
2. Run `npm run backup` against the current database.
3. Run `npm run backup:verify -- /path/to/file.sqlite`.
4. Deploy one instance and wait for `/health` to report service and database `ok`.
5. Test login, a CRM read, one disposable lead with `?zg_test=1`, attribution and consent.

## Backups and restore

Point `GROWTH_BACKUP_DIRECTORY` at `/backups`. Schedule `npm run backup` daily and before migrations, upload archives and manifests to the dedicated private GCS bucket, and retain 7 daily plus 4 weekly copies. The backup command uses SQLite `VACUUM INTO`, verifies integrity, compresses with gzip and records SHA-256.

Quarterly restore drill:

1. Download a `.sqlite.gz` backup and its `.json` manifest into an isolated location.
2. Verify its checksum, decompression and SQLite integrity with the verify command.
3. Restore to a new path using `restoreDatabaseBackup` with explicit confirmation; never overwrite live data during a drill.
5. Start against the restored path, run `/health`, authenticate, and verify lead/campaign counts.
6. Record backup timestamp, checksum, tester, date and result.

The automated suite performs checksum, integrity and new-file restore checks on every run.

## Monitoring, recovery and rollback

Keep stdout/stderr as rotated local Docker logs and the system journal. Request logs include correlation ID, method, path, status and latency only—never form bodies, phones, emails, click IDs or credentials. Check health, 5xx rate, sustained 401/403/429 spikes, backup failure, disk use, stale follow-ups and pending outbox age during Client Zero operations; do not add a paid monitoring stack.

Retain the prior image digest. If smoke tests fail, roll back the application image. Migrations are forward-only: stop service, preserve the failed database for diagnosis, restore the verified pre-release snapshot to a new volume/path, and point the prior image to it. Never run destructive SQL on the only copy.

## Production verification checklist

- Public landing and privacy pages load only on the public origin.
- Unauthenticated CRM, campaign, budget and private API requests expose no data.
- Admin login succeeds; member role cannot change budget; CSRF-free mutations fail.
- A valid consented public submission returns only its public reference; replay is idempotent.
- A `?zg_test=1` record appears as `TEST LEAD` with campaign/source/UTM attribution.
- Phone, email and WhatsApp consent match the submitted choices.
- No outbox consumer exists, so no email, WhatsApp or owner message is sent.
- Paid-media budget and spend remain ₹0.

## Deployment status

See `PRODUCTION_DEPLOYMENT_PLAN.md` for the live deployment audit, exact low-cost topology and verification checklist. Client Zero was provisioned with `dev@zenith-techsphere.com`; paid acquisition remains locked at ₹0.
