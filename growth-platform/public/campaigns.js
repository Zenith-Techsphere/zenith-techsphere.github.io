const ORGANIZATION_SLUG = 'zenith-techsphere';
const API_BASE = `/api/v1/organizations/${ORGANIZATION_SLUG}`;

const elements = {
  status: document.querySelector('#status'), campaignSelect: document.querySelector('#campaign-select'),
  name: document.querySelector('#campaign-name'), objective: document.querySelector('#campaign-objective'),
  campaignStatus: document.querySelector('#campaign-status'), period: document.querySelector('#campaign-period'),
  mediaBudget: document.querySelector('#media-budget'), mediaSpend: document.querySelector('#media-spend'),
  campaignType: document.querySelector('#campaign-type'), assetFilter: document.querySelector('#asset-filter'),
  assetList: document.querySelector('#asset-list'), placeholder: document.querySelector('#asset-placeholder'),
  assetContent: document.querySelector('#asset-content'), assetMeta: document.querySelector('#asset-meta'),
  assetTitle: document.querySelector('#asset-title'), assetStatus: document.querySelector('#asset-status'),
  assetHook: document.querySelector('#asset-hook'), assetCopy: document.querySelector('#asset-copy'),
  copyContent: document.querySelector('#copy-content'), advanceStatus: document.querySelector('#advance-status'),
  linkSource: document.querySelector('#link-source'), linkMedium: document.querySelector('#link-medium'),
  generateLink: document.querySelector('#generate-link'), generatedLinkWrap: document.querySelector('#generated-link-wrap'),
  generatedLink: document.querySelector('#generated-link'), copyLink: document.querySelector('#copy-link'),
  distributionForm: document.querySelector('#distribution-form'), planList: document.querySelector('#plan-list'),
  planCount: document.querySelector('#plan-count'), effortForm: document.querySelector('#effort-form'),
  effortList: document.querySelector('#effort-list'), outreachForm: document.querySelector('#outreach-form'),
  outreachList: document.querySelector('#outreach-list'), leadRows: document.querySelector('#campaign-leads'),
  noLeads: document.querySelector('#no-campaign-leads'), distributionRows: document.querySelector('#distribution-rows'),
  noDistributions: document.querySelector('#no-distributions'),
  assetEditForm: document.querySelector('#asset-edit-form'),
  weekOneList: document.querySelector('#week-one-list'),
  weekMetrics: document.querySelector('#week-metrics'),
  weekPeriod: document.querySelector('#week-period'),
  newCampaignPanel: document.querySelector('#new-campaign-panel'),
  newCampaignForm: document.querySelector('#new-campaign-form'),
};

let campaignData;
let selectedAssetId;

function formatMoney(minor, currency = 'INR') {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 })
    .format(minor / 100);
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

function formatDate(value, includeTime = false) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, includeTime
    ? { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
}

