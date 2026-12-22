import type {
  CustomerLtvCalculation,
  CustomerRecord,
  CustomerSegmentName,
  CustomerSpendingSummary,
  PolicyDocument,
  Product,
  TransactionRecord,
} from "./types.ts";

/**
 * Deterministic synthetic enterprise dataset for local development and evaluation.
 * Reference date is anchored at 2026-12-22 so recency, trend, and evaluation metrics
 * remain reproducible across test runs and CI environments.
 */
export const REFERENCE_DATE_ISO = "2026-12-22";
const REFERENCE_MS = Date.parse(`${REFERENCE_DATE_ISO}T00:00:00Z`);

export const PRODUCTS: Product[] = [
  { id: "PRD-01", name: "CloudCore Pro", category: "Platform", monthlyPriceUsd: 4200, grossMarginPct: 78 },
  { id: "PRD-02", name: "DataSync Engine", category: "Integration", monthlyPriceUsd: 1850, grossMarginPct: 74 },
  { id: "PRD-03", name: "Sentinel IAM", category: "Security", monthlyPriceUsd: 2400, grossMarginPct: 82 },
  { id: "PRD-04", name: "Workflow Studio", category: "Platform", monthlyPriceUsd: 3100, grossMarginPct: 76 },
  { id: "PRD-05", name: "Edge Analytics", category: "Analytics", monthlyPriceUsd: 1650, grossMarginPct: 72 },
  { id: "PRD-06", name: "Audit Vault", category: "Security", monthlyPriceUsd: 1200, grossMarginPct: 84 },
  { id: "PRD-07", name: "Connect API", category: "Integration", monthlyPriceUsd: 950, grossMarginPct: 80 },
  { id: "PRD-08", name: "Dedicated SLA", category: "Support", monthlyPriceUsd: 1500, grossMarginPct: 68 },
];

export const SEGMENT_DEFINITIONS: Record<
  CustomerSegmentName,
  {
    description: string;
    targetNps: number;
    defaultSupportTier: string;
    renewalNoticeDays: number;
    executiveSponsorRequired: boolean;
  }
> = {
  Enterprise: {
    description: "Global multi-region organizations with annual contract value >= $75,000.",
    targetNps: 45,
    defaultSupportTier: "Platinum 24/7 (15-min P1 SLA)",
    renewalNoticeDays: 90,
    executiveSponsorRequired: true,
  },
  "Strategic Growth": {
    description: "High-velocity expansion accounts scaling across 2+ product lines.",
    targetNps: 40,
    defaultSupportTier: "Gold 24/5 (30-min P1 SLA)",
    renewalNoticeDays: 60,
    executiveSponsorRequired: true,
  },
  "Mid-Market": {
    description: "Established regional businesses with annual contract value $25,000–$74,999.",
    targetNps: 35,
    defaultSupportTier: "Silver Business Hours (2-hr P1 SLA)",
    renewalNoticeDays: 45,
    executiveSponsorRequired: false,
  },
  SMB: {
    description: "Self-service and assisted small teams with annual contract value < $25,000.",
    targetNps: 30,
    defaultSupportTier: "Standard Email & Portal (8-hr P1 SLA)",
    renewalNoticeDays: 30,
    executiveSponsorRequired: false,
  },
};

