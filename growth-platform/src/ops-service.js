import { randomUUID } from 'node:crypto';

export class OpsValidationError extends Error {}
export class OpsNotFoundError extends Error {}

const SLOT_STATES = new Set(['active', 'active_1', 'active_2', 'passive', 'backlog', 'killed']);
const ACTIVE_SLOTS = new Set(['active', 'active_1', 'active_2']);
const ENTITIES = new Set(['ZENITH', 'PERSONAL']);
const ENTRY_TYPES = new Set(['receipt', 'expense', 'refund']);
const GST_MODES = new Set(['none', 'export_lut', 'domestic_inclusive_18', 'domestic_plus_18']);
const COMPLIANCE_STATUSES = new Set(['blocked', 'in_progress', 'pending', 'done']);
const ACTIVITY_CATEGORIES = new Set([
  'linkedin_community',
  'sales_outreach',
  'product_release',
  'content_blog',
  'finance_compliance',
  'engineering',
]);

const MILESTONE_TARGET_MINOR = 100_000; // ₹1,000.00

function getOrganization(database, organizationSlug) {
  const org = database.prepare(`
    SELECT id, slug, legal_name, display_name, default_currency, timezone
    FROM organizations
    WHERE slug = ?
  `).get(organizationSlug);
  if (!org) throw new OpsNotFoundError(`Organization not found: ${organizationSlug}`);
  return {
    id: org.id,
    slug: org.slug,
    legalName: org.legal_name,
    displayName: org.display_name,
    defaultCurrency: org.default_currency,
    timezone: org.timezone,
  };
}

function cleanText(value, field, { required = false, max = 500 } = {}) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && !text) throw new OpsValidationError(`${field} is required.`);
  if (text.length > max) throw new OpsValidationError(`${field} exceeds ${max} characters.`);
  return text;
}

function cleanDate(value, field) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new OpsValidationError(`${field} must use YYYY-MM-DD format.`);
  }
  return text;
}

function cleanMinor(value, field, { positive = false } = {}) {
  if (!Number.isSafeInteger(value) || value < 0 || (positive && value <= 0)) {
    throw new OpsValidationError(
      positive ? `${field} must be a positive integer (paise).` : `${field} must be a non-negative integer (paise).`,
    );
  }
  return value;
}

function getOpsSettings(database, organizationId) {
  const row = database.prepare(`
    SELECT wip_limit, handover_note, handover_updated_at, handover_updated_by
    FROM ops_settings
    WHERE organization_id = ?
  `).get(organizationId);
  return {
    wipLimit: Number(row?.wip_limit ?? 2),
    handoverNote: row?.handover_note ?? '',
    handoverUpdatedAt: row?.handover_updated_at ?? null,
    handoverUpdatedBy: row?.handover_updated_by ?? null,
  };
}

function getWipLimit(database, organizationId) {
  return getOpsSettings(database, organizationId).wipLimit;
}

function ensureActiveCapacity(database, organizationId, nextSlotState, currentSlotState = null, excludeId = null) {
  if (!ACTIVE_SLOTS.has(nextSlotState)) return;
  if (currentSlotState && ACTIVE_SLOTS.has(currentSlotState)) return;
  const wipLimit = getWipLimit(database, organizationId);
  const countRow = database.prepare(`
    SELECT COUNT(*) AS cnt
    FROM ops_experiments
    WHERE organization_id = ?
      AND slot_state IN ('active', 'active_1', 'active_2')
      AND (? IS NULL OR id != ?)
  `).get(organizationId, excludeId, excludeId);
  if (Number(countRow?.cnt ?? 0) >= wipLimit) {
    throw new OpsValidationError(
      `Active WIP limit (${wipLimit}) reached. Increase WIP limit or move an active initiative to Passive/Backlog first.`,
    );
  }
}

