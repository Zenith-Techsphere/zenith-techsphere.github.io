export class QualificationConfigurationError extends Error {}

function readWeight(weights, value) {
  const weight = weights[value];
  return Number.isFinite(weight) ? weight : 0;
}

function categoryForScore(thresholds, score) {
  const ordered = [
    ['high_intent', thresholds.highIntent],
    ['qualified', thresholds.qualified],
    ['potential_fit', thresholds.potentialFit],
  ];
  for (const [category, minimum] of ordered) {
    if (score >= minimum) return category;
  }
  return 'low_fit';
}

export function evaluateQualification(ruleSet, answers) {
  if (!ruleSet || typeof ruleSet !== 'object') {
    throw new QualificationConfigurationError('qualification rules are missing');
  }

  const weights = ruleSet.weights ?? {};
  const thresholds = ruleSet.thresholds ?? {};
  if (
    !Number.isFinite(thresholds.potentialFit)
    || !Number.isFinite(thresholds.qualified)
    || !Number.isFinite(thresholds.highIntent)
  ) {
    throw new QualificationConfigurationError('qualification thresholds are invalid');
  }

  let score = 0;
  const reasons = [];
  const add = (code, points, reason) => {
    if (!points) return;
    score += points;
    reasons.push({ code, points, reason });
  };

  add(
    'enquiry_volume',
    readWeight(weights.enquiryVolume ?? {}, answers.enquiryVolume),
    `Monthly enquiry volume: ${answers.enquiryVolume}`,
  );
  add(
    'buying_readiness',
    readWeight(weights.buyingReadiness ?? {}, answers.buyingReadiness),
    `Buying readiness: ${answers.buyingReadiness}`,
  );
  add(
    'budget_band',
    readWeight(weights.budgetBand ?? {}, answers.budgetBand),
    `Budget band: ${answers.budgetBand}`,
  );
  add(
    'team_size',
    readWeight(weights.teamSize ?? {}, answers.teamSize),
    `Team size: ${answers.teamSize}`,
  );

  const processes = Array.isArray(answers.currentProcesses)
    ? answers.currentProcesses
    : [];
  const problems = Array.isArray(answers.problems) ? answers.problems : [];
  const disconnectedTools = processes.filter((process) => (
    ['whatsapp', 'phone-calls', 'excel-sheets', 'website-forms', 'meta-leads', 'google-ads']
      .includes(process)
  )).length;
  if (disconnectedTools >= 3) {
    add('multiple_tools', weights.multipleDisconnectedTools ?? 0, 'Multiple disconnected enquiry tools');
  } else if (disconnectedTools >= 1) {
    add('manual_tools', weights.manualToolsPresent ?? 0, 'Manual or disconnected tools are in use');
  }
  if (processes.includes('crm')) {
    add('existing_crm', weights.existingCrm ?? 0, 'Existing CRM may support an improvement engagement');
  }

  const priorityProblems = new Set(ruleSet.priorityProblems ?? []);
  const priorityCount = problems.filter((problem) => priorityProblems.has(problem)).length;
  add(
    'priority_problems',
    Math.min(
      priorityCount * (weights.priorityProblemEach ?? 0),
      weights.priorityProblemMaximum ?? 0,
    ),
    `${priorityCount} high-value operational problem${priorityCount === 1 ? '' : 's'} identified`,
  );
  add(
    'problem_count',
    Math.min(
      problems.length * (weights.problemEach ?? 0),
      weights.problemMaximum ?? 0,
    ),
    `${problems.length} stated workflow problem${problems.length === 1 ? '' : 's'}`,
  );

  if ((answers.requirement ?? '').trim().length >= (ruleSet.requirementMinimumLength ?? 20)) {
    add('clear_requirement', weights.clearRequirement ?? 0, 'A concrete improvement requirement was provided');
  }

  const boundedScore = Math.max(0, Math.min(score, ruleSet.maximumScore ?? 100));
  return {
    score: boundedScore,
    category: categoryForScore(thresholds, boundedScore),
    reasons,
    ruleSetVersion: ruleSet.version,
  };
}

export function loadActiveQualificationRules(database, organizationId, offerId) {
  const record = database.prepare(`
    SELECT version, rules_json
    FROM qualification_rule_sets
    WHERE organization_id = ? AND offer_id = ? AND status = 'active'
  `).get(organizationId, offerId);
  if (!record) {
    throw new QualificationConfigurationError('active qualification rules not found');
  }

  try {
    return { ...JSON.parse(record.rules_json), version: record.version };
  } catch {
    throw new QualificationConfigurationError('qualification rules contain invalid JSON');
  }
}
