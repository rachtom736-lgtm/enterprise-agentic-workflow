import { useEffect, useState } from "react";

interface DocsPayload {
  runtimeNote: string;
  syntheticDataNotice: string;
  phases: Array<{ phase: string; title: string; components: string; designDecision: string }>;
  decisionLog: Array<{ id: string; topic: string; choice: string; rationale: string; status: string }>;
  troubleshooting: Array<{ symptom: string; cause: string; resolution: string }>;
  pythonReference: {
    langgraphSkeleton: string;
    githubActionsYaml: string;
    dockerComposeYaml: string;
    mcpToolPython: string;
  };
}

export function ArchitectureDocsView() {
  const [docs, setDocs] = useState<DocsPayload | null>(null);
  const [codeTab, setCodeTab] = useState<"langgraph" | "mcp" | "ci" | "docker">("langgraph");

  useEffect(() => {
    fetch("/api/docs")
      .then((r) => r.json())
      .then((d: DocsPayload) => setDocs(d));
  }, []);

  if (!docs) {
    return <div className="text-sm text-slate-500 p-6">Loading architecture documentation...</div>;
  }

  const codeMap = {
    langgraph: { label: "LangGraph StateGraph (Python)", content: docs.pythonReference.langgraphSkeleton },
    mcp: { label: "FastMCP Tool Wrapper (Python)", content: docs.pythonReference.mcpToolPython },
    ci: { label: "GitHub Actions CI Gate (YAML)", content: docs.pythonReference.githubActionsYaml },
    docker: { label: "Docker Compose Topology (YAML)", content: docs.pythonReference.dockerComposeYaml },
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
        <h2 className="text-base font-semibold text-slate-900">Architecture & Runtime Disclosure</h2>
        <p className="text-xs text-slate-700 leading-relaxed">{docs.runtimeNote}</p>
        <p className="text-xs text-slate-500 leading-relaxed pt-1">{docs.syntheticDataNotice}</p>
      </section>

      {/* Phases 1–8 */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Incremental Engineering Phases (1–8)
        </div>
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-left text-slate-500 border-b border-slate-200">
            <tr>
              <th className="py-2.5 px-5 font-medium">Phase</th>
              <th className="py-2.5 px-3 font-medium">Scope</th>
              <th className="py-2.5 px-5 font-medium">Key Design Decision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {docs.phases.map((p) => (
              <tr key={p.phase} className="align-top">
                <td className="py-3 px-5 font-mono text-slate-600 whitespace-nowrap">{p.phase}</td>
                <td className="py-3 px-3">
                  <div className="font-semibold text-slate-900">{p.title}</div>
                  <div className="text-slate-600 mt-0.5">{p.components}</div>
                </td>
                <td className="py-3 px-5 text-slate-600 max-w-md">{p.designDecision}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Decision Log */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Architectural Decision Log (RAG vs. Prompt vs. Ontology)
        </div>
        <div className="divide-y divide-slate-100">
          {docs.decisionLog.map((d) => (
            <div key={d.id} className="px-5 py-4 space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <div className="font-semibold text-slate-900">
                  <span className="font-mono text-slate-400 mr-2">{d.id}</span>
                  {d.topic} — <span className="text-blue-700 font-medium">{d.choice}</span>
                </div>
                <span className={`font-semibold ${d.status === "Accepted" ? "text-emerald-700" : "text-amber-700"}`}>
                  {d.status}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{d.rationale}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Companion Python / CI / Docker Blueprints */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Companion Python 3.12+ Production Blueprints</h3>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(["langgraph", "mcp", "ci", "docker"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setCodeTab(tab)}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  codeTab === tab ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                }`}
              >
                {tab === "langgraph" ? "LangGraph" : tab === "mcp" ? "FastMCP" : tab === "ci" ? "GitHub Actions" : "Docker"}
              </button>
            ))}
          </div>
        </div>
        <div className="text-xs text-slate-500">{codeMap[codeTab].label}</div>
        <pre className="text-[11px] font-mono bg-slate-900 text-slate-100 rounded-md p-4 overflow-x-auto leading-relaxed">
          {codeMap[codeTab].content}
        </pre>
      </section>

      {/* Troubleshooting */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Troubleshooting Guide
        </div>
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-left text-slate-500 border-b border-slate-200">
            <tr>
              <th className="py-2.5 px-5 font-medium">Symptom</th>
              <th className="py-2.5 px-3 font-medium">Root Cause</th>
              <th className="py-2.5 px-5 font-medium">Resolution</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {docs.troubleshooting.map((t, i) => (
              <tr key={i} className="align-top">
                <td className="py-3 px-5 font-mono text-red-700">{t.symptom}</td>
                <td className="py-3 px-3 text-slate-700">{t.cause}</td>
                <td className="py-3 px-5 text-slate-600">{t.resolution}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
