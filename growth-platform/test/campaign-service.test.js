import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { captureAcquisitionLead, moveAcquisitionLeadStage } from '../src/acquisition-service.js';
import {
  CampaignConflictError,
  CampaignNotFoundError,
  CampaignValidationError,
  buildTrackedLink,
  changeContentAssetStatus,
  changeOutreachStatus,
  createOrganicCampaign,
  createOutreachProspect,
  getCampaignDetail,
  recordCampaignEffort,
  recordDistribution,
  updateDistributionMetrics,
} from '../src/campaign-service.js';
import { openDatabase } from '../src/database.js';

const CAMPAIGN_ID = 'campaign_workflow_assessment_organic';
const ASSET_ID = 'asset_founder_leads_disappear';

function createDatabase() {
  return openDatabase(':memory:', { now: new Date('2026-09-18T00:00:00.000Z') });
}

function organicLead(attribution) {
  return {
    organizationSlug: 'zenith-techsphere', offerSlug: 'whatsapp-crm-workflow',
    formVersion: 'whatsapp-crm-assessment-v1', honeypot: '',
    contact: {
      fullName: 'Organic Lead', email: 'organic@example.com', phone: '+919811111111',
      companyName: 'Organic Example Pvt Ltd', city: 'Pune', roleTitle: 'Owner',
      preferredChannel: 'phone',
    },
    qualificationAnswers: {
      industry: 'Business services', teamSize: '21-50', enquiryVolume: '101-500',
      currentProcesses: ['whatsapp', 'phone-calls', 'excel-sheets'],
      problems: ['leads-not-followed-up', 'slow-response', 'no-clear-pipeline'],
      requirement: 'Create a single enquiry pipeline with ownership, next actions and source reporting.',
      buyingReadiness: 'actively-looking', budgetBand: '75000-200000',
    },
    attribution,
    consents: {
      dataProcessing: { granted: true, textVersion: 'workflow-data-processing-v1' },
      communication: { granted: true, textVersion: 'workflow-enquiry-response-v1' },
      whatsapp: { granted: false, textVersion: null },
    },
  };
}

function approveAndPublish(database, assetId = ASSET_ID) {
  changeContentAssetStatus(
    database, 'zenith-techsphere', CAMPAIGN_ID, assetId,
    { status: 'approved', notes: 'Editorial review complete' }, 'founder',
    new Date('2026-09-20T05:00:00.000Z'),
  );
  changeContentAssetStatus(
    database, 'zenith-techsphere', CAMPAIGN_ID, assetId,
    { status: 'published', notes: 'Published manually' }, 'founder',
    new Date('2026-09-21T05:00:00.000Z'),
  );
}

