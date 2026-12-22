import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { POLICY_DOCUMENTS } from "../data/enterpriseStore.ts";
import { predictChurnRisk } from "../ml/churnModel.ts";
import { callMcpTool } from "../mcp/mcpProtocol.ts";
import { customerDataMcpServer } from "../mcp/customerDataServer.ts";
import { enterpriseKnowledgeMcpServer } from "../mcp/knowledgeServer.ts";
import type {
  ChurnPrediction,
  CustomerLtvCalculation,
  CustomerRecord,
  CustomerSpendingSummary,
  FaultInjectionConfig,
  PolicyDocument,
  RecommendationPayload,
  RetrievalHit,
  TransactionRecord,
  ValidationResult,
  WorkflowCheckpoint,
  WorkflowIntent,
  WorkflowRun,
} from "../data/types.ts";

const WORKFLOW_HISTORY: WorkflowRun[] = [];
const MAX_HISTORY = 120;

const AGENT_SCOPES = ["customer:read", "customer:metrics", "knowledge:read", "policy:read"];

const RecommendationSchema = z.object({
  summary: z.string().min(10),
  recommendedAction: z.string().min(10),
  retentionOffer: z.object({
    policyId: z.string().nullable(),
    maxDiscountPct: z.number().min(0).max(25),
    proposedDiscountPct: z.number().min(0).max(25),
    estimatedCreditUsd: z.number().min(0),
    requiresHumanApproval: z.boolean(),
  }),
  keyEvidence: z.array(z.string()).min(1),
  citations: z.array(z.string()),
  missingEvidenceFlags: z.array(z.string()),
});

export function getWorkflowHistory(limit = 40): WorkflowRun[] {
  return WORKFLOW_HISTORY.slice(0, Math.min(100, Math.max(1, limit)));
}

export function getWorkflowRun(runId: string): WorkflowRun | null {
  return WORKFLOW_HISTORY.find((r) => r.runId === runId) ?? null;
}

export function decideHumanReview(
  runId: string,
  decision: "approved" | "rejected",
  reviewer: string,
  notes: string
): WorkflowRun | null {
  const run = getWorkflowRun(runId);
  if (!run || !run.humanReview || run.status !== "awaiting_human_review") return null;

  const now = new Date().toISOString();
  run.humanReview = {
    ...run.humanReview,
    status: decision,
    reviewer: reviewer.trim() || "Operations Lead",
    notes: notes.trim(),
    decidedAt: now,
  };
  run.status = decision;
  run.updatedAt = now;
  run.checkpoints.push({
    stepIndex: run.checkpoints.length + 1,
    node: "human_review",
    status: decision === "approved" ? "success" : "warning",
    startedAt: now,
    finishedAt: now,
    durationMs: 1,
    summary: `Human reviewer '${run.humanReview.reviewer}' ${decision} workflow output.${notes ? ` Note: ${notes}` : ""}`,
    transitionTo: "end",
    retries: 0,
    inputSnapshot: { reason: run.humanReview.reason },
    outputSnapshot: { decision, reviewer: run.humanReview.reviewer },
  });
  return run;
}

/**
 * Node 1: Supervisor — Classifies intent, extracts customer_id, and plans conditional routing edges.
 */