function mapExperiment(row) {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    slotState: row.slot_state,
    hypothesis: row.hypothesis,
    successMetric: row.success_metric,
    killDate: row.kill_date,
    notes: row.notes,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

function mapCompliance(row) {
  return {
    id: row.id,
    platform: row.platform,
    title: row.title,
    owner: row.owner,
    dueDate: row.due_date,
    status: row.status,
    details: row.details,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

function mapLedger(row) {
  return {
    id: row.id,
    entryDate: row.entry_date,
    entity: row.entity,
    experimentCode: row.experiment_code,
    entryType: row.entry_type,
    gstMode: row.gst_mode,
    grossMinor: row.gross_minor,
    exGstMinor: row.ex_gst_minor,
    gstMinor: row.gst_minor,
    feeMinor: row.fee_minor,
    netMinor: row.net_minor,
    description: row.description,
    createdAt: row.created_at,
    createdBy: row.created_by,
  };
}

function cleanMinutes(value, field) {
  if (value === null || value === undefined || value === '') return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > 1440) {
    throw new OpsValidationError(`${field} must be an integer between 0 and 1440.`);
  }
  return value;
}

function mapCampaignCategory(activityType = '') {
  const lower = String(activityType).toLowerCase();
  if (lower.includes('outreach') || lower.includes('dm') || lower.includes('prospect')) {
    return 'sales_outreach';
  }
  if (lower.includes('comment') || lower.includes('community') || lower.includes('linkedin')) {
    return 'linkedin_community';
  }
  return 'content_blog';
}

function formatDateInTimeZone(value, timeZone = 'Asia/Kolkata') {
  if (!value) return null;
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed);
}

function addDaysIso(dateStr, days) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return dt.toISOString().slice(0, 10);
}

function classifyDueUrgency(dateStr, todayDate, fallbackUrgency = 'due_soon') {
  if (!dateStr) return fallbackUrgency;
  if (dateStr < todayDate) return 'overdue';
  if (dateStr === todayDate) return 'due_today';
  return fallbackUrgency;
}

