import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { seedOrganicCampaign } from './organic-seed.js';
import { seedZenithOps } from './ops-seed.js';

const SOURCE_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const DEFAULT_MIGRATIONS_DIRECTORY = join(SOURCE_DIRECTORY, '..', 'migrations');

export function openDatabase(filename, options = {}) {
  if (filename !== ':memory:') {
    mkdirSync(dirname(filename), { recursive: true });
  }

  const database = new DatabaseSync(filename);
  database.exec('PRAGMA foreign_keys = ON;');
  database.exec('PRAGMA busy_timeout = 5000;');
  if (filename !== ':memory:') {
    database.exec('PRAGMA journal_mode = WAL;');
    database.exec('PRAGMA synchronous = FULL;');
  }

  applyMigrations(database, options.migrationsDirectory);
  seedZenith(database, options.now);
  seedAcquisition(database, options.now);
  seedOrganicCampaign(database, options.now);
  seedZenithOps(database, options.now);
  return database;
}

export function applyMigrations(
  database,
  migrationsDirectory = DEFAULT_MIGRATIONS_DIRECTORY,
) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = database.prepare('SELECT name FROM schema_migrations')
    .all()
    .map((row) => row.name);
  const appliedNames = new Set(applied);
  const migrationNames = readdirSync(migrationsDirectory)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  for (const name of migrationNames) {
    if (appliedNames.has(name)) continue;

    const sql = readFileSync(join(migrationsDirectory, name), 'utf8');
    database.exec('BEGIN IMMEDIATE;');
    try {
      database.exec(sql);
      database.prepare(
        'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)',
      ).run(name, new Date().toISOString());
      database.exec('COMMIT;');
    } catch (error) {
      database.exec('ROLLBACK;');
      throw error;
    }
  }
}

