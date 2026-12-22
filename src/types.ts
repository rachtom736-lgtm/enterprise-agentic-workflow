export type CustomerSegmentName = "Enterprise" | "Strategic Growth" | "Mid-Market" | "SMB";
export type RiskCategory = "Low" | "Medium" | "High" | "Critical";

export interface OverviewResponse {
  referenceDate: string;
  counts: {
    customers: number;
    products: number;
    policies: number;
    mcpTools: number;
    mcpServers: number;
    rdfTriples: number;
    goldenCases: number;
    workflowRuns: number;
    pendingApprovals: number;
    auditEntries: number;
    highRiskCustomers: number;
  };
  latestEval: {
    reportId: string;
    executedAt: string;
    overallPassRate: number;
    ciGatePassed: boolean;
    passedCount: number;
    datasetSize: number;
    metrics: Record<string, number>;
  } | null;
  recentRuns: Array<{
    runId: string;
    query: string;
    customerId: string | null;
    intent: string;
    status: string;
    totalDurationMs: number;
    createdAt: string;
    checkpointCount: number;
  }>;
}

export interface WorkflowCheckpoint {
  stepIndex: number;
  node: string;
  status: "success" | "warning" | "error" | "paused";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  summary: string;
  transitionTo: string;
  retries: number;
  inputSnapshot: Record<string, unknown>;
  outputSnapshot: Record<string, unknown>;
  error?: string;
}

export interface ChurnFeatureContribution {
  feature: string;
  label: string;
  rawValue: number;
  normalizedValue: number;
  weight: number;
  contributionLogOdds: number;
  direction: "increases_risk" | "reduces_risk";
}

export interface WorkflowRun {
  runId: string;
  query: string;
  customerId: string | null;
  status: "running" | "completed" | "awaiting_human_review" | "approved" | "rejected" | "failed";
  intent: string;
  synthesisMode: "gemini" | "deterministic";
  createdAt: string;
  updatedAt: string;
  totalDurationMs: number;
  assignedNodes: string[];
  state: {
    customerProfile?: {
      id: string;
      name: string;
      industry: string;
      region: string;
      segment: CustomerSegmentName;
      accountManager: string;
      tenureMonths: number;
      contractRenewalDate: string;
      npsScore: number;
      supportTickets90d: number;
      latePaymentCount12m: number;
      usageDeclinePct: number;
    };
    transactions?: Array<{
      id: string;
      date: string;
      amountUsd: number;
      type: string;
      status: string;
      invoiceNumber: string;
    }>;
    spending?: {
      totalSpentUsd: number;
      totalRefundedUsd: number;
      netSpentUsd: number;
      avgMonthlySpendUsd: number;
      last90dSpendUsd: number;
      prior90dSpendUsd: number;
      spendTrendPct: number;
      transactionCount: number;
      refundCount: number;
      latePaymentCount: number;
      daysSinceLastTransaction: number;
    };
    ltv?: {
      formula: string;
      netLtvUsd: number;
      projectedGrossRevenueUsd: number;
      projectedGrossProfitUsd: number;
      totalSupportCostUsd: number;
    };
    highRiskCohort?: Array<{
      customerId: string;
      name: string;
      segment: string;
      riskProbability: number;
      riskCategory: RiskCategory;
      netLtvUsd: number;
    }>;
    ragHits?: Array<{
      chunk: { chunkId: string; docId: string; title: string; section: string; text: string };
      score: number;
      matchedTerms: string[];
      rank: number;
    }>;
    applicablePolicies?: Array<{
      id: string;
      title: string;
      category: string;
      maxDiscountPct: number;
      requiresHumanApproval: boolean;
      approvalThresholdUsd: number;
    }>;
    riskPrediction?: {
      modelVersion: string;
      riskProbability: number;
      riskCategory: RiskCategory;
      logitScore: number;
      topDrivers: string[];
      contributingFeatures: ChurnFeatureContribution[];
    };
    recommendation?: {
      summary: string;
      recommendedAction: string;
      retentionOffer: {
        policyId: string | null;
        maxDiscountPct: number;
        proposedDiscountPct: number;
        estimatedCreditUsd: number;
        requiresHumanApproval: boolean;
      };
      keyEvidence: string[];
      citations: string[];
      missingEvidenceFlags: string[];
      synthesisEngine: string;
    };
    validation?: {
      passed: boolean;
      schemaValid: boolean;
      numericConsistencyPassed: boolean;
      citationsVerified: boolean;
      unsupportedClaimsFlagged: string[];
      errors: string[];
      warnings: string[];
      nextRoute: string;
    };
  };
  checkpoints: WorkflowCheckpoint[];
  toolAuditIds: string[];
  humanReview?: {
    required: boolean;
    reason: string;
    status: "pending" | "approved" | "rejected";
    reviewer?: string;
    notes?: string;
    decidedAt?: string;
  };
}

export interface MCPToolSchema {
  server: "customer-data-mcp" | "enterprise-knowledge-mcp";
  name: string;
  description: string;
  requiredScope: string;
  inputSchema: Record<string, unknown>;
  outputSummary: string;
  failureCases: string[];
  timeoutMs: number;
  maxRetries: number;
}

export interface MCPAuditEntry {
  auditId: string;
  timestamp: string;
  server: string;
  toolName: string;
  actor: string;
  scopes: string[];
  args: Record<string, unknown>;
  status: "success" | "error";
  latencyMs: number;
  retries: number;
  errorType?: string;
  errorMessage?: string;
  workflowRunId?: string;
}

export interface EvaluationReport {
  reportId: string;
  executedAt: string;
  datasetSize: number;
  durationMs: number;
  passedCount: number;
  failedCount: number;
  overallPassRate: number;
  ciGatePassed: boolean;
  thresholds: Record<string, number>;
  metrics: Record<string, number>;
  caseResults: Array<{
    testId: string;
    category: string;
    query: string;
    passed: boolean;
    durationMs: number;
    routingAccurate: boolean;
    toolSelectionAccurate: boolean;
    toolExecutionSucceeded: boolean;
    ragAccurate: boolean;
    schemaValid: boolean;
    answerCorrect: boolean;
    grounded: boolean;
    errorRecovered: boolean;
    actualIntent: string;
    actualTools: string[];
    actualStatus: string;
    failureReasons: string[];
  }>;
}
