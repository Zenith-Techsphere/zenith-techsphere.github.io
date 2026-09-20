import { randomUUID } from 'node:crypto';

export class LeadNotFoundError extends Error {}
export class LeadValidationError extends Error {}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PATTERN = /^\+[1-9]\d{7,14}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

function cleanOptionalText(value, maximumLength) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new LeadValidationError('optional text fields must be strings');
  }
  const cleaned = value.trim();
  if (cleaned.length > maximumLength) {
    throw new LeadValidationError(`text field exceeds ${maximumLength} characters`);
  }
  return cleaned || null;
}

function requireText(value, field, maximumLength) {
  const cleaned = cleanOptionalText(value, maximumLength);
  if (!cleaned) throw new LeadValidationError(`${field} is required`);
  return cleaned;
}

function normalizeEmail(value) {
  const email = cleanOptionalText(value, 254);
  if (!email) return null;
  const normalized = email.toLowerCase();
  if (!EMAIL_PATTERN.test(normalized)) {
    throw new LeadValidationError('email must be valid');
  }
  return { original: email, normalized };
}

function normalizePhone(value) {
  const phone = cleanOptionalText(value, 24);
  if (!phone) return null;
  const normalized = phone.replace(/[\s()-]/g, '');
  if (!E164_PATTERN.test(normalized)) {
    throw new LeadValidationError('phone must use E.164 format, for example +919876543210');
  }
  return { original: phone, normalized };
}

function ensurePlainObject(value, field) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new LeadValidationError(`${field} must be an object`);
  }
  return value;
}

function validateSubmission(input, idempotencyKey) {
  if (!IDEMPOTENCY_PATTERN.test(idempotencyKey ?? '')) {
    throw new LeadValidationError(
      'Idempotency-Key must be 8–128 characters using letters, numbers, dot, underscore, colon, or hyphen',
    );
  }

  const contact = ensurePlainObject(input?.contact, 'contact');
  const consents = ensurePlainObject(input?.consents, 'consents');
  const dataProcessing = ensurePlainObject(
    consents.dataProcessing,
    'consents.dataProcessing',
  );
  if (dataProcessing.granted !== true) {
    throw new LeadValidationError('data-processing consent is required');
  }

  const email = normalizeEmail(contact.email);
  const phone = normalizePhone(contact.phone);
  if (!email && !phone) {
    throw new LeadValidationError('email or phone is required');
  }

  const preferredChannel = cleanOptionalText(contact.preferredChannel, 20);
  if (
    preferredChannel
    && !['email', 'whatsapp', 'phone'].includes(preferredChannel)
  ) {
    throw new LeadValidationError('preferredChannel is invalid');
  }
  if (preferredChannel === 'email' && !email) {
    throw new LeadValidationError('email is required for the email channel');
  }
  if (['whatsapp', 'phone'].includes(preferredChannel) && !phone) {
    throw new LeadValidationError('phone is required for the selected channel');
  }

  const whatsapp = ensurePlainObject(consents.whatsapp, 'consents.whatsapp');
  if (whatsapp.granted === true && !phone) {
    throw new LeadValidationError('phone is required for WhatsApp consent');
  }

  return {
    organizationSlug: requireText(input.organizationSlug, 'organizationSlug', 80),
    offerSlug: requireText(input.offerSlug, 'offerSlug', 80),
    formVersion: requireText(input.formVersion, 'formVersion', 80),
    contact: {
      fullName: requireText(contact.fullName, 'contact.fullName', 160),
      email,
      phone,
      companyName: cleanOptionalText(contact.companyName, 200),
      roleTitle: cleanOptionalText(contact.roleTitle, 160),
      preferredChannel,
    },
    qualificationAnswers: ensurePlainObject(
      input.qualificationAnswers,
      'qualificationAnswers',
    ),
    attribution: ensurePlainObject(input.attribution, 'attribution'),
    consents: {
      dataProcessing: {
        granted: true,
        textVersion: requireText(
          dataProcessing.textVersion,
          'consents.dataProcessing.textVersion',
          80,
        ),
      },
      whatsapp: {
        granted: whatsapp.granted === true,
        textVersion: whatsapp.granted === true
          ? requireText(
            whatsapp.textVersion,
            'consents.whatsapp.textVersion',
            80,
          )
          : cleanOptionalText(whatsapp.textVersion, 80),
      },
    },
  };
}

