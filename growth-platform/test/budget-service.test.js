import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BudgetConflictError,
  BudgetValidationError,
  getBudgetOverview,
  getReportingMonth,
  updateMonthlyBudget,
} from '../src/budget-service.js';
import { openDatabase } from '../src/database.js';

function createDatabase() {
  return openDatabase(':memory:', {
    now: new Date('2026-09-17T00:00:00.000Z'),
  });
}

describe('organization budget', () => {
  it('seeds Zenith with a zero INR budget and zero actual spend', () => {
    const database = createDatabase();
    const overview = getBudgetOverview(database, 'zenith-techsphere', '2026-09');

    assert.equal(overview.budget.monthlyBudgetMinor, 0);
    assert.equal(overview.budget.actualSpendMinor, 0);
    assert.equal(overview.budget.remainingBudgetMinor, 0);
    assert.equal(overview.budget.currency, 'INR');
    assert.equal(overview.budget.version, 1);
    assert.deepEqual(overview.history, []);

    const campaign = database.prepare(`
      SELECT status, planned_budget_minor, currency
      FROM campaigns
      WHERE id = 'campaign_foundation_zero_spend'
    `).get();
    assert.equal(campaign.status, 'draft');
    assert.equal(campaign.planned_budget_minor, 0);
    assert.equal(campaign.currency, 'INR');
    database.close();
  });

  it('uses the organization timezone for the default reporting month', () => {
    const database = createDatabase();
    assert.equal(
      getReportingMonth(
        database,
        'zenith-techsphere',
        new Date('2026-08-31T19:00:00.000Z'),
      ),
      '2026-09',
    );
    database.close();
  });

  it('updates approved budget without changing actual spend', () => {
    const database = createDatabase();
    updateMonthlyBudget(
      database,
      'zenith-techsphere',
      {
        monthlyBudgetMinor: 2_500_000,
        currency: 'INR',
        expectedVersion: 1,
      },
      'test-admin',
      new Date('2026-09-17T01:00:00.000Z'),
    );

    const overview = getBudgetOverview(database, 'zenith-techsphere', '2026-09');
    assert.equal(overview.budget.monthlyBudgetMinor, 2_500_000);
    assert.equal(overview.budget.actualSpendMinor, 0);
    assert.equal(overview.budget.remainingBudgetMinor, 2_500_000);
    assert.equal(overview.budget.version, 2);
    assert.equal(overview.history.length, 1);
    assert.equal(overview.history[0].previousBudgetMinor, 0);
    assert.equal(overview.history[0].newBudgetMinor, 2_500_000);
    database.close();
  });

  it('rejects negative budgets', () => {
    const database = createDatabase();
    assert.throws(
      () => updateMonthlyBudget(
        database,
        'zenith-techsphere',
        {
          monthlyBudgetMinor: -1,
          currency: 'INR',
          expectedVersion: 1,
        },
        'test-admin',
      ),
      BudgetValidationError,
    );
    database.close();
  });

  it('rejects a stale platform edit with an optimistic-lock conflict', () => {
    const database = createDatabase();
    updateMonthlyBudget(
      database,
      'zenith-techsphere',
      {
        monthlyBudgetMinor: 100_000,
        currency: 'INR',
        expectedVersion: 1,
      },
      'first-admin',
    );

    assert.throws(
      () => updateMonthlyBudget(
        database,
        'zenith-techsphere',
        {
          monthlyBudgetMinor: 200_000,
          currency: 'INR',
          expectedVersion: 1,
        },
        'stale-admin',
      ),
      BudgetConflictError,
    );
    database.close();
  });

  it('isolates budget records by organization', () => {
    const database = createDatabase();
    database.prepare(`
      INSERT INTO organizations (
        id, slug, legal_name, display_name, default_currency, timezone, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      'org_client_a',
      'client-a',
      'Client A Private Limited',
      'Client A',
      'INR',
      'Asia/Kolkata',
      '2026-09-17T00:00:00.000Z',
    );
    database.prepare(`
      INSERT INTO budget_settings (
        organization_id, monthly_budget_minor, currency, version, updated_at, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'org_client_a',
      900_000,
      'INR',
      1,
      '2026-09-17T00:00:00.000Z',
      'test-seed',
    );

    const zenith = getBudgetOverview(database, 'zenith-techsphere', '2026-09');
    const client = getBudgetOverview(database, 'client-a', '2026-09');
    assert.equal(zenith.budget.monthlyBudgetMinor, 0);
    assert.equal(client.budget.monthlyBudgetMinor, 900_000);
    database.close();
  });
});
