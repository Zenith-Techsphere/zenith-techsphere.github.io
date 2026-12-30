const CAMPAIGN_ID = 'campaign_workflow_assessment_organic';
const OFFER_ID = 'offer_whatsapp_crm';
const FUNNEL_ID = 'funnel_whatsapp_crm_v1';
const LANDING_PAGE = '/solutions/whatsapp-crm-workflow/';
const UTM_CAMPAIGN = 'workflow_assessment';

const CHANNELS = [
  ['channel_organic_social', 'organic_social', 'Organic social', 'organic'],
  ['channel_direct_outreach', 'direct_outreach', 'Direct outreach', 'direct'],
  ['channel_community', 'community', 'Community participation', 'organic'],
  ['channel_referral', 'referral', 'Referral', 'organic'],
  ['channel_organic_search', 'organic_search', 'Organic search', 'organic'],
  ['channel_paid_social', 'paid_social', 'Paid social', 'paid'],
  ['channel_paid_search', 'paid_search', 'Paid search', 'paid'],
];

const ASSETS = [
  {
    id: 'asset_founder_leads_disappear', slug: 'leads-disappear-after-whatsapp',
    type: 'text_post', platform: 'linkedin_founder', pillar: 'problem_awareness', date: '2026-09-21',
    title: 'What happens after an enquiry enters WhatsApp?',
    hook: 'Most businesses do not lose leads at the top of the funnel. They lose them after the first message.',
    body: `A customer asks for a quotation on WhatsApp. Someone replies. Then the conversation disappears below newer chats.

There is no owner, no next-action date and no reliable way for a manager to see what happened.

The fix is not necessarily “buy a bigger CRM.” A useful workflow can be much simpler:

1. Capture the enquiry and its source.
2. Assign one accountable owner.
3. Record the next action and due date.
4. Escalate enquiries that have not been handled.
5. Measure which enquiries become proposals and customers.

Technology matters only after the operating process is clear.

If enquiries are currently split across WhatsApp, calls and sheets, Zenith can map the workflow before recommending software.`,
  },
  {
    id: 'asset_founder_zero_budget', slug: 'why-zenith-started-at-zero',
    type: 'text_post', platform: 'linkedin_founder', pillar: 'client_zero', date: '2026-09-28',
    title: 'Why Zenith started its acquisition budget at ₹0',
    hook: 'We were preparing to run ads for Zenith. First, we asked a harder question: what would happen after a lead arrived?',
    body: `A low cost per lead means very little if nobody can answer these questions:

• Where did the enquiry come from?
• Was it actually relevant?
• Who followed up?
• Did a discovery meeting happen?
• Was a proposal sent?
• Did the work produce revenue?

So we started with ₹0 media spend and built the operating system first: landing page, consent, attribution, qualification, follow-up tasks and pipeline history.

This is Zenith acting as Client Zero for its own growth platform.

The lesson applies beyond marketing: automate only after the process and measurement chain are explicit.`,
  },
  {
    id: 'asset_founder_crm_vs_excel', slug: 'crm-versus-excel-switch',
    type: 'text_post', platform: 'linkedin_founder', pillar: 'practical_education', date: '2026-10-05',
    title: 'CRM versus Excel: when should a small business switch?',
    hook: 'Excel is not the problem. An invisible follow-up process is.',
    body: `A spreadsheet can work well when one person handles a small number of enquiries and updates it consistently.

The warning signs appear when:

• several people contact the same customer;
• reminders live in individual calendars or memory;
• the latest status is unclear;
• managers ask for manual reports;
• the enquiry source is lost;
• follow-up stops when an employee is absent.

At that point, the real requirement is not “a CRM.” It is shared ownership, stage definitions, next actions and reliable history.

Sometimes the answer is configuring an existing CRM. Sometimes it is a lightweight internal tool. The workflow should decide the software, not the other way around.`,
  },
  {
    id: 'asset_company_pipeline', slug: 'structured-enquiry-pipeline',
    type: 'text_post', platform: 'linkedin_company', pillar: 'workflow_breakdown', date: '2026-09-23',
    title: 'Turn enquiries into a visible operating pipeline',
    hook: 'WhatsApp, website forms and ad leads should not become three separate follow-up systems.',
    body: `A practical enquiry workflow gives every lead the same minimum structure:

Source → contact → requirement → owner → stage → next action → outcome.

Zenith's workflow assessment examines where enquiries enter, how they are assigned, where follow-up breaks and what information management actually needs.

The output is a scoped recommendation. That may be CRM configuration, integrations, reminder logic or focused custom software—not a generic transformation programme.`,
  },
  {
    id: 'asset_company_client_zero', slug: 'client-zero-attribution',
    type: 'long_form_post', platform: 'linkedin_company', pillar: 'client_zero', date: '2026-10-12',
    title: 'Client Zero: attribution before advertising',
    hook: 'Before Zenith spends on ads, every test enquiry must be traceable to a business outcome.',
    body: `Zenith is building its own acquisition workflow as the first user of a future client service.

The measurement chain is deliberately operational:

Lead → qualified lead → meeting → proposal → customer → attributable revenue.

The system preserves the original source and campaign, records explicit communication choices, creates human follow-up tasks and keeps pipeline history.

We are beginning with organic publishing and deliberate outreach. Media spend stays at ₹0 while we test whether the offer and follow-up process produce serious business conversations.

This build-in-public series will share what we learn without presenting experiments as customer case studies.`,
  },
  {
    id: 'asset_carousel_five_leaks', slug: 'five-enquiry-leaks',
    type: 'carousel', platform: 'linkedin_instagram', pillar: 'problem_awareness', date: '2026-09-25',
    title: 'Five places small businesses lose enquiries',
    hook: 'A carousel showing the operational gaps between first contact and follow-up.',
    body: `Slide 1 — Five places small businesses lose enquiries
Slide 2 — The enquiry arrives on a personal WhatsApp number. Nobody else can see it.
Slide 3 — A name is copied into a sheet, but no owner or due date is assigned.
Slide 4 — The first reply is sent, but the next action depends on memory.
Slide 5 — A quotation goes out with no structured follow-up.
Slide 6 — The lead closes, but its original source is no longer known.
Slide 7 — A better workflow: capture → assign → next action → stage → outcome.
Slide 8 — Want to map where your process breaks? Get a workflow assessment.`,
  },
  {
    id: 'asset_carousel_workflow', slug: 'whatsapp-to-crm-workflow',
    type: 'carousel', platform: 'linkedin_instagram', pillar: 'practical_education', date: '2026-10-09',
    title: 'What WhatsApp → CRM automation actually looks like',
    hook: 'No buzzwords: one example workflow from enquiry to accountable follow-up.',
    body: `Slide 1 — What WhatsApp → CRM automation actually looks like
Slide 2 — Enquiry received from a website, campaign or direct conversation.
Slide 3 — Contact, requirement and original source are stored once.
Slide 4 — A rule assigns an owner based on location, service or workload.
Slide 5 — The owner receives a task; the prospect is contacted manually or through an approved template.
Slide 6 — The next action and due date remain visible to the team.
Slide 7 — Stage changes create history instead of replacing it.
Slide 8 — Management sees leads, meetings, proposals and customers—not only message volume.
Slide 9 — The exact design should follow your real operating process.`,
  },
  {
    id: 'asset_reel_clinic', slug: 'clinic-enquiry-example',
    type: 'short_video', platform: 'instagram', pillar: 'workflow_breakdown', date: '2026-09-30',
    title: 'Example: a clinic enquiry workflow',
    hook: 'A hypothetical 35-second workflow breakdown for clinics.',
    body: `Opening: “A patient enquiry should not depend on whoever sees WhatsApp first.”

Scene 1: Enquiry arrives from the website or phone.
Scene 2: The system records service, preferred time and source.
Scene 3: A coordinator receives an owner task.
Scene 4: Follow-up remains visible until booked, declined or closed.
Scene 5: The clinic can review enquiry-to-appointment conversion by source.

On-screen disclaimer: Illustrative workflow, not a customer case study.
Close: “If your team manages this manually, map the process before choosing software.”`,
  },
  {
    id: 'asset_reel_interior', slug: 'interior-designer-follow-up',
    type: 'short_video', platform: 'instagram', pillar: 'workflow_breakdown', date: '2026-10-14',
    title: 'Example: an interior-design enquiry after the first call',
    hook: 'The risky part is often not lead generation. It is the gap between consultation, site visit and quotation.',
    body: `Opening: “Where does an interior-design lead go after the first call?”

Show a simple sequence:
New enquiry → qualification → consultation → site visit → estimate → follow-up → won/lost.

Explain that each stage needs an owner, a next date and the relevant documents. A reminder should support the team; it should not send uncontrolled messages.

On-screen disclaimer: Hypothetical process example.
Close: “A workflow assessment identifies the smallest system that can make this visible.”`,
  },
  {
    id: 'asset_facebook_owners', slug: 'business-owner-enquiry-check',
    type: 'community_post', platform: 'facebook', pillar: 'problem_awareness', date: '2026-10-02',
    title: 'A practical enquiry-management check for business owners',
    hook: 'Can your team answer these five questions without opening three apps?',
    body: `1. How many new enquiries arrived this week?
2. Who owns each enquiry?
3. Which follow-ups are overdue?
4. Which proposals need action?
5. Which sources produced actual customers?

If the answers depend on personal WhatsApp chats, memory and manually combined sheets, the problem is usually the workflow—not the effort of the team.

This is a useful process to map before buying or building more software. Zenith offers a workflow assessment for businesses that want a practical starting point.`,
  },
  {
    id: 'asset_facebook_home_services', slug: 'home-service-workflow-example',
    type: 'community_post', platform: 'facebook', pillar: 'workflow_breakdown', date: '2026-10-16',
    title: 'Example workflow for a home-service business',
    hook: 'A service request can be simple for the customer and still create five internal handoffs.',
    body: `Illustrative example:

Request received → service area checked → job type captured → technician assigned → visit scheduled → completion confirmed → payment follow-up.

When these handoffs live in calls and chat threads, owners get limited visibility and customers repeat information.

A lightweight workflow can centralize the status while keeping human communication in control.

This is an example, not a claim about a Zenith customer implementation.`,
  },
  {
    id: 'asset_whatsapp_status_problem', slug: 'status-follow-up-question',
    type: 'image_post', platform: 'whatsapp_status', pillar: 'problem_awareness', date: '2026-10-07',
    title: 'WhatsApp Status: the follow-up question',
    hook: 'What happens to a customer enquiry after the first reply?',
    body: `Status frame 1: What happens to a customer enquiry after the first reply?
Status frame 2: Is there an owner, next action and due date—or only a chat thread?
Status frame 3: Zenith maps manual enquiry workflows and recommends a practical CRM/automation approach.
Status frame 4: Get a workflow assessment.`,
  },
  {
    id: 'asset_whatsapp_status_zero', slug: 'status-zero-budget',
    type: 'image_post', platform: 'whatsapp_status', pillar: 'client_zero', date: '2026-10-19',
    title: 'WhatsApp Status: why ₹0 came first',
    hook: 'Before ads, build the system that can tell you whether ads produce customers.',
    body: `Status frame 1: Zenith's current paid acquisition budget: ₹0.
Status frame 2: First we built source tracking, qualification, follow-up tasks and pipeline history.
Status frame 3: Now we are testing the same funnel through useful organic content.
Status frame 4: Building a similar workflow for your business? Get a workflow assessment.`,
  },
  {
    id: 'asset_direct_outreach', slug: 'manual-workflow-outreach',
    type: 'direct_outreach_template', platform: 'manual_outreach', pillar: 'conversion', date: '2026-10-20',
    title: 'One-to-one workflow assessment introduction',
    hook: 'A concise message for an existing professional connection with a relevant operational problem.',
    body: `Hi {{first_name}}, I noticed {{specific_relevant_observation}}. We are testing a focused Zenith service for businesses managing enquiries across WhatsApp, calls and spreadsheets.

It starts with mapping the current process—where enquiries enter, who owns follow-up and where visibility breaks—before recommending any CRM or automation work.

If this is a real issue for {{business_name}}, I can share the workflow-assessment page. No mass mailing or automated sequence; I thought it may be relevant because {{reason}}.`,
  },
];

