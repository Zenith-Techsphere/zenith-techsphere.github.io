const ORGANIZATION_SLUG = 'zenith-techsphere';
const OFFER_SLUG = 'whatsapp-crm-workflow';
const FORM_VERSION = 'whatsapp-crm-assessment-v2';
const FIRST_TOUCH_KEY = 'zenith-growth:first-touch:v1';
const IDEMPOTENCY_KEY = 'zenith-growth:assessment-idempotency:v1';
const ANONYMOUS_KEY = 'zenith-growth:anonymous:v1';
const runtimeConfig = window.ZENITH_GROWTH_CONFIG ?? {};
const API_ORIGIN = String(runtimeConfig.apiOrigin ?? window.location.origin).replace(/\/$/, '');

const form = document.querySelector('#lead-form');
const status = document.querySelector('#form-status');
const submitButton = document.querySelector('#submit-button');
const successPanel = document.querySelector('#success-panel');
const reference = document.querySelector('#lead-reference');
const turnstileContainer = document.querySelector('#turnstile-container');
let turnstileWidgetId = null;

function apiUrl(path) {
  return `${API_ORIGIN}${path}`;
}

function initializeTurnstile() {
  const sitekey = runtimeConfig.turnstileSiteKey;
  if (!sitekey) {
    turnstileContainer.dataset.unavailable = 'true';
    turnstileContainer.textContent = 'This assessment form is not accepting submissions yet.';
    submitButton.disabled = true;
    return;
  }
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async = true;
  script.defer = true;
  script.addEventListener('load', () => {
    turnstileWidgetId = window.turnstile.render(turnstileContainer, { sitekey, theme: 'light' });
  });
  script.addEventListener('error', () => {
    status.textContent = 'Human verification could not load. Please refresh and try again.';
  });
  document.head.append(script);
}

function readCampaignParameters() {
  const query = new URLSearchParams(window.location.search);
  const value = (name) => query.get(name) || null;
  return {
    landingPage: window.location.href,
    referrer: document.referrer || null,
    utmSource: value('utm_source'),
    utmMedium: value('utm_medium'),
    utmCampaign: value('utm_campaign'),
    utmTerm: value('utm_term'),
    utmContent: value('utm_content'),
    fbclid: value('fbclid'),
    gclid: value('gclid'),
    gbraid: value('gbraid'),
    wbraid: value('wbraid'),
    linkedinClickId: value('li_fat_id'),
    distributionToken: value('zg_distribution'),
  };
}

function getFirstTouch() {
  try {
    const stored = localStorage.getItem(FIRST_TOUCH_KEY);
    if (stored) return JSON.parse(stored);
  } catch {
    // Attribution still works for this submission if browser storage is unavailable.
  }
  const firstTouch = { ...readCampaignParameters(), firstSeenAt: new Date().toISOString() };
  try {
    localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(firstTouch));
  } catch {
    // Storage can be unavailable in strict privacy modes.
  }
  return firstTouch;
}

function getIdempotencyKey() {
  try {
    const stored = sessionStorage.getItem(IDEMPOTENCY_KEY);
    if (stored) return stored;
  } catch {
    // Fall back to a per-page key.
  }
  const key = crypto.randomUUID();
  try {
    sessionStorage.setItem(IDEMPOTENCY_KEY, key);
  } catch {
    // The in-memory value remains valid for this request.
  }
  return key;
}

const firstTouch = getFirstTouch();
let idempotencyKey = getIdempotencyKey();
let formStartRecorded = false;

function anonymousSessionId() {
  try {
    const existing = localStorage.getItem(ANONYMOUS_KEY);
    if (existing) return existing;
    const created = crypto.randomUUID();
    localStorage.setItem(ANONYMOUS_KEY, created);
    return created;
  } catch { return crypto.randomUUID(); }
}

