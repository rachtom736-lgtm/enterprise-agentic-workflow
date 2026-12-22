import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Play,
  ShieldAlert,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { WorkflowCheckpoint, WorkflowRun } from "../types";

const QUICK_PROMPTS = [
  {
    label: "Check C1024 (at risk)",
    query:
      "Retrieve the complete profile of customer C1024, analyze their transaction history, determine churn risk, fetch retention policies, and generate a retention recommendation.",
  },
  {
    label: "Check C1001 (healthy)",
    query:
      "Full intelligence report and retention recommendation for healthy customer C1001.",
  },
  {
    label: "Who is high risk?",
    query: "Show me all high-risk customers with churn probability above 55%",
  },
  {
    label: "Late payment policy",
    query: "What policy governs late payment arrears and installment plans?",
  },
];

const GRAPH_NODES = [
  { id: "supervisor", label: "Router" },
  { id: "customer_data", label: "Customer Data" },
  { id: "risk_analysis", label: "Churn Risk" },
  { id: "knowledge_retrieval", label: "Policies" },
  { id: "recommendation", label: "Recommendation" },
  { id: "validation", label: "Safety Check" },
];

function statusInfo(status: string): { text: string; className: string } {
  switch (status) {
    case "completed":
    case "approved":
    case "success":
      return {
        text: status === "approved" ? "Approved" : status === "success" ? "Done" : "Completed",
        className: "text-emerald-700",
      };
    case "awaiting_human_review":
    case "paused":
      return { text: "Needs Approval", className: "text-amber-700" };
    case "warning":
      return { text: "Warning", className: "text-amber-700" };
    case "failed":
    case "rejected":
    case "error":
      return {
        text: status === "rejected" ? "Rejected" : "Stopped Safely",
        className: "text-red-700",
      };
    default:
      return { text: status, className: "text-slate-600" };
  }
}

