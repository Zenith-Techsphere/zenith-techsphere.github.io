import { createHash, randomUUID } from 'node:crypto';

import {
  evaluateQualification,
  loadActiveQualificationRules,
} from './qualification-service.js';
import {
  deriveAcquisitionChannel,
  resolveCampaignAttribution,
} from './campaign-service.js';
import { recordLeadAnalyticsEvents } from './analytics-service.js';

export class AcquisitionNotFoundError extends Error {}
export class AcquisitionConflictError extends Error {}
export class AcquisitionValidationError extends Error {}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PATTERN = /^\+[1-9]\d{7,14}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

const TEAM_SIZES = new Set(['1-5', '6-20', '21-50', '51-100', '100-plus']);
const ENQUIRY_VOLUMES = new Set(['under-30', '30-100', '101-500', '500-plus']);
const CURRENT_PROCESSES = new Set([
  'whatsapp', 'phone-calls', 'excel-sheets', 'crm', 'website-forms',
  'meta-leads', 'google-ads', 'other',
]);
const PROBLEMS = new Set([
  'leads-not-followed-up', 'customer-details-scattered', 'no-clear-pipeline',
  'manual-reminders', 'slow-response', 'difficult-reporting', 'no-attribution',
  'repetitive-manual-work', 'other',
]);
const BUYING_READINESS = new Set([
  'exploring', 'planning-1-3-months', 'actively-looking',
  'existing-system-improvement',
]);
const BUDGET_BANDS = new Set([
  'below-25000', '25000-75000', '75000-200000', '200000-plus', 'not-sure',
]);

function cleanOptionalText(value, maximumLength, field = 'text field') {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new AcquisitionValidationError(`${field} must be a string`);
  }
  const cleaned = value.trim();
  if (cleaned.length > maximumLength) {
    throw new AcquisitionValidationError(`${field} exceeds ${maximumLength} characters`);
  }
  return cleaned || null;
}

function requireText(value, field, maximumLength) {
  const cleaned = cleanOptionalText(value, maximumLength, field);
  if (!cleaned) throw new AcquisitionValidationError(`${field} is required`);
  return cleaned;
}

function requireEnum(value, field, allowed) {
  const cleaned = requireText(value, field, 100);
  if (!allowed.has(cleaned)) {
    throw new AcquisitionValidationError(`${field} is invalid`);
  }
  return cleaned;
}

function requireStringArray(value, field, allowed, maximumItems = 12) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AcquisitionValidationError(`${field} must contain at least one selection`);
  }
  if (value.length > maximumItems) {
    throw new AcquisitionValidationError(`${field} has too many selections`);
  }
  const unique = [...new Set(value.map((item) => requireText(item, field, 100)))];
  if (unique.some((item) => !allowed.has(item))) {
    throw new AcquisitionValidationError(`${field} contains an invalid selection`);
  }
  return unique;
}

function normalizeEmail(value) {
  const email = cleanOptionalText(value, 254, 'contact.email');
  if (!email) return null;
  const normalized = email.toLowerCase();
  if (!EMAIL_PATTERN.test(normalized)) {
    throw new AcquisitionValidationError('contact.email must be valid');
  }
  return { original: email, normalized };
}

function normalizePhone(value) {
  const phone = requireText(value, 'contact.phone', 24);
  const normalized = phone.replace(/[\s()-]/g, '');
  if (!E164_PATTERN.test(normalized)) {
    throw new AcquisitionValidationError(
      'contact.phone must use E.164 format, for example +919876543210',
    );
  }
  return { original: phone, normalized };
}

function ensurePlainObject(value, field) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new AcquisitionValidationError(`${field} must be an object`);
  }
  return value;
}

function deriveTrafficSource(attribution) {
  const source = (attribution.utmSource ?? '').toLowerCase();
  if (['facebook', 'instagram', 'meta'].includes(source)) return 'meta';
  if (source === 'google') return 'google';
  if (source === 'linkedin') return 'linkedin';
  if (source.includes('referral') || source.includes('partner')) return 'referral';
  if (source) return 'organic';

  const referrer = (attribution.referrer ?? '').toLowerCase();
  if (referrer.includes('google.')) return 'organic';
  if (referrer.includes('facebook.') || referrer.includes('instagram.')) return 'meta';
  if (referrer.includes('linkedin.')) return 'linkedin';
  if (referrer) return 'referral';
  return 'direct';
}

