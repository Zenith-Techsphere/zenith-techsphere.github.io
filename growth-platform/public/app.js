const ORGANIZATION_SLUG = 'zenith-techsphere';
const budgetEndpoint = `/api/v1/organizations/${ORGANIZATION_SLUG}/budget`;

const elements = {
  organizationName: document.querySelector('#organization-name'),
  currentPeriod: document.querySelector('#current-period'),
  approvedBudget: document.querySelector('#approved-budget'),
  actualSpend: document.querySelector('#actual-spend'),
  remainingBudget: document.querySelector('#remaining-budget'),
  budgetVersion: document.querySelector('#budget-version'),
  budgetForm: document.querySelector('#budget-form'),
  budgetRupees: document.querySelector('#budget-rupees'),
  saveButton: document.querySelector('#save-button'),
  status: document.querySelector('#status'),
  history: document.querySelector('#history'),
  emptyHistory: document.querySelector('#empty-history'),
};

let currentVersion;
let currentCurrency = 'INR';
let currentTimezone = 'Asia/Kolkata';

function formatMoney(minorUnits, currency) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(minorUnits / 100);
}

function formatPeriod(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
}

const BROWSER_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const DISPLAY_LOCALE = (BROWSER_TIMEZONE === 'Asia/Kolkata' || BROWSER_TIMEZONE === 'Asia/Calcutta')
  ? 'en-IN'
  : undefined;

function formatTimestamp(timestamp) {
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(timestamp));
}

function rupeesToMinorUnits(value) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    throw new Error('Enter a non-negative amount with no more than two decimals.');
  }
  const [rupees, paise = ''] = value.split('.');
  const minorUnits = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
  if (!Number.isSafeInteger(minorUnits)) {
    throw new Error('The amount is too large.');
  }
  return minorUnits;
}

function showStatus(message, kind = 'info') {
  elements.status.textContent = message;
  elements.status.dataset.kind = kind;
}

function renderHistory(entries, currency, timeZone) {
  elements.history.replaceChildren();
  elements.emptyHistory.hidden = entries.length > 0;
  for (const entry of entries) {
    const item = document.createElement('li');
    const change = document.createElement('div');
    change.className = 'history-change';
    change.textContent = `${formatMoney(entry.previousBudgetMinor, currency)} → ${formatMoney(entry.newBudgetMinor, currency)}`;

    const metadata = document.createElement('div');
    metadata.className = 'history-metadata';
    metadata.textContent = `${formatTimestamp(entry.changedAt, timeZone)} · ${entry.changedBy}`;

    item.append(change, metadata);
    elements.history.append(item);
  }
}

function renderOverview(overview) {
  const { budget, organization, month, history } = overview;
  currentVersion = budget.version;
  currentCurrency = budget.currency;
  currentTimezone = organization.timezone;

  elements.organizationName.textContent = `${organization.legalName} · ${organization.timezone}`;
  elements.currentPeriod.textContent = formatPeriod(month);
  elements.approvedBudget.textContent = formatMoney(budget.monthlyBudgetMinor, budget.currency);
  elements.actualSpend.textContent = formatMoney(budget.actualSpendMinor, budget.currency);
  elements.remainingBudget.textContent = formatMoney(budget.remainingBudgetMinor, budget.currency);
  elements.budgetVersion.textContent = `Version ${budget.version}`;
  elements.budgetRupees.value = (budget.monthlyBudgetMinor / 100).toFixed(2);
  renderHistory(history, budget.currency, currentTimezone);
}

async function requestOverview() {
  const response = await window.ZenithAuth.request(budgetEndpoint, {
    headers: { Accept: 'application/json' },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.message ?? 'Could not load the budget.');
  return body;
}

async function load() {
  try {
    renderOverview(await requestOverview());
    showStatus('Paid acquisition is locked at ₹0 until a budget is explicitly approved.', 'safe');
  } catch (error) {
    showStatus(error.message, 'error');
    elements.saveButton.disabled = true;
  }
}

elements.budgetForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  elements.saveButton.disabled = true;
  showStatus('Saving budget…');

  try {
    const monthlyBudgetMinor = rupeesToMinorUnits(elements.budgetRupees.value);
    const response = await window.ZenithAuth.request(budgetEndpoint, {
      method: 'PATCH',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Platform-Actor': 'local-platform-admin',
      },
      body: JSON.stringify({
        monthlyBudgetMinor,
        currency: currentCurrency,
        expectedVersion: currentVersion,
      }),
    });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(body.message ?? 'Could not save the budget.');
    }

    renderOverview(body);
    showStatus(
      monthlyBudgetMinor === 0
        ? 'Budget saved at ₹0. Paid acquisition remains locked.'
        : 'Approved budget saved. This does not launch or modify any ad campaign.',
      'success',
    );
  } catch (error) {
    showStatus(error.message, 'error');
    if (error.message.includes('version')) {
      renderOverview(await requestOverview());
    }
  } finally {
    elements.saveButton.disabled = false;
  }
});

load();