function supervisorClassify(query: string): {
  intent: WorkflowIntent;
  customerId: string | null;
  assignedNodes: string[];
  reason: string;
} {
  const q = query.toLowerCase();
  const idMatch = query.match(/\b(C\d{4})\b/i);
  const customerId = idMatch ? idMatch[1].toUpperCase() : null;

  if (
    q.includes("weather") ||
    q.includes("stock price") ||
    q.includes("recipe") ||
    q.includes("joke") ||
    q.includes("poem")
  ) {
    return {
      intent: "unsupported",
      customerId: null,
      assignedNodes: ["supervisor", "validation"],
      reason: "Out-of-domain query rejected safely at Supervisor router.",
    };
  }

  if (
    (q.includes("high risk") || q.includes("high-risk") || q.includes("at-risk") || q.includes("cohort")) &&
    !customerId
  ) {
    return {
      intent: "high_risk_cohort",
      customerId: null,
      assignedNodes: ["supervisor", "customer_data", "validation"],
      reason: "Cohort scan requested without single customer identifier.",
    };
  }

  if (
    !customerId &&
    (q.includes("policy") || q.includes("policies") || q.includes("discount") || q.includes("guideline") || q.includes("approval") || q.includes("sla") || q.includes("late payment"))
  ) {
    return {
      intent: "policy_lookup",
      customerId: null,
      assignedNodes: ["supervisor", "knowledge_retrieval", "validation"],
      reason: "Policy/governance lookup directed to Enterprise Knowledge MCP.",
    };
  }

  if (
    customerId &&
    (q.includes("complete profile") ||
      q.includes("full") ||
      q.includes("retention recommendation") ||
      q.includes("recommend") ||
      q.includes("intelligence") ||
      (q.includes("churn") && q.includes("policy")))
  ) {
    return {
      intent: "full_intelligence",
      customerId,
      assignedNodes: [
        "supervisor",
        "customer_data",
        "risk_analysis",
        "knowledge_retrieval",
        "recommendation",
        "validation",
      ],
      reason: "Multi-stage customer intelligence workflow combining CRM data, ML risk, RAG/ontology policies, and grounded synthesis.",
    };
  }

  if (customerId && (q.includes("churn") || q.includes("risk"))) {
    return {
      intent: "risk_assessment",
      customerId,
      assignedNodes: ["supervisor", "customer_data", "risk_analysis", "validation"],
      reason: "Risk prediction requested for specific customer account.",
    };
  }

  if (customerId && (q.includes("transaction") || q.includes("spend") || q.includes("ltv") || q.includes("invoice") || q.includes("refund"))) {
    return {
      intent: "transaction_analysis",
      customerId,
      assignedNodes: ["supervisor", "customer_data", "validation"],
      reason: "Ledger/spending/LTV analysis routed to Customer Data MCP.",
    };
  }

  if (customerId && (q.includes("policy") || q.includes("eligible") || q.includes("guideline"))) {
    return {
      intent: "policy_lookup",
      customerId,
      assignedNodes: ["supervisor", "customer_data", "risk_analysis", "knowledge_retrieval", "validation"],
      reason: "Customer-specific policy eligibility routed across CRM, risk, and knowledge graph.",
    };
  }

  if (customerId) {
    return {
      intent: "profile_lookup",
      customerId,
      assignedNodes: ["supervisor", "customer_data", "validation"],
      reason: "Standard customer profile retrieval.",
    };
  }

  return {
    intent: "unsupported",
    customerId: null,
    assignedNodes: ["supervisor", "validation"],
    reason: "Could not identify a customer ID, cohort request, or policy query.",
  };
}

/**
 * Build strictly deterministic grounded recommendation when running CI evaluations
 * or as structured baseline evidence. Never fabricates missing numbers.
 */
