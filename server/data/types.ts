export type CustomerSegmentName =
  | "Enterprise"
  | "Strategic Growth"
  | "Mid-Market"
  | "SMB";

export type RiskCategory = "Low" | "Medium" | "High" | "Critical";

export interface Product {
  id: string;
  name: string;
  category: "Platform" | "Security" | "Analytics" | "Integration" | "Support";
  monthlyPriceUsd: number;
  grossMarginPct: number;
}

export interface CustomerRecord {
  id: string;
  name: string;
  industry: string;
  region: string;
  segment: CustomerSegmentName;
  accountManager: string;
  tenureMonths: number;
  contractRenewalDate: string;
  activeProducts: string[]; // Product IDs
  npsScore: number; // -100 to 100
  supportTickets90d: number;
  latePaymentCount12m: number;
  usageDeclinePct: number; // positive = decline
  expectedLifetimeMonths: number;
  annualSupportCostUsd: number;
  grossMarginPct: number;
  primaryContact: {
    name: string;
    role: string;
    email: string;
  };
  syntheticData: true;
}

export interface TransactionRecord {
  id: string;
  customerId: string;
  productId: string;
  date: string; // ISO YYYY-MM-DD
  amountUsd: number;
  type: "subscription" | "expansion" | "overage" | "refund" | "credit";
  status: "paid" | "late" | "refunded" | "pending";
  invoiceNumber: string;
}

export interface CustomerSpendingSummary {
  customerId: string;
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
}

export interface CustomerLtvCalculation {
  customerId: string;
  formula: string;
  avgMonthlySpendUsd: number;
  grossMarginPct: number;
  expectedLifetimeMonths: number;
  annualSupportCostUsd: number;
  projectedGrossRevenueUsd: number;
  projectedGrossProfitUsd: number;
  totalSupportCostUsd: number;
  netLtvUsd: number;
}

export interface PolicyDocument {
  id: string;
  title: string;
  category:
    | "Retention Policy"
    | "Discount Governance"
    | "SLA & Escalation"
    | "Renewal Playbook"
    | "Compliance & Approval";
  eligibleSegments: CustomerSegmentName[];
  eligibleRiskLevels: RiskCategory[];
  maxDiscountPct: number;
  requiresHumanApproval: boolean;
  approvalThresholdUsd: number;
  effectiveDate: string;
  owner: string;
  version: string;
  content: string;
}

export interface DocumentChunk {
  chunkId: string;
  docId: string;
  title: string;
  category: string;
  section: string;
  text: string;
  tokenCount: number;
  metadata: {
    eligibleSegments: CustomerSegmentName[];
    eligibleRiskLevels: RiskCategory[];
    effectiveDate: string;
    requiresHumanApproval: boolean;
    maxDiscountPct: number;
    version: string;
  };
}

export interface RetrievalHit {
  chunk: DocumentChunk;
  score: number;
  strategy: RetrievalStrategyId;
  matchedTerms: string[];
  rank: number;
}

export type ChunkingStrategyId = "section_aware" | "fixed_220" | "fixed_380";
export type RetrievalStrategyId = "tfidf_cosine" | "bm25_hybrid";

export interface ChurnFeatureContribution {
  feature: string;
  label: string;
  rawValue: number;
  normalizedValue: number;
  weight: number;
  contributionLogOdds: number;
  direction: "increases_risk" | "reduces_risk";
}

export interface ChurnPrediction {
  customerId: string;
  modelVersion: string;
  riskProbability: number; // 0..1
  riskCategory: RiskCategory;
  logitScore: number;
  bias: number;
  thresholdConfig: {
    medium: number;
    high: number;
    critical: number;
  };
  contributingFeatures: ChurnFeatureContribution[];
  topDrivers: string[];
}

export interface RDFTriple {
  subject: string;
  predicate: string;
  object: string;
  objectType: "uri" | "literal";
  datatype?: string;
}