export function seedZenith(database, now = new Date()) {
  const timestamp = now.toISOString();
  database.prepare(`
    INSERT OR IGNORE INTO organizations (
      id,
      slug,
      legal_name,
      display_name,
      default_currency,
      timezone,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    'org_zenith',
    'zenith-techsphere',
    'Zenith Techsphere Private Limited',
    'Zenith Techsphere',
    'INR',
    'Asia/Kolkata',
    timestamp,
  );

  database.prepare(`
    INSERT OR IGNORE INTO budget_settings (
      organization_id,
      monthly_budget_minor,
      currency,
      version,
      updated_at,
      updated_by
    ) VALUES (?, 0, ?, 1, ?, ?)
  `).run('org_zenith', 'INR', timestamp, 'system-seed');
}

export function seedAcquisition(database, now = new Date()) {
  const timestamp = now.toISOString();
  const offers = [
    ['offer_whatsapp_crm', 'whatsapp-crm-workflow', 'WhatsApp-to-CRM Revenue Workflow'],
    ['offer_mvp_sprint', 'mvp-launch-sprint', 'MVP Launch Sprint'],
  ];
  const insertOffer = database.prepare(`
    INSERT OR IGNORE INTO offers (
      id, organization_id, slug, name, status, created_at
    ) VALUES (?, 'org_zenith', ?, ?, 'draft', ?)
  `);
  for (const [id, slug, name] of offers) {
    insertOffer.run(id, slug, name, timestamp);
  }

  const funnels = [
    ['funnel_whatsapp_crm_v1', 'offer_whatsapp_crm', 'WhatsApp-to-CRM acquisition funnel'],
    ['funnel_mvp_sprint_v1', 'offer_mvp_sprint', 'MVP Launch Sprint acquisition funnel'],
  ];
  const insertFunnel = database.prepare(`
    INSERT OR IGNORE INTO funnels (
      id, organization_id, offer_id, name, version, status, created_at
    ) VALUES (?, 'org_zenith', ?, ?, 1, 'draft', ?)
  `);
  for (const [id, offerId, name] of funnels) {
    insertFunnel.run(id, offerId, name, timestamp);
  }

  const stages = [
    ['stage_new', 'new', 'New', 10, 'open'],
    ['stage_contact_attempt', 'contact_attempt', 'Contact attempt', 20, 'open'],
    ['stage_contacted', 'contacted', 'Contacted', 30, 'open'],
    ['stage_qualified', 'qualified', 'Qualified', 40, 'open'],
    ['stage_discovery_booked', 'discovery_booked', 'Discovery booked', 50, 'open'],
    ['stage_discovery_completed', 'discovery_completed', 'Discovery completed', 60, 'open'],
    ['stage_solution_fit', 'solution_fit', 'Solution fit', 70, 'open'],
    ['stage_proposal_sent', 'proposal_sent', 'Proposal sent', 80, 'open'],
    ['stage_negotiation', 'negotiation', 'Negotiation', 90, 'open'],
    ['stage_closed_won', 'closed_won', 'Closed won', 100, 'won'],
    ['stage_closed_lost', 'closed_lost', 'Closed lost', 110, 'lost'],
    ['stage_disqualified', 'disqualified', 'Disqualified', 120, 'lost'],
    ['stage_nurture', 'nurture', 'Nurture', 130, 'open'],
  ];
  const insertStage = database.prepare(`
    INSERT OR IGNORE INTO pipeline_stages (
      id, organization_id, code, name, position, classification, created_at
    ) VALUES (?, 'org_zenith', ?, ?, ?, ?, ?)
  `);
  for (const [id, code, name, position, classification] of stages) {
    insertStage.run(id, code, name, position, classification, timestamp);
  }

  const sources = [
    ['source_direct', 'direct', 'Direct', 'direct'],
    ['source_meta', 'meta', 'Meta Ads', 'paid_social'],
    ['source_google', 'google', 'Google Ads', 'paid_search'],
    ['source_linkedin', 'linkedin', 'LinkedIn', 'paid_social_b2b'],
    ['source_referral', 'referral', 'Referral', 'referral'],
    ['source_organic', 'organic', 'Organic social/search', 'organic'],
  ];
  const insertSource = database.prepare(`
    INSERT OR IGNORE INTO traffic_sources (
      id, organization_id, code, name, channel, created_at
    ) VALUES (?, 'org_zenith', ?, ?, ?, ?)
  `);
  for (const [id, code, name, channel] of sources) {
    insertSource.run(id, code, name, channel, timestamp);
  }

  database.prepare(`
    INSERT OR IGNORE INTO campaigns (
      id,
      organization_id,
      offer_id,
      traffic_source_id,
      name,
      status,
      planned_budget_minor,
      currency,
      utm_source,
      utm_medium,
      utm_campaign,
      created_at
    ) VALUES (
      'campaign_foundation_zero_spend',
      'org_zenith',
      'offer_whatsapp_crm',
      NULL,
      'Foundation and end-to-end testing',
      'draft',
      0,
      'INR',
      'internal',
      'test',
      'in_whatsapp_crm_foundation_202609',
      ?
    )
  `).run(timestamp);

  database.exec(`
    UPDATE offers
    SET status = CASE
      WHEN id IN (
        'offer_whatsapp_crm',
        'offer_axiom_research',
        'offer_up_pharmacy',
        'offer_prune_macos',
        'offer_homoeonote'
      ) THEN 'active'
      ELSE 'draft'
    END
    WHERE organization_id = 'org_zenith';

    UPDATE funnels
    SET status = CASE
      WHEN id IN (
        'funnel_whatsapp_crm_v1',
        'funnel_axiom_research_v1',
        'funnel_up_pharmacy_v1',
        'funnel_prune_macos_v1',
        'funnel_homoeonote_v1'
      ) THEN 'active'
      ELSE 'draft'
    END
    WHERE organization_id = 'org_zenith';

    UPDATE pipeline_stages SET is_active = 0
    WHERE organization_id = 'org_zenith';

    UPDATE pipeline_stages SET code = 'new', name = 'New', is_active = 1
    WHERE id = 'stage_new';
    UPDATE pipeline_stages SET code = 'reviewing', name = 'Reviewing', is_active = 1
    WHERE id = 'stage_contact_attempt';
    UPDATE pipeline_stages SET code = 'qualified', name = 'Qualified', is_active = 1
    WHERE id = 'stage_qualified';
    UPDATE pipeline_stages
    SET code = 'discovery_scheduled', name = 'Discovery Scheduled', is_active = 1
    WHERE id = 'stage_discovery_booked';
    UPDATE pipeline_stages
    SET code = 'discovery_completed', name = 'Discovery Completed', is_active = 1
    WHERE id = 'stage_discovery_completed';
    UPDATE pipeline_stages SET code = 'proposal', name = 'Proposal', is_active = 1
    WHERE id = 'stage_proposal_sent';
    UPDATE pipeline_stages SET code = 'negotiation', name = 'Negotiation', is_active = 1
    WHERE id = 'stage_negotiation';
    UPDATE pipeline_stages SET code = 'won', name = 'Won', is_active = 1
    WHERE id = 'stage_closed_won';
    UPDATE pipeline_stages SET code = 'lost', name = 'Lost', is_active = 1
    WHERE id = 'stage_closed_lost';
  `);

  const activeProductOffers = [
    ['offer_axiom_research', 'axiom-research', 'Axiom — Research & Citations App'],
    ['offer_up_pharmacy', 'up-pharmacy-compliance', 'UP FSDA Pharmacy Compliance Suite'],
    ['offer_prune_macos', 'prune-macos', 'Prune — macOS Developer Disk Cleaner'],
    ['offer_homoeonote', 'homoeonote', 'HomoeoNote — Clinic Practice & Case App'],
  ];
  const insertActiveOffer = database.prepare(`
    INSERT OR IGNORE INTO offers (
      id, organization_id, slug, name, status, created_at
    ) VALUES (?, 'org_zenith', ?, ?, 'active', ?)
  `);
  for (const [id, slug, name] of activeProductOffers) {
    insertActiveOffer.run(id, slug, name, timestamp);
  }

  const activeProductFunnels = [
    ['funnel_axiom_research_v1', 'offer_axiom_research', 'Axiom Research & App Store Funnel'],
    ['funnel_up_pharmacy_v1', 'offer_up_pharmacy', 'UP Pharmacy Field & Portal Funnel'],
    ['funnel_prune_macos_v1', 'offer_prune_macos', 'Prune $9 Lifetime License Funnel'],
    ['funnel_homoeonote_v1', 'offer_homoeonote', 'HomoeoNote Clinic Onboarding Funnel'],
  ];
  const insertActiveFunnel = database.prepare(`
    INSERT OR IGNORE INTO funnels (
      id, organization_id, offer_id, name, version, status, created_at
    ) VALUES (?, 'org_zenith', ?, ?, 1, 'active', ?)
  `);
  for (const [id, offerId, name] of activeProductFunnels) {
    insertActiveFunnel.run(id, offerId, name, timestamp);
  }

  const rules = {
    version: 1,
    maximumScore: 100,
    requirementMinimumLength: 20,
    thresholds: {
      potentialFit: 30,
      qualified: 52,
      highIntent: 70,
    },
    weights: {
      enquiryVolume: {
        'under-30': 2,
        '30-100': 10,
        '101-500': 18,
        '500-plus': 22,
      },
      buyingReadiness: {
        exploring: 2,
        'planning-1-3-months': 10,
        'actively-looking': 20,
        'existing-system-improvement': 16,
      },
      budgetBand: {
        'below-25000': 0,
        '25000-75000': 6,
        '75000-200000': 14,
        '200000-plus': 20,
        'not-sure': 4,
      },
      teamSize: {
        '1-5': 2,
        '6-20': 7,
        '21-50': 10,
        '51-100': 12,
        '100-plus': 12,
      },
      multipleDisconnectedTools: 8,
      manualToolsPresent: 4,
      existingCrm: 3,
      priorityProblemEach: 3,
      priorityProblemMaximum: 9,
      problemEach: 1,
      problemMaximum: 6,
      clearRequirement: 5,
    },
    priorityProblems: [
      'leads-not-followed-up',
      'slow-response',
      'no-attribution',
      'no-clear-pipeline',
    ],
  };
  database.prepare(`
    INSERT OR IGNORE INTO qualification_rule_sets (
      id,
      organization_id,
      offer_id,
      version,
      status,
      rules_json,
      created_at
    ) VALUES (?, ?, ?, ?, 'active', ?, ?)
  `).run(
    'qualification_whatsapp_crm_v1',
    'org_zenith',
    'offer_whatsapp_crm',
    1,
    JSON.stringify(rules),
    timestamp,
  );
}