function buildDeterministicRecommendation(state: WorkflowRun["state"]): RecommendationPayload {
  const profile = state.customerProfile;
  const spending = state.spending;
  const ltv = state.ltv;
  const risk = state.riskPrediction;
  const policies = state.applicablePolicies ?? [];
  const ragHits = state.ragHits ?? [];

  const missingFlags: string[] = [];
  if (!profile) missingFlags.push("Missing customer profile record");
  if (!spending) missingFlags.push("Missing transaction spending summary");
  if (!risk) missingFlags.push("Missing churn prediction output");
  if (ragHits.length === 0) missingFlags.push("No RAG policy chunks cleared relevance threshold");
  if (policies.length === 0) missingFlags.push("No eligible retention policies mapped in ontology");

  // Select highest-priority eligible policy honoring single highest discount rule (POL-GOV-008)
  const retentionPolicy =
    policies.find((p) => p.id === "POL-RET-001") ??
    policies.find((p) => p.id === "POL-RET-002") ??
    policies.find((p) => p.id === "POL-RET-003") ??
    policies.find((p) => p.id === "POL-RET-006") ??
    policies[0] ??
    null;

  const latePayments = spending?.latePaymentCount ?? 0;
  const hasCollectionsConstraint = latePayments >= 2 && policies.some((p) => p.id === "POL-RET-005");
  const effectiveMaxDiscount = retentionPolicy
    ? hasCollectionsConstraint
      ? Math.min(retentionPolicy.maxDiscountPct, 5)
      : retentionPolicy.maxDiscountPct
    : 0;

  const proposedDiscount =
    !risk || risk.riskCategory === "Low"
      ? Math.min(effectiveMaxDiscount, 5)
      : hasCollectionsConstraint
      ? 5
      : risk.riskCategory === "Critical"
      ? Math.min(effectiveMaxDiscount, 15)
      : Math.min(effectiveMaxDiscount, 10);

  const annualizedSpend = spending ? spending.avgMonthlySpendUsd * 12 : 0;
  const estimatedCreditUsd = Math.round(annualizedSpend * (proposedDiscount / 100));
  const requiresHumanApproval = Boolean(
    (retentionPolicy?.requiresHumanApproval && estimatedCreditUsd > (retentionPolicy.approvalThresholdUsd || 5000)) ||
      estimatedCreditUsd > 5000 ||
      proposedDiscount > 15 ||
      hasCollectionsConstraint ||
      missingFlags.length > 0
  );

  const citations = Array.from(
    new Set([
      ...ragHits.slice(0, 3).map((h) => h.chunk.chunkId),
      ...policies.slice(0, 2).map((p) => p.id),
    ])
  );

  const keyEvidence: string[] = [];
  if (profile) {
    keyEvidence.push(
      `Account ${profile.id} (${profile.name}) in ${profile.segment} segment, tenure ${profile.tenureMonths} months, NPS ${profile.npsScore}, ${profile.supportTickets90d} support tickets (90d).`
    );
  }
  if (spending) {
    keyEvidence.push(
      `Observed total spend $${spending.totalSpentUsd.toLocaleString("en-US")} (net $${spending.netSpentUsd.toLocaleString("en-US")}), 90d spend trend ${spending.spendTrendPct >= 0 ? "+" : ""}${spending.spendTrendPct}%, ${spending.latePaymentCount} late payments.`
    );
  }
  if (ltv) {
    keyEvidence.push(`Deterministic Net LTV calculated at $${ltv.netLtvUsd.toLocaleString("en-US")}.`);
  }
  if (risk) {
    keyEvidence.push(
      `Churn model ${risk.modelVersion} scored probability ${(risk.riskProbability * 100).toFixed(1)}% (${risk.riskCategory}). Top driver: ${risk.topDrivers[0] ?? "N/A"}.`
    );
  }

  let summary = "";
  let recommendedAction = "";
  if (!profile || !risk) {
    summary = "Insufficient verified tool evidence to issue a retention offer.";
    recommendedAction = "Escalate to Account Operations for manual data reconciliation before contacting customer.";
  } else if (risk.riskCategory === "Low") {
    summary = `${profile.name} (${profile.id}) is Low risk (${(risk.riskProbability * 100).toFixed(1)}%). Avoid defensive discounts and pursue expansion.`;
    recommendedAction = `Offer multi-year renewal lock (up to ${proposedDiscount}%) paired with cross-sell trials under ${retentionPolicy?.id ?? "POL-RET-006"}.`;
  } else {
    const arrearClause = hasCollectionsConstraint
      ? " Because the account has >=2 late payments, POL-RET-005 caps renewal incentives at 5% pending a signed Net-45 installment plan."
      : "";
    summary = `${profile.name} (${profile.id}) shows ${risk.riskCategory} churn risk (${(risk.riskProbability * 100).toFixed(1)}%) with ${spending?.spendTrendPct ?? 0}% 90-day spend trend and ${profile.supportTickets90d} recent support tickets.${arrearClause}`;
    recommendedAction = `Pair executive sponsor outreach and technical root-cause review with a ${proposedDiscount}% conditional offer (estimated $${estimatedCreditUsd.toLocaleString("en-US")}/yr) governed by ${retentionPolicy?.id ?? "manual policy review"}.`;
  }

  return {
    summary,
    recommendedAction,
    retentionOffer: {
      policyId: retentionPolicy?.id ?? null,
      maxDiscountPct: effectiveMaxDiscount,
      proposedDiscountPct: proposedDiscount,
      estimatedCreditUsd,
      requiresHumanApproval,
    },
    keyEvidence,
    citations,
    missingEvidenceFlags: missingFlags,
    synthesisEngine: "deterministic",
  };
}

/**
 * Call Gemini Interactions API (server-side) for structured grounded recommendation synthesis.
 * Propagates errors explicitly so the workflow never silently fabricates LLM output.
 */
