import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, test } from 'node:test';

import { provisionUser } from '../src/auth-service.js';
import { listCampaignOptions, listCampaigns, recordCampaignEffort } from '../src/campaign-service.js';
import { openDatabase, seedAcquisition } from '../src/database.js';
import { createGrowthServer } from '../src/production-server.js';

const config = {
  environment: 'test',
  production: false,
  publicOrigin: null,
  privateOrigin: null,
  sessionSecret: 'test-session-secret-with-more-than-32-characters',
  sessionHours: 8,
  secureCookies: false,
  trustProxy: false,
};

async function dispatch(server, { method = 'GET', url = '/', headers = {}, body = null } = {}) {
  const request = new PassThrough();
  request.method = method;
  request.url = url;
  request.socket = { remoteAddress: '127.0.0.1' };
  request.headers = { host: 'local.test', ...headers };
  if (body !== null) {
    request.headers['content-type'] = 'application/json';
    request.end(JSON.stringify(body));
  } else {
    request.end();
  }
  return new Promise((resolve, reject) => {
    const response = new EventEmitter();
    response.headers = {};
    response.statusCode = 200;
    response.setHeader = (name, value) => { response.headers[name.toLowerCase()] = value; };
    response.writeHead = (status, responseHeaders = {}) => {
      response.statusCode = status;
      for (const [name, value] of Object.entries(responseHeaders)) {
        response.setHeader(name, value);
      }
    };
    response.end = (payload = '') => {
      response.payload = String(payload);
      response.emit('finish');
      resolve(response);
    };
    Promise.resolve(server.listeners('request')[0](request, response)).catch(reject);
  });
}

async function loginCookie(server, database) {
  provisionUser(database, {
    organizationSlug: 'zenith-techsphere',
    username: 'founder-wip',
    password: 'Strong-test-password-123!',
    role: 'admin',
  });
  const loginRes = await dispatch(server, {
    method: 'POST',
    url: '/api/v1/auth/login',
    body: { username: 'founder-wip', password: 'Strong-test-password-123!' },
  });
  assert.equal(loginRes.statusCode, 200);
  const rawSetCookie = loginRes.headers['set-cookie'];
  const cookieHeader = Array.isArray(rawSetCookie)
    ? rawSetCookie.map((value) => value.split(';')[0]).join('; ')
    : rawSetCookie.split(';')[0];
  const body = JSON.parse(loginRes.payload);
  return { cookie: cookieHeader, csrf: body.csrfToken };
}