const REPURPOSING = [
  ['asset_founder_leads_disappear', 'linkedin', 'organic_social', 'Founder LinkedIn', 0, 'Primary founder post'],
  ['asset_company_pipeline', 'linkedin', 'organic_social', 'Zenith company page', 2, 'Company adaptation'],
  ['asset_carousel_five_leaks', 'instagram', 'organic_social', 'Zenith Instagram', 4, 'Carousel'],
  ['asset_carousel_five_leaks', 'facebook', 'community', 'Relevant owner community', 6, 'Share only where rules allow'],
  ['asset_founder_zero_budget', 'linkedin', 'organic_social', 'Founder LinkedIn', 7, 'Client Zero primary'],
  ['asset_reel_clinic', 'instagram', 'organic_social', 'Zenith Instagram', 9, 'Short video concept'],
  ['asset_facebook_owners', 'facebook', 'community', 'Zenith page / suitable group', 11, 'Discussion prompt'],
  ['asset_founder_crm_vs_excel', 'linkedin', 'organic_social', 'Founder LinkedIn', 14, 'Practical education'],
  ['asset_whatsapp_status_problem', 'whatsapp', 'organic_social', 'Founder Status', 16, 'Manual status share'],
  ['asset_carousel_workflow', 'instagram', 'organic_social', 'Zenith Instagram', 18, 'Carousel'],
  ['asset_carousel_workflow', 'linkedin', 'organic_social', 'Zenith company page', 19, 'Repurposed carousel'],
  ['asset_company_client_zero', 'linkedin', 'organic_social', 'Zenith company page', 21, 'Long-form Client Zero'],
  ['asset_reel_interior', 'instagram', 'organic_social', 'Zenith Instagram', 23, 'Short video concept'],
  ['asset_facebook_home_services', 'facebook', 'community', 'Relevant local business group', 25, 'Manual community participation'],
  ['asset_whatsapp_status_zero', 'whatsapp', 'organic_social', 'Founder Status', 28, 'Manual status share'],
  ['asset_direct_outreach', 'manual', 'direct_outreach', 'Named professional contacts', 29, 'One-to-one only'],
];

