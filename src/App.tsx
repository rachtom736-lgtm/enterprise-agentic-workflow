import { useEffect, useState } from "react";
import { Database } from "lucide-react";
import { WorkflowRunnerView } from "./components/WorkflowRunnerView";
import { McpServersView } from "./components/McpServersView";
import { RagLabView } from "./components/RagLabView";
import { OntologyGraphView } from "./components/OntologyGraphView";
import { EvaluationSuiteView } from "./components/EvaluationSuiteView";
import { CustomersView } from "./components/CustomersView";
import { ArchitectureDocsView } from "./components/ArchitectureDocsView";
import type { OverviewResponse } from "./types";

type MainTab = "ask" | "customers" | "tools" | "tests";
type ToolsSubTab = "mcp" | "rag" | "ontology";
type TestsSubTab = "evaluations" | "docs";

const MAIN_TABS: Array<{ id: MainTab; label: string }> = [
  { id: "ask", label: "Ask & Run" },
  { id: "customers", label: "Customers" },
  { id: "tools", label: "Tools & Data" },
  { id: "tests", label: "Tests & Docs" },
];

export default function App() {
  const [tab, setTab] = useState<MainTab>("ask");
  const [toolsSub, setToolsSub] = useState<ToolsSubTab>("mcp");
  const [testsSub, setTestsSub] = useState<TestsSubTab>("evaluations");
  const [overview, setOverview] = useState<OverviewResponse | null>(null);

  async function refreshOverview() {
    try {
      const res = await fetch("/api/overview");
      if (res.ok) {
        setOverview((await res.json()) as OverviewResponse);
      }
    } catch {
      // ignore transient startup hiccup
    }
  }

  useEffect(() => {
    refreshOverview();
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Clean 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2 shrink-0">
            <Database className="w-4 h-4 text-blue-700" />
            <span className="font-semibold text-sm tracking-tight text-slate-900 whitespace-nowrap">
              Customer Intel
            </span>
          </div>

          <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto">
            {MAIN_TABS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? "bg-blue-50 text-blue-800"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => {
              setTab("tests");
              setTestsSub("evaluations");
            }}
            className="hidden sm:inline-flex px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            {overview?.latestEval
              ? `Tests: ${overview.latestEval.passedCount}/${overview.latestEval.datasetSize} passing`
              : "View Tests"}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {tab === "tools" && (
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/60 rounded-lg">
            {([
              { id: "mcp", label: "MCP Tools" },
              { id: "rag", label: "Policy Search (RAG)" },
              { id: "ontology", label: "Knowledge Graph" },
            ] as const).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setToolsSub(sub.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  toolsSub === sub.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}

        {tab === "tests" && (
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/60 rounded-lg">
            {([
              { id: "evaluations", label: "Evaluation Suite (60 Cases)" },
              { id: "docs", label: "Architecture & Docs" },
            ] as const).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setTestsSub(sub.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  testsSub === sub.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}

        {tab === "ask" && <WorkflowRunnerView onWorkflowChange={refreshOverview} />}
        {tab === "customers" && <CustomersView />}
        {tab === "tools" && toolsSub === "mcp" && <McpServersView />}
        {tab === "tools" && toolsSub === "rag" && <RagLabView />}
        {tab === "tools" && toolsSub === "ontology" && <OntologyGraphView />}
        {tab === "tests" && testsSub === "evaluations" && (
          <EvaluationSuiteView onEvaluationRun={refreshOverview} />
        )}
        {tab === "tests" && testsSub === "docs" && <ArchitectureDocsView />}
      </main>
    </div>
  );
}