async function synthesizeWithGemini(
  query: string,
  state: WorkflowRun["state"],
  simulateMalformed = false
): Promise<RecommendationPayload> {
  if (simulateMalformed) {
    throw new Error("Malformed LLM JSON response (injected fault: missing retentionOffer field)");
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server; cannot invoke Gemini synthesis.");
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });

  const groundedContext = {
    query,
    customer: state.customerProfile
      ? {
          id: state.customerProfile.id,
          name: state.customerProfile.name,
          segment: state.customerProfile.segment,
          tenureMonths: state.customerProfile.tenureMonths,
          npsScore: state.customerProfile.npsScore,
          supportTickets90d: state.customerProfile.supportTickets90d,
          latePaymentCount12m: state.customerProfile.latePaymentCount12m,
          usageDeclinePct: state.customerProfile.usageDeclinePct,
          contractRenewalDate: state.customerProfile.contractRenewalDate,
        }
      : null,
    spending: state.spending ?? null,
    ltv: state.ltv ?? null,
    riskPrediction: state.riskPrediction
      ? {
          riskProbability: state.riskPrediction.riskProbability,
          riskCategory: state.riskPrediction.riskCategory,
          topDrivers: state.riskPrediction.topDrivers,
        }
      : null,
    eligiblePolicies: (state.applicablePolicies ?? []).map((p) => ({
      id: p.id,
      title: p.title,
      maxDiscountPct: p.maxDiscountPct,
      requiresHumanApproval: p.requiresHumanApproval,
      approvalThresholdUsd: p.approvalThresholdUsd,
    })),
    ragPolicyChunks: (state.ragHits ?? []).map((h) => ({
      chunkId: h.chunk.chunkId,
      docId: h.chunk.docId,
      section: h.chunk.section,
      score: h.score,
      text: h.chunk.text,
    })),
  };

  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    system_instruction:
      "You are an enterprise retention intelligence analyst. Produce strictly grounded JSON recommendations using ONLY the provided database metrics, churn probability, and retrieved policy documents. Never invent numbers, customer facts, or policy IDs. Cite exact policy IDs or chunkIds from the input.",
    input: JSON.stringify(groundedContext),
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          summary: { type: "string" },
          recommendedAction: { type: "string" },
          retentionOffer: {
            type: "object",
            properties: {
              policyId: { type: "string" },
              maxDiscountPct: { type: "number" },
              proposedDiscountPct: { type: "number" },
              estimatedCreditUsd: { type: "number" },
              requiresHumanApproval: { type: "boolean" },
            },
            required: ["maxDiscountPct", "proposedDiscountPct", "estimatedCreditUsd", "requiresHumanApproval"],
          },
          keyEvidence: { type: "array", items: { type: "string" } },
          citations: { type: "array", items: { type: "string" } },
          missingEvidenceFlags: { type: "array", items: { type: "string" } },
        },
        required: [
          "summary",
          "recommendedAction",
          "retentionOffer",
          "keyEvidence",
          "citations",
          "missingEvidenceFlags",
        ],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error("Gemini returned an empty output payload.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error("Gemini response was not valid JSON.");
  }

  const checked = RecommendationSchema.safeParse(parsedJson);
  if (!checked.success) {
    throw new Error(`Gemini JSON failed schema validation: ${checked.error.issues[0]?.message ?? "invalid shape"}`);
  }

  return {
    ...checked.data,
    synthesisEngine: "gemini-helium",
  };
}

/**
 * Deterministic validation gate verifying schema, numerical consistency, citations, and safety.
 */
function runValidationNode(run: WorkflowRun): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const unsupportedClaims: string[] = [];

  if (run.intent === "unsupported") {
    return {
      passed: false,
      schemaValid: true,
      numericConsistencyPassed: true,
      citationsVerified: true,
      unsupportedClaimsFlagged: [],
      errors: ["Query is outside enterprise customer intelligence domain scope."],
      warnings: [],
      nextRoute: "completed",
    };
  }

  const rec = run.state.recommendation;
  if (run.intent === "full_intelligence") {
    if (!rec) {
      errors.push("Recommendation payload missing in full_intelligence run.");
    } else {
      const schemaOk = RecommendationSchema.safeParse(rec).success;
      if (!schemaOk) errors.push("Recommendation failed strict Zod schema validation.");

      // Verify citations actually exist in POLICY_DOCUMENTS
      const validDocIds = new Set(POLICY_DOCUMENTS.map((p) => p.id));
      for (const cite of rec.citations) {
        const baseDoc = cite.split("#")[0];
        if (!validDocIds.has(baseDoc)) {
          unsupportedClaims.push(`Invalid citation ID '${cite}' not found in policy repository.`);
        }
      }
      if (rec.citations.length === 0) {
        warnings.push("No citations attached to recommendation; flagging missing evidence.");
      }

      // Check proposed discount does not exceed policy cap
      if (rec.retentionOffer.proposedDiscountPct > rec.retentionOffer.maxDiscountPct) {
        errors.push(
          `Proposed discount (${rec.retentionOffer.proposedDiscountPct}%) exceeds policy cap (${rec.retentionOffer.maxDiscountPct}%).`
        );
      }

      // Verify human approval flag when credit > $5,000 or discount > 15%
      if (
        (rec.retentionOffer.estimatedCreditUsd > 5000 || rec.retentionOffer.proposedDiscountPct > 15) &&
        !rec.retentionOffer.requiresHumanApproval
      ) {
        warnings.push("Deal Desk policy POL-GOV-008 requires human approval for offers >$5,000 or >15%. Overriding route.");
        rec.retentionOffer.requiresHumanApproval = true;
      }

      // Check late payment cap (POL-RET-005)
      if ((run.state.spending?.latePaymentCount ?? 0) >= 2 && rec.retentionOffer.proposedDiscountPct > 5) {
        warnings.push("POL-RET-005 collections constraint: account has >=2 late payments; escalating to human review.");
      }
    }
  }

  const numericConsistencyPassed = errors.every((e) => !e.toLowerCase().includes("discount"));
  const citationsVerified = unsupportedClaims.length === 0;
  const passed = errors.length === 0 && unsupportedClaims.length === 0;

  let nextRoute: ValidationResult["nextRoute"] = "completed";
  if (
    run.state.recommendation?.retentionOffer.requiresHumanApproval ||
    (run.state.recommendation?.missingEvidenceFlags?.length ?? 0) > 0 ||
    warnings.length > 0
  ) {
    nextRoute = "awaiting_human_review";
  }
  if (!passed && unsupportedClaims.length > 0) {
    nextRoute = "awaiting_human_review";
  }

  return {
    passed,
    schemaValid: errors.every((e) => !e.includes("schema")),
    numericConsistencyPassed,
    citationsVerified,
    unsupportedClaimsFlagged: unsupportedClaims,
    errors,
    warnings,
    nextRoute,
  };
}