function labelize(value) {
  return String(value ?? '—').replaceAll('_', ' ').replaceAll('-', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function showStatus(message = '', kind = 'info') {
  elements.status.textContent = message;
  elements.status.dataset.kind = kind;
}

async function request(path, init = {}) {
  const response = await window.ZenithAuth.request(path, {
    ...init,
    headers: { Accept: 'application/json', ...(init.headers ?? {}) },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.message ?? 'The request could not be completed.');
  return body;
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    showStatus(`${label} copied. Publishing remains a manual action.`, 'success');
  } catch {
    showStatus('Clipboard access was unavailable. Select and copy the text manually.', 'error');
  }
}

function metric(id, value) { document.querySelector(`#${id}`).textContent = String(value); }

function renderCampaign() {
  const { campaign, thisWeek, assets, plan, distributions, effort, outreach, schedule, leads } = campaignData;
  const m = campaign.metrics;
  elements.name.textContent = campaign.name;
  elements.objective.textContent = campaign.objective;
  elements.campaignStatus.textContent = labelize(campaign.status);
  elements.period.textContent = `${formatDate(campaign.startDate)} – ${formatDate(campaign.endDate)}`;
  elements.mediaBudget.textContent = formatMoney(campaign.mediaBudgetMinor, campaign.currency);
  elements.mediaSpend.textContent = formatMoney(campaign.actualMediaSpendMinor, campaign.currency);
  elements.campaignType.textContent = labelize(campaign.type);
  metric('metric-distributions', m.distributions); metric('metric-visits', m.firstPartyLandingPageVisits);
  metric('metric-form-starts', m.formStarts); metric('metric-form-submissions', m.formSubmissions);
  metric('metric-leads', m.leads); metric('metric-qualified', m.qualifiedLeads);
  metric('metric-meetings', m.meetings); metric('metric-proposals', m.proposals);
  metric('metric-wins', m.wins);
  document.querySelector('#metric-revenue').textContent = formatMoney(m.attributableRevenueMinor, campaign.currency);
  metric('pieces-created', m.piecesCreated); metric('pieces-published', m.piecesPublished);
  document.querySelector('#effort-hours').textContent = (m.effortMinutes / 60).toFixed(1);
  elements.planCount.textContent = `${plan.length} planned distributions`;
  renderAssets(assets); renderPlan(plan); renderDistributions(distributions); renderWeek(schedule, thisWeek, campaign.currency);
  renderEffort(effort); renderOutreach(outreach); renderLeads(leads);
  if (selectedAssetId) {
    const selected = assets.find((asset) => asset.id === selectedAssetId);
    if (selected) renderAssetDetail(selected); else clearAssetDetail();
  }
}

function renderWeek(schedule, metrics, currency) {
  elements.weekOneList.replaceChildren();
  for (const item of schedule) {
    const row = document.createElement('article'); row.className = 'plan-item';
    const title = document.createElement('strong'); title.textContent = `Day ${item.day_number} · ${item.channel}`;
    const detail = document.createElement('span'); detail.textContent = `${item.action}${item.asset_title ? ` · ${item.asset_title}` : ''}`;
    row.append(title, detail); elements.weekOneList.append(row);
  }
  elements.weekPeriod.textContent = `${formatDate(metrics.from)} – ${formatDate(metrics.to)}`;
  const values = [
    ['Content published', metrics.contentPublished], ['Distributions', metrics.distributions],
    ['Prospects contacted', metrics.prospectsContacted], ['Landing visits', metrics.landingPageVisits],
    ['Form starts', metrics.formStarts], ['Submissions', metrics.formSubmissions],
    ['Leads', metrics.leads], ['Qualified', metrics.qualifiedLeads], ['Meetings', metrics.meetings],
    ['Proposals', metrics.proposals], ['Wins', metrics.wins],
    ['Revenue', formatMoney(metrics.attributedRevenueMinor, currency)], ['Paid spend', formatMoney(metrics.paidMediaSpendMinor, currency)],
  ];
  elements.weekMetrics.replaceChildren();
  for (const [label, value] of values) {
    const span = document.createElement('span'); const strong = document.createElement('strong');
    strong.textContent = value; span.append(strong, ` ${label}`); elements.weekMetrics.append(span);
  }
}

function renderAssets(assets) {
  const filter = elements.assetFilter.value;
  elements.assetList.replaceChildren();
  for (const asset of assets.filter((item) => !filter || item.status === filter)) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'asset-card'; button.dataset.assetId = asset.id;
    button.setAttribute('aria-selected', String(asset.id === selectedAssetId));
    const top = document.createElement('div'); top.className = 'asset-card-top';
    const title = document.createElement('strong'); title.textContent = asset.title;
    const badge = document.createElement('span'); badge.className = 'badge'; badge.dataset.status = asset.status;
    badge.textContent = asset.status; top.append(title, badge);
    const hook = document.createElement('p'); hook.textContent = asset.hook;
    const meta = document.createElement('div'); meta.className = 'asset-meta';
    for (const value of [formatDate(asset.plannedPublishDate), labelize(asset.contentType), labelize(asset.intendedPlatform)]) {
      const span = document.createElement('span'); span.textContent = value; meta.append(span);
    }
    button.append(top, hook, meta);
    button.addEventListener('click', () => { selectedAssetId = asset.id; renderAssets(assets); renderAssetDetail(asset); });
    elements.assetList.append(button);
  }
}

function statusAction(asset) {
  if (asset.status === 'draft') return { status: 'approved', label: 'Approve manually' };
  if (asset.status === 'approved') return { status: 'published', label: 'Mark manually published' };
  if (asset.status === 'published') return { status: 'retired', label: 'Retire asset' };
  return null;
}

function renderAssetDetail(asset) {
  elements.placeholder.hidden = true; elements.assetContent.hidden = false;
  elements.assetMeta.textContent = `${labelize(asset.contentType)} · ${labelize(asset.intendedPlatform)} · ${formatDate(asset.plannedPublishDate)}`;
  elements.assetTitle.textContent = asset.title; elements.assetStatus.textContent = asset.status;
  elements.assetStatus.dataset.status = asset.status; elements.assetHook.textContent = asset.hook;
  elements.assetCopy.textContent = asset.body;
  elements.assetEditForm.elements.title.value = asset.title;
  elements.assetEditForm.elements.hook.value = asset.hook;
  elements.assetEditForm.elements.body.value = asset.body;
  elements.assetEditForm.elements.cta.value = asset.cta;
  elements.assetEditForm.elements.intendedPlatform.value = asset.intendedPlatform;
  elements.assetEditForm.querySelector('button').disabled = ['published', 'retired'].includes(asset.status);
  elements.linkSource.value = asset.utm.source;
  elements.linkMedium.value = asset.utm.medium;
  const action = statusAction(asset);
  elements.advanceStatus.hidden = !action;
  if (action) { elements.advanceStatus.textContent = action.label; elements.advanceStatus.dataset.nextStatus = action.status; }
  elements.distributionForm.querySelector('button').disabled = asset.status !== 'published';
  elements.generatedLinkWrap.hidden = true;
}

function clearAssetDetail() {
  selectedAssetId = null; elements.placeholder.hidden = false; elements.assetContent.hidden = true;
}

function renderPlan(plan) {
  elements.planList.replaceChildren();
  for (const item of plan) {
    const card = document.createElement('article'); card.className = 'plan-item';
    const time = document.createElement('time'); time.textContent = formatDate(item.planned_for);
    const title = document.createElement('strong'); title.textContent = item.asset_title;
    const channel = document.createElement('span'); channel.textContent = `${labelize(item.platform)} · ${labelize(item.distribution_type)}`;
    const note = document.createElement('span'); note.textContent = item.notes || '';
    card.append(time, title, channel, note); elements.planList.append(card);
  }
}

function renderEffort(items) {
  elements.effortList.replaceChildren();
  for (const item of items) {
    const row = document.createElement('div'); row.className = 'record';
    const title = document.createElement('strong'); title.textContent = `${labelize(item.activity_type)} · ${item.minutes_spent} minutes`;
    const detail = document.createElement('span'); detail.textContent = `${item.person} · ${formatDate(item.occurred_at, true)}${item.notes ? ` · ${item.notes}` : ''}`;
    row.append(title, detail); elements.effortList.append(row);
  }
}

function renderDistributions(items) {
  elements.distributionRows.replaceChildren();
  elements.noDistributions.hidden = items.length > 0;
  for (const item of items) {
    const row = document.createElement('tr');
    const publication = item.publication_url || item.utm_link;
    for (const value of [
      `${formatDate(item.occurred_at, true)} · ${labelize(item.platform)}`,
      item.asset_title || '—', publication,
      item.landing_page_visits ?? '—', item.lead_count ?? 0,
    ]) {
      const cell = document.createElement('td'); cell.textContent = String(value); row.append(cell);
    }
    elements.distributionRows.append(row);
  }
}

function renderOutreach(items) {
  elements.outreachList.replaceChildren();
  for (const item of items) {
    const row = document.createElement('div'); row.className = 'record';
    const head = document.createElement('div'); head.className = 'outreach-head';
    const title = document.createElement('strong'); title.textContent = `${item.prospect_business} · ${labelize(item.status)}`;
    head.append(title);
    if (item.lead_id) {
      const crmLink = document.createElement('a');
      crmLink.className = 'crm-chip';
      crmLink.href = `/crm/?lead=${encodeURIComponent(item.lead_id)}`;
      crmLink.textContent = `Open in CRM (${item.lead_reference || 'Linked'}${item.lead_stage_name ? ` · ${item.lead_stage_name}` : ''}) →`;
      head.append(crmLink);
    }
    const detail = document.createElement('span'); detail.textContent = `${item.relevance_reason} · Source: ${item.source}${item.outreach_message ? ` · Message: ${item.outreach_message}` : ''}${item.next_step ? ` · Next: ${item.next_step}` : ''}`;
    row.append(head, detail);
    const actions = document.createElement('div'); actions.className = 'outreach-actions';
    const transitions = {
      identified: ['reviewed', 'contacted', 'not_interested'], reviewed: ['contacted', 'not_interested'],
      contacted: ['responded', 'not_interested'], responded: ['qualified', 'not_interested'],
    }[item.status] ?? [];
    if (transitions.length) {
      const select = document.createElement('select');
      for (const status of transitions) { const option = document.createElement('option'); option.value = status; option.textContent = labelize(status); select.append(option); }
      const button = document.createElement('button'); button.type = 'button'; button.className = 'secondary'; button.textContent = 'Update state';
      button.addEventListener('click', async () => {
        await mutate(`${API_BASE}/campaigns/${campaignData.campaign.id}/outreach/${item.id}`, {
          method: 'PATCH', body: JSON.stringify({ status: select.value, notes: 'Manual CRM update' }),
        }, 'Outreach state updated.');
      });
      actions.append(select, button);
    }
    if (!item.lead_id) {
      const addLeadButton = document.createElement('button');
      addLeadButton.type = 'button';
      addLeadButton.textContent = '+ Add to Lead CRM';
      addLeadButton.addEventListener('click', async () => {
        addLeadButton.disabled = true;
        try {
          const result = await request(`${API_BASE}/campaigns/${campaignData.campaign.id}/outreach/${item.id}/lead`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Platform-Actor': 'local-platform-admin' },
            body: JSON.stringify({}),
          });
          await loadCampaign(campaignData.campaign.id);
          showStatus(
            result.alreadyLinked
              ? `${item.prospect_business} is already linked in Lead CRM.`
              : `Added ${item.prospect_business} to Lead CRM (${result.lead?.reference ?? result.leadId}).`,
            'success',
          );
        } catch (error) {
          showStatus(error.message, 'error');
        } finally {
          addLeadButton.disabled = false;
        }
      });
      actions.append(addLeadButton);
    }
    if (actions.childNodes.length) row.append(actions);
    elements.outreachList.append(row);
  }
}