describe('Customizable WIP limit & parallel organic campaigns', () => {
  test('allows updating WIP limit via PATCH /ops/settings and enforces the new active ceiling', async () => {
    const database = openDatabase(':memory:');
    const server = createGrowthServer({ database, config });
    const { cookie, csrf } = await loginCookie(server, database);

    const initialRes = await dispatch(server, {
      url: '/api/v1/organizations/zenith-techsphere/ops',
      headers: { cookie },
    });
    assert.equal(initialRes.statusCode, 200);
    const initial = JSON.parse(initialRes.payload);
    assert.equal(initial.summary.wipLimit, 2);

    const invalidRes = await dispatch(server, {
      method: 'PATCH',
      url: '/api/v1/organizations/zenith-techsphere/ops/settings',
      headers: { cookie, 'x-csrf-token': csrf },
      body: { wipLimit: 0 },
    });
    assert.equal(invalidRes.statusCode, 400);

    const updateRes = await dispatch(server, {
      method: 'PATCH',
      url: '/api/v1/organizations/zenith-techsphere/ops/settings',
      headers: { cookie, 'x-csrf-token': csrf },
      body: { wipLimit: 3 },
    });
    assert.equal(updateRes.statusCode, 200);
    assert.equal(JSON.parse(updateRes.payload).summary.wipLimit, 3);

    const thirdActiveRes = await dispatch(server, {
      method: 'POST',
      url: '/api/v1/organizations/zenith-techsphere/ops/experiments',
      headers: { cookie, 'x-csrf-token': csrf },
      body: {
        code: 'devto_blogs',
        title: 'Dev.to & Community Tech Blogs',
        slotState: 'active',
        hypothesis: 'Technical deep-dives convert developer readers to Prune checkouts.',
        successMetric: '500 qualified readers & 3 sales',
      },
    });
    assert.equal(thirdActiveRes.statusCode, 201);
    const afterThird = JSON.parse(thirdActiveRes.payload);
    assert.equal(afterThird.summary.activeCount, 3);

    const fourthBlockedRes = await dispatch(server, {
      method: 'POST',
      url: '/api/v1/organizations/zenith-techsphere/ops/experiments',
      headers: { cookie, 'x-csrf-token': csrf },
      body: {
        code: 'fourth_bet',
        title: 'Fourth Parallel Bet',
        slotState: 'active',
        hypothesis: 'Should respect new limit of 3.',
        successMetric: 'N/A',
      },
    });
    assert.equal(fourthBlockedRes.statusCode, 400);
    database.close();
  });

  test('seeds parallel organic campaigns and active product options, and creates new organic campaigns via API', async () => {
    const database = openDatabase(':memory:');
    const seeded = listCampaigns(database, 'zenith-techsphere');
    const organicIds = new Set(seeded.filter((c) => c.type === 'organic').map((c) => c.id));
    assert.ok(organicIds.has('campaign_workflow_assessment_organic'));
    assert.ok(organicIds.has('campaign_nainshee_linkedin_trust'));
    assert.ok(organicIds.has('campaign_up_pharmacy_lucknow'));
    assert.ok(organicIds.has('campaign_community_tech_blogs'));

    const options = listCampaignOptions(database, 'zenith-techsphere');
    const offerSlugs = new Set(options.offers.map((o) => o.slug));
    assert.ok(offerSlugs.has('whatsapp-crm-workflow'));
    assert.ok(offerSlugs.has('axiom-research'));
    assert.ok(offerSlugs.has('up-pharmacy-compliance'));
    assert.ok(offerSlugs.has('prune-macos'));
    assert.ok(offerSlugs.has('homoeonote'));
    assert.ok(options.channels.every((c) => c.classification !== 'paid'));

    const server = createGrowthServer({ database, config });
    const { cookie, csrf } = await loginCookie(server, database);

    const listRes = await dispatch(server, {
      url: '/api/v1/organizations/zenith-techsphere/campaigns',
      headers: { cookie },
    });
    assert.equal(listRes.statusCode, 200);
    const listBody = JSON.parse(listRes.payload);
    assert.ok(listBody.options.offers.length >= 5);

    const createRes = await dispatch(server, {
      method: 'POST',
      url: '/api/v1/organizations/zenith-techsphere/campaigns',
      headers: { cookie, 'x-csrf-token': csrf },
      body: {
        name: 'HomoeoNote — Clinic Pilot Wave 1',
        offerSlug: 'homoeonote',
        funnelId: 'funnel_homoeonote_v1',
        acquisitionChannelCode: 'direct_outreach',
        status: 'active',
        utmSource: 'clinic_outreach',
        utmCampaign: 'homoeonote_pilot_w1',
        landingPage: 'https://zenith-techsphere.com/',
        startDate: '2026-12-30',
        objective: 'Onboard 5 homoeopathy clinics onto HomoeoNote.',
        audience: 'Independent clinic practitioners managing case histories on paper.',
      },
    });
    assert.equal(createRes.statusCode, 201);
    const created = JSON.parse(createRes.payload);
    assert.ok(created.id);

    const detailRes = await dispatch(server, {
      url: `/api/v1/organizations/zenith-techsphere/campaigns/${created.id}`,
      headers: { cookie },
    });
    assert.equal(detailRes.statusCode, 200);
    const detail = JSON.parse(detailRes.payload);
    assert.equal(detail.campaign.name, 'HomoeoNote — Clinic Pilot Wave 1');
    database.close();
  });

  test('logs team activities and combines ops gates, campaign effort, and manual logs in unified feed', async () => {
    const database = openDatabase(':memory:');
    const server = createGrowthServer({ database, config });
    const { cookie, csrf } = await loginCookie(server, database);

    // Seeded items should not flood the timeline before human actions occur
    const initialRes = await dispatch(server, {
      url: '/api/v1/organizations/zenith-techsphere/ops',
      headers: { cookie },
    });
    assert.equal(initialRes.statusCode, 200);
    assert.equal(JSON.parse(initialRes.payload).activities.length, 0);

    // Validation check on invalid category
    const badRes = await dispatch(server, {
      method: 'POST',
      url: '/api/v1/organizations/zenith-techsphere/ops/activities',
      headers: { cookie, 'x-csrf-token': csrf },
      body: {
        activityDate: '2026-12-30',
        actor: 'Nainshee',
        category: 'invalid_area',
        summary: 'Bad category test',
      },
    });
    assert.equal(badRes.statusCode, 400);

    // Record a manual team activity
    const postRes = await dispatch(server, {
      method: 'POST',
      url: '/api/v1/organizations/zenith-techsphere/ops/activities',
      headers: { cookie, 'x-csrf-token': csrf },
      body: {
        activityDate: '2026-12-30',
        actor: 'Nainshee',
        category: 'linkedin_community',
        initiativeCode: 'axiom',
        minutesSpent: 35,
        summary: 'Replied to Virat on SPSS/AMOS research workflow & commented on 5 scholar posts',
        outcome: 'Warm conversation continuing',
      },
    });
    assert.equal(postRes.statusCode, 201);

    // Log campaign effort and flip a compliance gate owner
    recordCampaignEffort(database, 'zenith-techsphere', 'campaign_nainshee_linkedin_trust', {
      activityType: 'community_commenting',
      minutesSpent: 20,
      person: 'Nainshee',
      notes: 'Natural replies on research threads',
    });
    const patchGateRes = await dispatch(server, {
      method: 'PATCH',
      url: '/api/v1/organizations/zenith-techsphere/ops/compliance/ops_comp_apple_bank',
      headers: { cookie, 'x-csrf-token': csrf },
      body: { owner: 'Arpan' },
    });
    assert.equal(patchGateRes.statusCode, 200);

    const combined = JSON.parse(patchGateRes.payload).activities;
    const sources = new Set(combined.map((item) => item.source));
    assert.ok(sources.has('team_log'));
    assert.ok(sources.has('campaign_effort'));
    assert.ok(sources.has('ops_gate'));
    const teamEntry = combined.find((item) => item.source === 'team_log');
    assert.equal(teamEntry.actor, 'Nainshee');
    assert.equal(teamEntry.minutesSpent, 35);
    database.close();
  });

  test('routes / to ops and /budget/ to budget, persists handover note, and rolls manual warm DM leads into dailyFocus', async () => {
    const database = openDatabase(':memory:');
    const server = createGrowthServer({ database, config });
    const { cookie, csrf } = await loginCookie(server, database);

    const rootPage = await dispatch(server, { url: '/', headers: { cookie } });
    assert.equal(rootPage.statusCode, 200);
    assert.match(rootPage.payload, /Company Command/);
    assert.match(rootPage.payload, /id="handover-card"/);
    assert.match(rootPage.payload, /id="handover-display"/);
    assert.match(rootPage.payload, /id="handover-edit-btn"/);

    const budgetPage = await dispatch(server, { url: '/budget/', headers: { cookie } });
    assert.equal(budgetPage.statusCode, 200);
    assert.match(budgetPage.payload, /Acquisition budget/);

    const handoverRes = await dispatch(server, {
      method: 'PATCH',
      url: '/api/v1/organizations/zenith-techsphere/ops/settings',
      headers: { cookie, 'x-csrf-token': csrf },
      body: { handoverNote: 'Follow up Virat DM on SPSS/AMOS & verify Razorpay UPI.' },
    });
    assert.equal(handoverRes.statusCode, 200);
    const handoverOverview = JSON.parse(handoverRes.payload);
    assert.equal(handoverOverview.summary.wipLimit, 2);
    assert.equal(handoverOverview.summary.handoverNote, 'Follow up Virat DM on SPSS/AMOS & verify Razorpay UPI.');
    assert.equal(handoverOverview.summary.handoverUpdatedBy, 'founder-wip');
    const handoverActivity = handoverOverview.activities.find((item) => item.source === 'ops_handover');
    assert.ok(handoverActivity);
    assert.equal(handoverActivity.summary, 'Updated pinned session handover');
    assert.equal(handoverActivity.details, 'Follow up Virat DM on SPSS/AMOS & verify Razorpay UPI.');
    assert.equal(
      handoverActivity.activityDate,
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(handoverOverview.summary.handoverUpdatedAt)),
    );

    const badPhoneRes = await dispatch(server, {
      method: 'POST',
      url: '/api/v1/organizations/zenith-techsphere/leads',
      headers: { cookie, 'x-csrf-token': csrf },
      body: {
        fullName: 'Virat Kumar Pandey',
        offerSlug: 'axiom-research',
        phone: '9876543210',
        requirement: 'Research paper citation workflow via SPSS/AMOS',
      },
    });
    assert.equal(badPhoneRes.statusCode, 400);

    const todayDate = handoverOverview.summary.todayDate;
    const warmLeadRes = await dispatch(server, {
      method: 'POST',
      url: '/api/v1/organizations/zenith-techsphere/leads',
      headers: { cookie, 'x-csrf-token': csrf },
      body: {
        fullName: 'Virat Kumar Pandey',
        companyName: 'Research Scholar',
        offerSlug: 'axiom-research',
        source: 'linkedin',
        channel: 'linkedin_dm',
        qualificationCategory: 'high_intent',
        followUpDate: todayDate,
        sourceUrl: 'https://www.linkedin.com/in/example-virat',
        requirement: 'Wants App Store link for offline research workflow with SPSS/AMOS.',
      },
    });
    assert.equal(warmLeadRes.statusCode, 201);
    const createdLead = JSON.parse(warmLeadRes.payload);
    assert.equal(createdLead.fullName, 'Virat Kumar Pandey');

    const opsAfterLead = JSON.parse((await dispatch(server, {
      url: '/api/v1/organizations/zenith-techsphere/ops',
      headers: { cookie },
    })).payload);
    assert.ok(opsAfterLead.dailyFocus.some((item) => item.kind === 'lead_followup' && item.title.includes('Virat Kumar Pandey')));
    assert.ok(opsAfterLead.activities.some((item) => item.source === 'crm_lead' && item.summary.includes('Virat Kumar Pandey')));

    const favSvg = await dispatch(server, { url: '/favicon.svg' });
    assert.equal(favSvg.statusCode, 200);
    assert.match(favSvg.headers['content-type'], /image\/svg\+xml/);
    const favPng = await dispatch(server, { url: '/favicon-32x32.png' });
    assert.equal(favPng.statusCode, 200);
    assert.match(favPng.headers['content-type'], /image\/png/);

    // Re-seeding an existing DB (e.g. production restart) must keep active product offers & funnels active.
    seedAcquisition(database);
    const pharmaLeadRes = await dispatch(server, {
      method: 'POST',
      url: '/api/v1/organizations/zenith-techsphere/leads',
      headers: { cookie, 'x-csrf-token': csrf },
      body: {
        fullName: 'Anuj Medicals',
        companyName: 'Anuj Medicals',
        offerSlug: 'up-pharmacy-compliance',
        source: 'organic',
        channel: 'whatsapp',
        qualificationCategory: 'qualified',
        followUpDate: todayDate,
        phone: '+917398951960',
        city: 'Lucknow',
        requirement: 'Sent /pharma/?s=anuj WhatsApp preview and received auto-reply.',
      },
    });
    assert.equal(pharmaLeadRes.statusCode, 201);

    const topbarCss = await dispatch(server, { url: '/topbar.css', headers: { cookie } });
    assert.equal(topbarCss.statusCode, 200);
    assert.match(topbarCss.headers['content-type'], /text\/css/);

    const pharmaCampaignId = 'campaign_up_pharmacy_lucknow';
    const prospectRes = await dispatch(server, {
      method: 'POST',
      url: `/api/v1/organizations/zenith-techsphere/campaigns/${pharmaCampaignId}/outreach`,
      headers: { cookie, 'x-csrf-token': csrf },
      body: {
        prospectBusiness: 'Gomti Medicals (Lucknow)',
        relevanceReason: '4.8-star retail chemist with no Google Maps website.',
        source: 'Google Maps Lucknow',
        outreachMessage: 'Preview: https://zenith-techsphere.com/pharma/?s=gomti-medicals | Pay: https://rzp.io/rzp/1Bpx06iL',
        nextStep: 'WhatsApp 093367 12613 with /pharma/?s=gomti-medicals',
        nextFollowUpAt: `${todayDate}T10:30:00+05:30`,
      },
    });
    assert.equal(prospectRes.statusCode, 201);
    const prospect = JSON.parse(prospectRes.payload);

    const promoteRes = await dispatch(server, {
      method: 'POST',
      url: `/api/v1/organizations/zenith-techsphere/campaigns/${pharmaCampaignId}/outreach/${prospect.id}/lead`,
      headers: { cookie, 'x-csrf-token': csrf },
      body: {},
    });
    assert.equal(promoteRes.statusCode, 201);
    const promoted = JSON.parse(promoteRes.payload);
    assert.equal(promoted.alreadyLinked, false);
    assert.equal(promoted.lead.fullName, 'Gomti Medicals');

    const promoteRepeat = await dispatch(server, {
      method: 'POST',
      url: `/api/v1/organizations/zenith-techsphere/campaigns/${pharmaCampaignId}/outreach/${prospect.id}/lead`,
      headers: { cookie, 'x-csrf-token': csrf },
      body: {},
    });
    assert.equal(promoteRepeat.statusCode, 200);
    assert.equal(JSON.parse(promoteRepeat.payload).alreadyLinked, true);

    const campaignDetailAfterPromote = JSON.parse((await dispatch(server, {
      url: `/api/v1/organizations/zenith-techsphere/campaigns/${pharmaCampaignId}`,
      headers: { cookie },
    })).payload);
    const linkedOutreach = campaignDetailAfterPromote.outreach.find((item) => item.id === prospect.id);
    assert.equal(linkedOutreach.lead_id, promoted.leadId);
    assert.equal(linkedOutreach.lead_reference, promoted.lead.reference);

    const opsDeepLink = JSON.parse((await dispatch(server, {
      url: '/api/v1/organizations/zenith-techsphere/ops',
      headers: { cookie },
    })).payload);
    assert.ok(opsDeepLink.dailyFocus.some((item) => item.linkHref === `/crm/?lead=${encodeURIComponent(promoted.leadId)}`));
    const slot2Exp = opsDeepLink.experiments.find((exp) => exp.code === 'exp-007');
    assert.equal(slot2Exp?.offerSlug, 'up-pharmacy-compliance');
    assert.equal(slot2Exp?.campaignId, pharmaCampaignId);

    database.close();
  });
});
