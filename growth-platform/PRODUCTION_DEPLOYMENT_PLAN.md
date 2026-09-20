# Client Zero production deployment plan

Status date: 20 September 2026. This plan is deliberately limited to production deployment of the existing Zenith Growth Platform. It does not authorize paid media, messages, social publishing, or another product increment.

## Pre-provisioning audit

| Scope | Observed state | Decision |
| --- | --- | --- |
| Google account | Browser verified as `dev@zenith-techsphere.com` | Use this account only |
| Accessible GCP projects | `bookclub-zenith-techsphere` and `medify-prod-2026` | Both are existing product projects; never deploy Growth into them |
| Local gcloud default | `medify-prod-2026` | Unrelated; never modify it |
| Dedicated project | Created `Zenith Growth Platform`, ID `zenith-growth-prod-2026`, number `707154691558`, under `zenith-techsphere.com` | Use only this project for Growth resources |
| Billing | The dedicated project has no billing link; Google reports all accessible billing accounts are closed | User must reactivate an existing account or add an active billing account before Always Free resources can be created |
| BookClub resources | Compute Engine API disabled; no VMs/disks; no Cloud Storage buckets | Leave unchanged |
| Medify resources | Existing production services and buckets (`medify-documents`, `medify-frontend-prod`); Compute inventory request was not fully rendered | Leave completely unchanged |
| Cloudflare zone | `zenith-techsphere.com`, Free plan, full DNS setup; 25/200 records in use | Reuse; do not disturb existing records |
| Target DNS names | No existing `automation.zenith-techsphere.com` or `growth.zenith-techsphere.com` record | Safe names for the new tunnel routes |
| Cloudflare Tunnel | No tunnels configured | Create one named `zenith-growth-client-zero` after VM exists |
| Cloudflare Access | No applications/identity providers; Zero Trust Free selected, but activation is waiting at Cloudflare's billing/overage-consent screen | User must finish the $0 plan activation; then create one private self-hosted application |
| Cloudflare Turnstile | Created `Zenith Growth Lead Form` in Managed mode, restricted to `zenith-techsphere.com` | Public site key is in the Pages build; secret remains in Cloudflare until copied directly to the VM |
| Zenith public domain | Repository `CNAME` is `zenith-techsphere.com` | Use the existing static site |
| Application tests | 38 passing | Must remain green before release |
| Paid acquisition budget/spend | ₹0 / ₹0 | Must remain zero |

The dedicated project is `zenith-growth-prod-2026` under organization `zenith-techsphere.com`. The deployment is currently stopped because billing is unavailable. It must also stop if conflicting resources exist or expected recurring cost exceeds ₹500/month.

## Target architecture

```text
zenith-techsphere.com/solutions/whatsapp-crm-workflow/
  GitHub Pages + Cloudflare edge (HTML/CSS/JS/privacy page)
                 |
                 | lead + first-party event POST only
                 v
automation.zenith-techsphere.com ----+
                                      | Cloudflare Tunnel (outbound-only)
growth.zenith-techsphere.com ---------+----> 127.0.0.1:4100 on one GCE VM
  Cloudflare Access + application login          |
                                                 +--> Docker: one Node process
                                                 +--> /mnt/zenith-growth/data (SQLite)
                                                 +--> compressed/checksummed backup
                                                          |
                                                          v
                                                 private regional GCS bucket
```

The public API hostname exposes only `/api/v1/public/leads`, `/api/v1/public/analytics`, CORS preflight and health. The private hostname remains protected by Cloudflare Access and the platform login. Host checks reject cross-surface requests. Port 4100 binds only to VM loopback, and there is no application ingress firewall rule.

## Proposed resources and cost classification

| Resource | Proposed configuration | Classification |
| --- | --- | --- |
| Compute | One non-preemptible `e2-micro`, `us-central1-a` (or another available zone in `us-central1`) | Expected ₹0 within Always Free allowance |
| OS disk | 10 GB `pd-standard`, auto-delete with VM | Expected ₹0; counted with data disk under 30 GB allowance |
| Data disk | 10 GB `pd-standard`, `auto-delete=no` | Expected ₹0; authoritative DB survives VM replacement |
| Network | Custom dual-stack subnet; ephemeral external IPv6; no external IPv4; no Cloud NAT | Expected ₹0; IPv6 addresses are not charged |
| Administration | IAP-restricted SSH rule only, no open SSH/application ingress | Expected ₹0 at Client Zero usage |
| Backups | Private, uniform-access, regional Standard GCS bucket in `us-central1`; soft delete disabled; 7 daily + 4 weekly | Expected ₹0 while under the 5 GB regional Free Tier allowance |
| Static hosting | Existing GitHub Pages and Cloudflare | Expected ₹0 on current free plans |
| Tunnel / Access / Turnstile | Existing Cloudflare free capabilities | Expected ₹0, subject to account-plan inventory |
| Logging | Docker local rotation: 10 MB × 3; system journal; no paid logging agent | Expected ₹0 |