const PARALLEL_ORGANIC_CAMPAIGNS = [
  {
    id: 'campaign_nainshee_linkedin_trust',
    offerId: 'offer_axiom_research',
    funnelId: 'funnel_axiom_research_v1',
    trafficSourceId: 'source_linkedin',
    channelCode: 'organic_social',
    name: 'Nainshee LinkedIn — Trust & Product Community',
    utmSource: 'linkedin',
    utmMedium: 'organic_social',
    utmCampaign: 'nainshee_linkedin_trust',
    objective: 'Build founder credibility, warm DMs, and research/product trust on LinkedIn before pitching paid tools.',
    audience: 'Indian PhD scholars, analytics researchers (SPSS/AMOS/SEM), SaaS founders, and SMB operators.',
    startDate: '2026-12-20',
    endDate: '2027-03-31',
    landingPage: 'https://zenith-techsphere.com/axiom/',
    assets: [
      {
        id: 'asset_nainshee_axiom_research_trust',
        slug: 'research-citation-workflow-linkedin',
        type: 'text_post',
        platform: 'linkedin_founder',
        pillar: 'research_trust',
        date: '2026-12-29',
        title: 'Why research scholars lose hours cleaning references manually',
        hook: 'Half the friction in Scopus/peer-reviewed papers happens before writing a single word of the discussion.',
        body: 'Practical breakdown of structuring literature notes, SPSS/AMOS outputs, and verified citations without bloat.\n\nNo hype—just an App Store-signed macOS/iOS tool built to keep sources traceable.',
        cta: 'Link shared only after genuine conversation on current paper workflow.',
        utmContent: 'research-citation-workflow-linkedin',
      },
      {
        id: 'asset_nainshee_human_comments_play',
        slug: 'human-community-commenting-cadence',
        type: 'community_post',
        platform: 'linkedin_founder',
        pillar: 'community_engagement',
        date: '2026-12-30',
        title: 'Daily 15-minute thoughtful commenting cadence (non-AI tone)',
        hook: 'Specific questions about someone’s actual method beat generic congratulations every time.',
        body: 'Comment structure: reference one concrete detail in the author post, share a short real observation, end with zero pitch.',
        cta: 'Track meaningful replies into warm DM conversations.',
        utmContent: 'human-community-commenting-cadence',
      },
    ],
  },
  {
    id: 'campaign_up_pharmacy_lucknow',
    offerId: 'offer_up_pharmacy',
    funnelId: 'funnel_up_pharmacy_v1',
    trafficSourceId: 'source_organic',
    channelCode: 'direct_outreach',
    name: 'UP FSDA Pharmacy — Lucknow Batch 1',
    utmSource: 'field_outreach',
    utmMedium: 'direct_outreach',
    utmCampaign: 'up_pharmacy_lucknow_b1',
    objective: 'Convert licensed UP pharmacies needing Form 35 / Schedule H/H1/X audit readiness into paid onboarding pilots.',
    audience: 'Licensed retail & wholesale chemist shops in Lucknow, Kanpur, and UP FSDA inspection districts.',
    startDate: '2026-12-28',
    endDate: '2027-02-28',
    landingPage: 'https://zenith-techsphere.com/pharma/',
    assets: [
      {
        id: 'asset_up_fsda_checklist_pitch',
        slug: 'up-fsda-inspection-checklist-outreach',
        type: 'direct_outreach_template',
        platform: 'manual',
        pillar: 'compliance_urgency',
        date: '2026-12-29',
        title: 'Lucknow chemist compliance walk-through & inspection register preview',
        hook: 'Show how Schedule H1/X & cold-chain logs stay ready for UP FSDA inspection in 2 minutes a day.',
        body: 'Walk through the live compliance checklist page, leave a tailored audit summary, and propose a ₹4,999 starter setup with GST invoice.',
        cta: 'Offer 15-minute counter demo via zenith-techsphere.com/pharma/',
        utmContent: 'up-fsda-inspection-checklist-outreach',
      },
    ],
  },
  {
    id: 'campaign_community_tech_blogs',
    offerId: 'offer_prune_macos',
    funnelId: 'funnel_prune_macos_v1',
    trafficSourceId: 'source_organic',
    channelCode: 'community',
    name: 'Dev.to & Technical Community Blogs',
    utmSource: 'devto',
    utmMedium: 'community',
    utmCampaign: 'community_tech_blogs',
    objective: 'Drive organic developer trust and $9 lifetime Prune checkouts via honest technical postmortems.',
    audience: 'Indie macOS/iOS developers fighting Xcode DerivedData, Docker images, and Homebrew cache bloat.',
    startDate: '2026-12-25',
    endDate: '2027-03-31',
    landingPage: 'https://zenith-techsphere.com/prune/',
    assets: [
      {
        id: 'asset_devto_xcode_disk_bloat',
        slug: 'xcode-deriveddata-docker-reclaim-post',
        type: 'long_form_post',
        platform: 'devto',
        pillar: 'technical_education',
        date: '2026-12-30',
        title: 'Where 80 GB disappears on an Apple Silicon dev Mac (and how to clean it safely)',
        hook: 'Before deleting ~/Library/Developer blindly, check which caches rebuild cleanly and which break local simulators.',
        body: 'Walk through exact du/ncdu measurements across Xcode Archives, CoreSimulator runtimes, Gradle/npm caches, and Docker layers—with Prune mentioned only as a lightweight companion.',
        cta: 'Try the free disk preview or grab Prune ($9 lifetime) at zenith-techsphere.com/prune/',
        utmContent: 'xcode-deriveddata-docker-reclaim-post',
      },
    ],
  },
];