function renderLeads(leads) {
  elements.leadRows.replaceChildren(); elements.noLeads.hidden = leads.length > 0;
  for (const lead of leads) {
    const row = document.createElement('tr');
    const nameCell = document.createElement('td');
    const link = document.createElement('a');
    link.className = 'table-link';
    link.href = `/crm/?lead=${encodeURIComponent(lead.id)}`;
    link.textContent = `${lead.is_test ? '[TEST] ' : ''}${lead.full_name} · ${lead.company_name}`;
    nameCell.append(link);
    row.append(nameCell);
    for (const value of [
      labelize(lead.acquisition_channel_code),
      lead.content_title ?? lead.utm_content, labelize(lead.qualification_category), lead.stage_name,
    ]) { const cell = document.createElement('td'); cell.textContent = value || '—'; row.append(cell); }
    elements.leadRows.append(row);
  }
}

async function loadCampaign(campaignId) {
  try {
    campaignData = await request(`${API_BASE}/campaigns/${encodeURIComponent(campaignId)}`);
    renderCampaign();
    showStatus('Organic operations are ready. All publishing and outreach actions remain manual.');
  } catch (error) { showStatus(error.message, 'error'); }
}

async function mutate(path, init, successMessage) {
  try {
    await request(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', 'X-Platform-Actor': 'local-platform-admin', ...(init.headers ?? {}) },
    });
    await loadCampaign(campaignData.campaign.id);
    showStatus(successMessage, 'success');
  } catch (error) { showStatus(error.message, 'error'); throw error; }
}

