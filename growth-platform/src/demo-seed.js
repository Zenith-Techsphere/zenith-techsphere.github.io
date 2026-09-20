import { captureAcquisitionLead } from './acquisition-service.js';

const BASE = {
  organizationSlug: 'zenith-techsphere',
  offerSlug: 'whatsapp-crm-workflow',
  formVersion: 'demo-seed-v1',
  honeypot: '',
  contact: {
    city: 'Lucknow', roleTitle: 'Demo decision maker', preferredChannel: 'phone',
  },
  qualificationAnswers: {
    industry: 'Demo industry', teamSize: '6-20', enquiryVolume: '30-100',
    currentProcesses: ['whatsapp', 'excel-sheets'],
    problems: ['leads-not-followed-up', 'manual-reminders'],
    requirement: 'Demo requirement: create a visible workflow for enquiry ownership and follow-up.',
    buyingReadiness: 'planning-1-3-months', budgetBand: '25000-75000',
  },
  attribution: {
    landingPage: 'http://127.0.0.1:4100/solutions/whatsapp-crm-workflow/?demo=1',
    referrer: null, utmSource: 'internal', utmMedium: 'demo',
    utmCampaign: 'increment_2_demo', selfReportedSource: 'Synthetic demo seed',
    firstTouch: {
      landingPage: 'http://127.0.0.1:4100/solutions/whatsapp-crm-workflow/?demo=1',
      utmSource: 'internal', utmMedium: 'demo', utmCampaign: 'increment_2_demo',
      firstSeenAt: '2026-09-18T00:00:00.000Z',
    },
  },
  consents: {
    dataProcessing: { granted: true, textVersion: 'demo-data-processing-v1' },
    communication: { granted: true, textVersion: 'demo-communication-v1' },
    whatsapp: { granted: false, textVersion: null },
  },
};

const DEMOS = [
  {
    key: 'demo-highly-qualified-v1', fullName: '[DEMO] Highly Qualified',
    companyName: '[DEMO] Northstar Distribution', phone: '+919000000001',
    email: 'demo.highly-qualified@example.test',
    answers: {
      teamSize: '51-100', enquiryVolume: '500-plus',
      currentProcesses: ['whatsapp', 'phone-calls', 'excel-sheets', 'website-forms'],
      problems: ['leads-not-followed-up', 'slow-response', 'no-clear-pipeline', 'no-attribution'],
      buyingReadiness: 'existing-system-improvement', budgetBand: '200000-plus',
    },
  },
  {
    key: 'demo-early-stage-v1', fullName: '[DEMO] Early Stage',
    companyName: '[DEMO] Orchard Services', phone: '+919000000002',
    email: 'demo.early-stage@example.test',
    answers: { buyingReadiness: 'exploring', budgetBand: 'not-sure' },
  },
  {
    key: 'demo-low-budget-v1', fullName: '[DEMO] Low Budget',
    companyName: '[DEMO] Local Traders', phone: '+919000000003',
    email: 'demo.low-budget@example.test',
    answers: {
      teamSize: '1-5', enquiryVolume: 'under-30', currentProcesses: ['phone-calls'],
      problems: ['customer-details-scattered'], buyingReadiness: 'exploring',
      budgetBand: 'below-25000',
    },
  },
  {
    key: 'demo-unclear-requirement-v1', fullName: '[DEMO] Unclear Requirement',
    companyName: '[DEMO] Ambiguous Ventures', phone: '+919000000004',
    email: 'demo.unclear@example.test',
    answers: {
      requirement: 'Demo requirement is still unclear and needs careful manual discovery.',
      problems: ['other'], otherProblem: 'Needs help identifying the main constraint',
      buyingReadiness: 'exploring', budgetBand: 'not-sure',
    },
  },
  {
    key: 'demo-high-intent-v1', fullName: '[DEMO] High Intent',
    companyName: '[DEMO] Apex Clinics', phone: '+919000000005',
    email: 'demo.high-intent@example.test',
    answers: {
      teamSize: '21-50', enquiryVolume: '101-500',
      currentProcesses: ['whatsapp', 'phone-calls', 'excel-sheets'],
      problems: ['leads-not-followed-up', 'slow-response', 'no-attribution'],
      buyingReadiness: 'actively-looking', budgetBand: '75000-200000',
    },
  },
];

export function seedDemoLeads(database) {
  for (const [index, demo] of DEMOS.entries()) {
    captureAcquisitionLead(database, {
      ...BASE,
      contact: {
        ...BASE.contact,
        fullName: demo.fullName,
        companyName: demo.companyName,
        phone: demo.phone,
        email: demo.email,
      },
      qualificationAnswers: { ...BASE.qualificationAnswers, ...demo.answers },
    }, {
      idempotencyKey: demo.key,
      now: new Date(Date.UTC(2026, 8, 18, 1, index, 0)),
    });
  }
}