export const CUSTOMERS: CustomerRecord[] = [
  {
    id: "C1024",
    name: "Northwind Logistics Group",
    industry: "Supply Chain & Freight",
    region: "North America",
    segment: "Enterprise",
    accountManager: "Maya Patel",
    tenureMonths: 34,
    contractRenewalDate: "2027-02-15",
    activeProducts: ["PRD-01", "PRD-02", "PRD-03", "PRD-08"],
    npsScore: -12,
    supportTickets90d: 9,
    latePaymentCount12m: 2,
    usageDeclinePct: 38,
    expectedLifetimeMonths: 30,
    annualSupportCostUsd: 16500,
    grossMarginPct: 77,
    primaryContact: { name: "David Chen", role: "VP of Platform Operations", email: "d.chen@northwind-logistics.example" },
    syntheticData: true,
  },
  {
    id: "C1001",
    name: "Helios Precision Medical",
    industry: "Healthcare Technology",
    region: "North America",
    segment: "Enterprise",
    accountManager: "Hannah Lindqvist",
    tenureMonths: 52,
    contractRenewalDate: "2027-08-30",
    activeProducts: ["PRD-01", "PRD-03", "PRD-06", "PRD-08"],
    npsScore: 68,
    supportTickets90d: 1,
    latePaymentCount12m: 0,
    usageDeclinePct: 0,
    expectedLifetimeMonths: 48,
    annualSupportCostUsd: 11200,
    grossMarginPct: 79,
    primaryContact: { name: "Dr. Sarah Okafor", role: "CTO", email: "s.okafor@helios-med.example" },
    syntheticData: true,
  },
  {
    id: "C1002",
    name: "Kestrel Financial Systems",
    industry: "FinTech",
    region: "EMEA",
    segment: "Enterprise",
    accountManager: "Lucas Meyer",
    tenureMonths: 41,
    contractRenewalDate: "2027-03-01",
    activeProducts: ["PRD-01", "PRD-03", "PRD-04", "PRD-06"],
    npsScore: 22,
    supportTickets90d: 5,
    latePaymentCount12m: 1,
    usageDeclinePct: 14,
    expectedLifetimeMonths: 36,
    annualSupportCostUsd: 14800,
    grossMarginPct: 78,
    primaryContact: { name: "Claire Beaumont", role: "Head of Infrastructure", email: "c.beaumont@kestrel-fin.example" },
    syntheticData: true,
  },
  {
    id: "C1003",
    name: "Redwood Retail Holdings",
    industry: "Retail & E-Commerce",
    region: "North America",
    segment: "Strategic Growth",
    accountManager: "Maya Patel",
    tenureMonths: 19,
    contractRenewalDate: "2027-01-31",
    activeProducts: ["PRD-02", "PRD-04", "PRD-05"],
    npsScore: -24,
    supportTickets90d: 11,
    latePaymentCount12m: 3,
    usageDeclinePct: 44,
    expectedLifetimeMonths: 18,
    annualSupportCostUsd: 12400,
    grossMarginPct: 74,
    primaryContact: { name: "Jason Kim", role: "Director of Engineering", email: "j.kim@redwood-retail.example" },
    syntheticData: true,
  },
  {
    id: "C1004",
    name: "Pacific Grid Energy",
    industry: "Utilities & Energy",
    region: "APAC",
    segment: "Enterprise",
    accountManager: "Kenji Takahashi",
    tenureMonths: 60,
    contractRenewalDate: "2027-11-15",
    activeProducts: ["PRD-01", "PRD-02", "PRD-05", "PRD-08"],
    npsScore: 54,
    supportTickets90d: 2,
    latePaymentCount12m: 0,
    usageDeclinePct: 3,
    expectedLifetimeMonths: 48,
    annualSupportCostUsd: 13000,
    grossMarginPct: 76,
    primaryContact: { name: "Mei-Ling Wu", role: "SVP Digital Grid", email: "m.wu@pacificgrid.example" },
    syntheticData: true,
  },
  {
    id: "C1005",
    name: "Boreal Timber & Materials",
    industry: "Manufacturing",
    region: "North America",
    segment: "Mid-Market",
    accountManager: "Omar Hassan",
    tenureMonths: 27,
    contractRenewalDate: "2027-04-10",
    activeProducts: ["PRD-02", "PRD-07"],
    npsScore: 8,
    supportTickets90d: 4,
    latePaymentCount12m: 1,
    usageDeclinePct: 19,
    expectedLifetimeMonths: 26,
    annualSupportCostUsd: 5400,
    grossMarginPct: 76,
    primaryContact: { name: "Laura Brooks", role: "IT Manager", email: "l.brooks@borealtimber.example" },
    syntheticData: true,
  },
  {
    id: "C1006",
    name: "Aethelgard Maritime",
    industry: "Shipping & Maritime",
    region: "EMEA",
    segment: "Strategic Growth",
    accountManager: "Lucas Meyer",
    tenureMonths: 15,
    contractRenewalDate: "2027-06-20",
    activeProducts: ["PRD-01", "PRD-05", "PRD-07"],
    npsScore: 46,
    supportTickets90d: 2,
    latePaymentCount12m: 0,
    usageDeclinePct: 2,
    expectedLifetimeMonths: 38,
    annualSupportCostUsd: 7800,
    grossMarginPct: 77,
    primaryContact: { name: "Henrik Solberg", role: "VP Fleet Systems", email: "h.solberg@aethelgard.example" },
    syntheticData: true,
  },
  {
    id: "C1007",
    name: "Solstice Media Labs",
    industry: "Digital Media",
    region: "North America",
    segment: "Mid-Market",
    accountManager: "Omar Hassan",
    tenureMonths: 11,
    contractRenewalDate: "2027-01-20",
    activeProducts: ["PRD-04", "PRD-05"],
    npsScore: -6,
    supportTickets90d: 7,
    latePaymentCount12m: 2,
    usageDeclinePct: 29,
    expectedLifetimeMonths: 20,
    annualSupportCostUsd: 6800,
    grossMarginPct: 75,
    primaryContact: { name: "Rachel Alvarez", role: "Operations Lead", email: "r.alvarez@solsticemedia.example" },
    syntheticData: true,
  },
  {
    id: "C1008",
    name: "Vanguard AgriTech",
    industry: "Agriculture",
    region: "North America",
    segment: "SMB",
    accountManager: "Priya Nair",
    tenureMonths: 14,
    contractRenewalDate: "2027-05-12",
    activeProducts: ["PRD-07"],
    npsScore: 34,
    supportTickets90d: 1,
    latePaymentCount12m: 0,
    usageDeclinePct: 5,
    expectedLifetimeMonths: 24,
    annualSupportCostUsd: 1600,
    grossMarginPct: 80,
    primaryContact: { name: "Tomás Rivera", role: "Founder", email: "t.rivera@vanguardag.example" },
    syntheticData: true,
  },
  {
    id: "C1009",
    name: "Caspian Cloud Telecom",
    industry: "Telecommunications",
    region: "EMEA",
    segment: "Enterprise",
    accountManager: "Hannah Lindqvist",
    tenureMonths: 46,
    contractRenewalDate: "2027-02-28",
    activeProducts: ["PRD-01", "PRD-02", "PRD-03", "PRD-04", "PRD-08"],
    npsScore: 4,
    supportTickets90d: 8,
    latePaymentCount12m: 1,
    usageDeclinePct: 26,
    expectedLifetimeMonths: 32,
    annualSupportCostUsd: 19200,
    grossMarginPct: 76,
    primaryContact: { name: "Nadia Kowalski", role: "SVP Core Networks", email: "n.kowalski@caspiantel.example" },
    syntheticData: true,
  },
  {
    id: "C1010",
    name: "Lumen Robotics Corp",
    industry: "Industrial Automation",
    region: "APAC",
    segment: "Strategic Growth",
    accountManager: "Kenji Takahashi",
    tenureMonths: 22,
    contractRenewalDate: "2027-07-15",
    activeProducts: ["PRD-01", "PRD-04", "PRD-07"],
    npsScore: 62,
    supportTickets90d: 1,
    latePaymentCount12m: 0,
    usageDeclinePct: 0,
    expectedLifetimeMonths: 42,
    annualSupportCostUsd: 8900,
    grossMarginPct: 78,
    primaryContact: { name: "Haruto Sato", role: "VP Software", email: "h.sato@lumenrobotics.example" },
    syntheticData: true,
  },
  {
    id: "C1011",
    name: "Harborview Insurance Partners",
    industry: "Insurance",
    region: "North America",
    segment: "Enterprise",
    accountManager: "Hannah Lindqvist",
    tenureMonths: 38,
    contractRenewalDate: "2027-02-05",
    activeProducts: ["PRD-01", "PRD-03", "PRD-06"],
    npsScore: -18,
    supportTickets90d: 10,
    latePaymentCount12m: 2,
    usageDeclinePct: 33,
    expectedLifetimeMonths: 24,
    annualSupportCostUsd: 15800,
    grossMarginPct: 81,
    primaryContact: { name: "Robert Miller", role: "Chief Risk Officer", email: "r.miller@harborview.example" },
    syntheticData: true,
  },
  {
    id: "C1012",
    name: "Summit Architectural Studio",
    industry: "Design & Construction",
    region: "North America",
    segment: "SMB",
    accountManager: "Priya Nair",
    tenureMonths: 8,
    contractRenewalDate: "2027-03-19",
    activeProducts: ["PRD-05", "PRD-07"],
    npsScore: -10,
    supportTickets90d: 5,
    latePaymentCount12m: 2,
    usageDeclinePct: 36,
    expectedLifetimeMonths: 14,
    annualSupportCostUsd: 2600,
    grossMarginPct: 75,
    primaryContact: { name: "Elena Morales", role: "Managing Partner", email: "e.morales@summitarch.example" },
    syntheticData: true,
  },
  {
    id: "C1013",
    name: "Veridian BioLabs",
    industry: "Biotechnology",
    region: "EMEA",
    segment: "Mid-Market",
    accountManager: "Lucas Meyer",
    tenureMonths: 29,
    contractRenewalDate: "2027-09-01",
    activeProducts: ["PRD-03", "PRD-06", "PRD-07"],
    npsScore: 52,
    supportTickets90d: 2,
    latePaymentCount12m: 0,
    usageDeclinePct: 4,
    expectedLifetimeMonths: 36,
    annualSupportCostUsd: 4900,
    grossMarginPct: 82,
    primaryContact: { name: "Dr. Felix Weber", role: "Data Compliance Director", email: "f.weber@veridianbio.example" },
    syntheticData: true,
  },
  {
    id: "C1014",
    name: "Silverline Rail Freight",
    industry: "Transportation",
    region: "APAC",
    segment: "Mid-Market",
    accountManager: "Kenji Takahashi",
    tenureMonths: 31,
    contractRenewalDate: "2027-05-30",
    activeProducts: ["PRD-02", "PRD-05", "PRD-07"],
    npsScore: 28,
    supportTickets90d: 3,
    latePaymentCount12m: 0,
    usageDeclinePct: 11,
    expectedLifetimeMonths: 30,
    annualSupportCostUsd: 5200,
    grossMarginPct: 75,
    primaryContact: { name: "Arjun Mehta", role: "Systems Architect", email: "a.mehta@silverlinerail.example" },
    syntheticData: true,
  },
  {
    id: "C1015",
    name: "Cobalt Security Advisory",
    industry: "Cybersecurity",
    region: "North America",
    segment: "SMB",
    accountManager: "Priya Nair",
    tenureMonths: 17,
    contractRenewalDate: "2027-10-12",
    activeProducts: ["PRD-06"],
    npsScore: 71,
    supportTickets90d: 0,
    latePaymentCount12m: 0,
    usageDeclinePct: 0,
    expectedLifetimeMonths: 32,
    annualSupportCostUsd: 1400,
    grossMarginPct: 84,
    primaryContact: { name: "Marcus Grant", role: "Principal Consultant", email: "m.grant@cobaltsec.example" },
    syntheticData: true,
  },
  {
    id: "C1016",
    name: "Meridian Hospitality Group",
    industry: "Hospitality",
    region: "EMEA",
    segment: "Strategic Growth",
    accountManager: "Omar Hassan",
    tenureMonths: 25,
    contractRenewalDate: "2027-02-22",
    activeProducts: ["PRD-02", "PRD-04", "PRD-05", "PRD-07"],
    npsScore: 14,
    supportTickets90d: 6,
    latePaymentCount12m: 1,
    usageDeclinePct: 21,
    expectedLifetimeMonths: 28,
    annualSupportCostUsd: 9600,
    grossMarginPct: 76,
    primaryContact: { name: "Sofia Conti", role: "VP Guest Technology", email: "s.conti@meridianhosp.example" },
    syntheticData: true,
  },
  {
    id: "C1017",
    name: "Northstar Aerospace Parts",
    industry: "Aerospace",
    region: "North America",
    segment: "Enterprise",
    accountManager: "Maya Patel",
    tenureMonths: 48,
    contractRenewalDate: "2027-12-01",
    activeProducts: ["PRD-01", "PRD-03", "PRD-06", "PRD-08"],
    npsScore: 59,
    supportTickets90d: 2,
    latePaymentCount12m: 0,
    usageDeclinePct: 1,
    expectedLifetimeMonths: 46,
    annualSupportCostUsd: 12900,
    grossMarginPct: 79,
    primaryContact: { name: "Daniel Park", role: "VP Engineering", email: "d.park@northstaraero.example" },
    syntheticData: true,
  },
];

