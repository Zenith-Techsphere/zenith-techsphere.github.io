import { randomUUID } from 'node:crypto';

export class CampaignNotFoundError extends Error {}
export class CampaignConflictError extends Error {}
export class CampaignValidationError extends Error {}

const ASSET_STATUSES = new Set(['draft', 'approved', 'published', 'retired']);
const OUTREACH_STATUSES = new Set([
  'identified', 'reviewed', 'contacted', 'responded', 'qualified', 'not_interested',
]);
const ASSET_TRANSITIONS = {
  draft: new Set(['approved', 'retired']),
  approved: new Set(['draft', 'published', 'retired']),
  published: new Set(['retired']),
  retired: new Set(),
};
const OUTREACH_TRANSITIONS = {
  identified: new Set(['reviewed', 'contacted', 'not_interested']),
  reviewed: new Set(['contacted', 'not_interested']),
  contacted: new Set(['responded', 'not_interested']),
  responded: new Set(['qualified', 'not_interested']),
  qualified: new Set(),
  not_interested: new Set(),
};

function cleanText(value, field, maximumLength, required = true) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new CampaignValidationError(`${field} is required`);
    return null;
  }
  if (typeof value !== 'string') {
    throw new CampaignValidationError(`${field} must be a string`);
  }
  const cleaned = value.trim();
  if (!cleaned && required) throw new CampaignValidationError(`${field} is required`);
  if (cleaned.length > maximumLength) {
    throw new CampaignValidationError(`${field} exceeds ${maximumLength} characters`);
  }
  return cleaned || null;
}

function optionalMetric(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new CampaignValidationError(`${field} must be a non-negative integer`);
  }
  return value;
}

function optionalHttpUrl(value, field) {
  const text = cleanText(value, field, 1000, false);
  if (!text) return null;
  try {
    const url = new URL(text);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('unsupported protocol');
    return url.toString();
  } catch {
    throw new CampaignValidationError(`${field} must be an HTTP(S) URL`);
  }
}

function requireTimestamp(value, field) {
  const text = cleanText(value, field, 40);
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) throw new CampaignValidationError(`${field} is invalid`);
  return date.toISOString();
}

function getCampaign(database, organizationSlug, campaignId) {
  const campaign = database.prepare(`
    SELECT c.*, org.slug AS organization_slug, org.display_name,
      o.slug AS offer_slug, o.name AS offer_name, f.name AS funnel_name,
      ac.code AS acquisition_channel_code, ac.name AS acquisition_channel_name,
      ac.media_classification
    FROM campaigns c
    JOIN organizations org ON org.id = c.organization_id AND org.slug = ?
    LEFT JOIN offers o ON o.id = c.offer_id AND o.organization_id = c.organization_id
    LEFT JOIN funnels f ON f.id = c.funnel_id AND f.organization_id = c.organization_id
    LEFT JOIN acquisition_channels ac
      ON ac.id = c.acquisition_channel_id AND ac.organization_id = c.organization_id
    WHERE c.id = ?
  `).get(organizationSlug, campaignId);
  if (!campaign) throw new CampaignNotFoundError('campaign not found');
  return campaign;
}

function campaignMetrics(database, organizationId, campaignId) {
  const content = database.prepare(`
    SELECT COUNT(*) AS created,
      SUM(CASE WHEN status IN ('published', 'retired') THEN 1 ELSE 0 END) AS published
    FROM content_assets WHERE organization_id = ? AND campaign_id = ?
  `).get(organizationId, campaignId);
  const distribution = database.prepare(`
    SELECT COUNT(*) AS count,
      COALESCE(SUM(landing_page_visits), 0) AS visits,
      COALESCE(SUM(clicks), 0) AS clicks
    FROM distribution_activities WHERE organization_id = ? AND campaign_id = ?
  `).get(organizationId, campaignId);
  const leads = database.prepare(`
    SELECT COUNT(DISTINCT l.id) AS leads,
      COUNT(DISTINCT CASE
        WHEN l.qualification_category IN ('qualified', 'high_intent') THEN l.id
      END) AS qualified,
      COUNT(DISTINCT CASE WHEN EXISTS (
        SELECT 1 FROM lead_stage_history h
        JOIN pipeline_stages ps ON ps.id = h.to_stage_id
        WHERE h.organization_id = l.organization_id AND h.lead_id = l.id
          AND ps.code IN ('discovery_scheduled', 'discovery_completed')
      ) THEN l.id END) AS meetings,
      COUNT(DISTINCT CASE WHEN EXISTS (
        SELECT 1 FROM lead_stage_history h
        JOIN pipeline_stages ps ON ps.id = h.to_stage_id
        WHERE h.organization_id = l.organization_id AND h.lead_id = l.id
          AND ps.code = 'proposal'
      ) THEN l.id END) AS proposals,
      COUNT(DISTINCT CASE WHEN EXISTS (
        SELECT 1 FROM lead_stage_history h
        JOIN pipeline_stages ps ON ps.id = h.to_stage_id
        WHERE h.organization_id = l.organization_id AND h.lead_id = l.id
          AND ps.code = 'won'
      ) THEN l.id END) AS wins
    FROM leads l
    JOIN lead_capture_snapshots s
      ON s.lead_id = l.id AND s.organization_id = l.organization_id
    WHERE l.organization_id = ? AND s.campaign_id = ? AND s.is_test = 0
  `).get(organizationId, campaignId);
  const revenue = database.prepare(`
    SELECT COALESCE(SUM(CASE WHEN value_type = 'actual' THEN amount_minor ELSE 0 END), 0) AS amount_minor,
      COALESCE(SUM(CASE WHEN value_type = 'expected' THEN amount_minor ELSE 0 END), 0) AS expected_minor
    FROM campaign_revenue_attributions r
    WHERE organization_id = ? AND campaign_id = ?
      AND (r.lead_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM lead_capture_snapshots s
        WHERE s.organization_id = r.organization_id AND s.lead_id = r.lead_id AND s.is_test = 1
      ))
  `).get(organizationId, campaignId);
  const effort = database.prepare(`
    SELECT COALESCE(SUM(minutes_spent), 0) AS minutes
    FROM campaign_effort_activities
    WHERE organization_id = ? AND campaign_id = ?
  `).get(organizationId, campaignId);
  const firstParty = database.prepare(`
    SELECT
      COUNT(CASE WHEN event_type = 'landing_page_view' THEN 1 END) AS visits,
      COUNT(CASE WHEN event_type = 'form_started' THEN 1 END) AS form_starts,
      COUNT(CASE WHEN event_type = 'form_submitted' THEN 1 END) AS submissions
    FROM analytics_events WHERE organization_id = ? AND campaign_id = ? AND is_test = 0
  `).get(organizationId, campaignId);
  return {
    piecesCreated: Number(content.created),
    piecesPublished: Number(content.published ?? 0),
    distributions: Number(distribution.count),
    landingPageVisits: Number(distribution.visits),
    trackedClicks: Number(distribution.clicks),
    leads: Number(leads.leads),
    qualifiedLeads: Number(leads.qualified),
    meetings: Number(leads.meetings),
    proposals: Number(leads.proposals),
    wins: Number(leads.wins),
    attributableRevenueMinor: Number(revenue.amount_minor),
    expectedRevenueMinor: Number(revenue.expected_minor),
    effortMinutes: Number(effort.minutes),
    firstPartyLandingPageVisits: Number(firstParty.visits),
    formStarts: Number(firstParty.form_starts),
    formSubmissions: Number(firstParty.submissions),
  };
}

