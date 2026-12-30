import { randomUUID } from 'node:crypto';

export class OpsValidationError extends Error {}
export class OpsNotFoundError extends Error {}

const SLOT_STATES = new Set(['active', 'active_1', 'active_2', 'passive', 'backlog', 'killed']);
const ACTIVE_SLOTS = new Set(['active', 'active_1', 'active_2']);
const ENTITIES = new Set(['ZENITH', 'PERSONAL']);
const ENTRY_TYPES = new Set(['receipt', 'expense', 'refund']);
const GST_MODES = new Set(['none', 'export_lut', 'domestic_inclusive_18', 'domestic_plus_18']);
const COMPLIANCE_STATUSES = new Set(['blocked', 'in_progress', 'pending', 'done']);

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

function getWipLimit(database, organizationId) {
  const row = database.prepare(`
    SELECT wip_limit FROM ops_settings WHERE organization_id = ?
  `).get(organizationId);
  return Number(row?.wip_limit ?? 2);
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

export function getOpsOverview(database, organizationSlug) {
  const organization = getOrganization(database, organizationSlug);

  const wipLimit = getWipLimit(database, organization.id);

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

  return {
    organization,
    summary: {
      activeCount: experiments.filter((item) => ACTIVE_SLOTS.has(item.slotState)).length,
      wipLimit,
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
    experiments,
    complianceItems,
    ledgerEntries,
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
  const wipLimit = Number(input?.wipLimit);
  if (!Number.isInteger(wipLimit) || wipLimit < 1 || wipLimit > 50) {
    throw new OpsValidationError('wipLimit must be an integer between 1 and 50.');
  }
  database.prepare(`
    INSERT INTO ops_settings (organization_id, wip_limit, updated_at, updated_by)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(organization_id) DO UPDATE SET
      wip_limit = excluded.wip_limit,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by
  `).run(organization.id, wipLimit, new Date().toISOString(), actor);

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
