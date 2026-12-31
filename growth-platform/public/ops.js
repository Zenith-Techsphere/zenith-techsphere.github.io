const ORGANIZATION_SLUG = 'zenith-techsphere';
const opsEndpoint = `/api/v1/organizations/${ORGANIZATION_SLUG}/ops`;

const el = {
  orgSubtitle: document.querySelector('#org-subtitle'),
  status: document.querySelector('#status'),
  kpiNetProfit: document.querySelector('#kpi-net-profit'),
  kpiMilestoneNote: document.querySelector('#kpi-milestone-note'),
  kpiActiveLabel: document.querySelector('#kpi-active-label'),
  kpiActiveBets: document.querySelector('#kpi-active-bets'),
  wipForm: document.querySelector('#wip-form'),
  wipLimitInput: document.querySelector('#wip-limit-input'),
  kpiBlockedGates: document.querySelector('#kpi-blocked-gates'),
  kpiOpenGatesNote: document.querySelector('#kpi-open-gates-note'),
  kpiOpenLeads: document.querySelector('#kpi-open-leads'),
  focusCount: document.querySelector('#focus-count'),
  handoverCard: document.querySelector('#handover-card'),
  handoverDisplay: document.querySelector('#handover-display'),
  handoverDisplayMeta: document.querySelector('#handover-display-meta'),
  handoverEditBtn: document.querySelector('#handover-edit-btn'),
  handoverCancelBtn: document.querySelector('#handover-cancel-btn'),
  handoverForm: document.querySelector('#handover-form'),
  handoverNote: document.querySelector('#handover-note'),
  handoverMeta: document.querySelector('#handover-meta'),
  handoverSaveBtn: document.querySelector('#handover-save-btn'),
  dailyFocusList: document.querySelector('#daily-focus-list'),
  emptyFocus: document.querySelector('#empty-focus'),
  experimentsList: document.querySelector('#experiments-list'),
  complianceRows: document.querySelector('#compliance-rows'),
  ledgerRows: document.querySelector('#ledger-rows'),
  emptyLedger: document.querySelector('#empty-ledger'),
  ledgerTotals: document.querySelector('#ledger-totals'),
  activityRows: document.querySelector('#activity-rows'),
  emptyActivity: document.querySelector('#empty-activity'),
  activityFilterActor: document.querySelector('#activity-filter-actor'),
  activityFilterCategory: document.querySelector('#activity-filter-category'),
  activityForm: document.querySelector('#activity-form'),
  activitySubmitBtn: document.querySelector('#activity-submit-btn'),
  experimentForm: document.querySelector('#experiment-form'),
  complianceForm: document.querySelector('#compliance-form'),
  ledgerForm: document.querySelector('#ledger-form'),
};

let latestActivities = [];

const ACTIVITY_CATEGORY_LABELS = {
  linkedin_community: 'LinkedIn & Community',
  sales_outreach: 'Sales & Outreach',
  product_release: 'Product & Store Release',
  content_blog: 'Content / Blog',
  finance_compliance: 'Finance & Compliance',
  engineering: 'Engineering',
};

const ACTIVITY_SOURCE_LABELS = {
  team_log: 'Team Log',
  campaign_effort: 'Campaign Effort',
  distribution: 'Published',
  ops_experiment: 'Initiative Update',
  ops_gate: 'Gate Update',
  ops_handover: 'Pinned Handover',
  ops_ledger: 'Ledger',
  crm_lead: 'CRM Lead',
};

const BROWSER_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const DISPLAY_LOCALE = (BROWSER_TIMEZONE === 'Asia/Kolkata' || BROWSER_TIMEZONE === 'Asia/Calcutta')
  ? 'en-IN'
  : undefined;

function localDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function formatLocalDateTime(value) {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(dt);
}

function formatLocalTime(value) {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(dt);
}

function renderLinkedText(container, text) {
  container.replaceChildren();
  const urlPattern = /https:\/\/[^\s<>()]+/g;
  let cursor = 0;
  for (const match of text.matchAll(urlPattern)) {
    const url = match[0].replace(/[.,;:!?)]+$/, '');
    if (match.index > cursor) {
      container.append(document.createTextNode(text.slice(cursor, match.index)));
    }
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = url;
    container.append(anchor);
    cursor = match.index + url.length;
  }
  if (cursor < text.length) {
    container.append(document.createTextNode(text.slice(cursor)));
  }
}

