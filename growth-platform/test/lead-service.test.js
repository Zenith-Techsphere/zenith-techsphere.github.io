import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { openDatabase } from '../src/database.js';
import {
  LeadValidationError,
  captureLead,
  listLeads,
} from '../src/lead-service.js';

function createDatabase() {
  return openDatabase(':memory:', {
    now: new Date('2026-09-17T00:00:00.000Z'),
  });
}

function validSubmission(overrides = {}) {
  return {
    organizationSlug: 'zenith-techsphere',
    offerSlug: 'whatsapp-crm-workflow',
    formVersion: 'whatsapp-crm-v1',
    contact: {
      fullName: 'Asha Rao',
      email: 'ASHA@example.com',
      phone: '+91 98765 43210',
      companyName: 'Rao Services',
      roleTitle: 'Founder',
      preferredChannel: 'whatsapp',
    },
    qualificationAnswers: {
      enquiryVolume: '30-100',
      currentSystem: 'spreadsheet',
    },
    attribution: {
      landingPage: 'https://zenith-techsphere.com/solutions/whatsapp-crm-workflow/',
      referrer: 'https://www.google.com/',
      utmSource: 'google',
      utmMedium: 'cpc',
      utmCampaign: 'in_whatsapp_crm_search_202609',
      gclid: 'test-gclid',
      selfReportedSource: 'Google search',
    },
    consents: {
      dataProcessing: { granted: true, textVersion: 'lead-processing-v1' },
      whatsapp: { granted: true, textVersion: 'whatsapp-enquiry-v1' },
    },
    ...overrides,
  };
}

describe('lead capture', () => {
  it('stores a tenant-scoped lead, original attribution, consents, task, and outbox events', () => {
    const database = createDatabase();
    const result = captureLead(database, validSubmission(), {
      idempotencyKey: 'lead-test-0001',
      now: new Date('2026-09-17T02:00:00.000Z'),
    });

    assert.equal(result.duplicate, false);
    assert.equal(result.stage, 'new');
    assert.equal(result.qualificationStatus, 'pending_review');
    assert.equal(result.firstResponseDueAt, '2026-09-17T02:05:00.000Z');

    const lead = database.prepare('SELECT * FROM leads WHERE id = ?').get(result.leadId);
    const snapshot = database.prepare(
      'SELECT * FROM lead_capture_snapshots WHERE lead_id = ?',
    ).get(result.leadId);
    const consents = database.prepare(
      'SELECT channel, status FROM consents WHERE lead_id = ? ORDER BY channel',
    ).all(result.leadId);
    const followUp = database.prepare(
      'SELECT * FROM follow_ups WHERE lead_id = ?',
    ).get(result.leadId);
    const outbox = database.prepare(
      'SELECT event_type FROM outbox_events WHERE aggregate_id = ? ORDER BY event_type',
    ).all(result.leadId);

    assert.equal(lead.organization_id, 'org_zenith');
    assert.equal(snapshot.utm_source, 'google');
    assert.equal(snapshot.gclid, 'test-gclid');
    assert.deepEqual(consents.map((consent) => ({ ...consent })), [
      { channel: 'data_processing', status: 'granted' },
      { channel: 'whatsapp', status: 'granted' },
    ]);
    assert.equal(followUp.reason, 'first_response');
    assert.deepEqual(outbox.map((event) => event.event_type), [
      'lead.email_acknowledgement.requested',
      'lead.owner_notification.requested',
      'lead.submitted',
      'lead.whatsapp_acknowledgement.requested',
    ]);
    database.close();
  });

  it('returns the original lead for a repeated idempotency key', () => {
    const database = createDatabase();
    const first = captureLead(database, validSubmission(), {
      idempotencyKey: 'lead-test-0002',
    });
    const second = captureLead(database, validSubmission(), {
      idempotencyKey: 'lead-test-0002',
    });

    assert.equal(second.duplicate, true);
    assert.equal(second.leadId, first.leadId);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leads').get().count, 1);
    database.close();
  });

  it('reuses an exact contact while preserving separate buying-cycle leads', () => {
    const database = createDatabase();
    captureLead(database, validSubmission(), { idempotencyKey: 'lead-test-0003' });
    captureLead(database, validSubmission({ offerSlug: 'mvp-launch-sprint' }), {
      idempotencyKey: 'lead-test-0004',
    });

    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contacts').get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leads').get().count, 2);
    database.close();
  });

  it('does not queue WhatsApp acknowledgement without explicit opt-in', () => {
    const database = createDatabase();
    const input = validSubmission({
      consents: {
        dataProcessing: { granted: true, textVersion: 'lead-processing-v1' },
        whatsapp: { granted: false, textVersion: 'whatsapp-enquiry-v1' },
      },
    });
    const result = captureLead(database, input, {
      idempotencyKey: 'lead-test-0005',
    });

    const whatsappEvents = database.prepare(`
      SELECT COUNT(*) AS count FROM outbox_events
      WHERE aggregate_id = ? AND event_type = 'lead.whatsapp_acknowledgement.requested'
    `).get(result.leadId);
    assert.equal(whatsappEvents.count, 0);
    database.close();
  });

  it('rejects submissions without data-processing consent', () => {
    const database = createDatabase();
    const input = validSubmission({
      consents: {
        dataProcessing: { granted: false, textVersion: 'lead-processing-v1' },
        whatsapp: { granted: false, textVersion: 'whatsapp-enquiry-v1' },
      },
    });

    assert.throws(
      () => captureLead(database, input, { idempotencyKey: 'lead-test-0006' }),
      LeadValidationError,
    );
    database.close();
  });

  it('lists captured leads with offer, stage, and attribution', () => {
    const database = createDatabase();
    captureLead(database, validSubmission(), { idempotencyKey: 'lead-test-0007' });
    const leads = listLeads(database, 'zenith-techsphere');

    assert.equal(leads.length, 1);
    assert.equal(leads[0].offerName, 'WhatsApp-to-CRM Revenue Workflow');
    assert.equal(leads[0].stageCode, 'new');
    assert.equal(leads[0].attribution.utmSource, 'google');
    database.close();
  });
});