function collectDailyFocus(database, organizationId, { experiments, complianceItems, timeZone = 'Asia/Kolkata' }, now = new Date()) {
  const todayDate = formatDateInTimeZone(now.toISOString(), timeZone);
  const gateHorizon = addDaysIso(todayDate, 7);
  const followUpHorizon = addDaysIso(todayDate, 3);
  const experimentHorizon = addDaysIso(todayDate, 14);
  const focus = [];

  for (const gate of complianceItems) {
    if (gate.status === 'done') continue;
    const isSoon = gate.dueDate && gate.dueDate <= gateHorizon;
    if (gate.status !== 'blocked' && !isSoon) continue;
    const urgency = classifyDueUrgency(
      gate.dueDate,
      todayDate,
      gate.status === 'blocked' ? 'blocked' : 'due_soon',
    );
    focus.push({
      id: `focus_gate_${gate.id}`,
      kind: 'gate',
      urgency,
      dueDate: gate.dueDate,
      owner: gate.owner,
      title: `${gate.platform}: ${gate.title}`,
      details: gate.details,
      linkHref: '/ops/#compliance-heading',
    });
  }

  for (const exp of experiments) {
    if (!ACTIVE_SLOTS.has(exp.slotState) || !exp.killDate) continue;
    if (exp.killDate > experimentHorizon) continue;
    focus.push({
      id: `focus_exp_${exp.id}`,
      kind: 'experiment',
      urgency: classifyDueUrgency(exp.killDate, todayDate, 'due_soon'),
      dueDate: exp.killDate,
      owner: exp.updatedBy === 'system-seed' ? 'Team' : exp.updatedBy,
      title: `Gate review (${exp.code}): ${exp.title}`,
      details: exp.successMetric,
      linkHref: '/ops/#experiments-heading',
    });
  }

  const followUpRows = database.prepare(`
    SELECT f.id, f.reason, f.due_at, l.id AS lead_id, c.full_name, c.company_name,
      o.name AS offer_name, ps.name AS stage_name
    FROM follow_ups f
    JOIN leads l ON l.id = f.lead_id AND l.organization_id = f.organization_id
    JOIN lead_capture_snapshots s ON s.lead_id = l.id AND s.organization_id = l.organization_id
    JOIN contacts c ON c.id = l.contact_id AND c.organization_id = l.organization_id
    JOIN offers o ON o.id = l.offer_id AND o.organization_id = l.organization_id
    JOIN pipeline_stages ps ON ps.id = l.current_stage_id AND ps.organization_id = l.organization_id
    WHERE f.organization_id = ?
      AND f.status = 'open'
      AND s.is_test = 0
      AND ps.classification = 'open'
      AND substr(f.due_at, 1, 10) <= ?
    ORDER BY f.due_at ASC
    LIMIT 20
  `).all(organizationId, followUpHorizon);

  for (const row of followUpRows) {
    const dueDate = formatDateInTimeZone(row.due_at, timeZone);
    focus.push({
      id: `focus_fu_${row.id}`,
      kind: 'lead_followup',
      urgency: classifyDueUrgency(dueDate, todayDate, 'due_soon'),
      dueDate,
      dueAt: row.due_at,
      owner: 'Sales',
      title: `Lead follow-up: ${row.full_name}${row.company_name ? ` (${row.company_name})` : ''}`,
      details: `${row.offer_name} · ${row.stage_name} · ${row.reason.replaceAll('_', ' ')}`,
      linkHref: `/crm/?lead=${encodeURIComponent(row.lead_id)}`,
    });
  }

  const outreachRows = database.prepare(`
    SELECT op.id, op.campaign_id, op.lead_id, op.prospect_business, op.status, op.next_follow_up_at, op.next_step, c.name AS campaign_name
    FROM outreach_prospects op
    JOIN campaigns c ON c.id = op.campaign_id AND c.organization_id = op.organization_id
    WHERE op.organization_id = ?
      AND op.status IN ('identified', 'reviewed', 'contacted', 'responded')
      AND op.next_follow_up_at IS NOT NULL
      AND substr(op.next_follow_up_at, 1, 10) <= ?
    ORDER BY op.next_follow_up_at ASC
    LIMIT 15
  `).all(organizationId, followUpHorizon);

  for (const row of outreachRows) {
    const dueDate = formatDateInTimeZone(row.next_follow_up_at, timeZone);
    focus.push({
      id: `focus_out_${row.id}`,
      kind: 'outreach',
      urgency: classifyDueUrgency(dueDate, todayDate, 'due_soon'),
      dueDate,
      dueAt: row.next_follow_up_at,
      owner: 'Outreach',
      title: `Outreach (${row.status}): ${row.prospect_business}`,
      details: `${row.campaign_name}${row.next_step ? ` · ${row.next_step}` : ''}`,
      linkHref: row.lead_id
        ? `/crm/?lead=${encodeURIComponent(row.lead_id)}`
        : `/campaigns/?campaign=${encodeURIComponent(row.campaign_id)}`,
    });
  }

  const priority = { overdue: 0, due_today: 1, blocked: 2, due_soon: 3 };
  return {
    todayDate,
    items: focus.sort((a, b) => (
      (priority[a.urgency] ?? 9) - (priority[b.urgency] ?? 9)
      || (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31')
    )),
  };
}

function collectUnifiedActivities(database, organizationId, { experiments, complianceItems, ledgerEntries, settings, timeZone = 'Asia/Kolkata' }) {
  const teamRows = database.prepare(`
    SELECT *
    FROM ops_activities
    WHERE organization_id = ?
    ORDER BY activity_date DESC, created_at DESC
    LIMIT 50
  `).all(organizationId);

  const effortRows = database.prepare(`
    SELECT cea.*, c.name AS campaign_name, c.utm_campaign
    FROM campaign_effort_activities cea
    JOIN campaigns c ON c.id = cea.campaign_id AND c.organization_id = cea.organization_id
    WHERE cea.organization_id = ?
    ORDER BY cea.occurred_at DESC
    LIMIT 30
  `).all(organizationId);

  const distributionRows = database.prepare(`
    SELECT d.*, c.name AS campaign_name, c.utm_campaign, a.title AS asset_title
    FROM distribution_activities d
    JOIN campaigns c ON c.id = d.campaign_id AND c.organization_id = d.organization_id
    LEFT JOIN content_assets a ON a.id = d.content_asset_id AND a.organization_id = d.organization_id
    WHERE d.organization_id = ?
    ORDER BY d.occurred_at DESC
    LIMIT 30
  `).all(organizationId);

  const leadRows = database.prepare(`
    SELECT l.id, l.created_at, l.qualification_category, c.full_name, c.company_name,
      o.slug AS offer_slug, o.name AS offer_name, s.utm_campaign
    FROM lead_capture_snapshots s
    JOIN leads l ON l.id = s.lead_id AND l.organization_id = s.organization_id
    JOIN contacts c ON c.id = l.contact_id AND c.organization_id = l.organization_id
    JOIN offers o ON o.id = l.offer_id AND o.organization_id = l.organization_id
    WHERE s.organization_id = ? AND s.is_test = 0
    ORDER BY l.created_at DESC
    LIMIT 20
  `).all(organizationId);

  const items = [];

  for (const row of teamRows) {
    items.push({
      id: row.id,
      source: 'team_log',
      activityDate: row.activity_date,
      occurredAt: row.created_at,
      actor: row.actor,
      category: row.category,
      initiativeCode: row.initiative_code,
      minutesSpent: row.minutes_spent,
      summary: row.summary,
      details: row.outcome,
    });
  }

  if (settings?.handoverUpdatedAt && settings?.handoverNote) {
    items.push({
      id: `handover_${organizationId}`,
      source: 'ops_handover',
      activityDate: formatDateInTimeZone(settings.handoverUpdatedAt, timeZone),
      occurredAt: settings.handoverUpdatedAt,
      actor: settings.handoverUpdatedBy || 'team',
      category: 'engineering',
      initiativeCode: 'handover',
      minutesSpent: null,
      summary: 'Updated pinned session handover',
      details: settings.handoverNote,
    });
  }

  for (const row of effortRows) {
    items.push({
      id: `eff_${row.id}`,
      source: 'campaign_effort',
      activityDate: formatDateInTimeZone(row.occurred_at, timeZone),
      occurredAt: row.occurred_at,
      actor: row.person,
      category: mapCampaignCategory(row.activity_type),
      initiativeCode: row.utm_campaign || row.campaign_name,
      minutesSpent: row.minutes_spent,
      summary: `${row.activity_type.replaceAll('_', ' ')} · ${row.campaign_name}`,
      details: row.notes ?? '',
    });
  }

  for (const row of distributionRows) {
    items.push({
      id: `dist_${row.id}`,
      source: 'distribution',
      activityDate: formatDateInTimeZone(row.occurred_at, timeZone),
      occurredAt: row.occurred_at,
      actor: row.actor,
      category: 'content_blog',
      initiativeCode: row.utm_campaign || row.platform,
      minutesSpent: null,
      summary: `Published (${row.platform}): ${row.asset_title || row.campaign_name}`,
      details: row.publication_url || row.notes || '',
    });
  }

  for (const exp of experiments) {
    if (exp.updatedBy === 'system-seed') continue;
    items.push({
      id: `exp_${exp.id}`,
      source: 'ops_experiment',
      activityDate: formatDateInTimeZone(exp.updatedAt, timeZone),
      occurredAt: exp.updatedAt,
      actor: exp.updatedBy,
      category: 'engineering',
      initiativeCode: exp.code,
      minutesSpent: null,
      summary: `Initiative [${exp.slotState}]: ${exp.title}`,
      details: exp.notes || exp.successMetric,
    });
  }

  for (const gate of complianceItems) {
    if (gate.updatedBy === 'system-seed') continue;
    items.push({
      id: `gate_${gate.id}`,
      source: 'ops_gate',
      activityDate: formatDateInTimeZone(gate.updatedAt, timeZone),
      occurredAt: gate.updatedAt,
      actor: gate.owner,
      category: 'finance_compliance',
      initiativeCode: gate.platform,
      minutesSpent: null,
      summary: `Gate [${gate.status}]: ${gate.title}`,
      details: gate.details || '',
    });
  }

  for (const entry of ledgerEntries) {
    if (entry.createdBy === 'system-seed') continue;
    items.push({
      id: `led_${entry.id}`,
      source: 'ops_ledger',
      activityDate: entry.entryDate,
      occurredAt: entry.createdAt,
      actor: entry.createdBy,
      category: 'finance_compliance',
      initiativeCode: entry.experimentCode,
      minutesSpent: null,
      summary: `Ledger ${entry.entryType} (${entry.entity}): ${entry.description}`,
      details: `Net ${(entry.netMinor / 100).toFixed(2)} INR`,
    });
  }

  for (const lead of leadRows) {
    items.push({
      id: `lead_${lead.id}`,
      source: 'crm_lead',
      activityDate: formatDateInTimeZone(lead.created_at, timeZone),
      occurredAt: lead.created_at,
      actor: 'Inbound',
      category: 'sales_outreach',
      initiativeCode: lead.utm_campaign || lead.offer_slug,
      minutesSpent: null,
      summary: `Lead captured: ${lead.full_name}${lead.company_name ? ` (${lead.company_name})` : ''}`,
      details: `${lead.offer_name} · ${lead.qualification_category}`,
    });
  }

  return items
    .sort((a, b) => (b.activityDate.localeCompare(a.activityDate) || b.occurredAt.localeCompare(a.occurredAt)))
    .slice(0, 80);
}

export function getOpsOverview(database, organizationSlug, now = new Date()) {
  const organization = getOrganization(database, organizationSlug);

  const settings = getOpsSettings(database, organization.id);
  const wipLimit = settings.wipLimit;

  const experiments = database.prepare(`
    SELECT *
    FROM ops_experiments
    WHERE organization_id = ?
    ORDER BY CASE slot_state
      WHEN 'active_1' THEN 1
      WHEN 'active_2' THEN 2
      WHEN 'active' THEN 3
      WHEN 'passive' THEN 4
      WHEN 'backlog' THEN 5
      ELSE 6
    END, updated_at DESC
  `).all(organization.id).map(mapExperiment);

  const complianceItems = database.prepare(`
    SELECT *
    FROM ops_compliance_items
    WHERE organization_id = ?
    ORDER BY CASE status
      WHEN 'blocked' THEN 1
      WHEN 'in_progress' THEN 2
      WHEN 'pending' THEN 3
      ELSE 4
    END, COALESCE(due_date, '9999-12-31') ASC, updated_at DESC
  `).all(organization.id).map(mapCompliance);

  const ledgerEntries = database.prepare(`
    SELECT *
    FROM ops_ledger_entries
    WHERE organization_id = ?
    ORDER BY entry_date DESC, created_at DESC
  `).all(organization.id).map(mapLedger);

  const crmCounts = database.prepare(`
    SELECT
      COUNT(*) AS total_leads,
      COALESCE(SUM(CASE WHEN ps.classification = 'open' THEN 1 ELSE 0 END), 0) AS open_leads
    FROM leads l
    JOIN pipeline_stages ps ON ps.id = l.current_stage_id AND ps.organization_id = l.organization_id
    JOIN lead_capture_snapshots s ON s.lead_id = l.id AND s.organization_id = l.organization_id
    WHERE l.organization_id = ? AND s.is_test = 0
  `).get(organization.id);

  let grossReceiptsMinor = 0;
  let exGstReceiptsMinor = 0;
  let outputGstMinor = 0;
  let feeMinor = 0;
  let expenseMinor = 0;
  let refundMinor = 0;
  let netProfitMinor = 0;

  for (const entry of ledgerEntries) {
    if (entry.entity !== 'ZENITH') continue;
    if (entry.entryType === 'receipt') {
      grossReceiptsMinor += entry.grossMinor;
      exGstReceiptsMinor += entry.exGstMinor;
      outputGstMinor += entry.gstMinor;
      feeMinor += entry.feeMinor;
    } else if (entry.entryType === 'expense') {
      expenseMinor += entry.grossMinor + entry.feeMinor;
    } else if (entry.entryType === 'refund') {
      refundMinor += entry.grossMinor + entry.feeMinor;
    }
    netProfitMinor += entry.netMinor;
  }

  const daily = collectDailyFocus(
    database,
    organization.id,
    { experiments, complianceItems, timeZone: organization.timezone },
    now,
  );
  const activities = collectUnifiedActivities(database, organization.id, {
    experiments,
    complianceItems,
    ledgerEntries,
    settings,
    timeZone: organization.timezone,
  });

  const offerLinks = database.prepare(`
    SELECT
      o.slug AS offer_slug,
      (
        SELECT c.id
        FROM campaigns c
        WHERE c.organization_id = o.organization_id
          AND c.offer_id = o.id
          AND c.campaign_type = 'organic'
        ORDER BY c.created_at DESC
        LIMIT 1
      ) AS campaign_id
    FROM offers o
    WHERE o.organization_id = ?
  `).all(organization.id);
  const campaignByOffer = new Map(offerLinks.map((row) => [row.offer_slug, row.campaign_id ?? null]));

  const enrichExperiment = (exp) => {
    const text = `${exp.code} ${exp.title}`.toLowerCase();
    let offerSlug = null;
    if (text.includes('pharmacy') || exp.code === 'exp-007') offerSlug = 'up-pharmacy-compliance';
    else if (text.includes('axiom') || exp.code === 'exp-005') offerSlug = 'axiom-research';
    else if (text.includes('prune') || exp.code === 'exp-004') offerSlug = 'prune-macos';
    else if (text.includes('homoeonote')) offerSlug = 'homoeonote';
    else if (text.includes('whatsapp')) offerSlug = 'whatsapp-crm-workflow';
    return {
      ...exp,
      offerSlug,
      campaignId: offerSlug ? (campaignByOffer.get(offerSlug) ?? null) : null,
    };
  };

  return {
    organization,
    summary: {
      activeCount: experiments.filter((item) => ACTIVE_SLOTS.has(item.slotState)).length,
      wipLimit,
      todayDate: daily.todayDate,
      handoverNote: settings.handoverNote,
      handoverUpdatedAt: settings.handoverUpdatedAt,
      handoverUpdatedBy: settings.handoverUpdatedBy,
      dailyFocusCount: daily.items.length,
      blockedComplianceCount: complianceItems.filter((item) => item.status === 'blocked').length,
      openComplianceCount: complianceItems.filter((item) => item.status !== 'done').length,
      totalLeads: Number(crmCounts?.total_leads ?? 0),
      openLeads: Number(crmCounts?.open_leads ?? 0),
      grossReceiptsMinor,
      exGstReceiptsMinor,
      outputGstMinor,
      feeMinor,
      expenseMinor,
      refundMinor,
      netProfitMinor,
      milestoneTargetMinor: MILESTONE_TARGET_MINOR,
    },
    dailyFocus: daily.items,
    experiments: experiments.map(enrichExperiment),
    complianceItems,
    ledgerEntries,
    activities,
  };
}

export function createExperiment(database, organizationSlug, input, actor = 'admin') {
  const organization = getOrganization(database, organizationSlug);
  const code = cleanText(input.code, 'code', { required: true, max: 64 });
  const title = cleanText(input.title, 'title', { required: true, max: 140 });
  const slotState = cleanText(input.slotState, 'slotState', { required: true, max: 32 });
  if (!SLOT_STATES.has(slotState)) throw new OpsValidationError('Invalid slotState.');
  const hypothesis = cleanText(input.hypothesis, 'hypothesis', { required: true, max: 500 });
  const successMetric = cleanText(input.successMetric, 'successMetric', { required: true, max: 240 });
  const killDate = cleanDate(input.killDate, 'killDate');
  const notes = cleanText(input.notes ?? '', 'notes', { max: 500 });

  ensureActiveCapacity(database, organization.id, slotState);

  const id = `ops_exp_${randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  database.prepare(`
    INSERT INTO ops_experiments (
      id, organization_id, code, title, slot_state, hypothesis,
      success_metric, kill_date, notes, updated_at, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, organization.id, code, title, slotState, hypothesis, successMetric, killDate, notes, now, actor);

  return getOpsOverview(database, organizationSlug);
}

export function updateOpsSettings(database, organizationSlug, input, actor = 'admin') {
  const organization = getOrganization(database, organizationSlug);
  const current = getOpsSettings(database, organization.id);
  const wipLimit = input?.wipLimit !== undefined ? Number(input.wipLimit) : current.wipLimit;
  if (!Number.isInteger(wipLimit) || wipLimit < 1 || wipLimit > 50) {
    throw new OpsValidationError('wipLimit must be an integer between 1 and 50.');
  }

  const now = new Date().toISOString();
  const hasHandover = input?.handoverNote !== undefined;
  const handoverNote = hasHandover
    ? cleanText(input.handoverNote ?? '', 'handoverNote', { max: 2000 })
    : current.handoverNote;
  const handoverUpdatedAt = hasHandover ? now : current.handoverUpdatedAt;
  const handoverUpdatedBy = hasHandover ? actor : current.handoverUpdatedBy;

  database.prepare(`
    INSERT INTO ops_settings (
      organization_id, wip_limit, updated_at, updated_by,
      handover_note, handover_updated_at, handover_updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(organization_id) DO UPDATE SET
      wip_limit = excluded.wip_limit,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by,
      handover_note = excluded.handover_note,
      handover_updated_at = excluded.handover_updated_at,
      handover_updated_by = excluded.handover_updated_by
  `).run(
    organization.id,
    wipLimit,
    now,
    actor,
    handoverNote,
    handoverUpdatedAt,
    handoverUpdatedBy,
  );

  return getOpsOverview(database, organizationSlug);
}

export function updateExperiment(database, organizationSlug, experimentId, input, actor = 'admin') {
  const organization = getOrganization(database, organizationSlug);
  const existing = database.prepare(`
    SELECT * FROM ops_experiments WHERE id = ? AND organization_id = ?
  `).get(experimentId, organization.id);
  if (!existing) throw new OpsNotFoundError(`Experiment not found: ${experimentId}`);

  const slotState = input.slotState !== undefined
    ? cleanText(input.slotState, 'slotState', { required: true, max: 32 })
    : existing.slot_state;
  if (!SLOT_STATES.has(slotState)) throw new OpsValidationError('Invalid slotState.');
  ensureActiveCapacity(database, organization.id, slotState, existing.slot_state, existing.id);

  const title = input.title !== undefined
    ? cleanText(input.title, 'title', { required: true, max: 140 })
    : existing.title;
  const hypothesis = input.hypothesis !== undefined
    ? cleanText(input.hypothesis, 'hypothesis', { required: true, max: 500 })
    : existing.hypothesis;
  const successMetric = input.successMetric !== undefined
    ? cleanText(input.successMetric, 'successMetric', { required: true, max: 240 })
    : existing.success_metric;
  const killDate = input.killDate !== undefined
    ? cleanDate(input.killDate, 'killDate')
    : existing.kill_date;
  const notes = input.notes !== undefined
    ? cleanText(input.notes, 'notes', { max: 500 })
    : existing.notes;

  database.prepare(`
    UPDATE ops_experiments
    SET title = ?, slot_state = ?, hypothesis = ?, success_metric = ?,
        kill_date = ?, notes = ?, updated_at = ?, updated_by = ?
    WHERE id = ? AND organization_id = ?
  `).run(title, slotState, hypothesis, successMetric, killDate, notes, new Date().toISOString(), actor, existing.id, organization.id);

  return getOpsOverview(database, organizationSlug);
}

export function createComplianceItem(database, organizationSlug, input, actor = 'admin') {
  const organization = getOrganization(database, organizationSlug);
  const platform = cleanText(input.platform, 'platform', { required: true, max: 80 });
  const title = cleanText(input.title, 'title', { required: true, max: 160 });
  const owner = cleanText(input.owner, 'owner', { required: true, max: 60 });
  const dueDate = cleanDate(input.dueDate, 'dueDate');
  const status = cleanText(input.status ?? 'pending', 'status', { required: true, max: 32 });
  if (!COMPLIANCE_STATUSES.has(status)) throw new OpsValidationError('Invalid compliance status.');
  const details = cleanText(input.details ?? '', 'details', { max: 500 });

  const id = `ops_comp_${randomUUID().slice(0, 12)}`;
  database.prepare(`
    INSERT INTO ops_compliance_items (
      id, organization_id, platform, title, owner, due_date,
      status, details, updated_at, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, organization.id, platform, title, owner, dueDate, status, details, new Date().toISOString(), actor);

  return getOpsOverview(database, organizationSlug);
}

export function updateComplianceItem(database, organizationSlug, itemId, input, actor = 'admin') {
  const organization = getOrganization(database, organizationSlug);
  const existing = database.prepare(`
    SELECT * FROM ops_compliance_items WHERE id = ? AND organization_id = ?
  `).get(itemId, organization.id);
  if (!existing) throw new OpsNotFoundError(`Compliance item not found: ${itemId}`);

  const status = input.status !== undefined
    ? cleanText(input.status, 'status', { required: true, max: 32 })
    : existing.status;
  if (!COMPLIANCE_STATUSES.has(status)) throw new OpsValidationError('Invalid compliance status.');

  const owner = input.owner !== undefined
    ? cleanText(input.owner, 'owner', { required: true, max: 60 })
    : existing.owner;
  const dueDate = input.dueDate !== undefined
    ? cleanDate(input.dueDate, 'dueDate')
    : existing.due_date;
  const details = input.details !== undefined
    ? cleanText(input.details, 'details', { max: 500 })
    : existing.details;

  database.prepare(`
    UPDATE ops_compliance_items
    SET status = ?, owner = ?, due_date = ?, details = ?, updated_at = ?, updated_by = ?
    WHERE id = ? AND organization_id = ?
  `).run(status, owner, dueDate, details, new Date().toISOString(), actor, existing.id, organization.id);

  return getOpsOverview(database, organizationSlug);
}

export function recordLedgerEntry(database, organizationSlug, input, actor = 'admin') {
  const organization = getOrganization(database, organizationSlug);
  const entryDate = cleanDate(input.entryDate, 'entryDate');
  if (!entryDate) throw new OpsValidationError('entryDate is required.');
  const entity = cleanText(input.entity ?? 'ZENITH', 'entity', { required: true, max: 16 });
  if (!ENTITIES.has(entity)) throw new OpsValidationError('Invalid entity.');
  const experimentCode = cleanText(input.experimentCode, 'experimentCode', { required: true, max: 64 });
  const entryType = cleanText(input.entryType, 'entryType', { required: true, max: 16 });
  if (!ENTRY_TYPES.has(entryType)) throw new OpsValidationError('Invalid entryType.');
  const gstMode = cleanText(input.gstMode ?? 'none', 'gstMode', { required: true, max: 32 });
  if (!GST_MODES.has(gstMode)) throw new OpsValidationError('Invalid gstMode.');
  const amountMinor = cleanMinor(input.amountMinor, 'amountMinor', { positive: true });
  const feeMinor = cleanMinor(input.feeMinor ?? 0, 'feeMinor');
  const description = cleanText(input.description, 'description', { required: true, max: 240 });

  let grossMinor = amountMinor;
  let exGstMinor = amountMinor;
  let gstMinor = 0;
  let netMinor = 0;

  if (entryType === 'receipt') {
    if (gstMode === 'domestic_inclusive_18') {
      exGstMinor = Math.round(amountMinor / 1.18);
      gstMinor = amountMinor - exGstMinor;
    } else if (gstMode === 'domestic_plus_18') {
      exGstMinor = amountMinor;
      gstMinor = Math.round(amountMinor * 0.18);
      grossMinor = exGstMinor + gstMinor;
    }
    netMinor = exGstMinor - feeMinor;
  } else {
    netMinor = -(amountMinor + feeMinor);
  }

  const id = `ops_led_${randomUUID().slice(0, 12)}`;
  database.prepare(`
    INSERT INTO ops_ledger_entries (
      id, organization_id, entry_date, entity, experiment_code, entry_type,
      gst_mode, gross_minor, ex_gst_minor, gst_minor, fee_minor, net_minor,
      description, created_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, organization.id, entryDate, entity, experimentCode, entryType,
    gstMode, grossMinor, exGstMinor, gstMinor, feeMinor, netMinor,
    description, new Date().toISOString(), actor,
  );

  return getOpsOverview(database, organizationSlug);
}

export function recordActivity(database, organizationSlug, input, loggedBy = 'admin') {
  const organization = getOrganization(database, organizationSlug);
  const activityDate = cleanDate(input.activityDate, 'activityDate');
  if (!activityDate) throw new OpsValidationError('activityDate is required.');
  const actor = cleanText(input.actor ?? loggedBy, 'actor', { required: true, max: 60 });
  const category = cleanText(input.category, 'category', { required: true, max: 32 });
  if (!ACTIVITY_CATEGORIES.has(category)) throw new OpsValidationError('Invalid activity category.');
  const initiativeCode = cleanText(input.initiativeCode ?? '', 'initiativeCode', { max: 64 });
  const minutesSpent = cleanMinutes(input.minutesSpent, 'minutesSpent');
  const summary = cleanText(input.summary, 'summary', { required: true, max: 240 });
  const outcome = cleanText(input.outcome ?? '', 'outcome', { max: 300 });

  const id = `ops_act_${randomUUID().slice(0, 12)}`;
  database.prepare(`
    INSERT INTO ops_activities (
      id, organization_id, activity_date, actor, category, initiative_code,
      minutes_spent, summary, outcome, created_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, organization.id, activityDate, actor, category, initiativeCode,
    minutesSpent, summary, outcome, new Date().toISOString(), loggedBy,
  );

  return getOpsOverview(database, organizationSlug);
}