export interface OntologyValidationIssue {
  severity: "error" | "warning";
  rule: string;
  subject: string;
  message: string;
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

export interface MCPJsonRpcRequest {
  jsonrpc: "2.0";
  id: string;
  method: "tools/list" | "tools/call";
  params?: {
    name?: string;
    arguments?: Record<string, unknown>;
  };
}

export interface MCPJsonRpcError {
  code: number;
  message: string;
  data?: {
    errorType:
      | "MCPValidationError"
      | "MCPAuthError"
      | "MCPTimeoutError"
      | "MCPNotFoundError"
      | "MCPMalformedResponseError"
      | "MCPInternalError";
    details?: unknown;
    retryable: boolean;
  };
}

export interface MCPJsonRpcResponse<T = unknown> {
  jsonrpc: "2.0";
  id: string;
  result?: T;
  error?: MCPJsonRpcError;
}

export interface MCPAuditEntry {
  auditId: string;
  timestamp: string;
  server: "customer-data-mcp" | "enterprise-knowledge-mcp";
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

export type WorkflowIntent =
  | "full_intelligence"
  | "profile_lookup"
  | "transaction_analysis"
  | "risk_assessment"
  | "policy_lookup"
  | "high_risk_cohort"
  | "unsupported";

export type WorkflowStatus =
  | "running"
  | "completed"
  | "awaiting_human_review"
  | "approved"
  | "rejected"
  | "failed";

export interface WorkflowCheckpoint {
  stepIndex: number;
  node:
    | "supervisor"
    | "customer_data"
    | "knowledge_retrieval"
    | "risk_analysis"
    | "recommendation"
    | "validation"
    | "human_review";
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

export interface RecommendationPayload {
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
  synthesisEngine: "gemini-helium" | "deterministic";
}

export interface ValidationResult {
  passed: boolean;
  schemaValid: boolean;
  numericConsistencyPassed: boolean;
  citationsVerified: boolean;
  unsupportedClaimsFlagged: string[];
  errors: string[];
  warnings: string[];
  nextRoute: "completed" | "retry_recommendation" | "awaiting_human_review";
}

export interface FaultInjectionConfig {
  simulateCustomerMcpTimeout?: boolean;
  simulateKnowledgeMcpEmpty?: boolean;
  simulateMalformedLlmResponse?: boolean;
}

export interface WorkflowRun {
  runId: string;
  query: string;
  customerId: string | null;
  status: WorkflowStatus;
  intent: WorkflowIntent;
  synthesisMode: "gemini" | "deterministic";
  createdAt: string;
  updatedAt: string;
  totalDurationMs: number;
  assignedNodes: string[];
  faultInjection: FaultInjectionConfig;
  state: {
    customerProfile?: CustomerRecord;
    transactions?: TransactionRecord[];
    spending?: CustomerSpendingSummary;
    ltv?: CustomerLtvCalculation;
    segmentInfo?: Record<string, unknown>;
    highRiskCohort?: Array<{
      customerId: string;
      name: string;
      segment: string;
      riskProbability: number;
      riskCategory: RiskCategory;
      netLtvUsd: number;
    }>;
    ragHits?: RetrievalHit[];
    applicablePolicies?: PolicyDocument[];
    ontologyContext?: {
      segmentUri: string;
      riskUri: string;
      eligiblePolicyIds: string[];
      productNames: string[];
    };
    riskPrediction?: ChurnPrediction;
    recommendation?: RecommendationPayload;
    validation?: ValidationResult;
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

export interface GoldenTestCase {
  id: string;
  category:
    | "routing"
    | "profile"
    | "transactions"
    | "risk"
    | "policy_rag"
    | "full_workflow"
    | "cohort"
    | "error_recovery";
  query: string;
  expectedCustomerId: string | null;
  expectedIntent: WorkflowIntent;
  expectedTools: string[];
  expectedPolicyIds?: string[];
  expectedRiskCategory?: RiskCategory;
  expectedStatus: "completed" | "awaiting_human_review" | "failed";
  faultInjection?: FaultInjectionConfig;
  assertions: {
    mustIncludeNumericKeys?: string[];
    mustFlagMissingData?: boolean;
    requireCitations?: boolean;
  };
}

export interface EvaluationCaseResult {
  testId: string;
  category: GoldenTestCase["category"];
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
  actualIntent: WorkflowIntent;
  actualTools: string[];
  actualStatus: WorkflowStatus;
  failureReasons: string[];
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
  thresholds: {
    routingAccuracy: number;
    toolSelectionAccuracy: number;
    toolExecutionSuccessRate: number;
    ragRetrievalAccuracy: number;
    schemaValidity: number;
    answerCorrectness: number;
    groundedness: number;
    errorRecoveryRate: number;
  };
  metrics: {
    routingAccuracy: number;
    toolSelectionAccuracy: number;
    toolExecutionSuccessRate: number;
    ragRetrievalAccuracy: number;
    schemaValidity: number;
    answerCorrectness: number;
    groundedness: number;
    errorRecoveryRate: number;
  };
  caseResults: EvaluationCaseResult[];
}