function addDays(baseIso: string, deltaDays: number): string {
  const dt = new Date(Date.parse(`${baseIso}T00:00:00Z`) + deltaDays * 86400000);
  return dt.toISOString().slice(0, 10);
}

/** Generate deterministic 9-month transaction ledgers for every customer */
function buildTransactions(): TransactionRecord[] {
  const records: TransactionRecord[] = [];
  let seq = 10001;

  for (const customer of CUSTOMERS) {
    const productObjs = customer.activeProducts
      .map((id) => PRODUCTS.find((p) => p.id === id))
      .filter((p): p is Product => Boolean(p));

    const monthlyBase = productObjs.reduce((sum, p) => sum + p.monthlyPriceUsd, 0);

    // 8 monthly cycles going backwards from REFERENCE_DATE_ISO
    for (let monthOffset = 7; monthOffset >= 0; monthOffset--) {
      const declineFactor =
        monthOffset < 3 && customer.usageDeclinePct > 15
          ? 1 - (customer.usageDeclinePct / 100) * 0.72
          : 1;
      const daysBack =
        monthOffset * 30 +
        (customer.id === "C1024" ? 39 : customer.id === "C1003" ? 46 : customer.id === "C1011" ? 34 : 12);

      const txDate = addDays(REFERENCE_DATE_ISO, -daysBack);
      const isLate =
        customer.latePaymentCount12m > 0 && monthOffset < customer.latePaymentCount12m;
      const primaryProduct = productObjs[monthOffset % productObjs.length] ?? PRODUCTS[0];
      const amount = Math.round(monthlyBase * declineFactor * 100) / 100;

      // Skip most recent month for severely declining customers to reflect recency gap
      if (monthOffset === 0 && (customer.id === "C1024" || customer.id === "C1003")) {
        continue;
      }

      records.push({
        id: `TX-${seq}`,
        customerId: customer.id,
        productId: primaryProduct.id,
        date: txDate,
        amountUsd: amount,
        type: monthOffset === 5 && customer.npsScore > 45 ? "expansion" : "subscription",
        status: isLate ? "late" : "paid",
        invoiceNumber: `INV-2026-${seq}`,
      });
      seq++;
    }

    // Add deterministic refunds for accounts with high support ticket volume
    if (customer.supportTickets90d >= 7) {
      const refundProduct = productObjs[0] ?? PRODUCTS[0];
      records.push({
        id: `TX-${seq}`,
        customerId: customer.id,
        productId: refundProduct.id,
        date: addDays(REFERENCE_DATE_ISO, -52),
        amountUsd: Math.round(refundProduct.monthlyPriceUsd * 0.35),
        type: "refund",
        status: "refunded",
        invoiceNumber: `RFN-2026-${seq}`,
      });
      seq++;
    }

    if (customer.supportTickets90d >= 10) {
      const refundProduct = productObjs[1] ?? productObjs[0] ?? PRODUCTS[0];
      records.push({
        id: `TX-${seq}`,
        customerId: customer.id,
        productId: refundProduct.id,
        date: addDays(REFERENCE_DATE_ISO, -24),
        amountUsd: Math.round(refundProduct.monthlyPriceUsd * 0.4),
        type: "refund",
        status: "refunded",
        invoiceNumber: `RFN-2026-${seq}`,
      });
      seq++;
    }
  }

  return records.sort((a, b) => (a.date < b.date ? 1 : -1));
}