const SLOT_LABELS = {
  active: 'Active',
  active_1: 'Active Slot 1',
  active_2: 'Active Slot 2',
  passive: 'Passive',
  backlog: 'Backlog',
  killed: 'Archived',
};

function formatInr(minor) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

function rupeesToMinor(value) {
  const clean = String(value ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) {
    throw new Error('Enter a valid non-negative amount with up to 2 decimal places.');
  }
  const [rupees, paise = ''] = clean.split('.');
  return Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
}

function setStatus(message, kind = 'info') {
  el.status.textContent = message;
  el.status.dataset.kind = kind;
}

async function apiJson(url, options = {}) {
  const response = await window.ZenithAuth.request(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.message ?? 'Request failed.');
  return body;
}

function renderExperiments(experiments) {
  el.experimentsList.replaceChildren();
  for (const exp of experiments) {
    const card = document.createElement('article');
    card.className = 'ops-card';
    card.dataset.slot = exp.slotState;

    const head = document.createElement('div');
    head.className = 'ops-card-head';
    const title = document.createElement('h3');
    title.textContent = `${exp.title} (${exp.code})`;
    const pill = document.createElement('span');
    pill.className = 'ops-pill';
    pill.textContent = SLOT_LABELS[exp.slotState] ?? exp.slotState;
    head.append(title, pill);

    const hyp = document.createElement('p');
    hyp.className = 'ops-meta';
    hyp.textContent = exp.hypothesis;

    const metric = document.createElement('p');
    metric.className = 'ops-meta';
    metric.textContent = `Target: ${exp.successMetric}${exp.killDate ? ` · Gate: ${exp.killDate}` : ''}`;

    const controls = document.createElement('div');
    controls.className = 'ops-inline-controls';

    const select = document.createElement('select');
    select.setAttribute('aria-label', `Slot for ${exp.title}`);
    for (const [val, label] of Object.entries(SLOT_LABELS)) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      if (val === exp.slotState) opt.selected = true;
      select.append(opt);
    }

    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.value = exp.notes;
    noteInput.placeholder = 'Update status note…';
    noteInput.setAttribute('aria-label', `Notes for ${exp.title}`);

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      try {
        const next = await apiJson(`${opsEndpoint}/experiments/${encodeURIComponent(exp.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ slotState: select.value, notes: noteInput.value }),
        });
        renderAll(next);
        setStatus(`Updated ${exp.title}.`, 'success');
      } catch (err) {
        setStatus(err.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    controls.append(select, noteInput, saveBtn);
    card.append(head, hyp, metric, controls);
    if (exp.campaignId || exp.offerSlug) {
      const links = document.createElement('div');
      links.className = 'ops-card-links';
      if (exp.campaignId) {
        const campaignLink = document.createElement('a');
        campaignLink.href = `/campaigns/?campaign=${encodeURIComponent(exp.campaignId)}`;
        campaignLink.textContent = 'Open Campaign →';
        links.append(campaignLink);
      }
      if (exp.offerSlug) {
        const crmLink = document.createElement('a');
        crmLink.href = `/crm/?offer=${encodeURIComponent(exp.offerSlug)}`;
        crmLink.textContent = 'Open CRM Leads →';
        links.append(crmLink);
      }
      card.append(links);
    }
    el.experimentsList.append(card);
  }
}

function renderCompliance(items) {
  el.complianceRows.replaceChildren();
  for (const item of items) {
    const tr = document.createElement('tr');

    const tdPlatform = document.createElement('td');
    tdPlatform.textContent = item.platform;

    const tdTitle = document.createElement('td');
    const strong = document.createElement('strong');
    strong.textContent = item.title;
    const sub = document.createElement('div');
    sub.className = 'ops-meta';
    sub.textContent = item.details;
    tdTitle.append(strong, sub);

    const tdOwner = document.createElement('td');
    const ownerSelect = document.createElement('select');
    ownerSelect.setAttribute('aria-label', `Owner for ${item.title}`);
    const ownerOptions = ['Ayushya', 'Arpan', 'Nainshee'];
    if (!ownerOptions.includes(item.owner)) ownerOptions.unshift(item.owner);
    for (const person of ownerOptions) {
      const opt = document.createElement('option');
      opt.value = person;
      opt.textContent = person;
      if (person === item.owner) opt.selected = true;
      ownerSelect.append(opt);
    }
    ownerSelect.addEventListener('change', async () => {
      ownerSelect.disabled = true;
      try {
        const next = await apiJson(`${opsEndpoint}/compliance/${encodeURIComponent(item.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ owner: ownerSelect.value }),
        });
        renderAll(next);
        setStatus(`Updated "${item.title}" owner → ${ownerSelect.value}.`, 'success');
      } catch (err) {
        setStatus(err.message, 'error');
      } finally {
        ownerSelect.disabled = false;
      }
    });
    tdOwner.append(ownerSelect);

    const tdDue = document.createElement('td');
    tdDue.textContent = item.dueDate ?? '—';

    const tdStatus = document.createElement('td');
    const select = document.createElement('select');
    select.setAttribute('aria-label', `Status for ${item.title}`);
    for (const st of ['blocked', 'in_progress', 'pending', 'done']) {
      const opt = document.createElement('option');
      opt.value = st;
      opt.textContent = st;
      if (st === item.status) opt.selected = true;
      select.append(opt);
    }
    select.addEventListener('change', async () => {
      select.disabled = true;
      try {
        const next = await apiJson(`${opsEndpoint}/compliance/${encodeURIComponent(item.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: select.value }),
        });
        renderAll(next);
        setStatus(`Updated "${item.title}" → ${select.value}.`, 'success');
      } catch (err) {
        setStatus(err.message, 'error');
      } finally {
        select.disabled = false;
      }
    });
    tdStatus.append(select);

    tr.append(tdPlatform, tdTitle, tdOwner, tdDue, tdStatus);
    el.complianceRows.append(tr);
  }
}

function renderLedger(entries, summary) {
  el.ledgerRows.replaceChildren();
  el.emptyLedger.hidden = entries.length > 0;
  el.ledgerTotals.textContent = `Gross ${formatInr(summary.grossReceiptsMinor)} · GST ${formatInr(summary.outputGstMinor)} · Fees ${formatInr(summary.feeMinor)}`;

  for (const row of entries) {
    const tr = document.createElement('tr');
    const cells = [
      row.entryDate,
      row.entity,
      row.experimentCode,
      row.entryType,
      formatInr(row.grossMinor),
      formatInr(row.gstMinor),
      formatInr(row.feeMinor),
      formatInr(row.netMinor),
      row.description,
    ];
    for (const text of cells) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.append(td);
    }
    el.ledgerRows.append(tr);
  }
}

const URGENCY_LABELS = {
  overdue: 'Overdue',
  due_today: 'Due Today',
  blocked: 'Blocked',
  due_soon: 'Due Soon',
};

function renderDailyFocus(items = [], todayDate = '') {
  const localToday = localDateString();
  el.dailyFocusList.replaceChildren();
  el.emptyFocus.hidden = items.length > 0;
  el.focusCount.textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'} · ${localToday || todayDate}`;

  for (const item of items) {
    const row = document.createElement('article');
    row.className = 'ops-focus-item';

    const left = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = item.title;
    const dueLabel = item.dueAt
      ? formatLocalDateTime(item.dueAt)
      : (item.dueDate ?? '');
    const meta = document.createElement('p');
    meta.className = 'ops-meta';
    meta.textContent = `${item.owner}${dueLabel ? ` · Due ${dueLabel}` : ''}${item.details ? ` — ${item.details}` : ''}`;
    left.append(title, meta);

    const right = document.createElement('div');
    right.className = 'ops-focus-right';
    const badge = document.createElement('span');
    badge.className = 'ops-pill';
    badge.dataset.urgency = item.urgency;
    badge.textContent = URGENCY_LABELS[item.urgency] ?? item.urgency;
    const link = document.createElement('a');
    link.href = item.linkHref || '#';
    link.textContent = 'Open →';
    right.append(badge, link);

    row.append(left, right);
    el.dailyFocusList.append(row);
  }
}

function renderActivities() {
  const actorFilter = el.activityFilterActor.value;
  const categoryFilter = el.activityFilterCategory.value;
  const filtered = latestActivities.filter((item) => {
    if (actorFilter && item.actor.toLowerCase() !== actorFilter.toLowerCase()) return false;
    if (categoryFilter && item.category !== categoryFilter) return false;
    return true;
  });

  el.activityRows.replaceChildren();
  el.emptyActivity.hidden = filtered.length > 0;

  for (const item of filtered) {
    const tr = document.createElement('tr');

    const tdDate = document.createElement('td');
    const usesBrowserInstant = item.occurredAt && item.source !== 'team_log' && item.source !== 'ops_ledger';
    const displayDate = usesBrowserInstant
      ? localDateString(new Date(item.occurredAt))
      : item.activityDate;
    const dateLine = document.createElement('div');
    dateLine.textContent = displayDate;
    tdDate.append(dateLine);
    if (item.occurredAt) {
      const timeLine = document.createElement('div');
      timeLine.className = 'ops-meta';
      timeLine.textContent = formatLocalTime(item.occurredAt);
      tdDate.append(timeLine);
    }

    const tdActor = document.createElement('td');
    tdActor.textContent = item.actor;

    const tdArea = document.createElement('td');
    const areaTitle = document.createElement('div');
    areaTitle.textContent = ACTIVITY_CATEGORY_LABELS[item.category] ?? item.category;
    const sourceBadge = document.createElement('span');
    sourceBadge.className = 'ops-pill';
    sourceBadge.textContent = ACTIVITY_SOURCE_LABELS[item.source] ?? item.source;
    tdArea.append(areaTitle, sourceBadge);

    const tdCode = document.createElement('td');
    tdCode.textContent = item.initiativeCode || '—';

    const tdSummary = document.createElement('td');
    const summaryEl = document.createElement('strong');
    summaryEl.textContent = item.summary;
    tdSummary.append(summaryEl);
    if (item.minutesSpent !== null && item.minutesSpent !== undefined) {
      const mins = document.createElement('span');
      mins.className = 'ops-meta';
      mins.textContent = ` (${item.minutesSpent}m)`;
      tdSummary.append(mins);
    }
    if (item.details) {
      const detailsEl = document.createElement('div');
      detailsEl.className = 'ops-meta';
      detailsEl.textContent = item.details;
      tdSummary.append(detailsEl);
    }

    tr.append(tdDate, tdActor, tdArea, tdCode, tdSummary);
    el.activityRows.append(tr);
  }
}

function renderHandover(summary, { editing = false } = {}) {
  const note = summary.handoverNote ?? '';
  const hasNote = Boolean(note.trim());
  const metaText = summary.handoverUpdatedAt
    ? `Saved ${formatLocalDateTime(summary.handoverUpdatedAt)} by ${summary.handoverUpdatedBy || 'team'}`
    : 'Not saved yet';

  el.handoverNote.value = note;
  el.handoverMeta.textContent = metaText;
  el.handoverDisplayMeta.textContent = metaText;

  if (hasNote) {
    renderLinkedText(el.handoverDisplay, note);
  } else {
    el.handoverDisplay.replaceChildren();
  }

  const showEditor = editing || !hasNote;
  el.handoverCard.hidden = !hasNote || showEditor;
  el.handoverForm.hidden = !showEditor;
  el.handoverCancelBtn.hidden = !hasNote;
}

function renderAll(data) {
  const { organization, summary, dailyFocus = [], experiments, complianceItems, ledgerEntries, activities = [] } = data;
  el.orgSubtitle.textContent = `${organization.legalName} · Unified control plane`;
  el.kpiNetProfit.textContent = formatInr(summary.netProfitMinor);
  const pct = Math.max(0, Math.min(100, Math.round((summary.netProfitMinor / summary.milestoneTargetMinor) * 100)));
  el.kpiMilestoneNote.textContent = `${pct}% of ${formatInr(summary.milestoneTargetMinor)} milestone`;
  el.kpiActiveLabel.textContent = `Active Bets (WIP ≤ ${summary.wipLimit})`;
  el.kpiActiveBets.textContent = `${summary.activeCount} / ${summary.wipLimit}`;
  el.wipLimitInput.value = String(summary.wipLimit);
  el.kpiBlockedGates.textContent = String(summary.blockedComplianceCount);
  el.kpiOpenGatesNote.textContent = `${summary.openComplianceCount} total open gates`;
  el.kpiOpenLeads.textContent = `${summary.openLeads} (${summary.totalLeads} total)`;
  renderHandover(summary);

  latestActivities = activities;
  renderDailyFocus(dailyFocus, summary.todayDate);
  renderExperiments(experiments);
  renderCompliance(complianceItems);
  renderActivities();
  renderLedger(ledgerEntries, summary);
}

el.handoverEditBtn.addEventListener('click', () => {
  el.handoverCard.hidden = true;
  el.handoverForm.hidden = false;
  el.handoverNote.focus();
});

el.handoverCancelBtn.addEventListener('click', () => {
  el.handoverForm.hidden = true;
  el.handoverCard.hidden = false;
});

el.handoverForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  el.handoverSaveBtn.disabled = true;
  try {
    const next = await apiJson(`${opsEndpoint}/settings`, {
      method: 'PATCH',
      body: JSON.stringify({ handoverNote: el.handoverNote.value }),
    });
    renderAll(next);
    setStatus('Session handover note saved.', 'success');
  } catch (err) {
    setStatus(err.message, 'error');
  } finally {
    el.handoverSaveBtn.disabled = false;
  }
});

el.wipForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const next = await apiJson(`${opsEndpoint}/settings`, {
      method: 'PATCH',
      body: JSON.stringify({ wipLimit: Number(el.wipLimitInput.value) }),
    });
    renderAll(next);
    setStatus(`WIP limit updated to ${next.summary.wipLimit}.`, 'success');
  } catch (err) {
    setStatus(err.message, 'error');
  }
});

