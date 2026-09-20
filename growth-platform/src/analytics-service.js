import { createHash, randomUUID } from 'node:crypto';
import { resolveCampaignAttribution } from './campaign-service.js';

const PUBLIC_EVENTS = new Set(['landing_page_view', 'form_started']);
export class AnalyticsValidationError extends Error {}

function clean(value, maximum, fallback = null) {
  if (typeof value !== 'string') return fallback;
  const result = value.trim();
  return result && result.length <= maximum ? result : fallback;
}

export function recordPublicAnalyticsEvent(database, input, now = new Date()) {
  if (!PUBLIC_EVENTS.has(input?.eventType)) throw new AnalyticsValidationError('analytics event type is invalid');
  const organization = database.prepare('SELECT id FROM organizations WHERE slug = ?').get(clean(input.organizationSlug, 80));
  if (!organization) throw new AnalyticsValidationError('organization not found');
  const attribution = {
    utmCampaign: clean(input.attribution?.utmCampaign, 300),
    utmContent: clean(input.attribution?.utmContent, 300),
    distributionToken: clean(input.attribution?.distributionToken, 120),
  };
  const resolved = resolveCampaignAttribution(database, organization.id, attribution);
  const anonymousId = clean(input.anonymousSessionId, 100);
  const pagePath = clean(input.pagePath, 500);
  if (!anonymousId || !pagePath || !pagePath.startsWith('/')) throw new AnalyticsValidationError('analytics payload is invalid');
  database.prepare(`
    INSERT INTO analytics_events (
      id, organization_id, campaign_id, content_asset_id, distribution_activity_id,
      anonymous_session_hash, event_type, page_path, occurred_at, is_test
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), organization.id, resolved.campaignId, resolved.contentAssetId,
    resolved.distributionActivityId, createHash('sha256').update(anonymousId).digest('hex'),
    input.eventType, pagePath, now.toISOString(), input.isTest === true ? 1 : 0);
  return { accepted: true };
}

export function recordLeadAnalyticsEvents(database, organizationId, leadId, event) {
  const snapshot = database.prepare(`
    SELECT campaign_id, content_asset_id, distribution_activity_id, landing_page, captured_at,
      qualification_category, s.is_test FROM lead_capture_snapshots s
    JOIN leads l ON l.id = s.lead_id AND l.organization_id = s.organization_id
    WHERE s.organization_id = ? AND s.lead_id = ? ORDER BY s.captured_at LIMIT 1
  `).get(organizationId, leadId);
  if (!snapshot) return;
  database.prepare(`
    INSERT INTO analytics_events (
      id, organization_id, campaign_id, content_asset_id, distribution_activity_id,
      anonymous_session_hash, event_type, page_path, occurred_at, is_test
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), organizationId, snapshot.campaign_id, snapshot.content_asset_id,
    snapshot.distribution_activity_id, createHash('sha256').update(`lead:${leadId}`).digest('hex'),
    event, new URL(snapshot.landing_page, 'https://example.invalid').pathname, snapshot.captured_at,
    snapshot.is_test);
}