function attributionValue(attribution, key, maximumLength = 500) {
  return cleanOptionalText(attribution[key], maximumLength);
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

export function captureLead(
  database,
  rawInput,
  { idempotencyKey, now = new Date() },
) {
  const input = validateSubmission(rawInput, idempotencyKey);
  const timestamp = now.toISOString();

  const organization = database.prepare(`
    SELECT id FROM organizations WHERE slug = ?
  `).get(input.organizationSlug);
  if (!organization) throw new LeadNotFoundError('organization not found');

  const duplicate = database.prepare(`
    SELECT lead_id FROM lead_capture_snapshots
    WHERE organization_id = ? AND idempotency_key = ?
  `).get(organization.id, idempotencyKey);
  if (duplicate) {
    return { leadId: duplicate.lead_id, duplicate: true };
  }

  const offer = database.prepare(`
    SELECT o.id, f.id AS funnel_id
    FROM offers o
    JOIN funnels f
      ON f.organization_id = o.organization_id
      AND f.offer_id = o.id
      AND f.version = 1
    WHERE o.organization_id = ? AND o.slug = ?
  `).get(organization.id, input.offerSlug);
  if (!offer) throw new LeadNotFoundError('offer or funnel not found');

  const newStage = database.prepare(`
    SELECT id FROM pipeline_stages
    WHERE organization_id = ? AND code = 'new'
  `).get(organization.id);
  if (!newStage) throw new LeadNotFoundError('new pipeline stage not found');

  database.exec('BEGIN IMMEDIATE;');
  try {
    const existingDuplicate = database.prepare(`
      SELECT lead_id FROM lead_capture_snapshots
      WHERE organization_id = ? AND idempotency_key = ?
    `).get(organization.id, idempotencyKey);
    if (existingDuplicate) {
      database.exec('COMMIT;');
      return { leadId: existingDuplicate.lead_id, duplicate: true };
    }

    const existingContact = findContact(
      database,
      organization.id,
      input.contact.email?.normalized,
      input.contact.phone?.normalized,
    );
    const contactId = existingContact?.id ?? randomUUID();
    if (!existingContact) {
      database.prepare(`
        INSERT INTO contacts (
          id,
          organization_id,
          full_name,
          email,
          email_normalized,
          phone,
          phone_e164,
          company_name,
          role_title,
          preferred_channel,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        contactId,
        organization.id,
        input.contact.fullName,
        input.contact.email?.original ?? null,
        input.contact.email?.normalized ?? null,
        input.contact.phone?.original ?? null,
        input.contact.phone?.normalized ?? null,
        input.contact.companyName,
        input.contact.roleTitle,
        input.contact.preferredChannel,
        timestamp,
        timestamp,
      );
    }

    const leadId = randomUUID();
    database.prepare(`
      INSERT INTO leads (
        id,
        organization_id,
        contact_id,
        offer_id,
        funnel_id,
        current_stage_id,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      leadId,
      organization.id,
      contactId,
      offer.id,
      offer.funnel_id,
      newStage.id,
      timestamp,
      timestamp,
    );

    const attribution = input.attribution;
    database.prepare(`
      INSERT INTO lead_capture_snapshots (
        id,
        organization_id,
        lead_id,
        idempotency_key,
        form_version,
        landing_page,
        referrer,
        utm_source,
        utm_medium,
        utm_campaign,
        utm_term,
        utm_content,
        fbclid,
        gclid,
        gbraid,
        wbraid,
        linkedin_click_id,
        self_reported_source,
        qualification_answers_json,
        captured_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      organization.id,
      leadId,
      idempotencyKey,
      input.formVersion,
      attributionValue(attribution, 'landingPage', 1000),
      attributionValue(attribution, 'referrer', 1000),
      attributionValue(attribution, 'utmSource', 200),
      attributionValue(attribution, 'utmMedium', 200),
      attributionValue(attribution, 'utmCampaign', 300),
      attributionValue(attribution, 'utmTerm', 300),
      attributionValue(attribution, 'utmContent', 300),
      attributionValue(attribution, 'fbclid', 500),
      attributionValue(attribution, 'gclid', 500),
      attributionValue(attribution, 'gbraid', 500),
      attributionValue(attribution, 'wbraid', 500),
      attributionValue(attribution, 'linkedinClickId', 500),
      attributionValue(attribution, 'selfReportedSource', 300),
      JSON.stringify(input.qualificationAnswers),
      timestamp,
    );

    const insertConsent = database.prepare(`
      INSERT INTO consents (
        id,
        organization_id,
        contact_id,
        lead_id,
        purpose,
        channel,
        status,
        text_version,
        source,
        granted_at,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertConsent.run(
      randomUUID(),
      organization.id,
      contactId,
      leadId,
      'respond_to_enquiry',
      'data_processing',
      'granted',
      input.consents.dataProcessing.textVersion,
      input.formVersion,
      timestamp,
      timestamp,
    );
    if (input.consents.whatsapp.granted) {
      insertConsent.run(
        randomUUID(),
        organization.id,
        contactId,
        leadId,
        'respond_to_enquiry',
        'whatsapp',
        'granted',
        input.consents.whatsapp.textVersion,
        input.formVersion,
        timestamp,
        timestamp,
      );
    }

    database.prepare(`
      INSERT INTO activities (
        id, organization_id, lead_id, activity_type, actor, details_json, occurred_at
      ) VALUES (?, ?, ?, 'lead_submitted', 'public-form', ?, ?)
    `).run(
      randomUUID(),
      organization.id,
      leadId,
      JSON.stringify({ offerSlug: input.offerSlug, formVersion: input.formVersion }),
      timestamp,
    );

    const followUpDue = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
    database.prepare(`
      INSERT INTO follow_ups (
        id, organization_id, lead_id, due_at, status, reason, created_at
      ) VALUES (?, ?, ?, ?, 'open', 'first_response', ?)
    `).run(randomUUID(), organization.id, leadId, followUpDue, timestamp);

    const insertOutbox = database.prepare(`
      INSERT INTO outbox_events (
        id,
        organization_id,
        aggregate_type,
        aggregate_id,
        event_type,
        payload_json,
        available_at,
        created_at
      ) VALUES (?, ?, 'lead', ?, ?, ?, ?, ?)
    `);
    insertOutbox.run(
      randomUUID(),
      organization.id,
      leadId,
      'lead.submitted',
      JSON.stringify({ leadId, offerSlug: input.offerSlug }),
      timestamp,
      timestamp,
    );
    insertOutbox.run(
      randomUUID(),
      organization.id,
      leadId,
      'lead.owner_notification.requested',
      JSON.stringify({ leadId }),
      timestamp,
      timestamp,
    );
    if (input.contact.email) {
      insertOutbox.run(
        randomUUID(),
        organization.id,
        leadId,
        'lead.email_acknowledgement.requested',
        JSON.stringify({ leadId, contactId }),
        timestamp,
        timestamp,
      );
    }
    if (input.consents.whatsapp.granted) {
      insertOutbox.run(
        randomUUID(),
        organization.id,
        leadId,
        'lead.whatsapp_acknowledgement.requested',
        JSON.stringify({ leadId, contactId }),
        timestamp,
        timestamp,
      );
    }

    database.exec('COMMIT;');
    return {
      leadId,
      duplicate: false,
      stage: 'new',
      qualificationStatus: 'pending_review',
      firstResponseDueAt: followUpDue,
    };
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}

export function listLeads(database, organizationSlug, limit = 50) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new LeadValidationError('limit must be between 1 and 100');
  }

  const organization = database.prepare(`
    SELECT id FROM organizations WHERE slug = ?
  `).get(organizationSlug);
  if (!organization) throw new LeadNotFoundError('organization not found');

  return database.prepare(`
    SELECT
      l.id,
      l.created_at,
      l.qualification_status,
      c.full_name,
      c.email,
      c.phone_e164,
      c.company_name,
      o.name AS offer_name,
      ps.code AS stage_code,
      ps.name AS stage_name,
      s.utm_source,
      s.utm_medium,
      s.utm_campaign
    FROM leads l
    JOIN contacts c ON c.id = l.contact_id AND c.organization_id = l.organization_id
    JOIN offers o ON o.id = l.offer_id AND o.organization_id = l.organization_id
    JOIN pipeline_stages ps
      ON ps.id = l.current_stage_id AND ps.organization_id = l.organization_id
    LEFT JOIN lead_capture_snapshots s
      ON s.lead_id = l.id AND s.organization_id = l.organization_id
    WHERE l.organization_id = ?
    ORDER BY l.created_at DESC
    LIMIT ?
  `).all(organization.id, limit).map((lead) => ({
    id: lead.id,
    createdAt: lead.created_at,
    qualificationStatus: lead.qualification_status,
    fullName: lead.full_name,
    email: lead.email,
    phoneE164: lead.phone_e164,
    companyName: lead.company_name,
    offerName: lead.offer_name,
    stageCode: lead.stage_code,
    stageName: lead.stage_name,
    attribution: {
      utmSource: lead.utm_source,
      utmMedium: lead.utm_medium,
      utmCampaign: lead.utm_campaign,
    },
  }));
}
