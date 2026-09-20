import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { openDatabase } from '../src/database.js';
import { seedDemoLeads } from '../src/demo-seed.js';
import {
  AcquisitionConflictError,
  AcquisitionNotFoundError,
  AcquisitionValidationError,
  captureAcquisitionLead,
  getAcquisitionLeadDetail,
  listAcquisitionLeads,
  moveAcquisitionLeadStage,
} from '../src/acquisition-service.js';

function createDatabase() {
  return openDatabase(':memory:', { now: new Date('2026-09-18T00:00:00.000Z') });
}

function submission(overrides = {}) {
  const base = {
    organizationSlug: 'zenith-techsphere',
    offerSlug: 'whatsapp-crm-workflow',
    formVersion: 'whatsapp-crm-assessment-v1',
    honeypot: '',
    contact: {
      fullName: 'Asha Rao', email: 'asha@example.com', phone: '+919876543210',
      companyName: 'Rao Distribution', city: 'Lucknow', roleTitle: 'Founder',
      preferredChannel: 'whatsapp',
    },
    qualificationAnswers: {
      industry: 'Distribution', teamSize: '21-50', enquiryVolume: '500-plus',
      currentProcesses: ['whatsapp', 'phone-calls', 'excel-sheets'],
      problems: ['leads-not-followed-up', 'slow-response', 'no-attribution'],
      requirement: 'Create one visible sales pipeline with assigned follow-ups and source reporting.',
      buyingReadiness: 'actively-looking', budgetBand: '200000-plus',
    },
    attribution: {
      landingPage: 'https://example.test/solutions/whatsapp-crm-workflow/?utm_source=google',
      referrer: 'https://www.google.com/', utmSource: 'google', utmMedium: 'cpc',
      utmCampaign: 'workflow_search', utmContent: 'lost_leads', gclid: 'g-test-1',
      selfReportedSource: 'Google',
      firstTouch: {
        landingPage: 'https://example.test/solutions/whatsapp-crm-workflow/?utm_source=linkedin',
        referrer: 'https://www.linkedin.com/', utmSource: 'linkedin',
        utmMedium: 'paid-social', utmCampaign: 'workflow_founders',
        linkedinClickId: 'li-first-touch-1',
        firstSeenAt: '2026-09-17T10:00:00.000Z',
      },
    },
    consents: {
      dataProcessing: { granted: true, textVersion: 'workflow-data-processing-v1' },
      communication: { granted: true, textVersion: 'workflow-enquiry-response-v1' },
      whatsapp: { granted: true, textVersion: 'workflow-whatsapp-response-v1' },
    },
  };
  return {
    ...base,
    ...overrides,
    contact: { ...base.contact, ...(overrides.contact ?? {}) },
    qualificationAnswers: {
      ...base.qualificationAnswers,
      ...(overrides.qualificationAnswers ?? {}),
    },
    attribution: { ...base.attribution, ...(overrides.attribution ?? {}) },
    consents: { ...base.consents, ...(overrides.consents ?? {}) },
  };
}

function capture(database, input = submission(), key = 'assessment-test-0001') {
  return captureAcquisitionLead(database, input, {
    idempotencyKey: key,
    now: new Date('2026-09-18T04:30:00.000Z'),
  });
}