elements.assetFilter.addEventListener('change', () => renderAssets(campaignData.assets));
elements.copyContent.addEventListener('click', () => {
  const asset = campaignData.assets.find((item) => item.id === selectedAssetId);
  copyText(`${asset.hook}\n\n${asset.body}\n\n${asset.cta}`, 'Content');
});
elements.advanceStatus.addEventListener('click', async () => {
  await mutate(
    `${API_BASE}/campaigns/${campaignData.campaign.id}/assets/${selectedAssetId}/status`,
    { method: 'PATCH', body: JSON.stringify({ status: elements.advanceStatus.dataset.nextStatus, notes: 'Manual campaign operations update' }) },
    'Content status updated. Nothing was posted externally.',
  );
});
elements.assetEditForm.addEventListener('submit', async (event) => {
  event.preventDefault(); const data = new FormData(elements.assetEditForm);
  await mutate(`${API_BASE}/campaigns/${campaignData.campaign.id}/assets/${selectedAssetId}`, {
    method: 'PATCH', body: JSON.stringify({ title: data.get('title'), hook: data.get('hook'), body: data.get('body'), cta: data.get('cta'), intendedPlatform: data.get('intendedPlatform') }),
  }, 'Content saved as draft. Nothing was published externally.');
});
elements.generateLink.addEventListener('click', async () => {
  try {
    const body = await request(`${API_BASE}/campaigns/${campaignData.campaign.id}/links`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId: selectedAssetId, source: elements.linkSource.value, medium: elements.linkMedium.value }),
    });
    elements.generatedLink.textContent = new URL(body.link, window.location.origin).toString();
    elements.generatedLinkWrap.hidden = false;
  } catch (error) { showStatus(error.message, 'error'); }
});
elements.copyLink.addEventListener('click', () => copyText(elements.generatedLink.textContent, 'Tracked link'));