function thisWeekMetrics(database, organizationId, campaignId, now = new Date()) {
  const start = new Date(now);
  const day = (start.getUTCDay() + 6) % 7;
  start.setUTCDate(start.getUTCDate() - day);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 7 * 24 * 60 * 60_000);
  const from = start.toISOString();
  const to = end.toISOString();
  const one = (sql, ...params) => database.prepare(sql).get(...params);
  const content = one(`SELECT COUNT(*) AS value FROM content_assets WHERE organization_id = ? AND campaign_id = ? AND published_at >= ? AND published_at < ?`, organizationId, campaignId, from, to);
  const distribution = one(`SELECT COUNT(*) AS value FROM distribution_activities WHERE organization_id = ? AND campaign_id = ? AND occurred_at >= ? AND occurred_at < ?`, organizationId, campaignId, from, to);
  const outreach = one(`SELECT COUNT(*) AS value FROM outreach_prospects WHERE organization_id = ? AND campaign_id = ? AND date_contacted >= ? AND date_contacted < ?`, organizationId, campaignId, from, to);
  const analytics = one(`SELECT COUNT(CASE WHEN event_type = 'landing_page_view' THEN 1 END) AS visits, COUNT(CASE WHEN event_type = 'form_started' THEN 1 END) AS form_starts, COUNT(CASE WHEN event_type = 'form_submitted' THEN 1 END) AS submissions FROM analytics_events WHERE organization_id = ? AND campaign_id = ? AND is_test = 0 AND occurred_at >= ? AND occurred_at < ?`, organizationId, campaignId, from, to);
  const leadMetrics = one(`
    SELECT COUNT(DISTINCT l.id) AS leads,
      COUNT(DISTINCT CASE WHEN l.qualification_category IN ('qualified','high_intent') THEN l.id END) AS qualified
    FROM leads l JOIN lead_capture_snapshots s ON s.lead_id = l.id AND s.organization_id = l.organization_id
    WHERE l.organization_id = ? AND s.campaign_id = ? AND s.is_test = 0 AND l.created_at >= ? AND l.created_at < ?
  `, organizationId, campaignId, from, to);
  const stages = one(`
    SELECT
      COUNT(DISTINCT CASE WHEN ps.code IN ('discovery_scheduled','discovery_completed') THEN h.lead_id END) AS meetings,
      COUNT(DISTINCT CASE WHEN ps.code = 'proposal' THEN h.lead_id END) AS proposals,
      COUNT(DISTINCT CASE WHEN ps.code = 'won' THEN h.lead_id END) AS wins
    FROM lead_stage_history h JOIN pipeline_stages ps ON ps.id = h.to_stage_id
    JOIN lead_capture_snapshots s ON s.lead_id = h.lead_id AND s.organization_id = h.organization_id
    WHERE h.organization_id = ? AND s.campaign_id = ? AND s.is_test = 0 AND h.occurred_at >= ? AND h.occurred_at < ?
  `, organizationId, campaignId, from, to);
  const revenue = one(`SELECT COALESCE(SUM(r.amount_minor), 0) AS value FROM campaign_revenue_attributions r WHERE r.organization_id = ? AND r.campaign_id = ? AND r.value_type = 'actual' AND r.recognized_at >= ? AND r.recognized_at < ? AND (r.lead_id IS NULL OR NOT EXISTS (SELECT 1 FROM lead_capture_snapshots s WHERE s.organization_id = r.organization_id AND s.lead_id = r.lead_id AND s.is_test = 1))`, organizationId, campaignId, from, to);
  const spend = one(`SELECT COALESCE(SUM(spend_minor), 0) AS value FROM ad_spend_daily WHERE organization_id = ? AND spend_date >= ? AND spend_date < ?`, organizationId, from.slice(0, 10), to.slice(0, 10));
  return {
    from, to, contentPublished: Number(content.value), distributions: Number(distribution.value),
    prospectsContacted: Number(outreach.value), landingPageVisits: Number(analytics.visits),
    formStarts: Number(analytics.form_starts), formSubmissions: Number(analytics.submissions),
    leads: Number(leadMetrics.leads), qualifiedLeads: Number(leadMetrics.qualified),
    meetings: Number(stages.meetings), proposals: Number(stages.proposals), wins: Number(stages.wins),
    attributedRevenueMinor: Number(revenue.value), paidMediaSpendMinor: Number(spend.value),
  };
}