export const TRANSACTIONS: TransactionRecord[] = buildTransactions();

export const POLICY_DOCUMENTS: PolicyDocument[] = [
  {
    id: "POL-RET-001",
    title: "Enterprise Critical-Risk Retention Protocol",
    category: "Retention Policy",
    eligibleSegments: ["Enterprise"],
    eligibleRiskLevels: ["High", "Critical"],
    maxDiscountPct: 20,
    requiresHumanApproval: true,
    approvalThresholdUsd: 5000,
    effectiveDate: "2026-01-15",
    owner: "VP Customer Success",
    version: "3.2",
    content: `## Eligibility & Scope
Applies exclusively to Enterprise segment customers whose validated churn probability is >= 0.55 (High or Critical risk) and who have at least 12 months of tenure or an active annual contract >= $75,000.

## Authorized Retention Concessions
Account teams may propose up to a 20% renewal discount OR up to 2 months of Dedicated SLA service credit when backed by verified support ticket volume (>= 5 tickets in 90 days) or measurable usage decline (>= 20%).

## Mandatory Governance & Approval
Any concession exceeding $5,000 total annual value or > 15% discount requires explicit human-in-the-loop approval from the VP of Customer Success and Finance Deal Desk prior to customer communication.

## Executive Engagement Workflow
Assign an executive sponsor within 48 hours, conduct a technical root-cause review addressing open P1/P2 tickets, and deliver a 30-60-90 day stabilization roadmap alongside the commercial offer.`,
  },
  {
    id: "POL-RET-002",
    title: "Strategic Growth Stabilization Playbook",
    category: "Retention Policy",
    eligibleSegments: ["Strategic Growth"],
    eligibleRiskLevels: ["Medium", "High", "Critical"],
    maxDiscountPct: 15,
    requiresHumanApproval: true,
    approvalThresholdUsd: 3500,
    effectiveDate: "2026-02-01",
    owner: "Director of Customer Retention",
    version: "2.4",
    content: `## Target Accounts
Designed for Strategic Growth customers experiencing adoption friction, executive sponsor turnover, or declining active seats across multi-product deployments.

## Approved Incentives
Offers up to 15% transitional pricing lock for 12 months, waived onboarding fees for replacement platform modules, and priority access to solution architecture office hours.

## Escalation Trigger
Offers above $3,500 annualized impact or accounts with 2 or more late payments in 12 months must be routed to human review and paired with a structured payment milestone schedule.`,
  },
  {
    id: "POL-RET-003",
    title: "Mid-Market & SMB Self-Serve Retention Guide",
    category: "Retention Policy",
    eligibleSegments: ["Mid-Market", "SMB"],
    eligibleRiskLevels: ["Medium", "High", "Critical"],
    maxDiscountPct: 10,
    requiresHumanApproval: false,
    approvalThresholdUsd: 1500,
    effectiveDate: "2026-03-10",
    owner: "Revenue Operations",
    version: "1.9",
    content: `## Segment Coverage
Covers Mid-Market and SMB accounts flagged at Medium risk or higher without dedicated executive sponsors.

## Concession Caps
Maximum authorized automated retention discount is 10% for up to 6 billing cycles, or a temporary tier downgrade preserving historical data for 90 days.

## Approval Rule
Concessions at or below $1,500 total impact may be issued without executive sign-off provided the customer profile and usage decline metrics are verified from the transaction ledger.`,
  },
  {
    id: "POL-RET-004",
    title: "Technical Recovery & SLA Credit Policy",
    category: "SLA & Escalation",
    eligibleSegments: ["Enterprise", "Strategic Growth", "Mid-Market"],
    eligibleRiskLevels: ["High", "Critical"],
    maxDiscountPct: 12,
    requiresHumanApproval: true,
    approvalThresholdUsd: 4000,
    effectiveDate: "2026-04-01",
    owner: "VP Engineering Support",
    version: "2.1",
    content: `## Trigger Criteria
Activated when a customer logs 7 or more support tickets within 90 days, experiences unresolved P1 incidents exceeding SLA thresholds, or receives service refunds tied to platform reliability.

## Remediation Actions
Issue an automated incident post-mortem summary, assign a named Staff Solutions Engineer for 45 days, and optionally pair a one-time SLA credit capped at 12% of quarterly subscription value.

## Billing Restriction
Credits may not be stacked with promotional discounts unless Finance explicitly waives the anti-stacking rule during human review.`,
  },
  {
    id: "POL-RET-005",
    title: "Late Payment & Collections De-Escalation Standard",
    category: "Compliance & Approval",
    eligibleSegments: ["Enterprise", "Strategic Growth", "Mid-Market", "SMB"],
    eligibleRiskLevels: ["Medium", "High", "Critical"],
    maxDiscountPct: 5,
    requiresHumanApproval: true,
    approvalThresholdUsd: 2500,
    effectiveDate: "2026-05-15",
    owner: "Finance Deal Desk",
    version: "1.6",
    content: `## Policy Purpose
Balances churn prevention with cash-flow protection when an account accrues late payments within the trailing 12 months.

## Required Controls
Accounts with 2 or more late payments cannot receive upfront cash refunds or retroactive credits until overdue invoices are placed on a signed Net-45 installment plan.

## Discount Constraint
Maximum renewal incentive while arrears remain active is 5%, subject to Controller approval.`,
  },
  {
    id: "POL-RET-006",
    title: "Healthy Account Expansion & Loyalty Guidelines",
    category: "Renewal Playbook",
    eligibleSegments: ["Enterprise", "Strategic Growth", "Mid-Market", "SMB"],
    eligibleRiskLevels: ["Low"],
    maxDiscountPct: 5,
    requiresHumanApproval: false,
    approvalThresholdUsd: 2000,
    effectiveDate: "2026-01-20",
    owner: "VP Global Sales",
    version: "2.0",
    content: `## Applicability
Applies to Low-risk accounts (churn probability < 0.30) with strong NPS (>= 40) and stable or expanding product usage.

## Recommended Motion
Do not offer defensive retention discounts. Instead propose multi-year price locks (up to 5% volume discount) bundled with cross-sell trials for Audit Vault, Edge Analytics, or Workflow Studio.

## Governance
Quarterly Business Reviews should highlight ROI metrics derived strictly from verified usage and transaction data.`,
  },
  {
    id: "POL-GOV-007",
    title: "Anti-Hallucination & Evidence Grounding Standard",
    category: "Compliance & Approval",
    eligibleSegments: ["Enterprise", "Strategic Growth", "Mid-Market", "SMB"],
    eligibleRiskLevels: ["Low", "Medium", "High", "Critical"],
    maxDiscountPct: 0,
    requiresHumanApproval: false,
    approvalThresholdUsd: 0,
    effectiveDate: "2026-06-01",
    owner: "AI Governance Committee",
    version: "1.2",
    content: `## Numerical Determinism Rule
All customer spending totals, LTV calculations, refund counts, late payment counts, and churn probabilities must originate from parameterized database queries or validated deterministic ML models.

## Prohibition on Fabricated Offers
Agents must never fabricate discount percentages, invent non-existent policy IDs, or extrapolate missing transaction records when a tool call fails or returns empty results.

## Citation Requirement
Every retention recommendation must cite at least one valid policy document ID and enumerate any missing evidence flags before output validation approves delivery.`,
  },
  {
    id: "POL-GOV-008",
    title: "Discount Stacking & Deal Desk Thresholds",
    category: "Discount Governance",
    eligibleSegments: ["Enterprise", "Strategic Growth", "Mid-Market", "SMB"],
    eligibleRiskLevels: ["Low", "Medium", "High", "Critical"],
    maxDiscountPct: 20,
    requiresHumanApproval: true,
    approvalThresholdUsd: 5000,
    effectiveDate: "2026-07-01",
    owner: "Finance Deal Desk",
    version: "3.0",
    content: `## Single Highest Discount Rule
When a customer qualifies for multiple retention policies simultaneously, only the single highest policy discount cap applies unless Deal Desk signs off on stacking.

## Approval Matrix
Tier 1 (<= $1,500 annualized impact, <= 10%): Automated approval for eligible Mid-Market/SMB offers. Tier 2 ($1,501–$5,000): Director approval required. Tier 3 (> $5,000 or > 15%): VP Customer Success and Finance Deal Desk human-in-the-loop sign-off mandatory.`,
  },
];