el.experimentForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const fd = new FormData(el.experimentForm);
  try {
    const next = await apiJson(`${opsEndpoint}/experiments`, {
      method: 'POST',
      body: JSON.stringify({
        code: fd.get('code'),
        title: fd.get('title'),
        slotState: fd.get('slotState'),
        killDate: fd.get('killDate') || null,
        hypothesis: fd.get('hypothesis'),
        successMetric: fd.get('successMetric'),
        notes: fd.get('notes'),
      }),
    });
    el.experimentForm.reset();
    renderAll(next);
    setStatus('Initiative added.', 'success');
  } catch (err) {
    setStatus(err.message, 'error');
  }
});

el.complianceForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const fd = new FormData(el.complianceForm);
  try {
    const next = await apiJson(`${opsEndpoint}/compliance`, {
      method: 'POST',
      body: JSON.stringify({
        platform: fd.get('platform'),
        title: fd.get('title'),
        owner: fd.get('owner'),
        dueDate: fd.get('dueDate') || null,
        status: 'pending',
        details: fd.get('details'),
      }),
    });
    el.complianceForm.reset();
    renderAll(next);
    setStatus('Compliance gate added.', 'success');
  } catch (err) {
    setStatus(err.message, 'error');
  }
});

el.ledgerForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const fd = new FormData(el.ledgerForm);
  try {
    const next = await apiJson(`${opsEndpoint}/ledger`, {
      method: 'POST',
      body: JSON.stringify({
        entryDate: fd.get('entryDate'),
        entity: fd.get('entity'),
        experimentCode: fd.get('experimentCode'),
        entryType: fd.get('entryType'),
        gstMode: fd.get('gstMode'),
        amountMinor: rupeesToMinor(fd.get('amountRupees')),
        feeMinor: rupeesToMinor(fd.get('feeRupees') || '0'),
        description: fd.get('description'),
      }),
    });
    el.ledgerForm.reset();
    el.ledgerForm.querySelector('[name="entryDate"]').value = localDateString();
    el.ledgerForm.querySelector('[name="feeRupees"]').value = '0.00';
    renderAll(next);
    setStatus('Ledger entry recorded.', 'success');
  } catch (err) {
    setStatus(err.message, 'error');
  }
});