export function createOrganicCampaign(database, organizationSlug, input, now = new Date()) {
  const organization = database.prepare(`
    SELECT id, default_currency FROM organizations WHERE slug = ?
  `).get(organizationSlug);
  if (!organization) throw new CampaignNotFoundError('organization not found');
  const offer = database.prepare(`
    SELECT id FROM offers WHERE organization_id = ? AND slug = ?
  `).get(organization.id, cleanText(input?.offerSlug, 'offerSlug', 80));
  if (!offer) throw new CampaignNotFoundError('offer not found');
  const funnel = database.prepare(`
    SELECT id FROM funnels WHERE organization_id = ? AND offer_id = ? AND id = ?
  `).get(
    organization.id,
    offer.id,
    cleanText(input?.funnelId, 'funnelId', 120),
  );
  if (!funnel) throw new CampaignNotFoundError('funnel not found');
  const channel = channelForCode(
    database,
    organization.id,
    cleanText(input?.acquisitionChannelCode, 'acquisitionChannelCode', 100),
  );
  if (channel.media_classification === 'paid') {
    throw new CampaignValidationError('an organic campaign requires a non-paid channel');
  }
  const startDate = cleanText(input?.startDate, 'startDate', 10);
  const endDate = cleanText(input?.endDate, 'endDate', 10, false);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate))) {
    throw new CampaignValidationError('campaign dates must use YYYY-MM-DD');
  }
  if (endDate && endDate < startDate) {
    throw new CampaignValidationError('endDate cannot be before startDate');
  }
  const status = input?.status ?? 'draft';
  if (!['draft', 'active'].includes(status)) {
    throw new CampaignValidationError('organic campaign status must be draft or active');
  }
  const utmCampaign = cleanText(input?.utmCampaign, 'utmCampaign', 200);
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(utmCampaign)) {
    throw new CampaignValidationError('utmCampaign must use lowercase letters, numbers, hyphens or underscores');
  }
  const id = randomUUID();
  const timestamp = now.toISOString();
  try {
    database.prepare(`
      INSERT INTO campaigns (
        id, organization_id, offer_id, name, status, planned_budget_minor,
        currency, utm_source, utm_medium, utm_campaign, created_at, funnel_id,
        campaign_type, acquisition_channel_id, objective, audience, start_date,
        end_date, landing_page, attribution_config_json, actual_media_spend_minor
      ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 'organic', ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      id, organization.id, offer.id, cleanText(input?.name, 'name', 240), status,
      organization.default_currency,
      cleanText(input?.utmSource, 'utmSource', 100), channel.code, utmCampaign,
      timestamp, funnel.id, channel.id,
      cleanText(input?.objective, 'objective', 1000),
      cleanText(input?.audience, 'audience', 1000), startDate, endDate,
      cleanText(input?.landingPage, 'landingPage', 1000),
      JSON.stringify({ utmCampaign, preserveFirstTouch: true }),
    );
  } catch (error) {
    if (String(error.message).includes('UNIQUE')) {
      throw new CampaignConflictError('campaign attribution identifier already exists');
    }
    throw error;
  }
  return { id, campaignType: 'organic', mediaBudgetMinor: 0, actualMediaSpendMinor: 0 };
}

function mapCampaign(database, campaign) {
  return {
    id: campaign.id,
    name: campaign.name,
    type: campaign.campaign_type,
    status: campaign.status,
    objective: campaign.objective,
    audience: campaign.audience,
    startDate: campaign.start_date,
    endDate: campaign.end_date,
    landingPage: campaign.landing_page,
    mediaBudgetMinor: campaign.planned_budget_minor,
    actualMediaSpendMinor: campaign.actual_media_spend_minor,
    currency: campaign.currency,
    offer: { slug: campaign.offer_slug, name: campaign.offer_name },
    funnel: { name: campaign.funnel_name },
    acquisitionChannel: {
      code: campaign.acquisition_channel_code,
      name: campaign.acquisition_channel_name,
      classification: campaign.media_classification,
    },
    attribution: {
      utmSource: campaign.utm_source,
      utmMedium: campaign.utm_medium,
      utmCampaign: campaign.utm_campaign,
    },
    metrics: campaignMetrics(database, campaign.organization_id, campaign.id),
  };
}

export function listCampaignOptions(database, organizationSlug) {
  const organization = database.prepare(`
    SELECT id FROM organizations WHERE slug = ?
  `).get(organizationSlug);
  if (!organization) throw new CampaignNotFoundError('organization not found');

  const offers = database.prepare(`
    SELECT o.id, o.slug, o.name, f.id AS funnel_id, f.name AS funnel_name
    FROM offers o
    JOIN funnels f ON f.offer_id = o.id AND f.organization_id = o.organization_id
    WHERE o.organization_id = ? AND o.status = 'active' AND f.status = 'active'
    ORDER BY o.created_at, o.id, f.version DESC
  `).all(organization.id).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    funnelId: row.funnel_id,
    funnelName: row.funnel_name,
  }));

  const channels = database.prepare(`
    SELECT code, name, media_classification AS classification
    FROM acquisition_channels
    WHERE organization_id = ? AND media_classification != 'paid'
    ORDER BY created_at, code
  `).all(organization.id).map((row) => ({ ...row }));

  return { offers, channels };
}

export function listCampaigns(database, organizationSlug) {
  const campaigns = database.prepare(`
    SELECT c.*, org.slug AS organization_slug, org.display_name,
      o.slug AS offer_slug, o.name AS offer_name, f.name AS funnel_name,
      ac.code AS acquisition_channel_code, ac.name AS acquisition_channel_name,
      ac.media_classification
    FROM campaigns c
    JOIN organizations org ON org.id = c.organization_id AND org.slug = ?
    LEFT JOIN offers o ON o.id = c.offer_id AND o.organization_id = c.organization_id
    LEFT JOIN funnels f ON f.id = c.funnel_id AND f.organization_id = c.organization_id
    LEFT JOIN acquisition_channels ac
      ON ac.id = c.acquisition_channel_id AND ac.organization_id = c.organization_id
    ORDER BY c.created_at DESC
  `).all(organizationSlug);
  if (!campaigns.length) {
    const organization = database.prepare('SELECT id FROM organizations WHERE slug = ?')
      .get(organizationSlug);
    if (!organization) throw new CampaignNotFoundError('organization not found');
  }
  return campaigns.map((campaign) => mapCampaign(database, campaign));
}

export function getCampaignDetail(database, organizationSlug, campaignId, now = new Date()) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const params = [campaign.organization_id, campaign.id];
  const plans = database.prepare(`
    SELECT p.*, a.title AS asset_title, a.slug AS asset_slug
    FROM content_distribution_plans p
    JOIN content_assets a ON a.id = p.content_asset_id
    WHERE p.organization_id = ? AND p.campaign_id = ?
    ORDER BY p.planned_for
  `).all(...params).map((plan) => ({ ...plan }));
  const plansByAsset = Map.groupBy(plans, (plan) => plan.content_asset_id);
  const statusHistory = database.prepare(`
    SELECT content_asset_id, from_status, to_status, actor, notes, changed_at
    FROM content_asset_status_history
    WHERE organization_id = ? AND campaign_id = ?
    ORDER BY changed_at DESC
  `).all(...params).map((item) => ({ ...item }));
  const historyByAsset = Map.groupBy(statusHistory, (item) => item.content_asset_id);
  const assets = database.prepare(`
    SELECT * FROM content_assets
    WHERE organization_id = ? AND campaign_id = ?
    ORDER BY planned_publish_date, created_at
  `).all(...params).map((asset) => ({
    id: asset.id,
    slug: asset.slug,
    contentType: asset.content_type,
    title: asset.title,
    hook: asset.hook,
    body: asset.body_copy,
    cta: asset.cta,
    intendedPlatform: asset.intended_platform,
    status: asset.status,
    pillar: asset.pillar,
    plannedPublishDate: asset.planned_publish_date,
    createdAt: asset.created_at,
    approvedAt: asset.approved_at,
    publishedAt: asset.published_at,
    landingPage: asset.landing_page_destination,
    utm: {
      source: asset.utm_source, medium: asset.utm_medium,
      campaign: asset.utm_campaign, content: asset.utm_content,
    },
    distributionPlan: (plansByAsset.get(asset.id) ?? []).map((plan) => ({
      id: plan.id, platform: plan.platform, distributionType: plan.distribution_type,
      plannedFor: plan.planned_for, accountProfile: plan.account_profile, notes: plan.notes,
    })),
    statusHistory: (historyByAsset.get(asset.id) ?? []).map((item) => ({
      fromStatus: item.from_status, toStatus: item.to_status, actor: item.actor,
      notes: item.notes, changedAt: item.changed_at,
    })),
  }));
  const distributions = database.prepare(`
    SELECT d.*, a.title AS asset_title, ac.code AS channel_code,
      (SELECT COUNT(*) FROM lead_capture_snapshots s
       WHERE s.organization_id = d.organization_id
         AND s.distribution_activity_id = d.id) AS lead_count
    FROM distribution_activities d
    LEFT JOIN content_assets a ON a.id = d.content_asset_id
    JOIN acquisition_channels ac ON ac.id = d.acquisition_channel_id
    WHERE d.organization_id = ? AND d.campaign_id = ?
    ORDER BY d.occurred_at DESC
  `).all(...params).map((item) => ({ ...item }));
  const effort = database.prepare(`
    SELECT * FROM campaign_effort_activities
    WHERE organization_id = ? AND campaign_id = ? ORDER BY occurred_at DESC
  `).all(...params).map((item) => ({ ...item }));
  const outreach = database.prepare(`
    SELECT op.*, l.public_reference AS lead_reference, ps.name AS lead_stage_name
    FROM outreach_prospects op
    LEFT JOIN leads l ON l.id = op.lead_id AND l.organization_id = op.organization_id
    LEFT JOIN pipeline_stages ps ON ps.id = l.current_stage_id AND ps.organization_id = op.organization_id
    WHERE op.organization_id = ? AND op.campaign_id = ? ORDER BY op.updated_at DESC
  `).all(...params).map((item) => ({ ...item }));
  const schedule = database.prepare(`
    SELECT s.*, a.title AS asset_title FROM campaign_operating_schedule s
    LEFT JOIN content_assets a ON a.id = s.content_asset_id
    WHERE s.organization_id = ? AND s.campaign_id = ? ORDER BY s.day_number
  `).all(...params).map((item) => ({ ...item }));
  const leads = database.prepare(`
    SELECT l.id, l.public_reference, l.created_at, l.qualification_category,
      c.full_name, c.company_name, ps.code AS stage_code, ps.name AS stage_name,
      s.traffic_source_code, s.acquisition_channel_code, s.utm_content, s.is_test,
      a.title AS content_title, d.publication_url
    FROM lead_capture_snapshots s
    JOIN leads l ON l.id = s.lead_id AND l.organization_id = s.organization_id
    JOIN contacts c ON c.id = l.contact_id AND c.organization_id = l.organization_id
    JOIN pipeline_stages ps ON ps.id = l.current_stage_id
    LEFT JOIN content_assets a ON a.id = s.content_asset_id
    LEFT JOIN distribution_activities d ON d.id = s.distribution_activity_id
    WHERE s.organization_id = ? AND s.campaign_id = ?
    ORDER BY l.created_at DESC
  `).all(...params).map((lead) => ({ ...lead }));

  return { campaign: mapCampaign(database, campaign), thisWeek: thisWeekMetrics(database, campaign.organization_id, campaign.id, now), assets, plan: plans, distributions, effort, outreach, schedule, leads };
}

function getAsset(database, campaign, assetId) {
  const asset = database.prepare(`
    SELECT * FROM content_assets
    WHERE organization_id = ? AND campaign_id = ? AND id = ?
  `).get(campaign.organization_id, campaign.id, assetId);
  if (!asset) throw new CampaignNotFoundError('content asset not found');
  return asset;
}

function channelForCode(database, organizationId, code) {
  const channel = database.prepare(`
    SELECT id, code, media_classification FROM acquisition_channels
    WHERE organization_id = ? AND code = ?
  `).get(organizationId, code);
  if (!channel) throw new CampaignValidationError('acquisition channel is invalid');
  return channel;
}

export function buildTrackedLink(
  database,
  organizationSlug,
  campaignId,
  { assetId, source, medium, distributionToken = null },
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const asset = getAsset(database, campaign, cleanText(assetId, 'assetId', 120));
  const cleanSource = cleanText(source ?? asset.utm_source, 'source', 100);
  const cleanMedium = cleanText(medium ?? asset.utm_medium, 'medium', 100);
  const channel = channelForCode(database, campaign.organization_id, cleanMedium);
  if (campaign.campaign_type === 'organic' && channel.media_classification === 'paid') {
    throw new CampaignValidationError('an organic campaign cannot generate a paid-media link');
  }
  const url = new URL(asset.landing_page_destination, 'http://zenith.local');
  url.searchParams.set('utm_source', cleanSource);
  url.searchParams.set('utm_medium', cleanMedium);
  url.searchParams.set('utm_campaign', asset.utm_campaign);
  url.searchParams.set('utm_content', asset.utm_content);
  if (distributionToken) {
    url.searchParams.set(
      'zg_distribution',
      cleanText(distributionToken, 'distributionToken', 120),
    );
  }
  const link = asset.landing_page_destination.startsWith('/')
    ? `${url.pathname}${url.search}`
    : url.toString();
  return { link, source: cleanSource, medium: cleanMedium, campaign: asset.utm_campaign, content: asset.utm_content };
}

export function changeContentAssetStatus(
  database, organizationSlug, campaignId, assetId, input, actor, now = new Date(),
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const asset = getAsset(database, campaign, assetId);
  const status = cleanText(input?.status, 'status', 20);
  if (!ASSET_STATUSES.has(status)) throw new CampaignValidationError('status is invalid');
  if (!ASSET_TRANSITIONS[asset.status].has(status)) {
    throw new CampaignConflictError(`cannot move content from ${asset.status} to ${status}`);
  }
  const changedBy = cleanText(actor, 'actor', 160);
  const notes = cleanText(input?.notes, 'notes', 500, false);
  const timestamp = now.toISOString();
  const approvedAt = status === 'approved' ? timestamp : asset.approved_at;
  const publishedAt = status === 'published' ? timestamp : asset.published_at;
  const retiredAt = status === 'retired' ? timestamp : asset.retired_at;
  database.exec('BEGIN IMMEDIATE;');
  try {
    const result = database.prepare(`
      UPDATE content_assets SET status = ?, approved_at = ?, published_at = ?, retired_at = ?
      WHERE organization_id = ? AND campaign_id = ? AND id = ? AND status = ?
    `).run(
      status, approvedAt, publishedAt, retiredAt, campaign.organization_id,
      campaign.id, asset.id, asset.status,
    );
    if (result.changes !== 1) throw new CampaignConflictError('content status changed concurrently');
    database.prepare(`
      INSERT INTO content_asset_status_history (
        id, organization_id, campaign_id, content_asset_id, from_status,
        to_status, actor, notes, changed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(), campaign.organization_id, campaign.id, asset.id, asset.status,
      status, changedBy, notes, timestamp,
    );
    database.exec('COMMIT;');
    return { assetId: asset.id, status, changedAt: timestamp };
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}

export function updateContentAsset(
  database, organizationSlug, campaignId, assetId, input, actor, now = new Date(),
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const asset = getAsset(database, campaign, assetId);
  if (asset.status === 'published' || asset.status === 'retired') {
    throw new CampaignConflictError('published or retired content is immutable; create a new revision instead');
  }
  const values = {
    title: cleanText(input?.title, 'title', 240),
    hook: cleanText(input?.hook, 'hook', 1000),
    body: cleanText(input?.body, 'body', 10000),
    cta: cleanText(input?.cta, 'cta', 1000),
    platform: cleanText(input?.intendedPlatform, 'intendedPlatform', 120),
  };
  const timestamp = now.toISOString();
  database.exec('BEGIN IMMEDIATE;');
  try {
    database.prepare(`
      UPDATE content_assets SET title = ?, hook = ?, body_copy = ?, cta = ?,
        intended_platform = ?, status = 'draft', approved_at = NULL
      WHERE organization_id = ? AND campaign_id = ? AND id = ?
    `).run(values.title, values.hook, values.body, values.cta, values.platform,
      campaign.organization_id, campaign.id, asset.id);
    database.prepare(`
      INSERT INTO content_asset_status_history (
        id, organization_id, campaign_id, content_asset_id, from_status,
        to_status, actor, notes, changed_at
      ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?)
    `).run(randomUUID(), campaign.organization_id, campaign.id, asset.id, asset.status,
      cleanText(actor, 'actor', 160), 'Content edited and saved as draft', timestamp);
    database.exec('COMMIT;');
    return { assetId, status: 'draft', updatedAt: timestamp };
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}

export function recordDistribution(
  database, organizationSlug, campaignId, input, actor, now = new Date(),
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const asset = getAsset(database, campaign, cleanText(input?.assetId, 'assetId', 120));
  if (asset.status !== 'published') {
    throw new CampaignConflictError('content must be manually marked published first');
  }
  const channelCode = cleanText(input?.channelCode, 'channelCode', 100);
  const channel = channelForCode(database, campaign.organization_id, channelCode);
  if (campaign.campaign_type === 'organic' && channel.media_classification === 'paid') {
    throw new CampaignValidationError('paid distribution cannot be recorded on an organic campaign');
  }
  const timestamp = now.toISOString();
  const occurredAt = input?.occurredAt
    ? requireTimestamp(input.occurredAt, 'occurredAt')
    : timestamp;
  const trackingToken = `zd-${randomUUID()}`;
  const source = cleanText(input?.source, 'source', 100);
  const link = buildTrackedLink(database, organizationSlug, campaignId, {
    assetId: asset.id, source, medium: channel.code, distributionToken: trackingToken,
  }).link;
  const id = randomUUID();
  database.prepare(`
    INSERT INTO distribution_activities (
      id, organization_id, campaign_id, content_asset_id, acquisition_channel_id,
      tracking_token, platform, distribution_type, occurred_at, publication_url,
      account_profile, utm_link, impressions, engagements, clicks,
      landing_page_visits, notes, actor, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, campaign.organization_id, campaign.id, asset.id, channel.id,
    trackingToken, cleanText(input?.platform, 'platform', 100),
    cleanText(input?.distributionType, 'distributionType', 100), occurredAt,
    optionalHttpUrl(input?.publicationUrl, 'publicationUrl'),
    cleanText(input?.accountProfile, 'accountProfile', 200, false), link,
    optionalMetric(input?.impressions, 'impressions'),
    optionalMetric(input?.engagements, 'engagements'),
    optionalMetric(input?.clicks, 'clicks'),
    optionalMetric(input?.landingPageVisits, 'landingPageVisits'),
    cleanText(input?.notes, 'notes', 1000, false), cleanText(actor, 'actor', 160),
    timestamp, timestamp,
  );
  return { id, trackingToken, utmLink: link, occurredAt };
}

export function updateDistributionMetrics(
  database, organizationSlug, campaignId, distributionId, input, now = new Date(),
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const existing = database.prepare(`
    SELECT id FROM distribution_activities
    WHERE organization_id = ? AND campaign_id = ? AND id = ?
  `).get(campaign.organization_id, campaign.id, distributionId);
  if (!existing) throw new CampaignNotFoundError('distribution activity not found');
  database.prepare(`
    UPDATE distribution_activities
    SET impressions = ?, engagements = ?, clicks = ?, landing_page_visits = ?,
      notes = ?, updated_at = ?
    WHERE organization_id = ? AND campaign_id = ? AND id = ?
  `).run(
    optionalMetric(input?.impressions, 'impressions'),
    optionalMetric(input?.engagements, 'engagements'),
    optionalMetric(input?.clicks, 'clicks'),
    optionalMetric(input?.landingPageVisits, 'landingPageVisits'),
    cleanText(input?.notes, 'notes', 1000, false), now.toISOString(),
    campaign.organization_id, campaign.id, distributionId,
  );
  return { id: distributionId, updatedAt: now.toISOString() };
}

export function recordCampaignEffort(
  database, organizationSlug, campaignId, input, now = new Date(),
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  if (!Number.isSafeInteger(input?.minutesSpent) || input.minutesSpent < 1 || input.minutesSpent > 1440) {
    throw new CampaignValidationError('minutesSpent must be between 1 and 1440');
  }
  const id = randomUUID();
  const timestamp = now.toISOString();
  database.prepare(`
    INSERT INTO campaign_effort_activities (
      id, organization_id, campaign_id, activity_type, minutes_spent, person,
      notes, occurred_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, campaign.organization_id, campaign.id,
    cleanText(input.activityType, 'activityType', 100), input.minutesSpent,
    cleanText(input.person, 'person', 160),
    cleanText(input.notes, 'notes', 1000, false),
    input.occurredAt ? requireTimestamp(input.occurredAt, 'occurredAt') : timestamp,
    timestamp,
  );
  return { id, createdAt: timestamp };
}

export function createOutreachProspect(
  database, organizationSlug, campaignId, input, now = new Date(),
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const status = input?.status ?? 'identified';
  if (!OUTREACH_STATUSES.has(status)) throw new CampaignValidationError('status is invalid');
  if (status !== 'identified') {
    throw new CampaignValidationError('new outreach prospects must start as identified');
  }
  if (input?.contentAssetId) getAsset(database, campaign, input.contentAssetId);
  const id = randomUUID();
  const timestamp = now.toISOString();
  database.exec('BEGIN IMMEDIATE;');
  try {
    database.prepare(`
      INSERT INTO outreach_prospects (
        id, organization_id, campaign_id, content_asset_id, prospect_business,
        relevance_reason, source, status, next_follow_up_at, notes, created_at, updated_at,
        outreach_message, next_step
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'identified', ?, ?, ?, ?, ?, ?)
    `).run(
      id, campaign.organization_id, campaign.id, input.contentAssetId ?? null,
      cleanText(input.prospectBusiness, 'prospectBusiness', 200),
      cleanText(input.relevanceReason, 'relevanceReason', 1000),
      cleanText(input.source, 'source', 100),
      input.nextFollowUpAt ? requireTimestamp(input.nextFollowUpAt, 'nextFollowUpAt') : null,
      cleanText(input.notes, 'notes', 1000, false), timestamp, timestamp,
      cleanText(input.outreachMessage, 'outreachMessage', 3000, false),
      cleanText(input.nextStep, 'nextStep', 1000, false),
    );
    database.prepare(`
      INSERT INTO outreach_status_history (
        id, organization_id, campaign_id, outreach_prospect_id, from_status,
        to_status, actor, notes, changed_at
      ) VALUES (?, ?, ?, ?, NULL, 'identified', ?, ?, ?)
    `).run(
      randomUUID(), campaign.organization_id, campaign.id, id,
      cleanText(input.actor ?? 'local-platform-admin', 'actor', 160),
      'Prospect manually identified', timestamp,
    );
    database.exec('COMMIT;');
    return { id, status: 'identified', createdAt: timestamp };
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}

export function changeOutreachStatus(
  database, organizationSlug, campaignId, prospectId, input, actor, now = new Date(),
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const prospect = database.prepare(`
    SELECT * FROM outreach_prospects
    WHERE organization_id = ? AND campaign_id = ? AND id = ?
  `).get(campaign.organization_id, campaign.id, prospectId);
  if (!prospect) throw new CampaignNotFoundError('outreach prospect not found');
  const status = cleanText(input?.status, 'status', 30);
  if (!OUTREACH_STATUSES.has(status) || !OUTREACH_TRANSITIONS[prospect.status].has(status)) {
    throw new CampaignConflictError(`cannot move outreach from ${prospect.status} to ${status}`);
  }
  const timestamp = now.toISOString();
  const contactedAt = status === 'contacted'
    ? (input.dateContacted ? requireTimestamp(input.dateContacted, 'dateContacted') : timestamp)
    : prospect.date_contacted;
  database.exec('BEGIN IMMEDIATE;');
  try {
    const result = database.prepare(`
      UPDATE outreach_prospects
      SET status = ?, date_contacted = ?, response_state = ?, next_follow_up_at = ?,
        notes = ?, updated_at = ?, outreach_message = COALESCE(?, outreach_message),
        next_step = COALESCE(?, next_step)
      WHERE organization_id = ? AND campaign_id = ? AND id = ? AND status = ?
    `).run(
      status, contactedAt,
      cleanText(input.responseState, 'responseState', 500, false),
      input.nextFollowUpAt ? requireTimestamp(input.nextFollowUpAt, 'nextFollowUpAt') : null,
      cleanText(input.notes, 'notes', 1000, false), timestamp,
      cleanText(input.outreachMessage, 'outreachMessage', 3000, false),
      cleanText(input.nextStep, 'nextStep', 1000, false),
      campaign.organization_id, campaign.id, prospectId, prospect.status,
    );
    if (result.changes !== 1) throw new CampaignConflictError('outreach status changed concurrently');
    database.prepare(`
      INSERT INTO outreach_status_history (
        id, organization_id, campaign_id, outreach_prospect_id, from_status,
        to_status, actor, notes, changed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(), campaign.organization_id, campaign.id, prospectId,
      prospect.status, status, cleanText(actor, 'actor', 160),
      cleanText(input.notes, 'notes', 1000, false), timestamp,
    );
    database.exec('COMMIT;');
    return { id: prospectId, status, updatedAt: timestamp };
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}

export function recordLeadRevenue(
  database, organizationSlug, leadId, input, actor, now = new Date(),
) {
  const lead = database.prepare(`
    SELECT l.id, l.organization_id, ps.classification, org.default_currency, s.campaign_id
    FROM leads l JOIN organizations org ON org.id = l.organization_id AND org.slug = ?
    JOIN pipeline_stages ps ON ps.id = l.current_stage_id
    JOIN lead_capture_snapshots s ON s.lead_id = l.id AND s.organization_id = l.organization_id
    WHERE l.id = ? ORDER BY s.captured_at LIMIT 1
  `).get(organizationSlug, leadId);
  if (!lead) throw new CampaignNotFoundError('lead not found');
  if (lead.classification !== 'won') throw new CampaignConflictError('revenue can only be recorded after a lead is won');
  if (!lead.campaign_id) throw new CampaignConflictError('won lead has no attributable campaign');
  if (!Number.isSafeInteger(input?.amountMinor) || input.amountMinor < 0) {
    throw new CampaignValidationError('amountMinor must be a non-negative integer');
  }
  const valueType = cleanText(input.valueType, 'valueType', 20);
  if (!['expected', 'actual'].includes(valueType)) throw new CampaignValidationError('valueType is invalid');
  const currency = cleanText(input.currency ?? lead.default_currency, 'currency', 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new CampaignValidationError('currency is invalid');
  const timestamp = now.toISOString();
  const recognizedAt = input.recognizedAt ? requireTimestamp(input.recognizedAt, 'recognizedAt') : timestamp;
  const id = randomUUID();
  database.prepare(`
    INSERT INTO campaign_revenue_attributions (
      id, organization_id, campaign_id, lead_id, amount_minor, currency,
      recognized_at, notes, created_at, value_type
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, lead.organization_id, lead.campaign_id, lead.id, input.amountMinor,
    currency, recognizedAt, cleanText(input.notes, 'notes', 1000, false), timestamp, valueType);
  database.prepare(`
    INSERT INTO activities (id, organization_id, lead_id, activity_type, actor, details_json, occurred_at)
    VALUES (?, ?, ?, 'revenue_recorded', ?, ?, ?)
  `).run(randomUUID(), lead.organization_id, lead.id, cleanText(actor, 'actor', 160),
    JSON.stringify({ revenueId: id, amountMinor: input.amountMinor, currency, valueType }), timestamp);
  return { id, valueType, amountMinor: input.amountMinor, currency, recognizedAt };
}

export function resolveCampaignAttribution(database, organizationId, attribution) {
  const campaign = attribution.utmCampaign
    ? database.prepare(`
      SELECT id, campaign_type FROM campaigns
      WHERE organization_id = ? AND utm_campaign = ?
    `).get(organizationId, attribution.utmCampaign)
    : null;
  const asset = campaign && attribution.utmContent
    ? database.prepare(`
      SELECT id FROM content_assets
      WHERE organization_id = ? AND campaign_id = ? AND utm_content = ?
    `).get(organizationId, campaign.id, attribution.utmContent)
    : null;
  const distribution = campaign && attribution.distributionToken
    ? database.prepare(`
      SELECT id, content_asset_id FROM distribution_activities
      WHERE organization_id = ? AND campaign_id = ? AND tracking_token = ?
    `).get(organizationId, campaign.id, attribution.distributionToken)
    : null;
  return {
    campaignId: campaign?.id ?? null,
    contentAssetId: distribution?.content_asset_id ?? asset?.id ?? null,
    distributionActivityId: distribution?.id ?? null,
  };
}

export function deriveAcquisitionChannel(attribution) {
  const medium = (attribution.utmMedium ?? '').toLowerCase();
  const source = (attribution.utmSource ?? '').toLowerCase();
  const explicit = new Set([
    'organic_social', 'direct_outreach', 'community', 'referral',
    'organic_search', 'paid_social', 'paid_search',
  ]);
  if (explicit.has(medium)) return medium;
  if (['cpc', 'ppc', 'paid_search'].includes(medium)) return 'paid_search';
  if (['paid-social', 'paid_social'].includes(medium)) return 'paid_social';
  if (source === 'google' && ['organic', 'seo'].includes(medium)) return 'organic_search';
  if (['linkedin', 'facebook', 'instagram', 'whatsapp'].includes(source)) return 'organic_social';
  if (source.includes('referral') || source.includes('partner')) return 'referral';
  return null;
}

function extractPhoneFromText(text) {
  const match = String(text ?? '').match(/(?:\+91[\s-]?)?0?\d(?:[\s-]?\d){9,10}/);
  if (!match) return null;
  let compact = match[0].replace(/[\s-]/g, '');
  if (compact.startsWith('0') && compact.length === 11) {
    compact = `+91${compact.slice(1)}`;
  } else if (!compact.startsWith('+') && compact.length === 10) {
    compact = `+91${compact}`;
  }
  return /^\+[1-9]\d{7,14}$/.test(compact) ? compact : null;
}

function extractFirstHttpsUrl(text) {
  const match = String(text ?? '').match(/https:\/\/[^\s<>()]+/);
  return match ? match[0].replace(/[.,;:!?)]+$/, '') : null;
}

function formatDateInTimeZone(isoString, timeZone = 'Asia/Kolkata') {
  const date = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function buildOutreachLeadPayload(
  database,
  organizationSlug,
  campaignId,
  prospectId,
  overrides = {},
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const prospect = database.prepare(`
    SELECT * FROM outreach_prospects
    WHERE organization_id = ? AND campaign_id = ? AND id = ?
  `).get(campaign.organization_id, campaign.id, prospectId);
  if (!prospect) throw new CampaignNotFoundError('outreach prospect not found');

  if (prospect.lead_id) {
    const existing = database.prepare(`
      SELECT id FROM leads WHERE organization_id = ? AND id = ?
    `).get(campaign.organization_id, prospect.lead_id);
    if (existing) {
      return { alreadyLinked: true, leadId: existing.id };
    }
  }

  const offer = database.prepare(`
    SELECT o.slug
    FROM offers o
    WHERE o.organization_id = ? AND o.id = ?
  `).get(campaign.organization_id, campaign.offer_id);
  const org = database.prepare(`
    SELECT timezone FROM organizations WHERE id = ?
  `).get(campaign.organization_id);

  const combinedText = `${prospect.next_step ?? ''} ${prospect.outreach_message ?? ''} ${prospect.notes ?? ''}`;
  const locationMatch = prospect.prospect_business.match(/^(.*?)\s*\(([^()]{2,60})\)\s*$/);
  const businessName = locationMatch ? locationMatch[1].trim() : prospect.prospect_business;
  const inferredCity = locationMatch ? locationMatch[2].trim() : null;

  const sourceHint = `${prospect.source} ${campaign.utm_source}`.toLowerCase();
  let source = 'organic';
  if (sourceHint.includes('linkedin')) source = 'linkedin';
  else if (sourceHint.includes('referral')) source = 'referral';
  else if (sourceHint.includes('direct')) source = 'direct';

  const textLower = combinedText.toLowerCase();
  let channel = 'whatsapp';
  if (textLower.includes('linkedin')) channel = 'linkedin_dm';
  else if (textLower.includes('whatsapp') || textLower.includes('wa.me')) channel = 'whatsapp';
  else if (textLower.includes('call') || textLower.includes('phone')) channel = 'phone';
  else if (textLower.includes('walk')) channel = 'walk_in';
  else if (textLower.includes('email')) channel = 'email';

  const qualificationCategory = prospect.status === 'qualified'
    ? 'high_intent'
    : (['responded', 'contacted'].includes(prospect.status) ? 'qualified' : 'potential_fit');

  const requirementParts = [prospect.relevance_reason];
  if (prospect.next_step) requirementParts.push(`Next: ${prospect.next_step}`);
  if (prospect.outreach_message) requirementParts.push(`Message: ${prospect.outreach_message}`);

  return {
    alreadyLinked: false,
    campaign,
    prospect,
    input: {
      fullName: overrides.fullName ?? businessName,
      companyName: overrides.companyName ?? businessName,
      roleTitle: overrides.roleTitle ?? 'Owner / Decision Maker',
      offerSlug: overrides.offerSlug ?? offer?.slug,
      source: overrides.source ?? source,
      channel: overrides.channel ?? channel,
      qualificationCategory: overrides.qualificationCategory ?? qualificationCategory,
      followUpDate: overrides.followUpDate
        ?? formatDateInTimeZone(prospect.next_follow_up_at, org?.timezone || 'Asia/Kolkata'),
      followUpReason: `outreach_${prospect.status}`,
      phone: overrides.phone ?? extractPhoneFromText(combinedText),
      email: overrides.email ?? null,
      city: overrides.city ?? inferredCity,
      sourceUrl: overrides.sourceUrl ?? extractFirstHttpsUrl(combinedText),
      requirement: overrides.requirement ?? requirementParts.join(' · ').slice(0, 1000),
    },
  };
}

export function linkOutreachProspectLead(
  database,
  organizationSlug,
  campaignId,
  prospectId,
  leadId,
  now = new Date(),
) {
  const campaign = getCampaign(database, organizationSlug, campaignId);
  const timestamp = now.toISOString();
  database.prepare(`
    UPDATE outreach_prospects
    SET lead_id = ?, updated_at = ?
    WHERE organization_id = ? AND campaign_id = ? AND id = ?
  `).run(leadId, timestamp, campaign.organization_id, campaign.id, prospectId);
}