function validateAttribution(rawAttribution) {
  const attribution = ensurePlainObject(rawAttribution, 'attribution');
  const firstTouch = ensurePlainObject(attribution.firstTouch, 'attribution.firstTouch');
  const landingPage = requireText(
    attribution.landingPage,
    'attribution.landingPage',
    1000,
  );
  const normalized = {
    landingPage,
    referrer: cleanOptionalText(attribution.referrer, 1000, 'attribution.referrer'),
    utmSource: cleanOptionalText(attribution.utmSource, 200, 'attribution.utmSource'),
    utmMedium: cleanOptionalText(attribution.utmMedium, 200, 'attribution.utmMedium'),
    utmCampaign: cleanOptionalText(attribution.utmCampaign, 300, 'attribution.utmCampaign'),
    utmTerm: cleanOptionalText(attribution.utmTerm, 300, 'attribution.utmTerm'),
    utmContent: cleanOptionalText(attribution.utmContent, 300, 'attribution.utmContent'),
    fbclid: cleanOptionalText(attribution.fbclid, 500, 'attribution.fbclid'),
    gclid: cleanOptionalText(attribution.gclid, 500, 'attribution.gclid'),
    gbraid: cleanOptionalText(attribution.gbraid, 500, 'attribution.gbraid'),
    wbraid: cleanOptionalText(attribution.wbraid, 500, 'attribution.wbraid'),
    linkedinClickId: cleanOptionalText(
      attribution.linkedinClickId,
      500,
      'attribution.linkedinClickId',
    ),
    selfReportedSource: cleanOptionalText(
      attribution.selfReportedSource,
      300,
      'attribution.selfReportedSource',
    ),
    distributionToken: cleanOptionalText(
      attribution.distributionToken,
      120,
      'attribution.distributionToken',
    ),
  };

  return {
    ...normalized,
    trafficSource: deriveTrafficSource(normalized),
    firstTouch: {
      landingPage: cleanOptionalText(
        firstTouch.landingPage,
        1000,
        'attribution.firstTouch.landingPage',
      ) ?? landingPage,
      referrer: cleanOptionalText(
        firstTouch.referrer,
        1000,
        'attribution.firstTouch.referrer',
      ) ?? normalized.referrer,
      utmSource: cleanOptionalText(
        firstTouch.utmSource,
        200,
        'attribution.firstTouch.utmSource',
      ) ?? normalized.utmSource,
      utmMedium: cleanOptionalText(
        firstTouch.utmMedium,
        200,
        'attribution.firstTouch.utmMedium',
      ) ?? normalized.utmMedium,
      utmCampaign: cleanOptionalText(
        firstTouch.utmCampaign,
        300,
        'attribution.firstTouch.utmCampaign',
      ) ?? normalized.utmCampaign,
      utmTerm: cleanOptionalText(
        firstTouch.utmTerm,
        300,
        'attribution.firstTouch.utmTerm',
      ) ?? normalized.utmTerm,
      utmContent: cleanOptionalText(
        firstTouch.utmContent,
        300,
        'attribution.firstTouch.utmContent',
      ) ?? normalized.utmContent,
      fbclid: cleanOptionalText(
        firstTouch.fbclid,
        500,
        'attribution.firstTouch.fbclid',
      ) ?? normalized.fbclid,
      gclid: cleanOptionalText(
        firstTouch.gclid,
        500,
        'attribution.firstTouch.gclid',
      ) ?? normalized.gclid,
      gbraid: cleanOptionalText(
        firstTouch.gbraid,
        500,
        'attribution.firstTouch.gbraid',
      ) ?? normalized.gbraid,
      wbraid: cleanOptionalText(
        firstTouch.wbraid,
        500,
        'attribution.firstTouch.wbraid',
      ) ?? normalized.wbraid,
      linkedinClickId: cleanOptionalText(
        firstTouch.linkedinClickId,
        500,
        'attribution.firstTouch.linkedinClickId',
      ) ?? normalized.linkedinClickId,
      distributionToken: cleanOptionalText(
        firstTouch.distributionToken,
        120,
        'attribution.firstTouch.distributionToken',
      ) ?? normalized.distributionToken,
      firstSeenAt: cleanOptionalText(
        firstTouch.firstSeenAt,
        40,
        'attribution.firstTouch.firstSeenAt',
      ),
    },
  };
}