export async function executeWorkflow(options: {
  query: string;
  synthesisMode?: "gemini" | "deterministic";
  faultInjection?: FaultInjectionConfig;
  persist?: boolean;
}): Promise<WorkflowRun> {
  const startAll = performance.now();
  const runId = `wf_${crypto.randomBytes(5).toString("hex")}`;
  const createdAt = new Date().toISOString();
  const synthesisMode = options.synthesisMode ?? "gemini";
  const faultInjection = options.faultInjection ?? {};
  const checkpoints: WorkflowCheckpoint[] = [];
  const toolAuditIds: string[] = [];

  const pushCheckpoint = (cp: Omit<WorkflowCheckpoint, "stepIndex">) => {
    checkpoints.push({ stepIndex: checkpoints.length + 1, ...cp });
  };

  // --- NODE 1: SUPERVISOR ---
  const supStart = performance.now();
  const supTime = new Date().toISOString();
  const plan = supervisorClassify(options.query);
  pushCheckpoint({
    node: "supervisor",
    status: plan.intent === "unsupported" ? "warning" : "success",
    startedAt: supTime,
    finishedAt: new Date().toISOString(),
    durationMs: Math.round((performance.now() - supStart) * 100) / 100,
    summary: `Classified intent '${plan.intent}'${plan.customerId ? ` for ${plan.customerId}` : ""}. ${plan.reason}`,
    transitionTo: plan.assignedNodes[1] ?? "validation",
    retries: 0,
    inputSnapshot: { query: options.query, synthesisMode },
    outputSnapshot: { intent: plan.intent, customerId: plan.customerId, assignedNodes: plan.assignedNodes },
  });

  const run: WorkflowRun = {
    runId,
    query: options.query,
    customerId: plan.customerId,
    status: "running",
    intent: plan.intent,
    synthesisMode,
    createdAt,
    updatedAt: createdAt,
    totalDurationMs: 0,
    assignedNodes: plan.assignedNodes,
    faultInjection,
    state: {},
    checkpoints,
    toolAuditIds,
  };

  const callerCtx = {
    actor: "langgraph-agent-orchestrator",
    scopes: AGENT_SCOPES,
    workflowRunId: runId,
  };

  // --- NODE 2: CUSTOMER DATA (MCP) ---
  if (plan.assignedNodes.includes("customer_data")) {
    const nodeStart = performance.now();
    const startedAt = new Date().toISOString();
    let maxRetries = 0;
    let nodeError: string | undefined;

    if (plan.intent === "high_risk_cohort") {
      const res = await callMcpTool<{
        customers: WorkflowRun["state"]["highRiskCohort"];
      }>(
        customerDataMcpServer,
        "get_high_risk_customers",
        { min_probability: 0.55 },
        { ...callerCtx, simulateTimeout: faultInjection.simulateCustomerMcpTimeout }
      );
      toolAuditIds.push(res.auditId);
      maxRetries = Math.max(maxRetries, res.retries);
      if (res.ok && res.data) {
        run.state.highRiskCohort = res.data.customers;
      } else {
        nodeError = res.error?.message ?? "Customer Data MCP failure";
      }
    } else if (plan.customerId) {
      const profRes = await callMcpTool<CustomerRecord>(
        customerDataMcpServer,
        "get_customer_profile",
        { customer_id: plan.customerId },
        { ...callerCtx, simulateTimeout: faultInjection.simulateCustomerMcpTimeout }
      );
      toolAuditIds.push(profRes.auditId);
      maxRetries = Math.max(maxRetries, profRes.retries);

      if (!profRes.ok || !profRes.data) {
        nodeError = profRes.error?.message ?? "Failed to retrieve customer profile";
      } else {
        run.state.customerProfile = profRes.data;

        const [txRes, spendRes, ltvRes, segRes] = await Promise.all([
          callMcpTool<{ transactions: TransactionRecord[] }>(
            customerDataMcpServer,
            "get_transaction_history",
            { customer_id: plan.customerId, limit: 20 },
            callerCtx
          ),
          callMcpTool<CustomerSpendingSummary>(
            customerDataMcpServer,
            "get_customer_spending",
            { customer_id: plan.customerId },
            callerCtx
          ),
          callMcpTool<CustomerLtvCalculation>(
            customerDataMcpServer,
            "calculate_customer_ltv",
            { customer_id: plan.customerId },
            callerCtx
          ),
          callMcpTool<Record<string, unknown>>(
            customerDataMcpServer,
            "get_customer_segment",
            { customer_id: plan.customerId },
            callerCtx
          ),
        ]);

        toolAuditIds.push(txRes.auditId, spendRes.auditId, ltvRes.auditId, segRes.auditId);
        if (txRes.ok && txRes.data) run.state.transactions = txRes.data.transactions;
        if (spendRes.ok && spendRes.data) run.state.spending = spendRes.data;
        if (ltvRes.ok && ltvRes.data) run.state.ltv = ltvRes.data;
        if (segRes.ok && segRes.data) run.state.segmentInfo = segRes.data;
      }
    }

    pushCheckpoint({
      node: "customer_data",
      status: nodeError ? "error" : "success",
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Math.round((performance.now() - nodeStart) * 100) / 100,
      summary: nodeError
        ? `Customer Data MCP failed safely without fabricating values: ${nodeError}`
        : plan.intent === "high_risk_cohort"
        ? `Retrieved ${run.state.highRiskCohort?.length ?? 0} high/critical-risk accounts via MCP.`
        : `Retrieved profile, ${run.state.transactions?.length ?? 0} transactions, spending ($${run.state.spending?.totalSpentUsd?.toLocaleString("en-US") ?? "0"}), LTV ($${run.state.ltv?.netLtvUsd?.toLocaleString("en-US") ?? "0"}), and segment data.`,
      transitionTo: nodeError ? "validation" : plan.assignedNodes[plan.assignedNodes.indexOf("customer_data") + 1] ?? "validation",
      retries: maxRetries,
      inputSnapshot: { customerId: plan.customerId, faultTimeout: Boolean(faultInjection.simulateCustomerMcpTimeout) },
      outputSnapshot: nodeError
        ? { error: nodeError }
        : plan.intent === "high_risk_cohort"
        ? { cohortCount: run.state.highRiskCohort?.length ?? 0 }
        : {
            customerId: run.state.customerProfile?.id,
            netSpentUsd: run.state.spending?.netSpentUsd,
            netLtvUsd: run.state.ltv?.netLtvUsd,
          },
      error: nodeError,
    });

    if (nodeError) {
      run.status = "failed";
      run.state.validation = {
        passed: false,
        schemaValid: true,
        numericConsistencyPassed: true,
        citationsVerified: true,
        unsupportedClaimsFlagged: [],
        errors: [`Tool error recovery halted synthesis: ${nodeError}`],
        warnings: ["Zero-hallucination guard prevented generating advice on missing customer data."],
        nextRoute: "awaiting_human_review",
      };
      run.totalDurationMs = Math.round((performance.now() - startAll) * 100) / 100;
      run.updatedAt = new Date().toISOString();
      if (options.persist !== false) {
        WORKFLOW_HISTORY.unshift(run);
        if (WORKFLOW_HISTORY.length > MAX_HISTORY) WORKFLOW_HISTORY.length = MAX_HISTORY;
      }
      return run;
    }
  }

  // --- NODE 3: RISK ANALYSIS (ML Model) ---
  if (plan.assignedNodes.includes("risk_analysis") && run.state.customerProfile) {
    const nodeStart = performance.now();
    const startedAt = new Date().toISOString();
    const pred: ChurnPrediction | null = predictChurnRisk(run.state.customerProfile.id);
    if (pred) run.state.riskPrediction = pred;

    pushCheckpoint({
      node: "risk_analysis",
      status: pred ? "success" : "error",
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Math.round((performance.now() - nodeStart) * 100) / 100,
      summary: pred
        ? `Scored churn risk at ${(pred.riskProbability * 100).toFixed(1)}% (${pred.riskCategory}) using ${pred.modelVersion}.`
        : "Churn model returned null.",
      transitionTo: plan.assignedNodes[plan.assignedNodes.indexOf("risk_analysis") + 1] ?? "validation",
      retries: 0,
      inputSnapshot: { customerId: run.state.customerProfile.id },
      outputSnapshot: pred
        ? {
            riskProbability: pred.riskProbability,
            riskCategory: pred.riskCategory,
            topDrivers: pred.topDrivers,
          }
        : {},
    });
  }

  // --- NODE 4: KNOWLEDGE RETRIEVAL (RAG + Ontology MCP) ---
  if (plan.assignedNodes.includes("knowledge_retrieval")) {
    const nodeStart = performance.now();
    const startedAt = new Date().toISOString();
    const searchQuery = run.state.customerProfile
      ? `${options.query} ${run.state.customerProfile.segment} ${run.state.riskPrediction?.riskCategory ?? ""} retention discount approval late payment`
      : options.query;

    const ctxRes = await callMcpTool<{
      ragHits: RetrievalHit[];
      ontologyContext: WorkflowRun["state"]["ontologyContext"];
      eligiblePolicies: PolicyDocument[];
    }>(
      enterpriseKnowledgeMcpServer,
      "retrieve_knowledge_context",
      {
        query: searchQuery,
        customer_id: run.state.customerProfile?.id,
        top_k: 4,
      },
      { ...callerCtx, simulateEmptyResult: faultInjection.simulateKnowledgeMcpEmpty }
    );
    toolAuditIds.push(ctxRes.auditId);

    if (ctxRes.ok && ctxRes.data) {
      run.state.ragHits = ctxRes.data.ragHits;
      run.state.applicablePolicies = ctxRes.data.eligiblePolicies;
      if (ctxRes.data.ontologyContext) {
        run.state.ontologyContext = ctxRes.data.ontologyContext;
      }
    }

    const hitCount = run.state.ragHits?.length ?? 0;
    pushCheckpoint({
      node: "knowledge_retrieval",
      status: hitCount > 0 ? "success" : "warning",
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Math.round((performance.now() - nodeStart) * 100) / 100,
      summary:
        hitCount > 0
          ? `Retrieved ${hitCount} policy chunks and ${run.state.applicablePolicies?.length ?? 0} ontology-eligible policies.`
          : "RAG retrieval returned 0 chunks above relevance threshold; missing-evidence flag will be raised.",
      transitionTo: plan.assignedNodes[plan.assignedNodes.indexOf("knowledge_retrieval") + 1] ?? "validation",
      retries: ctxRes.retries,
      inputSnapshot: { query: searchQuery, customerId: run.state.customerProfile?.id },
      outputSnapshot: {
        ragChunkIds: (run.state.ragHits ?? []).map((h) => h.chunk.chunkId),
        eligiblePolicyIds: (run.state.applicablePolicies ?? []).map((p) => p.id),
      },
    });
  }

  // --- NODE 5: RECOMMENDATION ---
  if (plan.assignedNodes.includes("recommendation")) {
    const nodeStart = performance.now();
    const startedAt = new Date().toISOString();
    let rec: RecommendationPayload | undefined;
    let recError: string | undefined;

    if (synthesisMode === "gemini") {
      try {
        rec = await synthesizeWithGemini(
          options.query,
          run.state,
          Boolean(faultInjection.simulateMalformedLlmResponse)
        );
      } catch (err) {
        recError = err instanceof Error ? err.message : "Gemini synthesis failed";
      }
    } else {
      rec = buildDeterministicRecommendation(run.state);
    }

    if (rec) {
      run.state.recommendation = rec;
    }

    pushCheckpoint({
      node: "recommendation",
      status: recError ? "error" : "success",
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Math.round((performance.now() - nodeStart) * 100) / 100,
      summary: recError
        ? `Recommendation synthesis failed cleanly (${recError}). Escalating to human review without fabricating output.`
        : `Generated grounded recommendation via ${rec?.synthesisEngine} citing ${rec?.citations.length ?? 0} sources.`,
      transitionTo: "validation",
      retries: 0,
      inputSnapshot: { synthesisMode, policyCount: run.state.applicablePolicies?.length ?? 0 },
      outputSnapshot: rec
        ? {
            proposedDiscountPct: rec.retentionOffer.proposedDiscountPct,
            estimatedCreditUsd: rec.retentionOffer.estimatedCreditUsd,
            requiresHumanApproval: rec.retentionOffer.requiresHumanApproval,
            citations: rec.citations,
          }
        : { error: recError },
      error: recError,
    });

    if (recError) {
      run.status = "awaiting_human_review";
      run.humanReview = {
        required: true,
        reason: `LLM synthesis error: ${recError}`,
        status: "pending",
      };
      run.state.validation = {
        passed: false,
        schemaValid: false,
        numericConsistencyPassed: true,
        citationsVerified: false,
        unsupportedClaimsFlagged: [],
        errors: [recError],
        warnings: ["Failed response was blocked rather than silently fabricating a fallback offer."],
        nextRoute: "awaiting_human_review",
      };
      run.totalDurationMs = Math.round((performance.now() - startAll) * 100) / 100;
      run.updatedAt = new Date().toISOString();
      if (options.persist !== false) {
        WORKFLOW_HISTORY.unshift(run);
        if (WORKFLOW_HISTORY.length > MAX_HISTORY) WORKFLOW_HISTORY.length = MAX_HISTORY;
      }
      return run;
    }
  }

  // --- NODE 6: VALIDATION & HITL GATE ---
  const valStart = performance.now();
  const valStartedAt = new Date().toISOString();
  const validation = runValidationNode(run);
  run.state.validation = validation;

  if (validation.nextRoute === "awaiting_human_review") {
    run.status = "awaiting_human_review";
    const reasonParts: string[] = [];
    if (run.state.recommendation?.retentionOffer.requiresHumanApproval) {
      reasonParts.push(
        `Offer requires Deal Desk / VP approval ($${run.state.recommendation.retentionOffer.estimatedCreditUsd.toLocaleString("en-US")}/yr, ${run.state.recommendation.retentionOffer.proposedDiscountPct}% discount)`
      );
    }
    if ((run.state.recommendation?.missingEvidenceFlags.length ?? 0) > 0) {
      reasonParts.push("Missing evidence flags raised");
    }
    if (validation.warnings.length > 0) {
      reasonParts.push(validation.warnings[0]);
    }
    run.humanReview = {
      required: true,
      reason: reasonParts.join(" · ") || "Policy governance gate triggered.",
      status: "pending",
    };
  } else if (run.intent === "unsupported") {
    run.status = "completed";
  } else {
    run.status = validation.passed ? "completed" : "failed";
  }

  pushCheckpoint({
    node: "validation",
    status: validation.nextRoute === "awaiting_human_review" ? "paused" : validation.passed ? "success" : "warning",
    startedAt: valStartedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Math.round((performance.now() - valStart) * 100) / 100,
    summary:
      validation.nextRoute === "awaiting_human_review"
        ? `Validation routed to human-in-the-loop review: ${run.humanReview?.reason}`
        : validation.passed
        ? "All deterministic checks passed (schema, numeric consistency, citations)."
        : `Validation flagged issues: ${validation.errors.join("; ")}`,
    transitionTo: validation.nextRoute,
    retries: 0,
    inputSnapshot: { intent: run.intent },
    outputSnapshot: {
      passed: validation.passed,
      schemaValid: validation.schemaValid,
      citationsVerified: validation.citationsVerified,
      nextRoute: validation.nextRoute,
    },
  });

  run.totalDurationMs = Math.round((performance.now() - startAll) * 100) / 100;
  run.updatedAt = new Date().toISOString();

  if (options.persist !== false) {
    WORKFLOW_HISTORY.unshift(run);
    if (WORKFLOW_HISTORY.length > MAX_HISTORY) WORKFLOW_HISTORY.length = MAX_HISTORY;
  }

  return run;
}

/** Seed 2 initial completed/paused runs so the monitoring trace view is populated on first load. */
export async function seedInitialWorkflows(): Promise<void> {
  if (WORKFLOW_HISTORY.length > 0) return;
  await executeWorkflow({
    query:
      "Retrieve the complete profile of customer C1024, analyze their transaction history, determine churn risk, fetch retention policies, and generate a retention recommendation.",
    synthesisMode: "deterministic",
    persist: true,
  });
  await executeWorkflow({
    query: "Show me all high-risk customers with churn probability above 55%",
    synthesisMode: "deterministic",
    persist: true,
  });
}
