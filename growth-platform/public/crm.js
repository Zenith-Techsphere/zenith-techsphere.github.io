const ORGANIZATION_SLUG = 'zenith-techsphere';
const API_BASE = `/api/v1/organizations/${ORGANIZATION_SLUG}`;

const elements = {
  status: document.querySelector('#status'),
  rows: document.querySelector('#lead-rows'),
  count: document.querySelector('#lead-count'),
  empty: document.querySelector('#empty-leads'),
  filters: {
    stage: document.querySelector('#filter-stage'),
    qualification: document.querySelector('#filter-qualification'),
    source: document.querySelector('#filter-source'),
    offer: document.querySelector('#filter-offer'),
  },
  clearFilters: document.querySelector('#clear-filters'),
  placeholder: document.querySelector('#detail-placeholder'),
  detail: document.querySelector('#detail-content'),
  detailName: document.querySelector('#detail-name'),
  detailReference: document.querySelector('#detail-reference'),
  qualification: document.querySelector('#detail-qualification'),
  stageForm: document.querySelector('#stage-form'),
  stageSelect: document.querySelector('#stage-select'),
  stageReason: document.querySelector('#stage-reason'),
  contact: document.querySelector('#contact-details'),
  requirements: document.querySelector('#requirement-details'),
  attribution: document.querySelector('#attribution-details'),
  consents: document.querySelector('#consent-list'),
  qualificationList: document.querySelector('#qualification-list'),
  followUps: document.querySelector('#followup-list'),
  history: document.querySelector('#history-list'),
  activities: document.querySelector('#activity-list'),
  revenueSection: document.querySelector('#revenue-section'),
  revenueForm: document.querySelector('#revenue-form'),
  revenueList: document.querySelector('#revenue-list'),
  manualLeadPanel: document.querySelector('#manual-lead-panel'),
  manualLeadForm: document.querySelector('#manual-lead-form'),
  manualLeadOffer: document.querySelector('#ml-offer'),
  manualLeadSubmit: document.querySelector('#manual-lead-submit'),
};

let options;
let selectedLeadId;

function labelize(value) {
  return String(value ?? '—').replaceAll('-', ' ').replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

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

function formatTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(value));
}

function showStatus(message = '', kind = 'info') {
  elements.status.textContent = message;
  elements.status.dataset.kind = kind;
}

async function request(path, init) {
  const response = await window.ZenithAuth.request(path, {
    headers: { Accept: 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.message ?? 'The request could not be completed.');
  return body;
}

function fillSelect(select, values) {
  for (const item of values) {
    const option = document.createElement('option');
    option.value = item.code;
    option.textContent = item.name;
    select.append(option);
  }
}

function createCell(className, ...children) {
  const cell = document.createElement('td');
  if (className) cell.className = className;
  cell.append(...children);
  return cell;
}

function stacked(primary, secondary, className) {
  const container = document.createElement('div');
  container.className = className;
  const strong = document.createElement('strong');
  const span = document.createElement('span');
  strong.textContent = primary || '—';
  span.textContent = secondary || '—';
  container.append(strong, span);
  return container;
}

function renderLeads(leads) {
  elements.rows.replaceChildren();
  elements.count.textContent = `${leads.length} ${leads.length === 1 ? 'lead' : 'leads'}`;
  elements.empty.hidden = leads.length > 0;
  for (const lead of leads) {
    const row = document.createElement('tr');
    row.dataset.leadId = lead.id;
    row.tabIndex = 0;
    row.setAttribute('aria-selected', String(lead.id === selectedLeadId));
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.dataset.level = lead.qualificationCategory;
    badge.textContent = labelize(lead.qualificationCategory);
    const stage = document.createElement('span');
    stage.className = 'stage-pill';
    stage.textContent = lead.stageName;
    const followUp = stacked(
      `${lead.followUp.openCount} open`,
      lead.followUp.nextDueAt ? formatTime(lead.followUp.nextDueAt) : 'No pending task',
      'source-cell',
    );
    row.append(
      createCell('', stacked(lead.isTest ? `[TEST] ${lead.fullName}` : lead.fullName, `${lead.companyName} · ${lead.reference}`, 'lead-name')),
      createCell('', stacked(labelize(lead.source), lead.offerName, 'source-cell')),
      createCell('', badge),
      createCell('', stage),
      createCell('muted', document.createTextNode(formatTime(lead.createdAt))),
      createCell('', followUp),
    );
    const open = () => selectLead(lead.id);
    row.addEventListener('click', open);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
    });
    elements.rows.append(row);
  }
}

async function loadLeads() {
  const query = new URLSearchParams({ limit: '100' });
  for (const [name, select] of Object.entries(elements.filters)) {
    if (select.value) query.set(name, select.value);
  }
  try {
    const body = await request(`${API_BASE}/leads?${query}`);
    renderLeads(body.leads);
    showStatus('Lead queue is current. No messages or advertising actions are sent from this screen.');
  } catch (error) {
    showStatus(error.message, 'error');
  }
}

