import { useEffect, useState } from "react";
import { Download, Play } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { EvaluationReport } from "../types";

const METRIC_LABELS: Record<string, string> = {
  routingAccuracy: "Routing Accuracy",
  toolSelectionAccuracy: "Tool Selection",
  toolExecutionSuccessRate: "Tool Execution",
  ragRetrievalAccuracy: "RAG Retrieval",
  schemaValidity: "Schema Validity",
  answerCorrectness: "Answer Correctness",
  groundedness: "Groundedness",
  errorRecoveryRate: "Error Recovery",
};

export function EvaluationSuiteView({
  onEvaluationRun,
}: {
  onEvaluationRun?: () => void;
}) {
  const [report, setReport] = useState<EvaluationReport | null>(null);
  const [running, setRunning] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "failed" | "passed">("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  async function loadLatest() {
    const res = await fetch("/api/evaluations/latest");
    if (!res.ok) return;
    const data = (await res.json()) as { report: EvaluationReport | null };
    setReport(data.report);
  }

  useEffect(() => {
    loadLatest();
  }, []);

  async function handleRunSuite() {
    setRunning(true);
    try {
      const res = await fetch("/api/evaluations/run", { method: "POST" });
      if (!res.ok) return;
      const data = (await res.json()) as EvaluationReport;
      setReport(data);
      onEvaluationRun?.();
    } finally {
      setRunning(false);
    }
  }

  function downloadJson() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${report.reportId}_golden_eval_report.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const metricRows = report
    ? Object.entries(report.metrics).map(([key, value]) => ({
        key,
        name: METRIC_LABELS[key] ?? key,
        scorePct: Number((value * 100).toFixed(1)),
        thresholdPct: Number(((report.thresholds[key] ?? 0) * 100).toFixed(1)),
        passed: value >= (report.thresholds[key] ?? 0),
      }))
    : [];

  const filteredCases = (report?.caseResults ?? []).filter((c) => {
    if (statusFilter === "failed" && c.passed) return false;
    if (statusFilter === "passed" && !c.passed) return false;
    if (categoryFilter !== "all" && c.category !== categoryFilter) return false;
    return true;
  });

  const categories = Array.from(new Set((report?.caseResults ?? []).map((c) => c.category)));

  return (
    <div className="space-y-6">
      {/* CI Gate Summary */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <h2 className="text-base font-semibold text-slate-900">Golden Dataset Regression Suite</h2>
            {report && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{report.reportId}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{report.durationMs.toFixed(1)} ms</span>
              </>
            )}
          </div>
          {report && (
            <p className="text-xs text-slate-600">
              CI Regression Gate:{" "}
              <span className={`font-semibold ${report.ciGatePassed ? "text-emerald-700" : "text-red-700"}`}>
                {report.ciGatePassed ? "Passed" : "Failed"}
              </span>
              {" · "}
              <span className="font-mono tabular-nums">
                {report.passedCount}/{report.datasetSize} cases passed ({(report.overallPassRate * 100).toFixed(1)}%)
              </span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!report}
            onClick={downloadJson}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export JSON Report
          </button>
          <button
            type="button"
            disabled={running}
            onClick={handleRunSuite}
            className="px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-md inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> {running ? "Running 60 Cases..." : "Run Evaluation"}
          </button>
        </div>
      </section>

      {/* Metrics Chart & Threshold Table */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Metric Scores vs. CI Thresholds</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metricRows} margin={{ top: 8, right: 12, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#334155" }} angle={-18} textAnchor="end" interval={0} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: "#64748b" }} />
                <Tooltip formatter={(v: unknown) => `${v}%`} contentStyle={{ fontSize: 12, borderColor: "#e2e8f0" }} />
                <Bar dataKey="thresholdPct" name="Threshold" fill="#cbd5e1" radius={[2, 2, 0, 0]} />
                <Bar dataKey="scorePct" name="Actual" fill="#1d4ed8" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
            Threshold Gate Breakdown
          </div>
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-left text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2 px-5 font-medium">Dimension</th>
                <th className="py-2 px-2 font-medium text-right">Target</th>
                <th className="py-2 px-2 font-medium text-right">Actual</th>
                <th className="py-2 px-5 font-medium text-right">Gate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {metricRows.map((m) => (
                <tr key={m.key}>
                  <td className="py-2 px-5 text-slate-800">{m.name}</td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-500">{m.thresholdPct}%</td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">{m.scorePct}%</td>
                  <td className={`py-2 px-5 text-right font-semibold ${m.passed ? "text-emerald-700" : "text-red-700"}`}>
                    {m.passed ? "Pass" : "Fail"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {/* 60-Case Test Matrix */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Test Case Results ({filteredCases.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded">
              {(["all", "failed", "passed"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded capitalize cursor-pointer ${
                    statusFilter === st ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="border border-slate-200 rounded px-2.5 py-1 text-xs bg-white text-slate-700"
            >
              <option value="all">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-left text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-5 font-medium">ID</th>
                <th className="py-2.5 px-3 font-medium">Category</th>
                <th className="py-2.5 px-3 font-medium">Query</th>
                <th className="py-2.5 px-3 font-medium">Actual Intent</th>
                <th className="py-2.5 px-3 font-medium">Actual Status</th>
                <th className="py-2.5 px-3 font-medium text-right">Time</th>
                <th className="py-2.5 px-5 font-medium text-right">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCases.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500">
                    No test cases match the active filter.
                  </td>
                </tr>
              ) : (
                filteredCases.map((tc) => (
                  <tr key={tc.testId} className="hover:bg-slate-50">
                    <td className="py-2 px-5 font-mono text-slate-600 whitespace-nowrap">{tc.testId}</td>
                    <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{tc.category}</td>
                    <td className="py-2 px-3 text-slate-800 max-w-md">
                      <div className="truncate">{tc.query}</div>
                      {tc.failureReasons.length > 0 && (
                        <div className="text-[11px] text-red-700 font-mono mt-0.5">
                          {tc.failureReasons.join(" · ")}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{tc.actualIntent}</td>
                    <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{tc.actualStatus}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {tc.durationMs.toFixed(1)} ms
                    </td>
                    <td className={`py-2 px-5 text-right font-semibold whitespace-nowrap ${tc.passed ? "text-emerald-700" : "text-red-700"}`}>
                      {tc.passed ? "Pass" : "Fail"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