describe('Increment 2 acquisition funnel', () => {
  it('accepts a valid lead without exposing the internal identifier', () => {
    const database = createDatabase();
    const result = capture(database);
    assert.match(result.reference, /^ZGA-[A-F0-9]{10}$/);
    assert.deepEqual(Object.keys(result).sort(), ['duplicate', 'received', 'reference']);
    const lead = listAcquisitionLeads(database, 'zenith-techsphere')[0];
    assert.equal(lead.qualificationCategory, 'high_intent');
    assert.equal(lead.source, 'google');
    assert.equal(lead.followUp.openCount, 3);
    database.close();
  });

  it('rejects missing required fields and malformed phone or email values', () => {
    const database = createDatabase();
    assert.throws(
      () => capture(database, submission({ contact: { companyName: '' } }), 'assessment-invalid-1'),
      AcquisitionValidationError,
    );
    assert.throws(
      () => capture(database, submission({ contact: { phone: '98765' } }), 'assessment-invalid-2'),
      AcquisitionValidationError,
    );
    assert.throws(
      () => capture(database, submission({ contact: { email: 'not-an-email' } }), 'assessment-invalid-3'),
      AcquisitionValidationError,
    );
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leads').get().count, 0);
    database.close();
  });

  it('keeps first-touch and current UTM attribution intact through pipeline movement', () => {
    const database = createDatabase();
    capture(database);
    const lead = listAcquisitionLeads(database, 'zenith-techsphere')[0];
    moveAcquisitionLeadStage(
      database, 'zenith-techsphere', lead.id,
      { stageCode: 'reviewing', reason: 'Manual review started' },
      'test-user', new Date('2026-09-18T05:00:00.000Z'),
    );
    const detail = getAcquisitionLeadDetail(database, 'zenith-techsphere', lead.id);
    assert.equal(detail.attribution.utmSource, 'google');
    assert.equal(detail.attribution.utmCampaign, 'workflow_search');
    assert.equal(detail.attribution.utmContent, 'lost_leads');
    assert.equal(detail.attribution.firstTouch.utmSource, 'linkedin');
    assert.equal(detail.attribution.firstTouch.linkedinClickId, 'li-first-touch-1');
    assert.equal(detail.attribution.firstTouch.firstSeenAt, '2026-09-17T10:00:00.000Z');
    database.close();
  });

  it('records communication consents separately and never infers WhatsApp opt-in', () => {
    const database = createDatabase();
    const input = submission({
      contact: { preferredChannel: 'phone' },
      consents: { whatsapp: { granted: false, textVersion: 'workflow-whatsapp-response-v1' } },
    });
    capture(database, input);
    const channels = database.prepare('SELECT channel FROM consents ORDER BY channel').all()
      .map((row) => row.channel);
    const events = database.prepare('SELECT event_type FROM outbox_events ORDER BY event_type').all()
      .map((row) => row.event_type);
    assert.deepEqual(channels, ['data_processing', 'email_phone']);
    assert.equal(events.includes('lead.whatsapp_acknowledgement.draft_created'), false);
    assert.throws(
      () => capture(database, submission({
        consents: { whatsapp: { granted: false, textVersion: 'workflow-whatsapp-response-v1' } },
      }), 'assessment-no-wa-2'),
      AcquisitionValidationError,
    );
    database.close();
  });

  it('replays identical submissions but rejects reuse for a different payload', () => {
    const database = createDatabase();
    const first = capture(database);
    const replay = capture(database);
    assert.deepEqual(replay, { reference: first.reference, duplicate: true });
    assert.throws(
      () => capture(database, submission({ contact: { fullName: 'Different Person' } })),
      AcquisitionConflictError,
    );
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leads').get().count, 1);
    database.close();
  });

  it('keeps low-fit leads for review and creates only the review follow-up', () => {
    const database = createDatabase();
    capture(database, submission({
      contact: { preferredChannel: 'phone' },
      qualificationAnswers: {
        teamSize: '1-5', enquiryVolume: 'under-30', currentProcesses: ['phone-calls'],
        problems: ['customer-details-scattered'], buyingReadiness: 'exploring',
        budgetBand: 'below-25000',
      },
      consents: { whatsapp: { granted: false, textVersion: null } },
    }));
    const lead = listAcquisitionLeads(database, 'zenith-techsphere')[0];
    assert.equal(lead.qualificationCategory, 'low_fit');
    assert.equal(lead.followUp.openCount, 1);
    assert.equal(database.prepare('SELECT reason FROM follow_ups').get().reason, 'review_lead');
    database.close();
  });

  it('takes qualification thresholds from the active database rule set', () => {
    const database = createDatabase();
    const stored = database.prepare(`
      SELECT id, rules_json FROM qualification_rule_sets WHERE status = 'active'
    `).get();
    const rules = JSON.parse(stored.rules_json);
    rules.thresholds = { potentialFit: 1, qualified: 2, highIntent: 3 };
    database.prepare('UPDATE qualification_rule_sets SET rules_json = ? WHERE id = ?')
      .run(JSON.stringify(rules), stored.id);
    capture(database, submission({
      contact: { preferredChannel: 'phone' },
      qualificationAnswers: {
        teamSize: '1-5', enquiryVolume: 'under-30', currentProcesses: ['phone-calls'],
        problems: ['customer-details-scattered'], buyingReadiness: 'exploring',
        budgetBand: 'below-25000',
      },
      consents: { whatsapp: { granted: false, textVersion: null } },
    }));
    assert.equal(
      listAcquisitionLeads(database, 'zenith-techsphere')[0].qualificationCategory,
      'high_intent',
    );
    database.close();
  });

  it('writes an auditable pipeline history and enforces tenant scope', () => {
    const database = createDatabase();
    capture(database);
    const lead = listAcquisitionLeads(database, 'zenith-techsphere')[0];
    moveAcquisitionLeadStage(
      database, 'zenith-techsphere', lead.id,
      { stageCode: 'qualified', reason: 'Fit confirmed' }, 'sales-owner',
      new Date('2026-09-18T05:00:00.000Z'),
    );
    const detail = getAcquisitionLeadDetail(database, 'zenith-techsphere', lead.id);
    assert.equal(detail.pipeline.code, 'qualified');
    assert.equal(detail.stageHistory.length, 2);
    assert.equal(detail.stageHistory[0].actor, 'sales-owner');
    assert.equal(detail.stageHistory[0].reason, 'Fit confirmed');
    assert.throws(
      () => getAcquisitionLeadDetail(database, 'another-organization', lead.id),
      AcquisitionNotFoundError,
    );
    assert.throws(
      () => moveAcquisitionLeadStage(
        database, 'zenith-techsphere', lead.id, { stageCode: 'contacted' }, 'sales-owner',
      ),
      AcquisitionValidationError,
    );
    database.close();
  });

  it('creates draft-only automation events and never changes budget or ad spend', () => {
    const database = createDatabase();
    capture(database);
    const events = database.prepare('SELECT event_type, status, attempts FROM outbox_events').all();
    assert.equal(events.length, 4);
    assert.equal(events.every((event) => event.status === 'pending' && event.attempts === 0), true);
    assert.equal(events.every((event) => !/\.sent$|\.requested$/.test(event.event_type)), true);
    assert.equal(database.prepare('SELECT monthly_budget_minor FROM budget_settings').get().monthly_budget_minor, 0);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM ad_spend_daily').get().count, 0);
    database.close();
  });

  it('seeds five idempotent and clearly labelled synthetic demo leads', () => {
    const database = createDatabase();
    seedDemoLeads(database);
    seedDemoLeads(database);
    const leads = listAcquisitionLeads(database, 'zenith-techsphere');
    assert.equal(leads.length, 5);
    assert.equal(leads.every((lead) => lead.fullName.startsWith('[DEMO]')), true);
    assert.equal(leads.every((lead) => lead.companyName.startsWith('[DEMO]')), true);
    assert.equal(new Set(leads.map((lead) => lead.qualificationCategory)).size >= 3, true);
    database.close();
  });
});