function validateSubmission(input, idempotencyKey) {
  if (!IDEMPOTENCY_PATTERN.test(idempotencyKey ?? '')) {
    throw new AcquisitionValidationError(
      'Idempotency-Key must be 8–128 characters using letters, numbers, dot, underscore, colon, or hyphen',
    );
  }

  const contact = ensurePlainObject(input?.contact, 'contact');
  const qualification = ensurePlainObject(
    input?.qualificationAnswers,
    'qualificationAnswers',
  );
  const consents = ensurePlainObject(input?.consents, 'consents');
  const dataProcessing = ensurePlainObject(
    consents.dataProcessing,
    'consents.dataProcessing',
  );
  const legacyCommunication = ensurePlainObject(consents.communication, 'consents.communication');
  const phoneConsent = ensurePlainObject(consents.phone, 'consents.phone');
  const emailConsent = ensurePlainObject(consents.email, 'consents.email');
  const whatsapp = ensurePlainObject(consents.whatsapp, 'consents.whatsapp');
  if (dataProcessing.granted !== true) {
    throw new AcquisitionValidationError('data-processing consent is required');
  }
  const legacyConsent = consents.phone === undefined && legacyCommunication.granted === true;
  if (!legacyConsent && phoneConsent.granted !== true) {
    throw new AcquisitionValidationError('phone communication consent is required');
  }

  const email = normalizeEmail(contact.email);
  const phone = normalizePhone(contact.phone);
  const preferredChannel = cleanOptionalText(
    contact.preferredChannel,
    20,
    'contact.preferredChannel',
  ) ?? 'phone';
  if (!['email', 'whatsapp', 'phone'].includes(preferredChannel)) {
    throw new AcquisitionValidationError('contact.preferredChannel is invalid');
  }
  if (preferredChannel === 'email' && !email) {
    throw new AcquisitionValidationError('contact.email is required for the email channel');
  }
  if (preferredChannel === 'email' && !legacyConsent && emailConsent.granted !== true) {
    throw new AcquisitionValidationError('email consent is required when email is preferred');
  }
  if (!legacyConsent && emailConsent.granted === true && !email) {
    throw new AcquisitionValidationError('contact.email is required when email consent is granted');
  }
  if (preferredChannel === 'whatsapp' && whatsapp.granted !== true) {
    throw new AcquisitionValidationError(
      'explicit WhatsApp consent is required when WhatsApp is preferred',
    );
  }

  const currentProcesses = requireStringArray(
    qualification.currentProcesses,
    'qualificationAnswers.currentProcesses',
    CURRENT_PROCESSES,
  );
  const problems = requireStringArray(
    qualification.problems,
    'qualificationAnswers.problems',
    PROBLEMS,
  );

  return {
    organizationSlug: requireText(input.organizationSlug, 'organizationSlug', 80),
    offerSlug: requireText(input.offerSlug, 'offerSlug', 80),
    formVersion: requireText(input.formVersion, 'formVersion', 80),
    honeypot: cleanOptionalText(input.honeypot, 200, 'honeypot'),
    isTest: input.isTest === true,
    contact: {
      fullName: requireText(contact.fullName, 'contact.fullName', 160),
      email,
      phone,
      companyName: requireText(contact.companyName, 'contact.companyName', 200),
      city: requireText(contact.city, 'contact.city', 120),
      roleTitle: cleanOptionalText(contact.roleTitle, 160, 'contact.roleTitle'),
      preferredChannel,
    },
    qualificationAnswers: {
      industry: requireText(qualification.industry, 'qualificationAnswers.industry', 160),
      teamSize: requireEnum(
        qualification.teamSize,
        'qualificationAnswers.teamSize',
        TEAM_SIZES,
      ),
      enquiryVolume: requireEnum(
        qualification.enquiryVolume,
        'qualificationAnswers.enquiryVolume',
        ENQUIRY_VOLUMES,
      ),
      currentProcesses,
      otherCurrentProcess: currentProcesses.includes('other')
        ? requireText(
          qualification.otherCurrentProcess,
          'qualificationAnswers.otherCurrentProcess',
          300,
        )
        : null,
      problems,
      otherProblem: problems.includes('other')
        ? requireText(
          qualification.otherProblem,
          'qualificationAnswers.otherProblem',
          500,
        )
        : null,
      requirement: requireText(
        qualification.requirement,
        'qualificationAnswers.requirement',
        2000,
      ),
      buyingReadiness: requireEnum(
        qualification.buyingReadiness,
        'qualificationAnswers.buyingReadiness',
        BUYING_READINESS,
      ),
      budgetBand: requireEnum(
        qualification.budgetBand,
        'qualificationAnswers.budgetBand',
        BUDGET_BANDS,
      ),
    },
    attribution: validateAttribution(input.attribution),
    consents: {
      dataProcessing: {
        granted: true,
        textVersion: requireText(
          dataProcessing.textVersion,
          'consents.dataProcessing.textVersion',
          80,
        ),
      },
      phone: {
        granted: true,
        textVersion: requireText(
          legacyConsent ? legacyCommunication.textVersion : phoneConsent.textVersion,
          legacyConsent ? 'consents.communication.textVersion' : 'consents.phone.textVersion', 80,
        ),
      },
      email: {
        granted: legacyConsent ? Boolean(email) : emailConsent.granted === true,
        textVersion: (legacyConsent ? Boolean(email) : emailConsent.granted === true)
          ? requireText(legacyConsent ? legacyCommunication.textVersion : emailConsent.textVersion,
            legacyConsent ? 'consents.communication.textVersion' : 'consents.email.textVersion', 80)
          : cleanOptionalText(emailConsent.textVersion, 80, 'consents.email.textVersion'),
      },
      legacyCommunication: legacyConsent,
      whatsapp: {
        granted: whatsapp.granted === true,
        textVersion: whatsapp.granted === true
          ? requireText(
            whatsapp.textVersion,
            'consents.whatsapp.textVersion',
            80,
          )
          : cleanOptionalText(
            whatsapp.textVersion,
            80,
            'consents.whatsapp.textVersion',
          ),
      },
    },
  };
}

function findContact(database, organizationId, emailNormalized, phoneE164) {
  if (emailNormalized) {
    const byEmail = database.prepare(`
      SELECT id FROM contacts
      WHERE organization_id = ? AND email_normalized = ?
    `).get(organizationId, emailNormalized);
    if (byEmail) return byEmail;
  }
  if (phoneE164) {
    return database.prepare(`
      SELECT id FROM contacts
      WHERE organization_id = ? AND phone_e164 = ?
    `).get(organizationId, phoneE164);
  }
  return null;
}

function payloadHash(input) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

function createPublicReference() {
  return `ZGA-${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`;
}

function getDuplicate(database, organizationId, idempotencyKey, hash) {
  const duplicate = database.prepare(`
    SELECT l.public_reference, s.payload_hash
    FROM lead_capture_snapshots s
    JOIN leads l ON l.id = s.lead_id AND l.organization_id = s.organization_id
    WHERE s.organization_id = ? AND s.idempotency_key = ?
  `).get(organizationId, idempotencyKey);
  if (!duplicate) return null;
  if (duplicate.payload_hash && duplicate.payload_hash !== hash) {
    throw new AcquisitionConflictError(
      'idempotency key was already used for another payload',
    );
  }
  return { reference: duplicate.public_reference, duplicate: true };
}

function createFollowUp(database, organizationId, leadId, reason, dueAt, createdAt) {
  database.prepare(`
    INSERT INTO follow_ups (
      id, organization_id, lead_id, due_at, status, reason, created_at
    ) VALUES (?, ?, ?, ?, 'open', ?, ?)
  `).run(randomUUID(), organizationId, leadId, dueAt, reason, createdAt);
}

function parseJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function captureAcquisitionLead(
  database,
  rawInput,
  { idempotencyKey, now = new Date() },
) {
  const input = validateSubmission(rawInput, idempotencyKey);
  if (input.honeypot) {
    throw new AcquisitionValidationError('submission could not be accepted');
  }

  const timestamp = now.toISOString();
  const hash = payloadHash(input);
  const organization = database.prepare(`
    SELECT id FROM organizations WHERE slug = ?
  `).get(input.organizationSlug);
  if (!organization) throw new AcquisitionNotFoundError('organization not found');

  const duplicate = getDuplicate(database, organization.id, idempotencyKey, hash);
  if (duplicate) return duplicate;

  const offer = database.prepare(`
    SELECT o.id, f.id AS funnel_id
    FROM offers o
    JOIN funnels f
      ON f.organization_id = o.organization_id
      AND f.offer_id = o.id
      AND f.status = 'active'
    WHERE o.organization_id = ? AND o.slug = ? AND o.status = 'active'
  `).get(organization.id, input.offerSlug);
  if (!offer) throw new AcquisitionNotFoundError('active offer or funnel not found');

  const creditedAttribution = input.attribution.firstTouch.utmCampaign
    ? input.attribution.firstTouch
    : input.attribution;
  const campaignAttribution = resolveCampaignAttribution(
    database,
    organization.id,
    creditedAttribution,
  );
  const acquisitionChannel = deriveAcquisitionChannel(creditedAttribution);

  const newStage = database.prepare(`
    SELECT id FROM pipeline_stages
    WHERE organization_id = ? AND code = 'new' AND is_active = 1
  `).get(organization.id);
  if (!newStage) throw new AcquisitionNotFoundError('new pipeline stage not found');

  const qualification = evaluateQualification(
    loadActiveQualificationRules(database, organization.id, offer.id),
    input.qualificationAnswers,
  );
  const legacyStatus = ['qualified', 'high_intent'].includes(qualification.category)
    ? 'qualified'
    : 'pending_review';

  database.exec('BEGIN IMMEDIATE;');
  try {
    const replay = getDuplicate(database, organization.id, idempotencyKey, hash);
    if (replay) {
      database.exec('COMMIT;');
      return replay;
    }

    const existingContact = findContact(
      database,
      organization.id,
      input.contact.email?.normalized,
      input.contact.phone.normalized,
    );
    const contactId = existingContact?.id ?? randomUUID();
    if (!existingContact) {
      database.prepare(`
        INSERT INTO contacts (
          id, organization_id, full_name, email, email_normalized, phone,
          phone_e164, company_name, role_title, preferred_channel, created_at,
          updated_at, city
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        contactId,
        organization.id,
        input.contact.fullName,
        input.contact.email?.original ?? null,
        input.contact.email?.normalized ?? null,
        input.contact.phone.original,
        input.contact.phone.normalized,
        input.contact.companyName,
        input.contact.roleTitle,
        input.contact.preferredChannel,
        timestamp,
        timestamp,
        input.contact.city,
      );
    }

    const leadId = randomUUID();
    const publicReference = createPublicReference();
    database.prepare(`
      INSERT INTO leads (
        id, organization_id, contact_id, offer_id, funnel_id, current_stage_id,
        score, qualification_status, qualification_reason, created_at, updated_at,
        public_reference, qualification_category, qualification_reasons_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      leadId,
      organization.id,
      contactId,
      offer.id,
      offer.funnel_id,
      newStage.id,
      qualification.score,
      legacyStatus,
      qualification.reasons.map((reason) => reason.reason).join('; '),
      timestamp,
      timestamp,
      publicReference,
      qualification.category,
      JSON.stringify(qualification.reasons),
    );

    const attribution = input.attribution;
    database.prepare(`
      INSERT INTO lead_capture_snapshots (
        id, organization_id, lead_id, idempotency_key, form_version, landing_page,
        referrer, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
        fbclid, gclid, gbraid, wbraid, linkedin_click_id, self_reported_source,
        qualification_answers_json, captured_at, traffic_source_code,
        first_touch_json, payload_hash, campaign_id, content_asset_id,
        distribution_activity_id, acquisition_channel_code, distribution_token, is_test
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(), organization.id, leadId, idempotencyKey, input.formVersion,
      attribution.landingPage, attribution.referrer, attribution.utmSource,
      attribution.utmMedium, attribution.utmCampaign, attribution.utmTerm,
      attribution.utmContent, attribution.fbclid, attribution.gclid,
      attribution.gbraid, attribution.wbraid, attribution.linkedinClickId,
      attribution.selfReportedSource, JSON.stringify(input.qualificationAnswers),
      timestamp, attribution.trafficSource, JSON.stringify(attribution.firstTouch), hash,
      campaignAttribution.campaignId, campaignAttribution.contentAssetId,
      campaignAttribution.distributionActivityId, acquisitionChannel,
      creditedAttribution.distributionToken, input.isTest ? 1 : 0,
    );

    const insertConsent = database.prepare(`
      INSERT INTO consents (
        id, organization_id, contact_id, lead_id, purpose, channel, status,
        text_version, source, granted_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertConsent.run(
      randomUUID(), organization.id, contactId, leadId,
      'process_workflow_assessment', 'data_processing', 'granted',
      input.consents.dataProcessing.textVersion, input.formVersion, timestamp, timestamp,
    );
    if (input.consents.legacyCommunication) {
      insertConsent.run(
        randomUUID(), organization.id, contactId, leadId,
        'workflow_assessment_follow_up', 'email_phone', 'granted',
        input.consents.phone.textVersion, input.formVersion, timestamp, timestamp,
      );
    } else {
      insertConsent.run(
        randomUUID(), organization.id, contactId, leadId,
        'workflow_assessment_follow_up', 'phone', 'granted',
        input.consents.phone.textVersion, input.formVersion, timestamp, timestamp,
      );
      if (input.consents.email.granted) {
        insertConsent.run(
          randomUUID(), organization.id, contactId, leadId,
          'workflow_assessment_follow_up', 'email', 'granted',
          input.consents.email.textVersion, input.formVersion, timestamp, timestamp,
        );
      }
    }
    if (input.consents.whatsapp.granted) {
      insertConsent.run(
        randomUUID(), organization.id, contactId, leadId,
        'workflow_assessment_follow_up', 'whatsapp', 'granted',
        input.consents.whatsapp.textVersion, input.formVersion, timestamp, timestamp,
      );
    }

    database.prepare(`
      INSERT INTO lead_stage_history (
        id, organization_id, lead_id, from_stage_id, to_stage_id, actor, reason,
        occurred_at
      ) VALUES (?, ?, ?, NULL, ?, 'public-form', 'Lead captured', ?)
    `).run(randomUUID(), organization.id, leadId, newStage.id, timestamp);

    database.prepare(`
      INSERT INTO activities (
        id, organization_id, lead_id, activity_type, actor, details_json, occurred_at
      ) VALUES (?, ?, ?, 'lead_submitted', 'public-form', ?, ?)
    `).run(
      randomUUID(),
      organization.id,
      leadId,
      JSON.stringify({
        offerSlug: input.offerSlug,
        formVersion: input.formVersion,
        qualificationCategory: qualification.category,
        qualificationScore: qualification.score,
      }),
      timestamp,
    );

    createFollowUp(
      database,
      organization.id,
      leadId,
      'review_lead',
      new Date(now.getTime() + 5 * 60 * 1000).toISOString(),
      timestamp,
    );
    if (['qualified', 'high_intent'].includes(qualification.category)) {
      createFollowUp(
        database,
        organization.id,
        leadId,
        'call_prospect',
        new Date(now.getTime() + 30 * 60 * 1000).toISOString(),
        timestamp,
      );
      createFollowUp(
        database,
        organization.id,
        leadId,
        'prepare_discovery_questions',
        new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
        timestamp,
      );
    }

    const insertOutbox = database.prepare(`
      INSERT INTO outbox_events (
        id, organization_id, aggregate_type, aggregate_id, event_type,
        payload_json, available_at, created_at
      ) VALUES (?, ?, 'lead', ?, ?, ?, ?, ?)
    `);
    const queueEvent = (eventType, payload) => insertOutbox.run(
      randomUUID(), organization.id, leadId, eventType, JSON.stringify(payload),
      timestamp, timestamp,
    );
    queueEvent('lead.submitted', { leadId, offerSlug: input.offerSlug });
    queueEvent('lead.owner_notification.queued', { leadId });
    if (input.contact.email && input.consents.email.granted) {
      queueEvent('lead.email_acknowledgement.draft_created', { leadId, contactId });
    }
    if (input.consents.whatsapp.granted) {
      queueEvent('lead.whatsapp_acknowledgement.draft_created', { leadId, contactId });
    }

    recordLeadAnalyticsEvents(database, organization.id, leadId, 'form_submitted');
    if (['qualified', 'high_intent'].includes(qualification.category)) {
      recordLeadAnalyticsEvents(database, organization.id, leadId, 'qualified_lead');
    }
    database.exec('COMMIT;');
    return { reference: publicReference, duplicate: false, received: true };
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}

export function listCrmOptions(database, organizationSlug) {
  const organization = database.prepare(`
    SELECT id FROM organizations WHERE slug = ?
  `).get(organizationSlug);
  if (!organization) throw new AcquisitionNotFoundError('organization not found');

  return {
    stages: database.prepare(`
      SELECT code, name FROM pipeline_stages
      WHERE organization_id = ? AND is_active = 1
      ORDER BY position
    `).all(organization.id).map((stage) => ({ ...stage })),
    qualifications: [
      { code: 'unreviewed', name: 'Unreviewed' },
      { code: 'low_fit', name: 'Low fit' },
      { code: 'potential_fit', name: 'Potential fit' },
      { code: 'qualified', name: 'Qualified' },
      { code: 'high_intent', name: 'High intent' },
    ],
    sources: database.prepare(`
      SELECT code, name FROM traffic_sources
      WHERE organization_id = ? ORDER BY name
    `).all(organization.id).map((source) => ({ ...source })),
    offers: database.prepare(`
      SELECT slug AS code, name FROM offers
      WHERE organization_id = ? ORDER BY name
    `).all(organization.id).map((offer) => ({ ...offer })),
  };
}

export function listAcquisitionLeads(database, organizationSlug, options = {}) {
  const limit = options.limit ?? 50;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new AcquisitionValidationError('limit must be between 1 and 100');
  }
  const organization = database.prepare(`
    SELECT id FROM organizations WHERE slug = ?
  `).get(organizationSlug);
  if (!organization) throw new AcquisitionNotFoundError('organization not found');

  const clauses = ['l.organization_id = ?'];
  const parameters = [organization.id];
  for (const [key, column] of [
    ['stage', 'ps.code'],
    ['qualification', 'l.qualification_category'],
    ['source', 's.traffic_source_code'],
    ['offer', 'o.slug'],
  ]) {
    if (!options[key]) continue;
    clauses.push(`${column} = ?`);
    parameters.push(requireText(options[key], key, 100));
  }
  parameters.push(limit);

  return database.prepare(`
    SELECT
      l.id, l.public_reference, l.created_at, l.qualification_category,
      c.full_name, c.email, c.phone_e164, c.company_name,
      o.slug AS offer_slug, o.name AS offer_name,
      ps.code AS stage_code, ps.name AS stage_name,
      s.traffic_source_code, s.utm_source, s.utm_medium, s.utm_campaign,
      s.acquisition_channel_code, s.campaign_id, s.content_asset_id, s.is_test,
      SUM(CASE WHEN f.status = 'open' THEN 1 ELSE 0 END) AS open_follow_up_count,
      MIN(CASE WHEN f.status = 'open' THEN f.due_at END) AS next_follow_up_at
    FROM leads l
    JOIN contacts c ON c.id = l.contact_id AND c.organization_id = l.organization_id
    JOIN offers o ON o.id = l.offer_id AND o.organization_id = l.organization_id
    JOIN pipeline_stages ps
      ON ps.id = l.current_stage_id AND ps.organization_id = l.organization_id
    JOIN lead_capture_snapshots s
      ON s.lead_id = l.id AND s.organization_id = l.organization_id
    LEFT JOIN follow_ups f
      ON f.lead_id = l.id AND f.organization_id = l.organization_id
    WHERE ${clauses.join(' AND ')}
    GROUP BY l.id, s.id
    ORDER BY l.created_at DESC
    LIMIT ?
  `).all(...parameters).map((lead) => ({
    id: lead.id,
    reference: lead.public_reference,
    createdAt: lead.created_at,
    qualificationCategory: lead.qualification_category,
    fullName: lead.full_name,
    email: lead.email,
    phoneE164: lead.phone_e164,
    companyName: lead.company_name,
    offerSlug: lead.offer_slug,
    offerName: lead.offer_name,
    stageCode: lead.stage_code,
    stageName: lead.stage_name,
    source: lead.traffic_source_code,
    acquisitionChannel: lead.acquisition_channel_code,
    campaignId: lead.campaign_id,
    contentAssetId: lead.content_asset_id,
    isTest: Boolean(lead.is_test),
    attribution: {
      utmSource: lead.utm_source,
      utmMedium: lead.utm_medium,
      utmCampaign: lead.utm_campaign,
    },
    followUp: {
      openCount: Number(lead.open_follow_up_count),
      nextDueAt: lead.next_follow_up_at,
    },
  }));
}

export function getAcquisitionLeadDetail(database, organizationSlug, leadId) {
  const lead = database.prepare(`
    SELECT
      l.*, c.full_name, c.email, c.phone_e164, c.company_name, c.city,
      c.role_title, c.preferred_channel, o.slug AS offer_slug,
      o.name AS offer_name, fn.name AS funnel_name, ps.code AS stage_code,
      ps.name AS stage_name, s.form_version, s.landing_page, s.referrer,
      s.traffic_source_code, s.utm_source, s.utm_medium, s.utm_campaign,
      s.utm_term, s.utm_content, s.fbclid, s.gclid, s.gbraid, s.wbraid,
      s.linkedin_click_id, s.self_reported_source, s.first_touch_json,
      s.qualification_answers_json, s.captured_at, s.acquisition_channel_code,
      s.distribution_token, s.is_test, campaign.id AS attributed_campaign_id,
      campaign.name AS attributed_campaign_name, asset.id AS attributed_asset_id,
      asset.title AS attributed_asset_title,
      distribution.id AS attributed_distribution_id,
      distribution.publication_url AS attributed_publication_url
    FROM leads l
    JOIN organizations org ON org.id = l.organization_id AND org.slug = ?
    JOIN contacts c ON c.id = l.contact_id AND c.organization_id = l.organization_id
    JOIN offers o ON o.id = l.offer_id AND o.organization_id = l.organization_id
    JOIN funnels fn ON fn.id = l.funnel_id AND fn.organization_id = l.organization_id
    JOIN pipeline_stages ps
      ON ps.id = l.current_stage_id AND ps.organization_id = l.organization_id
    JOIN lead_capture_snapshots s
      ON s.lead_id = l.id AND s.organization_id = l.organization_id
    LEFT JOIN campaigns campaign
      ON campaign.id = s.campaign_id AND campaign.organization_id = l.organization_id
    LEFT JOIN content_assets asset
      ON asset.id = s.content_asset_id AND asset.organization_id = l.organization_id
    LEFT JOIN distribution_activities distribution
      ON distribution.id = s.distribution_activity_id
      AND distribution.organization_id = l.organization_id
    WHERE l.id = ?
  `).get(organizationSlug, leadId);
  if (!lead) throw new AcquisitionNotFoundError('lead not found');

  const parameters = [lead.organization_id, lead.id];
  const consents = database.prepare(`
    SELECT purpose, channel, status, text_version, source, granted_at,
      withdrawn_at, created_at
    FROM consents
    WHERE organization_id = ? AND lead_id = ?
    ORDER BY created_at
  `).all(...parameters).map((consent) => ({ ...consent }));
  const activities = database.prepare(`
    SELECT activity_type, actor, details_json, occurred_at
    FROM activities
    WHERE organization_id = ? AND lead_id = ?
    ORDER BY occurred_at DESC
  `).all(...parameters).map((activity) => ({
    type: activity.activity_type,
    actor: activity.actor,
    details: parseJson(activity.details_json, {}),
    occurredAt: activity.occurred_at,
  }));
  const followUps = database.prepare(`
    SELECT id, due_at, status, reason, created_at, completed_at
    FROM follow_ups
    WHERE organization_id = ? AND lead_id = ?
    ORDER BY due_at
  `).all(...parameters).map((followUp) => ({ ...followUp }));
  const stageHistory = database.prepare(`
    SELECT history.actor, history.reason, history.occurred_at,
      previous.code AS from_code, previous.name AS from_name,
      next.code AS to_code, next.name AS to_name
    FROM lead_stage_history history
    LEFT JOIN pipeline_stages previous ON previous.id = history.from_stage_id
    JOIN pipeline_stages next ON next.id = history.to_stage_id
    WHERE history.organization_id = ? AND history.lead_id = ?
    ORDER BY history.occurred_at DESC
  `).all(...parameters).map((history) => ({ ...history }));
  const revenue = database.prepare(`
    SELECT id, amount_minor, currency, value_type, recognized_at, notes, created_at
    FROM campaign_revenue_attributions
    WHERE organization_id = ? AND lead_id = ? ORDER BY recognized_at DESC
  `).all(...parameters).map((item) => ({ ...item }));

  return {
    id: lead.id,
    reference: lead.public_reference,
    createdAt: lead.created_at,
    updatedAt: lead.updated_at,
    isTest: Boolean(lead.is_test),
    contact: {
      fullName: lead.full_name,
      email: lead.email,
      phoneE164: lead.phone_e164,
      companyName: lead.company_name,
      city: lead.city,
      roleTitle: lead.role_title,
      preferredChannel: lead.preferred_channel,
    },
    offer: { slug: lead.offer_slug, name: lead.offer_name },
    funnel: { name: lead.funnel_name },
    pipeline: { code: lead.stage_code, name: lead.stage_name },
    qualification: {
      score: lead.score,
      category: lead.qualification_category,
      reasons: parseJson(lead.qualification_reasons_json, []),
      answers: parseJson(lead.qualification_answers_json, {}),
    },
    attribution: {
      landingPage: lead.landing_page,
      referrer: lead.referrer,
      trafficSource: lead.traffic_source_code,
      utmSource: lead.utm_source,
      utmMedium: lead.utm_medium,
      utmCampaign: lead.utm_campaign,
      utmTerm: lead.utm_term,
      utmContent: lead.utm_content,
      fbclid: lead.fbclid,
      gclid: lead.gclid,
      gbraid: lead.gbraid,
      wbraid: lead.wbraid,
      linkedinClickId: lead.linkedin_click_id,
      selfReportedSource: lead.self_reported_source,
      acquisitionChannel: lead.acquisition_channel_code,
      distributionToken: lead.distribution_token,
      campaign: lead.attributed_campaign_id ? {
        id: lead.attributed_campaign_id,
        name: lead.attributed_campaign_name,
      } : null,
      contentAsset: lead.attributed_asset_id ? {
        id: lead.attributed_asset_id,
        title: lead.attributed_asset_title,
      } : null,
      distribution: lead.attributed_distribution_id ? {
        id: lead.attributed_distribution_id,
        publicationUrl: lead.attributed_publication_url,
      } : null,
      firstTouch: parseJson(lead.first_touch_json, {}),
      capturedAt: lead.captured_at,
      formVersion: lead.form_version,
    },
    consents,
    activities,
    followUps,
    stageHistory,
    revenue,
  };
}

export function moveAcquisitionLeadStage(
  database,
  organizationSlug,
  leadId,
  { stageCode, reason },
  actor,
  now = new Date(),
) {
  const targetCode = requireText(stageCode, 'stageCode', 100);
  const changeReason = cleanOptionalText(reason, 500, 'reason');
  const changedBy = requireText(actor, 'actor', 160);

  const lead = database.prepare(`
    SELECT l.organization_id, l.current_stage_id, current.code AS current_code
    FROM leads l
    JOIN organizations org ON org.id = l.organization_id AND org.slug = ?
    JOIN pipeline_stages current ON current.id = l.current_stage_id
    WHERE l.id = ?
  `).get(organizationSlug, leadId);
  if (!lead) throw new AcquisitionNotFoundError('lead not found');

  const target = database.prepare(`
    SELECT id, code, name, classification
    FROM pipeline_stages
    WHERE organization_id = ? AND code = ? AND is_active = 1
  `).get(lead.organization_id, targetCode);
  if (!target) throw new AcquisitionValidationError('target pipeline stage is invalid');
  if (target.id === lead.current_stage_id) {
    throw new AcquisitionValidationError('lead is already in the requested stage');
  }

  const timestamp = now.toISOString();
  const status = target.classification === 'won'
    ? 'won'
    : target.classification === 'lost'
      ? 'lost'
      : 'open';

  database.exec('BEGIN IMMEDIATE;');
  try {
    const result = database.prepare(`
      UPDATE leads
      SET current_stage_id = ?, status = ?, updated_at = ?
      WHERE organization_id = ? AND id = ? AND current_stage_id = ?
    `).run(
      target.id, status, timestamp, lead.organization_id, leadId, lead.current_stage_id,
    );
    if (result.changes !== 1) {
      throw new AcquisitionConflictError('lead stage changed concurrently');
    }
    database.prepare(`
      INSERT INTO lead_stage_history (
        id, organization_id, lead_id, from_stage_id, to_stage_id, actor, reason,
        occurred_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(), lead.organization_id, leadId, lead.current_stage_id, target.id,
      changedBy, changeReason, timestamp,
    );
    database.prepare(`
      INSERT INTO activities (
        id, organization_id, lead_id, activity_type, actor, details_json, occurred_at
      ) VALUES (?, ?, ?, 'pipeline_stage_changed', ?, ?, ?)
    `).run(
      randomUUID(),
      lead.organization_id,
      leadId,
      changedBy,
      JSON.stringify({ from: lead.current_code, to: target.code, reason: changeReason }),
      timestamp,
    );
    database.exec('COMMIT;');
    return { stageCode: target.code, stageName: target.name, updatedAt: timestamp };
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}

const MANUAL_LEAD_SOURCES = new Set(['linkedin', 'referral', 'organic', 'direct']);
const MANUAL_LEAD_CATEGORIES = new Set(['potential_fit', 'qualified', 'high_intent']);
const MANUAL_LEAD_CHANNELS = new Set(['linkedin_dm', 'whatsapp', 'phone', 'email', 'walk_in']);

export function createManualLead(database, organizationSlug, rawInput, actor = 'admin', now = new Date()) {
  const organization = database.prepare(`
    SELECT id FROM organizations WHERE slug = ?
  `).get(organizationSlug);
  if (!organization) throw new AcquisitionNotFoundError('organization not found');

  const fullName = requireText(rawInput?.fullName, 'fullName', 120);
  const companyName = cleanOptionalText(rawInput?.companyName, 160, 'companyName') ?? 'Direct / Individual';
  const roleTitle = cleanOptionalText(rawInput?.roleTitle, 120, 'roleTitle');
  const city = cleanOptionalText(rawInput?.city, 80, 'city');
  const email = normalizeEmail(rawInput?.email);
  const rawPhone = cleanOptionalText(rawInput?.phone, 24, 'phone');
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  const offerSlug = requireText(rawInput?.offerSlug, 'offerSlug', 100);
  const source = cleanOptionalText(rawInput?.source, 40, 'source') ?? 'linkedin';
  if (!MANUAL_LEAD_SOURCES.has(source)) {
    throw new AcquisitionValidationError('source is invalid');
  }
  const channel = cleanOptionalText(rawInput?.channel, 40, 'channel') ?? 'linkedin_dm';
  if (!MANUAL_LEAD_CHANNELS.has(channel)) {
    throw new AcquisitionValidationError('channel is invalid');
  }
  const qualificationCategory = cleanOptionalText(rawInput?.qualificationCategory, 40, 'qualificationCategory') ?? 'qualified';
  if (!MANUAL_LEAD_CATEGORIES.has(qualificationCategory)) {
    throw new AcquisitionValidationError('qualificationCategory is invalid');
  }
  const requirement = requireText(rawInput?.requirement, 'requirement', 1000);
  const followUpDate = cleanOptionalText(rawInput?.followUpDate, 20, 'followUpDate');
  if (followUpDate && !/^\d{4}-\d{2}-\d{2}$/.test(followUpDate)) {
    throw new AcquisitionValidationError('followUpDate must use YYYY-MM-DD format');
  }
  const followUpReason = cleanOptionalText(rawInput?.followUpReason, 120, 'followUpReason') ?? 'follow_up_warm_lead';
  const sourceUrl = cleanOptionalText(rawInput?.sourceUrl, 500, 'sourceUrl');

  const offer = database.prepare(`
    SELECT o.id, o.name, f.id AS funnel_id
    FROM offers o
    JOIN funnels f
      ON f.organization_id = o.organization_id
      AND f.offer_id = o.id
      AND f.status = 'active'
    WHERE o.organization_id = ? AND o.slug = ? AND o.status = 'active'
  `).get(organization.id, offerSlug);
  if (!offer) throw new AcquisitionNotFoundError('active offer or funnel not found');

  const newStage = database.prepare(`
    SELECT id FROM pipeline_stages
    WHERE organization_id = ? AND code = 'new' AND is_active = 1
  `).get(organization.id);
  if (!newStage) throw new AcquisitionNotFoundError('new pipeline stage not found');

  const timestamp = now.toISOString();
  const score = { potential_fit: 45, qualified: 70, high_intent: 90 }[qualificationCategory];
  const preferredChannel = ['email', 'whatsapp', 'phone'].includes(channel) ? channel : null;
  const dueAt = followUpDate
    ? new Date(`${followUpDate}T10:00:00+05:30`).toISOString()
    : new Date(now.getTime() + 60 * 60 * 1000).toISOString();

  database.exec('BEGIN IMMEDIATE;');
  try {
    const existingContact = findContact(
      database,
      organization.id,
      email?.normalized ?? null,
      phone?.normalized ?? null,
    );
    const contactId = existingContact?.id ?? randomUUID();
    if (!existingContact) {
      database.prepare(`
        INSERT INTO contacts (
          id, organization_id, full_name, email, email_normalized, phone,
          phone_e164, company_name, role_title, preferred_channel, created_at,
          updated_at, city
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        contactId,
        organization.id,
        fullName,
        email?.original ?? null,
        email?.normalized ?? null,
        phone?.original ?? null,
        phone?.normalized ?? null,
        companyName,
        roleTitle,
        preferredChannel,
        timestamp,
        timestamp,
        city,
      );
    }

    const leadId = randomUUID();
    const publicReference = createPublicReference();
    database.prepare(`
      INSERT INTO leads (
        id, organization_id, contact_id, offer_id, funnel_id, current_stage_id,
        score, qualification_status, qualification_reason, created_at, updated_at,
        public_reference, qualification_category, qualification_reasons_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'qualified', ?, ?, ?, ?, ?, ?)
    `).run(
      leadId,
      organization.id,
      contactId,
      offer.id,
      offer.funnel_id,
      newStage.id,
      score,
      requirement,
      timestamp,
      timestamp,
      publicReference,
      qualificationCategory,
      JSON.stringify([{ code: 'manual_warm_intake', points: score, reason: `Added manually by ${actor} via ${channel}` }]),
    );

    const idempotencyKey = `manual-${leadId}`;
    const answers = {
      industry: companyName,
      requirement,
      buyingReadiness: 'actively-looking',
      budgetBand: 'not-sure',
      currentProcesses: [channel],
      problems: ['manual-intake'],
    };
    const firstTouch = {
      landingPage: sourceUrl,
      utmSource: source,
      utmMedium: channel,
      firstSeenAt: timestamp,
    };
    database.prepare(`
      INSERT INTO lead_capture_snapshots (
        id, organization_id, lead_id, idempotency_key, form_version, landing_page,
        referrer, utm_source, utm_medium, self_reported_source,
        qualification_answers_json, captured_at, traffic_source_code,
        first_touch_json, payload_hash, acquisition_channel_code, is_test
      ) VALUES (?, ?, ?, ?, 'manual-crm-v1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      randomUUID(),
      organization.id,
      leadId,
      idempotencyKey,
      sourceUrl,
      sourceUrl,
      source,
      channel,
      source,
      JSON.stringify(answers),
      timestamp,
      source,
      JSON.stringify(firstTouch),
      payloadHash({ idempotencyKey, fullName, requirement }),
      channel,
    );

    database.prepare(`
      INSERT INTO lead_stage_history (
        id, organization_id, lead_id, from_stage_id, to_stage_id, actor, reason,
        occurred_at
      ) VALUES (?, ?, ?, NULL, ?, ?, 'Manual warm lead added', ?)
    `).run(randomUUID(), organization.id, leadId, newStage.id, actor, timestamp);

    database.prepare(`
      INSERT INTO activities (
        id, organization_id, lead_id, activity_type, actor, details_json, occurred_at
      ) VALUES (?, ?, ?, 'manual_lead_added', ?, ?, ?)
    `).run(
      randomUUID(),
      organization.id,
      leadId,
      actor,
      JSON.stringify({ offerSlug, source, channel, qualificationCategory }),
      timestamp,
    );

    createFollowUp(database, organization.id, leadId, followUpReason, dueAt, timestamp);
    database.exec('COMMIT;');
    return { id: leadId, reference: publicReference, fullName, offerSlug };
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}