function seedParallelOrganicCampaigns(database, timestamp) {
  const channelLookup = database.prepare(`
    SELECT id FROM acquisition_channels WHERE organization_id = 'org_zenith' AND code = ?
  `);
  const insertCampaign = database.prepare(`
    INSERT OR IGNORE INTO campaigns (
      id, organization_id, offer_id, traffic_source_id, name, status,
      planned_budget_minor, currency, utm_source, utm_medium, utm_campaign,
      created_at, funnel_id, campaign_type, acquisition_channel_id, objective,
      audience, start_date, end_date, landing_page, attribution_config_json,
      actual_media_spend_minor
    ) VALUES (
      ?, 'org_zenith', ?, ?, ?, 'active', 0, 'INR',
      ?, ?, ?, ?, ?, 'organic', ?, ?, ?, ?, ?, ?, ?, 0
    )
  `);
  const insertAsset = database.prepare(`
    INSERT OR IGNORE INTO content_assets (
      id, organization_id, campaign_id, offer_id, slug, content_type, title,
      hook, body_copy, cta, intended_platform, status, pillar,
      planned_publish_date, created_at, landing_page_destination, utm_source,
      utm_medium, utm_campaign, utm_content
    ) VALUES (?, 'org_zenith', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertHistory = database.prepare(`
    INSERT OR IGNORE INTO content_asset_status_history (
      id, organization_id, campaign_id, content_asset_id, from_status,
      to_status, actor, notes, changed_at
    ) VALUES (?, 'org_zenith', ?, ?, NULL, 'draft', 'system-seed',
      'Initial parallel organic campaign seed', ?)
  `);

  for (const campaign of PARALLEL_ORGANIC_CAMPAIGNS) {
    const channel = channelLookup.get(campaign.channelCode);
    if (!channel) continue;
    insertCampaign.run(
      campaign.id,
      campaign.offerId,
      campaign.trafficSourceId,
      campaign.name,
      campaign.utmSource,
      campaign.utmMedium,
      campaign.utmCampaign,
      timestamp,
      campaign.funnelId,
      channel.id,
      campaign.objective,
      campaign.audience,
      campaign.startDate,
      campaign.endDate,
      campaign.landingPage,
      JSON.stringify({ utmCampaign: campaign.utmCampaign, preserveFirstTouch: true }),
    );
    for (const asset of campaign.assets) {
      insertAsset.run(
        asset.id,
        campaign.id,
        campaign.offerId,
        asset.slug,
        asset.type,
        asset.title,
        asset.hook,
        asset.body,
        asset.cta,
        asset.platform,
        asset.pillar,
        asset.date,
        timestamp,
        campaign.landingPage,
        campaign.utmSource,
        campaign.utmMedium,
        campaign.utmCampaign,
        asset.utmContent,
      );
      insertHistory.run(`${asset.id}_draft`, campaign.id, asset.id, timestamp);
    }
  }
}

export function seedOrganicCampaign(database, now = new Date()) {
  const timestamp = now.toISOString();
  const insertChannel = database.prepare(`
    INSERT OR IGNORE INTO acquisition_channels (
      id, organization_id, code, name, media_classification, created_at
    ) VALUES (?, 'org_zenith', ?, ?, ?, ?)
  `);
  for (const channel of CHANNELS) insertChannel.run(...channel, timestamp);
  seedParallelOrganicCampaigns(database, timestamp);

  database.prepare(`
    INSERT OR IGNORE INTO campaigns (
      id, organization_id, offer_id, traffic_source_id, name, status,
      planned_budget_minor, currency, utm_source, utm_medium, utm_campaign,
      created_at, funnel_id, campaign_type, acquisition_channel_id, objective,
      audience, start_date, end_date, landing_page, attribution_config_json,
      actual_media_spend_minor
    ) VALUES (
      ?, 'org_zenith', ?, 'source_linkedin', ?, 'active', 0, 'INR',
      'linkedin', 'organic_social', ?, ?, ?, 'organic',
      'channel_organic_social', ?, ?, '2026-09-21', '2026-10-20', ?, ?, 0
    )
  `).run(
    CAMPAIGN_ID,
    OFFER_ID,
    'Zenith Business Automation — Workflow Assessment',
    UTM_CAMPAIGN,
    timestamp,
    FUNNEL_ID,
    'Generate qualified SME and business leads without paid media.',
    'Indian SME owners and operators managing enquiries through WhatsApp, calls, spreadsheets or disconnected tools.',
    LANDING_PAGE,
    JSON.stringify({ utmCampaign: UTM_CAMPAIGN, preserveFirstTouch: true }),
  );

  const insertAsset = database.prepare(`
    INSERT OR IGNORE INTO content_assets (
      id, organization_id, campaign_id, offer_id, slug, content_type, title,
      hook, body_copy, cta, intended_platform, status, pillar,
      planned_publish_date, created_at, landing_page_destination, utm_source,
      utm_medium, utm_campaign, utm_content
    ) VALUES (?, 'org_zenith', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertHistory = database.prepare(`
    INSERT OR IGNORE INTO content_asset_status_history (
      id, organization_id, campaign_id, content_asset_id, from_status,
      to_status, actor, notes, changed_at
    ) VALUES (?, 'org_zenith', ?, ?, NULL, 'draft', 'system-seed',
      'Initial Client Zero content seed', ?)
  `);
  for (const asset of ASSETS) {
    const source = asset.platform.includes('facebook') ? 'facebook'
      : asset.platform.includes('instagram') ? 'instagram'
        : asset.platform.includes('whatsapp') ? 'whatsapp'
          : asset.platform === 'manual_outreach' ? 'linkedin'
            : 'linkedin';
    const medium = asset.platform === 'manual_outreach' ? 'direct_outreach'
      : asset.type === 'community_post' ? 'community'
        : 'organic_social';
    insertAsset.run(
      asset.id, CAMPAIGN_ID, OFFER_ID, asset.slug, asset.type, asset.title,
      asset.hook, asset.body, 'Get a workflow assessment', asset.platform,
      asset.pillar, asset.date, timestamp, LANDING_PAGE, source, medium,
      UTM_CAMPAIGN, asset.slug,
    );
    insertHistory.run(`${asset.id}:initial`, CAMPAIGN_ID, asset.id, timestamp);
  }

  const insertPlan = database.prepare(`
    INSERT OR IGNORE INTO content_distribution_plans (
      id, organization_id, campaign_id, content_asset_id, platform,
      distribution_type, planned_for, account_profile, notes, created_at
    ) VALUES (?, 'org_zenith', ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const [index, plan] of REPURPOSING.entries()) {
    const [assetId, platform, type, account, dayOffset, notes] = plan;
    const date = new Date('2026-09-21T03:30:00.000Z');
    date.setUTCDate(date.getUTCDate() + dayOffset);
    insertPlan.run(
      `distribution_plan_${String(index + 1).padStart(2, '0')}`,
      CAMPAIGN_ID, assetId, platform, type, date.toISOString(), account,
      notes, timestamp,
    );
  }

  const weekOne = [
    [1, '2026-09-21', 'primary', 'Founder LinkedIn', 'Publish the strongest pain-led founder post and reply manually to relevant comments.', 'asset_founder_leads_disappear'],
    [2, '2026-09-22', 'primary', 'WhatsApp Status + direct conversations', 'Share the concise status prompt and begin only individually reviewed, relevant conversations.', 'asset_whatsapp_status_problem'],
    [3, '2026-09-23', 'primary', 'Zenith company LinkedIn', 'Publish the structured enquiry-pipeline company post.', 'asset_company_pipeline'],
    [4, '2026-09-24', 'primary', 'Direct outreach', 'Research and contact a small number of relevant businesses one to one; record relevance before contact.', 'asset_direct_outreach'],
    [5, '2026-09-25', 'primary', 'Founder LinkedIn', 'Publish the workflow-breakdown carousel as a practical founder explanation.', 'asset_carousel_workflow'],
    [6, '2026-09-26', 'secondary', 'Relevant business community', 'Participate manually with the business-owner enquiry diagnostic where community rules permit.', 'asset_facebook_owners'],
    [7, '2026-09-27', 'review', 'Internal review', 'Review visits, starts, leads, qualification, replies and effort; decide the next experiment without paid media.', null],
  ];
  const insertSchedule = database.prepare(`
    INSERT OR IGNORE INTO campaign_operating_schedule (
      id, organization_id, campaign_id, day_number, planned_date, priority,
      channel, action, content_asset_id, status, notes, created_at
    ) VALUES (?, 'org_zenith', ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)
  `);
  for (const [day, date, priority, channel, action, assetId] of weekOne) {
    insertSchedule.run(`week1_day_${day}`, CAMPAIGN_ID, day, date, priority,
      channel, action, assetId, 'Manual execution only; no automatic publishing or outreach.', timestamp);
  }
}

export const organicCampaignSeed = {
  campaignId: CAMPAIGN_ID,
  assetCount: ASSETS.length,
  distributionPlanCount: REPURPOSING.length,
};