export function WorkflowRunnerView({
  onWorkflowChange,
}: {
  onWorkflowChange?: () => void;
}) {
  const [query, setQuery] = useState(QUICK_PROMPTS[0].query);
  const [synthesisMode, setSynthesisMode] = useState<"deterministic" | "gemini">("deterministic");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showTraceDetails, setShowTraceDetails] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const [simTimeout, setSimTimeout] = useState(false);
  const [simEmptyRag, setSimEmptyRag] = useState(false);
  const [simMalformedLlm, setSimMalformedLlm] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [history, setHistory] = useState<WorkflowRun[]>([]);
  const [selectedRun, setSelectedRun] = useState<WorkflowRun | null>(null);
  const [selectedCheckpoint, setSelectedCheckpoint] = useState<WorkflowCheckpoint | null>(null);

  const [reviewerName, setReviewerName] = useState("Elena Vance");
  const [reviewNotes, setReviewNotes] = useState("Approved following policy review.");
  const [reviewBusy, setReviewBusy] = useState(false);

  async function loadHistory(selectFirst = false) {
    const res = await fetch("/api/workflows?limit=20");
    if (!res.ok) return;
    const data = (await res.json()) as { runs: WorkflowRun[] };
    setHistory(data.runs);
    if (selectFirst && data.runs.length > 0 && !selectedRun) {
      setSelectedRun(data.runs[0]);
      setSelectedCheckpoint(data.runs[0].checkpoints[data.runs[0].checkpoints.length - 1] ?? null);
    }
  }

  useEffect(() => {
    loadHistory(true);
  }, []);

  async function runQueryText(textToRun: string) {
    if (!textToRun.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/workflows/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: textToRun,
          synthesisMode,
          faultInjection: {
            simulateCustomerMcpTimeout: simTimeout,
            simulateKnowledgeMcpEmpty: simEmptyRag,
            simulateMalformedLlmResponse: simMalformedLlm,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to run request");
      const run = data as WorkflowRun;
      setSelectedRun(run);
      setSelectedCheckpoint(run.checkpoints[run.checkpoints.length - 1] ?? null);
      await loadHistory(false);
      onWorkflowChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setRunning(false);
    }
  }

  async function handleReviewDecision(decision: "approved" | "rejected") {
    if (!selectedRun) return;
    setReviewBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/workflows/${selectedRun.runId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          reviewer: reviewerName,
          notes: reviewNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to save decision");
      setSelectedRun(data as WorkflowRun);
      setSelectedCheckpoint(data.checkpoints[data.checkpoints.length - 1] ?? null);
      await loadHistory(false);
      onWorkflowChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit review");
    } finally {
      setReviewBusy(false);
    }
  }

  const cpMap = new Map<string, WorkflowCheckpoint>();
  if (selectedRun) {
    for (const cp of selectedRun.checkpoints) cpMap.set(cp.node, cp);
  }

  const hasFaultOn = simTimeout || simEmptyRag || simMalformedLlm;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Simple Question Composer */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Ask about any customer or policy</h2>
          <p className="text-sm text-slate-500 mt-1">
            Type a question or pick an example below. We check real records, score churn risk, and cite matching policies automatically.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runQueryText(query)}
            placeholder="e.g., Check customer C1024 and recommend a retention plan"
            className="flex-1 border border-slate-300 rounded-lg px-4 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
          />
          <button
            type="button"
            onClick={() => runQueryText(query)}
            disabled={running || !query.trim()}
            className="px-6 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            {running ? "Running..." : "Run"}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Try:</span>
            {QUICK_PROMPTS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setQuery(p.query);
                  runQueryText(p.query);
                }}
                className="px-3 py-1 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {showAdvanced ? "Hide options" : "Options"}
            {hasFaultOn ? " (fault test on)" : ""}
          </button>
        </div>

        {showAdvanced && (
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium">Answer engine:</span>
              <div className="inline-flex p-0.5 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setSynthesisMode("deterministic")}
                  className={`px-3 py-1 rounded font-medium cursor-pointer ${
                    synthesisMode === "deterministic"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600"
                  }`}
                >
                  Fast / Deterministic
                </button>
                <button
                  type="button"
                  onClick={() => setSynthesisMode("gemini")}
                  className={`px-3 py-1 rounded font-medium cursor-pointer ${
                    synthesisMode === "gemini"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600"
                  }`}
                >
                  Gemini AI
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-slate-600">
              <span className="text-slate-500 font-medium">Test failure safety:</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simTimeout}
                  onChange={(e) => setSimTimeout(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                DB timeout
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simEmptyRag}
                  onChange={(e) => setSimEmptyRag(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                No policies found
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simMalformedLlm}
                  onChange={(e) => setSimMalformedLlm(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                Bad AI output
              </label>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
            <XCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Main Answer Card */}
      {selectedRun && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                {selectedRun.state.customerProfile
                  ? `${selectedRun.state.customerProfile.name} (${selectedRun.state.customerProfile.id})`
                  : selectedRun.state.highRiskCohort
                  ? "High-Risk Customers"
                  : "Answer"}
              </h3>
              <span className="text-slate-300">·</span>
              <span className={`text-xs font-semibold ${statusInfo(selectedRun.status).className}`}>
                {statusInfo(selectedRun.status).text}
              </span>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {selectedRun.totalDurationMs.toFixed(0)} ms
            </span>
          </div>

          {/* Human Approval Banner */}
          {selectedRun.humanReview && (
            <div
              className={`rounded-lg border p-4 space-y-3 ${
                selectedRun.status === "awaiting_human_review"
                  ? "bg-amber-50/70 border-amber-200"
                  : selectedRun.status === "approved"
                  ? "bg-emerald-50/60 border-emerald-200"
                  : "bg-red-50/60 border-red-200"
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                {selectedRun.status === "awaiting_human_review" ? (
                  <ShieldAlert className="w-4 h-4 text-amber-700" />
                ) : selectedRun.status === "approved" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-700" />
                )}
                {selectedRun.status === "awaiting_human_review"
                  ? "Human approval required before sending offer"
                  : `Decision saved: ${selectedRun.humanReview.status}`}
              </div>
              <p className="text-xs text-slate-700">{selectedRun.humanReview.reason}</p>

              {selectedRun.status === "awaiting_human_review" ? (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    value={reviewerName}
                    onChange={(e) => setReviewerName(e.target.value)}
                    placeholder="Your name"
                    className="sm:w-44 bg-white border border-slate-300 rounded-md px-3 py-2 text-xs text-slate-900"
                  />
                  <input
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="Short note"
                    className="flex-1 bg-white border border-slate-300 rounded-md px-3 py-2 text-xs text-slate-900"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={reviewBusy}
                      onClick={() => handleReviewDecision("approved")}
                      className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-md cursor-pointer whitespace-nowrap"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={reviewBusy}
                      onClick={() => handleReviewDecision("rejected")}
                      className="px-4 py-2 bg-white hover:bg-red-50 border border-red-300 text-red-700 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-600">
                  Reviewed by <span className="font-medium text-slate-900">{selectedRun.humanReview.reviewer}</span>
                  {selectedRun.humanReview.notes ? ` · ${selectedRun.humanReview.notes}` : ""}
                </div>
              )}
            </div>
          )}

          {/* Key Numbers Strip (only when customer data is present) */}
          {selectedRun.state.spending && selectedRun.state.ltv && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-100">
              <div>
                <div className="text-xs text-slate-500">Churn Risk</div>
                <div
                  className={`text-lg font-mono tabular-nums font-semibold mt-0.5 ${
                    selectedRun.state.riskPrediction?.riskCategory === "Critical"
                      ? "text-red-700"
                      : selectedRun.state.riskPrediction?.riskCategory === "High"
                      ? "text-amber-700"
                      : "text-emerald-700"
                  }`}
                >
                  {selectedRun.state.riskPrediction
                    ? `${(selectedRun.state.riskPrediction.riskProbability * 100).toFixed(0)}% ${selectedRun.state.riskPrediction.riskCategory}`
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Total Spent (8m)</div>
                <div className="text-lg font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  ${selectedRun.state.spending.totalSpentUsd.toLocaleString("en-US")}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Net LTV</div>
                <div className="text-lg font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  ${selectedRun.state.ltv.netLtvUsd.toLocaleString("en-US")}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">90d Spend Trend</div>
                <div
                  className={`text-lg font-mono tabular-nums font-semibold mt-0.5 ${
                    selectedRun.state.spending.spendTrendPct < 0 ? "text-red-700" : "text-emerald-700"
                  }`}
                >
                  {selectedRun.state.spending.spendTrendPct >= 0 ? "+" : ""}
                  {selectedRun.state.spending.spendTrendPct}%
                </div>
              </div>
            </div>
          )}

          {/* Recommendation Body */}
          {selectedRun.state.recommendation ? (
            <div className="space-y-3 text-sm text-slate-800 leading-relaxed">
              <p>{selectedRun.state.recommendation.summary}</p>
              <p className="font-medium text-slate-900">
                Next step: {selectedRun.state.recommendation.recommendedAction}
              </p>
              <div className="text-xs text-slate-500 pt-1">
                Policy cap: {selectedRun.state.recommendation.retentionOffer.maxDiscountPct}% · Proposed offer:{" "}
                {selectedRun.state.recommendation.retentionOffer.proposedDiscountPct}% (~$
                {selectedRun.state.recommendation.retentionOffer.estimatedCreditUsd.toLocaleString("en-US")}/yr)
                {selectedRun.state.recommendation.citations.length > 0 && (
                  <> · Sources: {selectedRun.state.recommendation.citations.join(", ")}</>
                )}
              </div>
            </div>
          ) : selectedRun.state.highRiskCohort ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="pb-2 font-medium">Customer</th>
                    <th className="pb-2 font-medium">Segment</th>
                    <th className="pb-2 font-medium text-right">Churn Risk</th>
                    <th className="pb-2 font-medium text-right">Net LTV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedRun.state.highRiskCohort.map((row) => (
                    <tr key={row.customerId} className="hover:bg-slate-50">
                      <td className="py-2.5">
                        <span className="font-mono text-xs text-slate-400 mr-2">{row.customerId}</span>
                        <span className="font-medium text-slate-900">{row.name}</span>
                      </td>
                      <td className="py-2.5 text-slate-600 text-xs">{row.segment}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-xs font-semibold text-red-700">
                        {(row.riskProbability * 100).toFixed(0)}% ({row.riskCategory})
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-xs text-slate-800">
                        ${row.netLtvUsd.toLocaleString("en-US")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : selectedRun.state.ragHits && selectedRun.state.ragHits.length > 0 ? (
            <div className="space-y-3">
              {selectedRun.state.ragHits.slice(0, 3).map((hit) => (
                <div key={hit.chunk.chunkId} className="border-b border-slate-100 pb-3 last:border-0">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      {hit.chunk.title} · {hit.chunk.section}
                    </span>
                    <span className="font-mono text-slate-400">{hit.chunk.chunkId}</span>
                  </div>
                  <p className="text-sm text-slate-700 mt-1 leading-relaxed">{hit.chunk.text}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2 text-sm text-slate-600">
              {selectedRun.state.validation?.errors.map((e, i) => (
                <div key={i} className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {e}
                </div>
              ))}
              {selectedRun.state.validation?.warnings.map((w, i) => (
                <div key={i} className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                  {w}
                </div>
              ))}
            </div>
          )}

          {/* Compact 6-Step Progress Bar */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {GRAPH_NODES.map((node) => {
                const cp = cpMap.get(node.id);
                const bg =
                  cp?.status === "error"
                    ? "bg-red-50 border-red-200 text-red-800"
                    : cp?.status === "paused" || cp?.status === "warning"
                    ? "bg-amber-50 border-amber-200 text-amber-800"
                    : cp?.status === "success"
                    ? "bg-emerald-50/70 border-emerald-200 text-emerald-800"
                    : "bg-slate-50 border-slate-200 text-slate-400";

                return (
                  <button
                    key={node.id}
                    type="button"
                    disabled={!cp}
                    onClick={() => {
                      if (cp) {
                        setSelectedCheckpoint(cp);
                        setShowTraceDetails(true);
                      }
                    }}
                    className={`border rounded-md px-2.5 py-2 text-center transition-colors ${bg} ${
                      cp ? "cursor-pointer hover:border-blue-500" : "cursor-default"
                    }`}
                  >
                    <div className="text-[11px] font-medium truncate">{node.label}</div>
                    <div className="text-[10px] opacity-80 font-mono tabular-nums mt-0.5">
                      {cp ? statusInfo(cp.status).text : "Skipped"}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Expandable Technical Trace */}
            <button
              type="button"
              onClick={() => setShowTraceDetails((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              {showTraceDetails ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              {showTraceDetails ? "Hide step-by-step details" : "Show step-by-step details & risk chart"}
            </button>

            {showTraceDetails && (
              <div className="pt-3 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-slate-800">
                    {selectedCheckpoint
                      ? `Step ${selectedCheckpoint.stepIndex}: ${selectedCheckpoint.node}`
                      : "Checkpoint Details"}
                  </div>
                  {selectedCheckpoint && (
                    <>
                      <p className="text-xs text-slate-600">{selectedCheckpoint.summary}</p>
                      <pre className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-md p-3 overflow-x-auto max-h-48 text-slate-800">
                        {JSON.stringify(selectedCheckpoint.outputSnapshot, null, 2)}
                      </pre>
                    </>
                  )}
                </div>

                {selectedRun.state.riskPrediction && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-800">
                      What drives this churn score
                    </div>
                    <div className="h-44">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          layout="vertical"
                          data={selectedRun.state.riskPrediction.contributingFeatures}
                          margin={{ top: 2, right: 14, bottom: 2, left: 4 }}
                        >
                          <XAxis type="number" tick={{ fontSize: 10, fill: "#64748b" }} />
                          <YAxis type="category" dataKey="label" width={122} tick={{ fontSize: 10, fill: "#334155" }} />
                          <ReferenceLine x={0} stroke="#cbd5e1" />
                          <Tooltip formatter={(v: unknown) => [`${Number(v).toFixed(2)} impact`, "Risk"]} contentStyle={{ fontSize: 11 }} />
                          <Bar dataKey="contributionLogOdds" radius={[0, 3, 3, 0]}>
                            {selectedRun.state.riskPrediction.contributingFeatures.map((entry) => (
                              <Cell
                                key={entry.feature}
                                fill={entry.contributionLogOdds >= 0 ? "#b91c1c" : "#15803d"}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Collapsible Recent Runs */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <span className="text-sm font-semibold text-slate-900">
            Recent Runs ({history.length})
          </span>
          <span className="text-xs text-slate-500 inline-flex items-center gap-1">
            {showHistory ? "Hide" : "Show"}
            {showHistory ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </span>
        </button>

        {showHistory && (
          <div className="border-t border-slate-100 divide-y divide-slate-100">
            {history.map((run) => {
              const st = statusInfo(run.status);
              return (
                <button
                  key={run.runId}
                  type="button"
                  onClick={() => {
                    setSelectedRun(run);
                    setSelectedCheckpoint(run.checkpoints[run.checkpoints.length - 1] ?? null);
                  }}
                  className="w-full px-5 py-3 flex items-center justify-between gap-4 text-left hover:bg-slate-50 cursor-pointer"
                >
                  <span className="text-xs text-slate-800 truncate">{run.query}</span>
                  <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${st.className}`}>
                    {st.text}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