el.activityFilterActor.addEventListener('change', renderActivities);
el.activityFilterCategory.addEventListener('change', renderActivities);

el.activityForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  el.activitySubmitBtn.disabled = true;
  const fd = new FormData(el.activityForm);
  const rawMinutes = String(fd.get('minutesSpent') ?? '').trim();
  try {
    const next = await apiJson(`${opsEndpoint}/activities`, {
      method: 'POST',
      body: JSON.stringify({
        activityDate: fd.get('activityDate'),
        actor: fd.get('actor'),
        category: fd.get('category'),
        initiativeCode: fd.get('initiativeCode'),
        minutesSpent: rawMinutes ? Number(rawMinutes) : null,
        summary: fd.get('summary'),
        outcome: fd.get('outcome'),
      }),
    });
    el.activityForm.reset();
    el.activityForm.querySelector('[name="activityDate"]').value = localDateString();
    renderAll(next);
    setStatus('Activity logged to team feed.', 'success');
  } catch (err) {
    setStatus(err.message, 'error');
  } finally {
    el.activitySubmitBtn.disabled = false;
  }
});

async function init() {
  el.ledgerForm.querySelector('[name="entryDate"]').value = localDateString();
  el.activityForm.querySelector('[name="activityDate"]').value = localDateString();
  try {
    renderAll(await apiJson(opsEndpoint));
    setStatus('All active bets, store gates, and ledger totals synced.', 'safe');
  } catch (err) {
    setStatus(err.message, 'error');
  }
}

init();