export function getCustomerById(customerId: string): CustomerRecord | null {
  return CUSTOMERS.find((c) => c.id.toUpperCase() === customerId.toUpperCase()) ?? null;
}

export function getProductById(productId: string): Product | null {
  return PRODUCTS.find((p) => p.id === productId) ?? null;
}

export function getTransactionsForCustomer(
  customerId: string,
  limit = 50
): TransactionRecord[] {
  const safeLimit = Math.max(1, Math.min(200, limit));
  return TRANSACTIONS.filter(
    (t) => t.customerId.toUpperCase() === customerId.toUpperCase()
  ).slice(0, safeLimit);
}

export function computeCustomerSpending(
  customerId: string
): CustomerSpendingSummary | null {
  const customer = getCustomerById(customerId);
  if (!customer) return null;

  const txs = TRANSACTIONS.filter(
    (t) => t.customerId.toUpperCase() === customerId.toUpperCase()
  );

  const positiveTxs = txs.filter((t) => t.type !== "refund" && t.type !== "credit");
  const refundTxs = txs.filter((t) => t.type === "refund" || t.type === "credit");

  const totalSpentUsd = round2(positiveTxs.reduce((s, t) => s + t.amountUsd, 0));
  const totalRefundedUsd = round2(refundTxs.reduce((s, t) => s + t.amountUsd, 0));
  const netSpentUsd = round2(totalSpentUsd - totalRefundedUsd);

  const last90Cutoff = addDays(REFERENCE_DATE_ISO, -90);
  const prior90Cutoff = addDays(REFERENCE_DATE_ISO, -180);

  const last90dSpendUsd = round2(
    positiveTxs
      .filter((t) => t.date >= last90Cutoff)
      .reduce((s, t) => s + t.amountUsd, 0)
  );
  const prior90dSpendUsd = round2(
    positiveTxs
      .filter((t) => t.date >= prior90Cutoff && t.date < last90Cutoff)
      .reduce((s, t) => s + t.amountUsd, 0)
  );

  const spendTrendPct =
    prior90dSpendUsd > 0
      ? round2(((last90dSpendUsd - prior90dSpendUsd) / prior90dSpendUsd) * 100)
      : 0;

  const latestTx = positiveTxs.reduce<string | null>(
    (max, t) => (!max || t.date > max ? t.date : max),
    null
  );
  const daysSinceLastTransaction = latestTx
    ? Math.max(0, Math.round((REFERENCE_MS - Date.parse(`${latestTx}T00:00:00Z`)) / 86400000))
    : 999;

  // Compute observed average monthly spend over the 8-month window
  const avgMonthlySpendUsd = round2(totalSpentUsd / 8);

  return {
    customerId: customer.id,
    totalSpentUsd,
    totalRefundedUsd,
    netSpentUsd,
    avgMonthlySpendUsd,
    last90dSpendUsd,
    prior90dSpendUsd,
    spendTrendPct,
    transactionCount: txs.length,
    refundCount: refundTxs.length,
    latePaymentCount: txs.filter((t) => t.status === "late").length,
    daysSinceLastTransaction,
  };
}