describe('Increment 3 organic campaign operations', () => {
  it('creates an organic campaign with zero media budget and zero actual spend', () => {
    const database = createDatabase();
    const result = createOrganicCampaign(database, 'zenith-techsphere', {
      name: 'Test organic campaign', offerSlug: 'whatsapp-crm-workflow',
      funnelId: 'funnel_whatsapp_crm_v1', acquisitionChannelCode: 'community',
      objective: 'Generate relevant workflow conversations.',
      audience: 'Local business owners', startDate: '2026-11-01', endDate: '2026-11-30',
      landingPage: '/solutions/whatsapp-crm-workflow/', utmSource: 'facebook',
      utmCampaign: 'test_organic_campaign', status: 'draft',
    });
    assert.equal(result.campaignType, 'organic');
    assert.equal(result.mediaBudgetMinor, 0);
    assert.equal(result.actualMediaSpendMinor, 0);
    const stored = database.prepare('SELECT * FROM campaigns WHERE id = ?').get(result.id);
    assert.equal(stored.planned_budget_minor, 0);
    assert.equal(stored.actual_media_spend_minor, 0);
    assert.throws(
      () => createOrganicCampaign(database, 'zenith-techsphere', {
        name: 'Invalid paid channel', offerSlug: 'whatsapp-crm-workflow',
        funnelId: 'funnel_whatsapp_crm_v1', acquisitionChannelCode: 'paid_social',
        objective: 'Invalid', audience: 'Invalid', startDate: '2026-11-01',
        landingPage: '/solutions/whatsapp-crm-workflow/', utmSource: 'facebook',
        utmCampaign: 'invalid_paid_channel',
      }),
      CampaignValidationError,
    );
    database.close();
  });

  it('seeds the Client Zero campaign, publishable assets, and 30-day plan without results', () => {
    const database = createDatabase();
    const detail = getCampaignDetail(database, 'zenith-techsphere', CAMPAIGN_ID);
    assert.equal(detail.campaign.name, 'Zenith Business Automation — Workflow Assessment');
    assert.equal(detail.campaign.type, 'organic');
    assert.equal(detail.campaign.mediaBudgetMinor, 0);
    assert.equal(detail.campaign.actualMediaSpendMinor, 0);
    assert.equal(detail.assets.length, 14);
    assert.equal(detail.plan.length, 16);
    assert.equal(detail.assets.every((asset) => asset.status === 'draft'), true);
    assert.equal(detail.assets.every((asset) => asset.body.length > 100), true);
    assert.deepEqual(
      {
        leads: detail.campaign.metrics.leads,
        visits: detail.campaign.metrics.landingPageVisits,
        revenue: detail.campaign.metrics.attributableRevenueMinor,
      },
      { leads: 0, visits: 0, revenue: 0 },
    );
    database.close();
  });

  it('generates constrained UTM links and enforces content ownership', () => {
    const database = createDatabase();
    const link = buildTrackedLink(database, 'zenith-techsphere', CAMPAIGN_ID, {
      assetId: ASSET_ID, source: 'facebook', medium: 'community',
    });
    const url = new URL(link.link, 'https://zenith.example');
    assert.equal(url.pathname, '/solutions/whatsapp-crm-workflow/');
    assert.equal(url.searchParams.get('utm_source'), 'facebook');
    assert.equal(url.searchParams.get('utm_medium'), 'community');
    assert.equal(url.searchParams.get('utm_campaign'), 'workflow_assessment');
    assert.equal(url.searchParams.get('utm_content'), 'leads-disappear-after-whatsapp');
    assert.throws(
      () => buildTrackedLink(database, 'zenith-techsphere', CAMPAIGN_ID, {
        assetId: ASSET_ID, source: 'facebook', medium: 'paid_social',
      }),
      CampaignValidationError,
    );
    const otherCampaign = createOrganicCampaign(database, 'zenith-techsphere', {
      name: 'Separate ownership test', offerSlug: 'whatsapp-crm-workflow',
      funnelId: 'funnel_whatsapp_crm_v1', acquisitionChannelCode: 'organic_social',
      objective: 'Ownership boundary', audience: 'Test audience', startDate: '2026-12-01',
      landingPage: '/solutions/whatsapp-crm-workflow/', utmSource: 'linkedin',
      utmCampaign: 'separate_ownership_test',
    });
    assert.throws(
      () => buildTrackedLink(database, 'zenith-techsphere', otherCampaign.id, {
        assetId: ASSET_ID, source: 'linkedin', medium: 'organic_social',
      }),
      CampaignNotFoundError,
    );
    assert.throws(
      () => getCampaignDetail(database, 'wrong-tenant', CAMPAIGN_ID),
      CampaignNotFoundError,
    );
    database.close();
  });

  it('requires manual publication before recording distribution and keeps its audit history', () => {
    const database = createDatabase();
    assert.throws(
      () => recordDistribution(database, 'zenith-techsphere', CAMPAIGN_ID, {
        assetId: ASSET_ID, platform: 'LinkedIn', source: 'linkedin',
        channelCode: 'organic_social', distributionType: 'founder_post',
      }, 'founder'),
      CampaignConflictError,
    );
    approveAndPublish(database);
    const distribution = recordDistribution(database, 'zenith-techsphere', CAMPAIGN_ID, {
      assetId: ASSET_ID, platform: 'LinkedIn', source: 'linkedin',
      channelCode: 'organic_social', distributionType: 'founder_post',
      publicationUrl: 'https://linkedin.example/posts/manual-1', accountProfile: 'Founder',
      impressions: 120, engagements: 8, clicks: 4, landingPageVisits: 3,
    }, 'founder', new Date('2026-09-21T06:00:00.000Z'));
    assert.match(distribution.trackingToken, /^zd-/);
    assert.match(distribution.utmLink, /zg_distribution=zd-/);
    updateDistributionMetrics(
      database, 'zenith-techsphere', CAMPAIGN_ID, distribution.id,
      { impressions: 180, engagements: 12, clicks: 7, landingPageVisits: 5, notes: 'Manual update' },
    );
    const detail = getCampaignDetail(database, 'zenith-techsphere', CAMPAIGN_ID);
    const asset = detail.assets.find((item) => item.id === ASSET_ID);
    assert.equal(asset.status, 'published');
    assert.equal(asset.statusHistory.length, 3);
    assert.equal(detail.campaign.metrics.distributions, 1);
    assert.equal(detail.campaign.metrics.landingPageVisits, 5);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM outbox_events').get().count, 0);
    database.close();
  });

  it('attributes an organic lead to campaign, channel, content and distribution immutably', () => {
    const database = createDatabase();
    approveAndPublish(database);
    const distribution = recordDistribution(database, 'zenith-techsphere', CAMPAIGN_ID, {
      assetId: ASSET_ID, platform: 'LinkedIn', source: 'linkedin',
      channelCode: 'organic_social', distributionType: 'founder_post',
      publicationUrl: 'https://linkedin.example/posts/manual-2',
    }, 'founder');
    const url = new URL(distribution.utmLink, 'https://zenith.example');
    const attribution = {
      landingPage: 'https://zenith.example/solutions/whatsapp-crm-workflow/',
      referrer: null,
      firstTouch: {
        landingPage: url.toString(), utmSource: 'linkedin', utmMedium: 'organic_social',
        utmCampaign: 'workflow_assessment', utmContent: 'leads-disappear-after-whatsapp',
        distributionToken: distribution.trackingToken,
        firstSeenAt: '2026-09-21T06:30:00.000Z',
      },
    };
    captureAcquisitionLead(database, organicLead(attribution), {
      idempotencyKey: 'organic-attribution-0001', now: new Date('2026-09-21T07:00:00.000Z'),
    });
    const detail = getCampaignDetail(database, 'zenith-techsphere', CAMPAIGN_ID);
    assert.equal(detail.leads.length, 1);
    assert.equal(detail.leads[0].acquisition_channel_code, 'organic_social');
    assert.equal(detail.leads[0].content_title, 'What happens after an enquiry enters WhatsApp?');
    const snapshot = database.prepare('SELECT * FROM lead_capture_snapshots').get();
    assert.equal(snapshot.campaign_id, CAMPAIGN_ID);
    assert.equal(snapshot.content_asset_id, ASSET_ID);
    assert.equal(snapshot.distribution_activity_id, distribution.id);
    assert.equal(snapshot.distribution_token, distribution.trackingToken);
    changeContentAssetStatus(
      database, 'zenith-techsphere', CAMPAIGN_ID, ASSET_ID,
      { status: 'retired', notes: 'Campaign rotation' }, 'founder',
    );
    const preserved = database.prepare('SELECT * FROM lead_capture_snapshots').get();
    assert.equal(preserved.campaign_id, CAMPAIGN_ID);
    assert.equal(preserved.distribution_activity_id, distribution.id);
    assert.match(preserved.first_touch_json, /organic_social/);
    database.close();
  });

  it('calculates campaign funnel outcomes from the existing pipeline history', () => {
    const database = createDatabase();
    const link = buildTrackedLink(database, 'zenith-techsphere', CAMPAIGN_ID, {
      assetId: ASSET_ID, source: 'linkedin', medium: 'organic_social',
    });
    const url = new URL(link.link, 'https://zenith.example');
    captureAcquisitionLead(database, organicLead({
      landingPage: url.toString(), utmSource: 'linkedin', utmMedium: 'organic_social',
      utmCampaign: 'workflow_assessment', utmContent: 'leads-disappear-after-whatsapp',
      firstTouch: { landingPage: url.toString(), utmSource: 'linkedin', utmMedium: 'organic_social', firstSeenAt: '2026-09-21T06:00:00.000Z' },
    }), { idempotencyKey: 'organic-funnel-0001', now: new Date('2026-09-21T07:00:00.000Z') });
    const leadId = database.prepare('SELECT id FROM leads').get().id;
    for (const [index, stageCode] of ['discovery_scheduled', 'proposal', 'won'].entries()) {
      moveAcquisitionLeadStage(
        database, 'zenith-techsphere', leadId, { stageCode, reason: 'Test progression' },
        'sales-owner', new Date(Date.UTC(2026, 8, 22 + index, 8, 0, 0)),
      );
    }
    const metrics = getCampaignDetail(database, 'zenith-techsphere', CAMPAIGN_ID).campaign.metrics;
    assert.equal(metrics.leads, 1);
    assert.equal(metrics.qualifiedLeads, 1);
    assert.equal(metrics.meetings, 1);
    assert.equal(metrics.proposals, 1);
    assert.equal(metrics.wins, 1);
    database.close();
  });

  it('tracks lightweight effort and deliberate outreach without messages or spend mutation', () => {
    const database = createDatabase();
    recordCampaignEffort(database, 'zenith-techsphere', CAMPAIGN_ID, {
      activityType: 'content_writing', minutesSpent: 45, person: 'Founder',
      notes: 'Drafted LinkedIn post',
    });
    const prospect = createOutreachProspect(database, 'zenith-techsphere', CAMPAIGN_ID, {
      prospectBusiness: 'Example Services', relevanceReason: 'Uses WhatsApp for enquiries',
      source: 'existing_network', actor: 'founder',
    });
    for (const status of ['reviewed', 'contacted', 'responded', 'qualified']) {
      changeOutreachStatus(
        database, 'zenith-techsphere', CAMPAIGN_ID, prospect.id,
        { status, notes: `Manually moved to ${status}` }, 'founder',
      );
    }
    const detail = getCampaignDetail(database, 'zenith-techsphere', CAMPAIGN_ID);
    assert.equal(detail.campaign.metrics.effortMinutes, 45);
    assert.equal(detail.outreach[0].status, 'qualified');
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM outreach_status_history').get().count, 5);
    assert.equal(database.prepare('SELECT monthly_budget_minor FROM budget_settings').get().monthly_budget_minor, 0);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM ad_spend_daily').get().count, 0);
    assert.equal(database.prepare('SELECT actual_media_spend_minor FROM campaigns WHERE id = ?').get(CAMPAIGN_ID).actual_media_spend_minor, 0);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM outbox_events').get().count, 0);
    database.close();
  });
});