elements.distributionForm.addEventListener('submit', async (event) => {
  event.preventDefault(); const data = new FormData(elements.distributionForm);
  const optionalNumber = (name) => data.get(name) === '' ? null : Number(data.get(name));
  await mutate(`${API_BASE}/campaigns/${campaignData.campaign.id}/distributions`, {
    method: 'POST', body: JSON.stringify({
      assetId: selectedAssetId, platform: data.get('platform'), source: data.get('source'),
      channelCode: data.get('channelCode'), distributionType: data.get('distributionType'),
      publicationUrl: data.get('publicationUrl'), accountProfile: data.get('accountProfile'),
      impressions: optionalNumber('impressions'), engagements: optionalNumber('engagements'),
      clicks: optionalNumber('clicks'), landingPageVisits: optionalNumber('landingPageVisits'),
      notes: data.get('notes'),
    }),
  }, 'Manual distribution recorded. No post was sent by the platform.');
  elements.distributionForm.reset();
});

elements.effortForm.addEventListener('submit', async (event) => {
  event.preventDefault(); const data = new FormData(elements.effortForm);
  await mutate(`${API_BASE}/campaigns/${campaignData.campaign.id}/effort`, {
    method: 'POST', body: JSON.stringify({ activityType: data.get('activityType'), minutesSpent: Number(data.get('minutesSpent')), person: data.get('person'), notes: data.get('notes') }),
  }, 'Campaign effort recorded.');
  elements.effortForm.reset();
});

