import {
  computeCustomerSpending,
  CUSTOMERS,
  getCustomerById,
} from "../data/enterpriseStore.ts";
import type {
  ChurnFeatureContribution,
  ChurnPrediction,
  RiskCategory,
} from "../data/types.ts";

/**
 * Calibrated logistic regression churn scoring model (deterministic, interpretable).
 * Exposes exact weights, bias, sigmoid probability, and additive log-odds contributions.
 */
const MODEL_VERSION = "churn-logreg-v2.1";
const BIAS = -1.65;
const THRESHOLDS = {
  medium: 0.3,
  high: 0.55,
  critical: 0.78,
};

interface FeatureSpec {
  feature: string;
  label: string;
  weight: number;
  maxScale: number;
  invert?: boolean;
}

const FEATURE_SPECS: FeatureSpec[] = [
  { feature: "usage_decline_pct", label: "Usage decline (%)", weight: 2.15, maxScale: 50 },
  { feature: "support_tickets_90d", label: "Support tickets (90d)", weight: 1.65, maxScale: 12 },
  { feature: "late_payment_count", label: "Late payments (12m)", weight: 1.45, maxScale: 3 },
  { feature: "days_since_last_tx", label: "Days since last tx", weight: 1.05, maxScale: 60 },
  { feature: "refund_ratio", label: "Refund ratio", weight: 0.95, maxScale: 0.35 },
  { feature: "nps_detractor_index", label: "NPS detractor signal", weight: 1.55, maxScale: 100, invert: true },
  { feature: "tenure_stability", label: "Tenure stability (months)", weight: -0.75, maxScale: 60 },
];

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

function classifyRisk(probability: number): RiskCategory {
  if (probability >= THRESHOLDS.critical) return "Critical";
  if (probability >= THRESHOLDS.high) return "High";
  if (probability >= THRESHOLDS.medium) return "Medium";
  return "Low";
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function predictChurnRisk(customerId: string): ChurnPrediction | null {
  const customer = getCustomerById(customerId);
  const spending = computeCustomerSpending(customerId);
  if (!customer || !spending) return null;

  const refundRatio =
    spending.totalSpentUsd > 0 ? spending.totalRefundedUsd / spending.totalSpentUsd : 0;

  // Map NPS (-100..100) into detractor pressure (0..100) where -100 => 100, +100 => 0
  const npsDetractorRaw = Math.max(0, Math.min(100, (50 - customer.npsScore) * 1.1));

  const rawMap: Record<string, number> = {
    usage_decline_pct: customer.usageDeclinePct,
    support_tickets_90d: customer.supportTickets90d,
    late_payment_count: customer.latePaymentCount12m,
    days_since_last_tx: spending.daysSinceLastTransaction,
    refund_ratio: round4(refundRatio),
    nps_detractor_index: round4(npsDetractorRaw),
    tenure_stability: customer.tenureMonths,
  };

  let logit = BIAS;
  const contributions: ChurnFeatureContribution[] = FEATURE_SPECS.map((spec) => {
    const rawValue = rawMap[spec.feature] ?? 0;
    const normalizedValue = Math.max(0, Math.min(1.25, rawValue / spec.maxScale));
    const contributionLogOdds = round4(normalizedValue * spec.weight);
    logit += contributionLogOdds;

    return {
      feature: spec.feature,
      label: spec.label,
      rawValue: round4(rawValue),
      normalizedValue: round4(normalizedValue),
      weight: spec.weight,
      contributionLogOdds,
      direction: contributionLogOdds >= 0 ? "increases_risk" : "reduces_risk",
    };
  });

  const riskProbability = round4(sigmoid(logit));
  const riskCategory = classifyRisk(riskProbability);

  const topDrivers = [...contributions]
    .sort((a, b) => Math.abs(b.contributionLogOdds) - Math.abs(a.contributionLogOdds))
    .slice(0, 3)
    .map((c) => `${c.label} (${c.contributionLogOdds >= 0 ? "+" : ""}${c.contributionLogOdds.toFixed(2)} log-odds)`);

  return {
    customerId: customer.id,
    modelVersion: MODEL_VERSION,
    riskProbability,
    riskCategory,
    logitScore: round4(logit),
    bias: BIAS,
    thresholdConfig: THRESHOLDS,
    contributingFeatures: contributions.sort(
      (a, b) => b.contributionLogOdds - a.contributionLogOdds
    ),
    topDrivers,
  };
}

export function getHighRiskCustomers(minProbability = 0.55) {
  return CUSTOMERS.map((customer) => {
    const prediction = predictChurnRisk(customer.id)!;
    return {
      customerId: customer.id,
      name: customer.name,
      segment: customer.segment,
      region: customer.region,
      riskProbability: prediction.riskProbability,
      riskCategory: prediction.riskCategory,
      topDrivers: prediction.topDrivers,
      contractRenewalDate: customer.contractRenewalDate,
    };
  })
    .filter((row) => row.riskProbability >= minProbability)
    .sort((a, b) => b.riskProbability - a.riskProbability);
}