export function calculateCustomerLtv(
  customerId: string
): CustomerLtvCalculation | null {
  const customer = getCustomerById(customerId);
  const spending = computeCustomerSpending(customerId);
  if (!customer || !spending) return null;

  const projectedGrossRevenueUsd = round2(
    spending.avgMonthlySpendUsd * customer.expectedLifetimeMonths
  );
  const projectedGrossProfitUsd = round2(
    projectedGrossRevenueUsd * (customer.grossMarginPct / 100)
  );
  const totalSupportCostUsd = round2(
    (customer.annualSupportCostUsd / 12) * customer.expectedLifetimeMonths
  );
  const netLtvUsd = round2(projectedGrossProfitUsd - totalSupportCostUsd);

  return {
    customerId: customer.id,
    formula:
      "(avgMonthlySpendUsd × expectedLifetimeMonths × grossMarginPct/100) − (annualSupportCostUsd/12 × expectedLifetimeMonths)",
    avgMonthlySpendUsd: spending.avgMonthlySpendUsd,
    grossMarginPct: customer.grossMarginPct,
    expectedLifetimeMonths: customer.expectedLifetimeMonths,
    annualSupportCostUsd: customer.annualSupportCostUsd,
    projectedGrossRevenueUsd,
    projectedGrossProfitUsd,
    totalSupportCostUsd,
    netLtvUsd,
  };
}

export function getSegmentInfo(customerId: string): Record<string, unknown> | null {
  const customer = getCustomerById(customerId);
  if (!customer) return null;
  const peers = CUSTOMERS.filter((c) => c.segment === customer.segment);
  const peerAvgNps = round2(
    peers.reduce((s, c) => s + c.npsScore, 0) / Math.max(1, peers.length)
  );
  return {
    customerId: customer.id,
    segment: customer.segment,
    peerCount: peers.length,
    peerAvgNps,
    npsDeltaVsSegment: round2(customer.npsScore - peerAvgNps),
    ...SEGMENT_DEFINITIONS[customer.segment],
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