function addDefinition(list, term, value) {
  const dt = document.createElement('dt');
  const dd = document.createElement('dd');
  dt.textContent = term;
  dd.textContent = value || '—';
  list.append(dt, dd);
}

function renderDefinitions(target, entries) {
  target.replaceChildren();
  for (const [term, value] of entries) addDefinition(target, term, value);
}

function renderRecords(target, records, renderer, emptyMessage) {
  target.replaceChildren();
  if (!records.length) {
    const item = document.createElement('div');
    item.className = 'record';
    item.textContent = emptyMessage;
    target.append(item);
    return;
  }
  for (const record of records) {
    const item = document.createElement('div');
    item.className = 'record';
    const [title, detail] = renderer(record);
    const strong = document.createElement('strong');
    const span = document.createElement('span');
    strong.textContent = title;
    span.textContent = detail;
    item.append(strong, span);
    target.append(item);
  }
}

function renderTimeline(target, records, renderer) {
  target.replaceChildren();
  for (const record of records) {
    const [title, detail] = renderer(record);
    const item = document.createElement('div');
    item.className = 'timeline-item';
    const strong = document.createElement('strong');
    const span = document.createElement('span');
    strong.textContent = title;
    span.textContent = detail;
    item.append(strong, span);
    target.append(item);
  }
}

function renderDetail(lead) {
  elements.placeholder.hidden = true;
  elements.detail.hidden = false;
  elements.detailName.textContent = lead.contact.fullName;
  elements.detailReference.textContent = `${lead.reference} · ${lead.offer.name}`;
  if (lead.isTest) elements.detailReference.textContent += ' · TEST LEAD';
  elements.qualification.textContent = `${labelize(lead.qualification.category)} · ${lead.qualification.score}`;
  elements.qualification.dataset.level = lead.qualification.category;
  elements.stageSelect.value = lead.pipeline.code;

  renderDefinitions(elements.contact, [
    ['Company', lead.contact.companyName], ['Role', lead.contact.roleTitle],
    ['Phone', lead.contact.phoneE164], ['Email', lead.contact.email],
    ['City', lead.contact.city], ['Preferred response', labelize(lead.contact.preferredChannel)],
  ]);
  const answer = lead.qualification.answers;
  renderDefinitions(elements.requirements, [
    ['Industry', answer.industry], ['Team size', labelize(answer.teamSize)],
    ['Enquiries', labelize(answer.enquiryVolume)], ['Current process', (answer.currentProcesses ?? []).map(labelize).join(', ')],
    ['Problems', (answer.problems ?? []).map(labelize).join(', ')], ['Requirement', answer.requirement],
    ['Readiness', labelize(answer.buyingReadiness)], ['Budget', labelize(answer.budgetBand)],
  ]);
  const a = lead.attribution;
  renderDefinitions(elements.attribution, [
    ['Traffic source', labelize(a.trafficSource)], ['Landing page', a.landingPage],
    ['Acquisition channel', labelize(a.acquisitionChannel)],
    ['Campaign', a.campaign?.name], ['Content asset', a.contentAsset?.title],
    ['Publication', a.distribution?.publicationUrl],
    ['Referrer', a.referrer], ['UTM source', a.utmSource], ['UTM medium', a.utmMedium],
    ['UTM campaign', a.utmCampaign], ['UTM content', a.utmContent],
    ['Click IDs', [a.fbclid, a.gclid, a.linkedinClickId].filter(Boolean).join(', ')],
    ['Self-reported', a.selfReportedSource], ['First seen', formatTime(a.firstTouch.firstSeenAt)],
  ]);
  renderRecords(elements.consents, lead.consents,
    (item) => [`${labelize(item.channel)} · ${item.status}`, `${item.text_version} · ${formatTime(item.granted_at)}`],
    'No consent record.');
  renderRecords(elements.qualificationList, lead.qualification.reasons,
    (item) => [`${item.points >= 0 ? '+' : ''}${item.points} · ${labelize(item.code)}`, item.reason],
    'No scoring reasons recorded.');
  renderRecords(elements.followUps, lead.followUps,
    (item) => [labelize(item.reason), `${labelize(item.status)} · due ${formatTime(item.due_at)}`],
    'No follow-up task.');
  renderTimeline(elements.history, lead.stageHistory,
    (item) => [`${item.from_name ?? 'Captured'} → ${item.to_name}`, `${formatTime(item.occurred_at)} · ${item.actor}${item.reason ? ` · ${item.reason}` : ''}`]);
  elements.revenueSection.hidden = lead.pipeline.code !== 'won';
  elements.revenueForm.elements.recognizedAt.value = localDateString();
  renderRecords(elements.revenueList, lead.revenue ?? [],
    (item) => [`${labelize(item.value_type)} · ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: item.currency }).format(item.amount_minor / 100)}`, `${formatTime(item.recognized_at)}${item.notes ? ` · ${item.notes}` : ''}`],
    'No revenue has been recorded.');
  renderTimeline(elements.activities, lead.activities,
    (item) => [labelize(item.type), `${formatTime(item.occurredAt)} · ${item.actor}`]);
}