elements.outreachForm.addEventListener('submit', async (event) => {
  event.preventDefault(); const data = new FormData(elements.outreachForm);
  const localDate = data.get('nextFollowUpAt');
  await mutate(`${API_BASE}/campaigns/${campaignData.campaign.id}/outreach`, {
    method: 'POST', body: JSON.stringify({ prospectBusiness: data.get('prospectBusiness'), relevanceReason: data.get('relevanceReason'), source: data.get('source'), outreachMessage: data.get('outreachMessage'), nextStep: data.get('nextStep'), nextFollowUpAt: localDate ? new Date(localDate).toISOString() : null }),
  }, 'Prospect recorded. No outreach message was sent.');
  elements.outreachForm.reset();
});

function populateCampaignOptions(options) {
  if (!options) return;
  const offerSelect = elements.newCampaignForm.elements.offerSlug;
  const channelSelect = elements.newCampaignForm.elements.acquisitionChannelCode;
  offerSelect.replaceChildren();
  for (const offer of options.offers ?? []) {
    const option = document.createElement('option');
    option.value = offer.slug;
    option.textContent = offer.name;
    option.dataset.funnelId = offer.funnelId;
    offerSelect.append(option);
  }
  channelSelect.replaceChildren();
  for (const channel of options.channels ?? []) {
    const option = document.createElement('option');
    option.value = channel.code;
    option.textContent = channel.name;
    channelSelect.append(option);
  }
  if (!elements.newCampaignForm.elements.startDate.value) {
    elements.newCampaignForm.elements.startDate.value = localDateString();
  }
}

function renderCampaignSelector(organic, activeId) {
  elements.campaignSelect.replaceChildren();
  for (const campaign of organic) {
    const option = document.createElement('option');
    option.value = campaign.id;
    option.textContent = campaign.name;
    elements.campaignSelect.append(option);
  }
  if (activeId) elements.campaignSelect.value = activeId;
}

elements.newCampaignForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const form = elements.newCampaignForm;
    const data = new FormData(form);
    const campaignName = String(data.get('name') ?? '').trim();
    const offerSelect = form.elements.offerSlug;
    const selectedOffer = offerSelect.options[offerSelect.selectedIndex];
    const created = await request(`${API_BASE}/campaigns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Platform-Actor': 'local-platform-admin' },
      body: JSON.stringify({
        name: campaignName,
        offerSlug: data.get('offerSlug'),
        funnelId: selectedOffer?.dataset.funnelId || '',
        acquisitionChannelCode: data.get('acquisitionChannelCode'),
        status: data.get('status'),
        utmSource: data.get('utmSource'),
        utmCampaign: data.get('utmCampaign'),
        landingPage: data.get('landingPage'),
        startDate: data.get('startDate'),
        endDate: data.get('endDate') || null,
        objective: data.get('objective'),
        audience: data.get('audience'),
      }),
    });
    form.reset();
    elements.newCampaignPanel.open = false;
    await load(created.id);
    showStatus(`Created campaign "${campaignName}".`, 'success');
  } catch (error) { showStatus(error.message, 'error'); }
});

elements.campaignSelect.addEventListener('change', () => {
  selectedAssetId = null;
  const url = new URL(window.location.href);
  url.searchParams.set('campaign', elements.campaignSelect.value);
  window.history.replaceState({}, '', url);
  loadCampaign(elements.campaignSelect.value);
});

async function load(preferredCampaignId = null) {
  try {
    const response = await request(`${API_BASE}/campaigns`);
    populateCampaignOptions(response.options);
    const organic = response.campaigns.filter((campaign) => campaign.type === 'organic');
    if (!organic.length) throw new Error('No organic campaign is configured.');
    const requestedId = preferredCampaignId || new URLSearchParams(window.location.search).get('campaign');
    const targetId = (requestedId && organic.some((c) => c.id === requestedId))
      ? requestedId
      : organic[0].id;
    renderCampaignSelector(organic, targetId);
    await loadCampaign(targetId);
  } catch (error) { showStatus(error.message, 'error'); }
}

load();
