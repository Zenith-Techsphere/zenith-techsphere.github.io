export function seedZenithOps(database, now = new Date()) {
  const timestamp = now.toISOString();

  database.prepare(`
    INSERT OR IGNORE INTO ops_settings (
      organization_id, wip_limit, updated_at, updated_by
    ) VALUES ('org_zenith', 2, ?, 'system-seed')
  `).run(timestamp);

  const experiments = [
    [
      'ops_exp_axiom',
      'exp-005',
      'Axiom Research (Offline PLS-SEM)',
      'active_1',
      'PhD scholars and management researchers running PLS-SEM will adopt Axiom offline (Mac/Windows) via zero-install R-script proof, Founding Researcher keys, and Mac App Store ($29 one-time).',
      '1+ paid license or 20+ downloads & warm researcher evaluations',
      '2027-01-11',
      'Build 0.4.1 validated on Mac App Store; #preview R script live; LinkedIn trust threads active (Virat, Dewi).',
    ],
    [
      'ops_exp_up_pharma',
      'exp-007',
      'UP FSDA Pharmacy Compliance Portal',
      'active_2',
      'Lucknow medical stores without a website under UP FSDA order FSDA/OC/2026-27/3208 will pay ₹1,999–₹4,999 for same-day compliance portal + counter QR activation.',
      '1+ paid setup (₹1,999+) clearing ₹1,000 net profit milestone',
      '2027-01-13',
      '16 personalized Lucknow previews live on zenith-techsphere.com/pharma/?s=<slug>; Batch 1 Top-5 outreach ready.',
    ],
    [
      'ops_exp_prune',
      'exp-004',
      'Prune Pro (macOS Disk Cleaner)',
      'passive',
      'macOS developers download direct notarized Prune Free (.zip / Homebrew) and upgrade in-app to Pro ($9 one-time).',
      'Passive free downloads & in-app Pro upgrades',
      null,
      'Moved to passive 2026-12-30; direct Prune-1.1.2.zip live without Gumroad cart.',
    ],
    [
      'ops_exp_homoeonote',
      'homoeonote-b2b',
      'HomoeoNote B2B & Clinic Pro',
      'backlog',
      'Homeopathic clinics (18.18% Play Store conversion) and pharma distributors adopt ₹1,999/yr Clinic Pro & ₹9,999–₹60k HNPRO. sponsorship packs.',
      '10-doctor distributor pilot or Clinic Pro UPI sales',
      null,
      '5 pilot HNPRO. codes already minted (SBL, Schwabe, B. Jain, Bakson, Allen Homoeo).',
    ],
    [
      'ops_exp_medify_careos',
      'medify-care-os',
      'Medify CareOS (Partner Home-Health EHR)',
      'backlog',
      'Medify medical partner funds a scoped home-health EHR/EVV pilot on Medplum/Bahmni.',
      'Signed paid discovery / MVP pilot milestone',
      null,
      'Scoped in economic/MEDIFY_CAREOS_SCOPE.md; hold until Slot 1/2 clears Milestone 1.',
    ],
  ];

  const insertExperiment = database.prepare(`
    INSERT OR IGNORE INTO ops_experiments (
      id, organization_id, code, title, slot_state, hypothesis,
      success_metric, kill_date, notes, updated_at, updated_by
    ) VALUES (?, 'org_zenith', ?, ?, ?, ?, ?, ?, ?, ?, 'system-seed')
  `);
  for (const row of experiments) {
    insertExperiment.run(...row, timestamp);
  }

  const complianceItems = [
    [
      'ops_comp_apple_bank',
      'App Store Connect',
      'IDFC 2709 Bank Account Processing',
      'Arpan',
      '2027-01-05',
      'blocked',
      'Still showing Processing (>24h). Check dev@zenith-techsphere.com for Apple verification email or contact Apple Developer support.',
    ],
    [
      'ops_comp_apple_tax',
      'App Store Connect',
      'Complete W-8BEN-E & Beneficial Owner Tax Forms',
      'Ayushya',
      '2027-01-05',
      'blocked',
      'Required to move Paid Apps Agreement from Pending User Info to Active for Axiom Research IAPs.',
    ],
    [
      'ops_comp_apple_dsa',
      'App Store Connect',
      'Complete EU DSA Trader Declaration & China Availability Check',
      'Ayushya',
      '2027-01-05',
      'blocked',
      'Fill EU DSA trader info and uncheck China mainland (or supply ICP/AIGC filings) before submitting Axiom 1.0.',
    ],
    [
      'ops_comp_play_trader',
      'Google Play',
      'Declare Play Developer Trader Status',
      'Ayushya',
      '2027-02-01',
      'blocked',
      'Account-wide mandatory deadline Feb 1, 2027 — HomoeoNote & BookClub Social risk global removal if missed.',
    ],
    [
      'ops_comp_play_bookclub',
      'Google Play',
      'BookClub Social Location Declaration, Billing v8 & API 36',
      'Ayushya',
      '2027-01-28',
      'pending',
      'Location permission declaration due Jan 28, 2027; Billing Library 8.0.0+ and Target API 36 needed for next update.',
    ],
    [
      'ops_comp_upi_req002',
      'Payments',
      'Activate Domestic UPI / Razorpay Payment Links (REQ-002)',
      'Arpan',
      '2026-12-31',
      'pending',
      'Needed to collect ₹1,999–₹4,999 immediately from Lucknow UP Pharmacy and HomoeoNote Clinic Pro buyers.',
    ],
  ];

  const insertCompliance = database.prepare(`
    INSERT OR IGNORE INTO ops_compliance_items (
      id, organization_id, platform, title, owner, due_date,
      status, details, updated_at, updated_by
    ) VALUES (?, 'org_zenith', ?, ?, ?, ?, ?, ?, ?, 'system-seed')
  `);
  for (const row of complianceItems) {
    insertCompliance.run(...row, timestamp);
  }
}
