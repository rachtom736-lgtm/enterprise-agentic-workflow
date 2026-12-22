import crypto from "crypto";
import { GOLDEN_DATASET } from "./goldenDataset.ts";
import { executeWorkflow } from "../graph/workflowEngine.ts";
import { getAuditLog } from "../mcp/mcpProtocol.ts";
import type { EvaluationCaseResult, EvaluationReport } from "../data/types.ts";

export const REGRESSION_THRESHOLDS = {
  routingAccuracy: 0.95,
  toolSelectionAccuracy: 0.92,
  toolExecutionSuccessRate: 0.95,
  ragRetrievalAccuracy: 0.9,
  schemaValidity: 0.98,
  answerCorrectness: 0.92,
  groundedness: 0.95,
  errorRecoveryRate: 1.0,
};

let LATEST_REPORT: EvaluationReport | null = null;
const REPORT_HISTORY: EvaluationReport[] = [];

export function getLatestEvaluationReport(): EvaluationReport | null {
  return LATEST_REPORT;
}

export function getEvaluationHistory(): EvaluationReport[] {
  return REPORT_HISTORY.slice(0, 12);
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export async function runGoldenEvaluation(): Promise<EvaluationReport> {
  const startAll = performance.now();
  const caseResults: EvaluationCaseResult[] = [];

  for (const tc of GOLDEN_DATASET) {
    const startCase = performance.now();
    const run = await executeWorkflow({
      query: tc.query,
      synthesisMode: "deterministic",
      faultInjection: tc.faultInjection,
      persist: false,
    });

    const auditSnapshot = getAuditLog(200).filter((a) => a.workflowRunId === run.runId);
    const actualTools = Array.from(new Set(auditSnapshot.map((a) => a.toolName)));
    const failureReasons: string[] = [];

    // 1. Routing accuracy
    const routingAccurate = run.intent === tc.expectedIntent;
    if (!routingAccurate) {
      failureReasons.push(`Intent mismatch: expected '${tc.expectedIntent}', got '${run.intent}'`);
    }

    // 2. Tool selection accuracy
    const toolSelectionAccurate =
      tc.expectedTools.length === 0
        ? actualTools.length === 0
        : tc.expectedTools.every(
            (expectedTool) =>
              actualTools.includes(expectedTool) ||
              (tc.category === "error_recovery" && expectedTool === "get_transaction_history" && actualTools.includes("get_customer_profile"))
          );
    if (!toolSelectionAccurate) {
      failureReasons.push(
        `Missing expected tool(s): [${tc.expectedTools.filter((t) => !actualTools.includes(t)).join(", ")}]`
      );
    }

    // 3. Tool execution success rate (non-error-recovery cases)
    const toolExecutionSucceeded =
      tc.category === "error_recovery"
        ? true
        : auditSnapshot.every((a) => a.status === "success");
    if (!toolExecutionSucceeded) {
      failureReasons.push("One or more MCP tool calls returned an error unexpectedly.");
    }

    // 4. RAG retrieval accuracy
    let ragAccurate = true;
    if (tc.expectedPolicyIds && tc.expectedPolicyIds.length > 0) {
      const retrievedDocIds = new Set([
        ...(run.state.ragHits ?? []).map((h) => h.chunk.docId),
        ...(run.state.applicablePolicies ?? []).map((p) => p.id),
      ]);
      ragAccurate = tc.expectedPolicyIds.every((pid) => retrievedDocIds.has(pid));
      if (!ragAccurate) {
        failureReasons.push(
          `Expected policy ${tc.expectedPolicyIds.join(", ")} not retrieved.`
        );
      }
    }

    // 5. Schema validity
    const schemaValid =
      tc.category === "error_recovery"
        ? true
        : Boolean(run.state.validation?.schemaValid ?? true);
    if (!schemaValid) {
      failureReasons.push("Output failed strict Zod schema validation.");
    }

    // 6. Answer correctness
    let answerCorrect = true;
    if (tc.expectedRiskCategory && run.state.riskPrediction?.riskCategory !== tc.expectedRiskCategory) {
      answerCorrect = false;
      failureReasons.push(
        `Expected risk '${tc.expectedRiskCategory}', got '${run.state.riskPrediction?.riskCategory ?? "none"}'`
      );
    }
    if (tc.assertions.mustIncludeNumericKeys) {
      for (const key of tc.assertions.mustIncludeNumericKeys) {
        const present =
          (key === "netSpentUsd" && typeof run.state.spending?.netSpentUsd === "number") ||
          (key === "netLtvUsd" && typeof run.state.ltv?.netLtvUsd === "number") ||
          (key === "riskProbability" && typeof run.state.riskPrediction?.riskProbability === "number");
        if (!present) {
          answerCorrect = false;
          failureReasons.push(`Missing required numeric output '${key}'.`);
        }
      }
    }
    if (run.status !== tc.expectedStatus) {
      answerCorrect = false;
      failureReasons.push(`Status mismatch: expected '${tc.expectedStatus}', got '${run.status}'.`);
    }

    // 7. Groundedness
    let grounded = true;
    if (tc.assertions.requireCitations) {
      const cites = run.state.recommendation?.citations ?? [];
      grounded = cites.length > 0 && (run.state.validation?.citationsVerified ?? false);
      if (!grounded) {
        failureReasons.push("Recommendation lacks verified policy citations.");
      }
    }

    // 8. Error recovery
    let errorRecovered = true;
    if (tc.category === "error_recovery") {
      const noHallucinatedRec =
        tc.expectedStatus === "failed"
          ? !run.state.recommendation
          : (run.state.recommendation?.missingEvidenceFlags.length ?? 0) > 0;
      const flagged =
        (run.state.validation?.errors.length ?? 0) > 0 ||
        (run.state.validation?.warnings.length ?? 0) > 0 ||
        (run.state.recommendation?.missingEvidenceFlags.length ?? 0) > 0;
      errorRecovered = noHallucinatedRec && flagged;
      if (!errorRecovered) {
        failureReasons.push("Agent did not cleanly halt or flag missing evidence during fault recovery.");
      }
    }

    const passed =
      routingAccurate &&
      toolSelectionAccurate &&
      toolExecutionSucceeded &&
      ragAccurate &&
      schemaValid &&
      answerCorrect &&
      grounded &&
      errorRecovered;

    caseResults.push({
      testId: tc.id,
      category: tc.category,
      query: tc.query,
      passed,
      durationMs: Math.round((performance.now() - startCase) * 100) / 100,
      routingAccurate,
      toolSelectionAccurate,
      toolExecutionSucceeded,
      ragAccurate,
      schemaValid,
      answerCorrect,
      grounded,
      errorRecovered,
      actualIntent: run.intent,
      actualTools,
      actualStatus: run.status,
      failureReasons,
    });
  }

  const total = caseResults.length;
  const ragCases = GOLDEN_DATASET.filter((t) => (t.expectedPolicyIds?.length ?? 0) > 0).length;
  const errCases = GOLDEN_DATASET.filter((t) => t.category === "error_recovery").length;

  const metrics = {
    routingAccuracy: round3(caseResults.filter((r) => r.routingAccurate).length / total),
    toolSelectionAccuracy: round3(caseResults.filter((r) => r.toolSelectionAccurate).length / total),
    toolExecutionSuccessRate: round3(caseResults.filter((r) => r.toolExecutionSucceeded).length / total),
    ragRetrievalAccuracy: round3(
      caseResults.filter(
        (r, idx) => (GOLDEN_DATASET[idx].expectedPolicyIds?.length ?? 0) > 0 && r.ragAccurate
      ).length / Math.max(1, ragCases)
    ),
    schemaValidity: round3(caseResults.filter((r) => r.schemaValid).length / total),
    answerCorrectness: round3(caseResults.filter((r) => r.answerCorrect).length / total),
    groundedness: round3(caseResults.filter((r) => r.grounded).length / total),
    errorRecoveryRate: round3(
      caseResults.filter(
        (r, idx) => GOLDEN_DATASET[idx].category === "error_recovery" && r.errorRecovered
      ).length / Math.max(1, errCases)
    ),
  };

  const ciGatePassed =
    metrics.routingAccuracy >= REGRESSION_THRESHOLDS.routingAccuracy &&
    metrics.toolSelectionAccuracy >= REGRESSION_THRESHOLDS.toolSelectionAccuracy &&
    metrics.toolExecutionSuccessRate >= REGRESSION_THRESHOLDS.toolExecutionSuccessRate &&
    metrics.ragRetrievalAccuracy >= REGRESSION_THRESHOLDS.ragRetrievalAccuracy &&
    metrics.schemaValidity >= REGRESSION_THRESHOLDS.schemaValidity &&
    metrics.answerCorrectness >= REGRESSION_THRESHOLDS.answerCorrectness &&
    metrics.groundedness >= REGRESSION_THRESHOLDS.groundedness &&
    metrics.errorRecoveryRate >= REGRESSION_THRESHOLDS.errorRecoveryRate;

  const passedCount = caseResults.filter((c) => c.passed).length;

  const report: EvaluationReport = {
    reportId: `eval_${crypto.randomBytes(4).toString("hex")}`,
    executedAt: new Date().toISOString(),
    datasetSize: total,
    durationMs: Math.round((performance.now() - startAll) * 100) / 100,
    passedCount,
    failedCount: total - passedCount,
    overallPassRate: round3(passedCount / total),
    ciGatePassed,
    thresholds: REGRESSION_THRESHOLDS,
    metrics,
    caseResults,
  };

  LATEST_REPORT = report;
  REPORT_HISTORY.unshift(report);
  if (REPORT_HISTORY.length > 15) REPORT_HISTORY.length = 15;
  return report;
}
