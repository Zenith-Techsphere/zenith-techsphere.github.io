import { randomUUID } from 'node:crypto';

export class BudgetNotFoundError extends Error {}
export class BudgetConflictError extends Error {}
export class BudgetValidationError extends Error {}

function validateMonth(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new BudgetValidationError('month must use YYYY-MM');
  }
}

function validateBudgetInput({ monthlyBudgetMinor, currency, expectedVersion }) {
  if (!Number.isSafeInteger(monthlyBudgetMinor) || monthlyBudgetMinor < 0) {
    throw new BudgetValidationError(
      'monthlyBudgetMinor must be a non-negative safe integer',
    );
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new BudgetValidationError('currency must be a three-letter ISO code');
  }
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new BudgetValidationError('expectedVersion must be a positive integer');
  }
}

function getOrganization(database, organizationSlug) {
  return database.prepare(`
    SELECT id, slug, legal_name, display_name, default_currency, timezone
    FROM organizations
    WHERE slug = ?
  `).get(organizationSlug);
}

export function getReportingMonth(
  database,
  organizationSlug,
  now = new Date(),
) {
  const organization = getOrganization(database, organizationSlug);
  if (!organization) {
    throw new BudgetNotFoundError('organization not found');
  }

  const parts = new Intl.DateTimeFormat('en', {
    timeZone: organization.timezone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((part) => part.type === 'year').value;
  const month = parts.find((part) => part.type === 'month').value;
  return `${year}-${month}`;
}

export function getBudgetOverview(database, organizationSlug, month) {
  validateMonth(month);
  const organization = getOrganization(database, organizationSlug);
  if (!organization) {
    throw new BudgetNotFoundError('organization not found');
  }

  const settings = database.prepare(`
    SELECT monthly_budget_minor, currency, version, updated_at, updated_by
    FROM budget_settings
    WHERE organization_id = ?
  `).get(organization.id);
  if (!settings) {
    throw new BudgetNotFoundError('budget settings not found');
  }

  const spend = database.prepare(`
    SELECT COALESCE(SUM(spend_minor), 0) AS actual_spend_minor
    FROM ad_spend_daily
    WHERE organization_id = ?
      AND substr(spend_date, 1, 7) = ?
      AND currency = ?
  `).get(organization.id, month, settings.currency);

  const history = database.prepare(`
    SELECT
      previous_budget_minor,
      new_budget_minor,
      currency,
      previous_version,
      new_version,
      changed_at,
      changed_by
    FROM budget_change_log
    WHERE organization_id = ?
    ORDER BY changed_at DESC
    LIMIT 20
  `).all(organization.id);

  const actualSpendMinor = Number(spend.actual_spend_minor);
  const monthlyBudgetMinor = Number(settings.monthly_budget_minor);

  return {
    organization: {
      id: organization.id,
      slug: organization.slug,
      legalName: organization.legal_name,
      displayName: organization.display_name,
      timezone: organization.timezone,
    },
    month,
    budget: {
      monthlyBudgetMinor,
      actualSpendMinor,
      remainingBudgetMinor: monthlyBudgetMinor - actualSpendMinor,
      currency: settings.currency,
      version: settings.version,
      updatedAt: settings.updated_at,
      updatedBy: settings.updated_by,
    },
    history: history.map((entry) => ({
      previousBudgetMinor: entry.previous_budget_minor,
      newBudgetMinor: entry.new_budget_minor,
      currency: entry.currency,
      previousVersion: entry.previous_version,
      newVersion: entry.new_version,
      changedAt: entry.changed_at,
      changedBy: entry.changed_by,
    })),
  };
}

export function updateMonthlyBudget(
  database,
  organizationSlug,
  input,
  actor,
  now = new Date(),
) {
  validateBudgetInput(input);
  if (typeof actor !== 'string' || actor.trim().length === 0) {
    throw new BudgetValidationError('actor is required');
  }

  const organization = getOrganization(database, organizationSlug);
  if (!organization) {
    throw new BudgetNotFoundError('organization not found');
  }
  if (input.currency !== organization.default_currency) {
    throw new BudgetValidationError(
      `currency must match the organization currency (${organization.default_currency})`,
    );
  }

  database.exec('BEGIN IMMEDIATE;');
  try {
    const current = database.prepare(`
      SELECT monthly_budget_minor, currency, version
      FROM budget_settings
      WHERE organization_id = ?
    `).get(organization.id);
    if (!current) {
      throw new BudgetNotFoundError('budget settings not found');
    }
    if (current.version !== input.expectedVersion) {
      throw new BudgetConflictError(
        `budget changed since it was loaded; current version is ${current.version}`,
      );
    }

    const nextVersion = current.version + 1;
    const timestamp = now.toISOString();
    const result = database.prepare(`
      UPDATE budget_settings
      SET monthly_budget_minor = ?,
          currency = ?,
          version = ?,
          updated_at = ?,
          updated_by = ?
      WHERE organization_id = ? AND version = ?
    `).run(
      input.monthlyBudgetMinor,
      input.currency,
      nextVersion,
      timestamp,
      actor.trim(),
      organization.id,
      current.version,
    );
    if (result.changes !== 1) {
      throw new BudgetConflictError('budget update conflicted with another change');
    }

    database.prepare(`
      INSERT INTO budget_change_log (
        id,
        organization_id,
        previous_budget_minor,
        new_budget_minor,
        currency,
        previous_version,
        new_version,
        changed_at,
        changed_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      organization.id,
      current.monthly_budget_minor,
      input.monthlyBudgetMinor,
      input.currency,
      current.version,
      nextVersion,
      timestamp,
      actor.trim(),
    );

    database.exec('COMMIT;');
    return { version: nextVersion, updatedAt: timestamp };
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}