Expected steady-state total: ₹0/month at tiny Client Zero usage. The main fallback cost is an in-use ephemeral external IPv4 address if IPv6-only egress proves unreliable: approximately USD 3.60/month (roughly ₹300, exchange-rate dependent), still below the ₹500 guardrail but it must be approved before attachment. Cloud NAT is not the fallback because its gateway, IPv4 and processing charges cost more.

## Provisioning sequence after inventory

1. Confirm the exact Zenith GCP project ID, linked billing account, quotas and the absence of conflicting resources.
2. Confirm Cloudflare owns the `zenith-techsphere.com` zone; inventory existing tunnels, Access applications and Turnstile widgets.
3. Record a pre-create cost classification for every proposed resource.
4. Enable only Compute Engine, IAP and Cloud Storage APIs.
5. Create a custom-mode VPC and an external dual-stack subnet in `us-central1`; do not create Cloud NAT or an external IPv4 address.
6. Create a VM-only service account and grant object administration only on the dedicated backup bucket. Do not create a service-account key.
7. Create the 10 GB data disk with VM auto-delete disabled, then the 10 GB OS disk and `e2-micro` VM with deletion protection.
8. Bootstrap through IAP SSH. Format the data disk only if it has no filesystem; mount by stable disk ID at `/mnt/zenith-growth`.
9. Build the container from an exact Git commit. Bind `127.0.0.1:4100`, mount persistent data/backups, use a read-only container filesystem and install the supplied systemd unit.
10. Create a remotely managed Cloudflare Tunnel. Store only its tunnel-scoped token in `/etc/cloudflared/tunnel-token` mode `0600`; run `cloudflared` as a restricted service using IPv6 egress.
11. Configure tunnel routes:
    - `automation.zenith-techsphere.com` -> `http://127.0.0.1:4100`
    - `growth.zenith-techsphere.com` -> `http://127.0.0.1:4100`
    - catch-all -> HTTP 404
12. Put a Cloudflare Access self-hosted application on `growth.zenith-techsphere.com/*`, allow only named Zenith identities, and keep the application login enabled.
13. Use the existing free `Zenith Growth Lead Form` Turnstile widget; copy its secret directly to the VM and keep its public site key in the Pages build configuration.
14. Deploy the static Pages artifact. Static requests must not reach GCP.
15. Install and enable the supplied backup timer. Upload daily and Sunday weekly copies, pruning to exactly 7 and 4 respectively.
16. Remove bootstrap admin password variables after the first user is created, restart the app, and retain only the session and Turnstile secrets.

## Secret and operational files

- `/etc/zenith-growth/app.env`: root-readable `0600`; session and Turnstile secrets, first-start credentials only.
- `/etc/zenith-growth/runtime.env`: root-readable; immutable image tag (`GROWTH_IMAGE=zenith-growth:<git-sha>`), no secret.
- `/etc/zenith-growth/backup.env`: root-readable; bucket name only, no credential.
- `/etc/cloudflared/tunnel-token`: `cloudflared`-readable `0600`; tunnel-scoped token.
- GCS authentication: attached VM service account. No downloaded key.

Application and Docker logs contain request ID, method, route, status and duration only. Form bodies, emails, phones, consent payloads, click IDs and secrets are never logged.

## Backup design and estimate

The application uses SQLite `VACUUM INTO` to take an online consistent copy, runs `PRAGMA integrity_check` on the copy, compresses it with gzip, records SHA-256 and byte counts in a sidecar manifest, and verifies the compressed artifact. A daily timer uploads the archive plus manifest to a private bucket; Sundays also populate the weekly prefix. The upload job keeps 7 daily and 4 weekly archives and deletes local archives older than seven days.

At a conservative 10 MB compressed database, 11 retained copies use about 110 MB (2.2% of a 5 GB allowance). Actual initial use should be materially lower. Object operations are also expected to remain far below free quotas.

## Release and verification gates

Production is not complete until all checks below are recorded with UTC time and the deployed Git SHA:

1. Static public landing and privacy pages return HTTPS 200 from the existing site.
2. Their HTML/CSS/JS requests do not appear in VM request logs.
3. A `?zg_test=1` form submission passes Turnstile and returns an opaque reference.
4. Original/current UTM, source and distribution token are preserved.
5. The test lead appears in the private CRM.
6. Private hostname rejects a browser that has not passed Cloudflare Access.
7. The platform login is still required after Access.
8. Public hostname cannot read or mutate private APIs.
9. Port 4100 is absent from public firewall paths and listens only on loopback.
10. Database contents survive `systemctl restart zenith-growth`.
11. Database contents survive a controlled VM reboot.
12. A compressed backup and manifest reach the private GCS bucket.
13. A downloaded backup verifies and restores to a new test path; production is not overwritten.
14. Platform acquisition budget remains ₹0.
15. Actual paid-media spend remains ₹0.
16. No email, WhatsApp, social publication or ad activation integration exists or runs.

## Rollback

Retain the previous image tag. Before every migration, run and verify a backup. If smoke tests fail, stop the service, preserve the failed database, restore the verified backup to a new file, update the bind target only after verification, and run the previous image. Never overwrite the sole production database during a restore drill.