async function selectLead(leadId) {
  selectedLeadId = leadId;
  const url = new URL(window.location.href);
  url.searchParams.set('lead', leadId);
  window.history.replaceState({}, '', url);
  document.querySelectorAll('tr[data-lead-id]').forEach((row) => {
    row.setAttribute('aria-selected', String(row.dataset.leadId === leadId));
  });
  try {
    renderDetail(await request(`${API_BASE}/leads/${encodeURIComponent(leadId)}`));
  } catch (error) {
    showStatus(error.message, 'error');
  }
}

elements.stageForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!selectedLeadId) return;
  const button = elements.stageForm.querySelector('button');
  button.disabled = true;
  try {
    await request(`${API_BASE}/leads/${encodeURIComponent(selectedLeadId)}/stage`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Platform-Actor': 'local-platform-admin' },
      body: JSON.stringify({ stageCode: elements.stageSelect.value, reason: elements.stageReason.value }),
    });
    elements.stageReason.value = '';
    await Promise.all([selectLead(selectedLeadId), loadLeads()]);
    showStatus('Pipeline stage updated and written to the audit trail.', 'success');
  } catch (error) {
    showStatus(error.message, 'error');
  } finally {
    button.disabled = false;
  }
});

elements.revenueForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!selectedLeadId) return;
  const data = new FormData(elements.revenueForm);
  const amount = String(data.get('amount'));
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) { showStatus('Enter a valid non-negative amount.', 'error'); return; }
  const [rupees, paise = ''] = amount.split('.');
  const amountMinor = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
  try {
    await request(`${API_BASE}/leads/${encodeURIComponent(selectedLeadId)}/revenue`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ valueType: data.get('valueType'), amountMinor, currency: 'INR', recognizedAt: new Date(`${data.get('recognizedAt')}T12:00:00+05:30`).toISOString(), notes: data.get('notes') }),
    });
    elements.revenueForm.reset(); await selectLead(selectedLeadId);
    showStatus('Revenue recorded against the won lead and its attributed campaign.', 'success');
  } catch (error) { showStatus(error.message, 'error'); }
});

elements.manualLeadForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  elements.manualLeadSubmit.disabled = true;
  const data = new FormData(elements.manualLeadForm);
  try {
    const created = await request(`${API_BASE}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: data.get('fullName'),
        companyName: data.get('companyName'),
        roleTitle: data.get('roleTitle'),
        offerSlug: data.get('offerSlug'),
        source: data.get('source'),
        channel: data.get('channel'),
        qualificationCategory: data.get('qualificationCategory'),
        followUpDate: data.get('followUpDate') || null,
        phone: data.get('phone'),
        email: data.get('email'),
        city: data.get('city'),
        sourceUrl: data.get('sourceUrl'),
        requirement: data.get('requirement'),
      }),
    });
    elements.manualLeadForm.reset();
    elements.manualLeadForm.elements.followUpDate.value = localDateString();
    elements.manualLeadPanel.open = false;
    await loadLeads();
    await selectLead(created.id);
    showStatus(`Added ${created.fullName} (${created.reference}) to Lead CRM.`, 'success');
  } catch (error) {
    showStatus(error.message, 'error');
  } finally {
    elements.manualLeadSubmit.disabled = false;
  }
});

for (const select of Object.values(elements.filters)) select.addEventListener('change', loadLeads);
elements.clearFilters.addEventListener('click', () => {
  Object.values(elements.filters).forEach((select) => { select.value = ''; });
  loadLeads();
});

async function load() {
  try {
    options = await request(`${API_BASE}/crm-options`);
    fillSelect(elements.filters.stage, options.stages);
    fillSelect(elements.filters.qualification, options.qualifications);
    fillSelect(elements.filters.source, options.sources);
    fillSelect(elements.filters.offer, options.offers);
    fillSelect(elements.manualLeadOffer, options.offers);
    fillSelect(elements.stageSelect, options.stages);
    elements.manualLeadForm.elements.followUpDate.value = localDateString();

    const params = new URLSearchParams(window.location.search);
    if (params.get('stage')) elements.filters.stage.value = params.get('stage');
    if (params.get('source')) elements.filters.source.value = params.get('source');
    if (params.get('offer')) {
      elements.filters.offer.value = params.get('offer');
      elements.manualLeadOffer.value = params.get('offer');
    }

    await loadLeads();
    const requestedLeadId = params.get('lead');
    if (requestedLeadId) {
      await selectLead(requestedLeadId);
    }
  } catch (error) {
    showStatus(error.message, 'error');
  }
}

load();