function recordAnalytics(eventType) {
  const current = readCampaignParameters();
  const payload = JSON.stringify({
    organizationSlug: ORGANIZATION_SLUG, eventType,
    isTest: new URLSearchParams(window.location.search).get('zg_test') === '1',
    anonymousSessionId: anonymousSessionId(), pagePath: window.location.pathname,
    attribution: { utmCampaign: current.utmCampaign, utmContent: current.utmContent, distributionToken: current.distributionToken },
  });
  if (navigator.sendBeacon) navigator.sendBeacon(apiUrl('/api/v1/public/analytics'), new Blob([payload], { type: 'application/json' }));
  else fetch(apiUrl('/api/v1/public/analytics'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(() => {});
}

recordAnalytics('landing_page_view');
form.addEventListener('focusin', () => {
  if (!formStartRecorded) { formStartRecorded = true; recordAnalytics('form_started'); }
}, { once: true });

function selectedValues(name) {
  return [...form.querySelectorAll(`input[name="${name}"]:checked`)]
    .map((input) => input.value);
}

function updateConditionalFields() {
  for (const field of document.querySelectorAll('.conditional')) {
    const [group, value] = field.dataset.for.split(':');
    const visible = selectedValues(group).includes(value);
    field.classList.toggle('is-visible', visible);
    field.querySelector('input').required = visible;
  }
}

function validateChoiceGroup(name, message) {
  const first = form.querySelector(`input[name="${name}"]`);
  const valid = selectedValues(name).length > 0;
  first.setCustomValidity(valid ? '' : message);
  return valid;
}

function buildSubmission(turnstileToken) {
  const data = new FormData(form);
  const current = readCampaignParameters();
  return {
    organizationSlug: ORGANIZATION_SLUG,
    offerSlug: OFFER_SLUG,
    formVersion: FORM_VERSION,
    isTest: new URLSearchParams(window.location.search).get('zg_test') === '1',
    turnstileToken,
    honeypot: data.get('website'),
    contact: {
      fullName: data.get('fullName'),
      companyName: data.get('companyName'),
      phone: data.get('phone'),
      email: data.get('email'),
      city: data.get('city'),
      roleTitle: data.get('roleTitle'),
      preferredChannel: data.get('preferredChannel'),
    },
    qualificationAnswers: {
      industry: data.get('industry'),
      teamSize: data.get('teamSize'),
      enquiryVolume: data.get('enquiryVolume'),
      currentProcesses: selectedValues('currentProcesses'),
      otherCurrentProcess: data.get('otherCurrentProcess'),
      problems: selectedValues('problems'),
      otherProblem: data.get('otherProblem'),
      requirement: data.get('requirement'),
      buyingReadiness: data.get('buyingReadiness'),
      budgetBand: data.get('budgetBand'),
    },
    attribution: {
      ...current,
      firstTouch,
      selfReportedSource: data.get('selfReportedSource'),
    },
    consents: {
      dataProcessing: {
        granted: data.get('dataConsent') === 'on',
        textVersion: 'workflow-data-processing-v1',
      },
      phone: {
        granted: data.get('phoneConsent') === 'on',
        textVersion: 'workflow-phone-response-v2',
      },
      email: {
        granted: data.get('emailConsent') === 'on',
        textVersion: 'workflow-email-response-v2',
      },
      whatsapp: {
        granted: data.get('whatsappConsent') === 'on',
        textVersion: 'workflow-whatsapp-response-v1',
      },
    },
  };
}

form.addEventListener('change', (event) => {
  if (event.target.type === 'checkbox') updateConditionalFields();
  if (event.target.name === 'preferredChannel' || event.target.name === 'whatsappConsent' || event.target.name === 'emailConsent') {
    const whatsapp = form.elements.whatsappConsent;
    whatsapp.setCustomValidity(
      form.elements.preferredChannel.value === 'whatsapp' && !whatsapp.checked
        ? 'Select WhatsApp consent or choose phone/email as the preferred response.'
        : '',
    );
    const email = form.elements.emailConsent;
    email.setCustomValidity(
      form.elements.preferredChannel.value === 'email' && !email.checked
        ? 'Select email consent or choose phone as the preferred response.' : '',
    );
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = '';
  const groupsValid = [
    validateChoiceGroup('currentProcesses', 'Select at least one current process.'),
    validateChoiceGroup('problems', 'Select at least one problem.'),
  ].every(Boolean);
  const whatsapp = form.elements.whatsappConsent;
  whatsapp.setCustomValidity(
    form.elements.preferredChannel.value === 'whatsapp' && !whatsapp.checked
      ? 'Select WhatsApp consent or choose phone/email as the preferred response.'
      : '',
  );
  const emailConsent = form.elements.emailConsent;
  emailConsent.setCustomValidity(
    form.elements.preferredChannel.value === 'email' && !emailConsent.checked
      ? 'Select email consent or choose phone as the preferred response.' : '',
  );
  if (!groupsValid || !form.checkValidity()) {
    form.reportValidity();
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = 'Submitting…';
  try {
    const turnstileToken = turnstileWidgetId === null ? '' : window.turnstile.getResponse(turnstileWidgetId);
    if (!turnstileToken) throw new Error('Please complete the human verification.');
    const response = await fetch(apiUrl('/api/v1/public/leads'), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(buildSubmission(turnstileToken)),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || 'We could not accept the assessment.');

    reference.textContent = body.reference;
    form.hidden = true;
    successPanel.hidden = false;
    successPanel.focus();
    try { sessionStorage.removeItem(IDEMPOTENCY_KEY); } catch { /* no-op */ }
    idempotencyKey = crypto.randomUUID();
  } catch (error) {
    if (turnstileWidgetId !== null) window.turnstile.reset(turnstileWidgetId);
    status.textContent = error.message;
    status.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = 'Submit workflow assessment';
  }
});

updateConditionalFields();
initializeTurnstile();
