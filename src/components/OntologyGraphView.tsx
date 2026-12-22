import { useEffect, useState } from "react";
import { Play } from "lucide-react";

interface OntologySummary {
  stats: {
    totalTriples: number;
    namespace: string;
    classCounts: Record<string, number>;
  };
  validation: {
    valid: boolean;
    issues: Array<{ severity: string; rule: string; subject: string; message: string }>;
  };
  turtleSample: string;
  presets: Array<{ id: string; title: string; description: string; query: string }>;
}

interface SparqlResponse {
  variables: string[];
  rows: Array<Record<string, string>>;
  executionMs: number;
  error?: string;
}

export function OntologyGraphView() {
  const [summary, setSummary] = useState<OntologySummary | null>(null);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SparqlResponse | null>(null);
  const [showTurtle, setShowTurtle] = useState(false);

  useEffect(() => {
    fetch("/api/ontology/summary")
      .then((r) => r.json())
      .then((data: OntologySummary) => {
        setSummary(data);
        if (data.presets[0]) {
          setQuery(data.presets[0].query);
          runQuery(data.presets[0].query);
        }
      });
  }, []);

  async function runQuery(sparqlText = query) {
    const res = await fetch("/api/ontology/sparql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: sparqlText }),
    });
    setResult((await res.json()) as SparqlResponse);
  }

  return (
    <div className="space-y-6">
      {/* Schema Topology Diagram + Validation */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">RDF/OWL Customer Knowledge Graph</h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono">{summary?.stats.namespace}</p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {summary?.stats.totalTriples ?? 0} triples
            </span>
          </div>

          <div className="border border-slate-100 rounded-md bg-slate-50/70 p-3 overflow-x-auto">
            <svg viewBox="0 0 760 215" className="w-full min-w-[600px] h-auto">
              {/* Edges */}
              <g stroke="#94a3b8" strokeWidth="1.5" fill="none">
                <line x1="150" y1="108" x2="290" y2="48" />
                <line x1="150" y1="108" x2="290" y2="108" />
                <line x1="150" y1="108" x2="290" y2="170" />
                <line x1="430" y1="108" x2="565" y2="62" />
                <line x1="430" y1="108" x2="565" y2="152" />
                <line x1="150" y1="108" x2="565" y2="152" strokeDasharray="4 4" stroke="#cbd5e1" />
              </g>
              {/* Edge Labels */}
              <g fontSize="9.5" fill="#475569" fontFamily="IBM Plex Mono, monospace" textAnchor="middle">
                <text x="210" y="66">HAS_TRANSACTION</text>
                <text x="218" y="102">PURCHASED_PRODUCT</text>
                <text x="214" y="152">BELONGS_TO_SEGMENT</text>
                <text x="498" y="75">HAS_RISK_LEVEL</text>
                <text x="500" y="140">ELIGIBLE_FOR_POLICY</text>
              </g>
              {/* Nodes */}
              {[
                { x: 20, y: 84, label: "Customer", count: summary?.stats.classCounts.Customer ?? 0 },
                { x: 290, y: 24, label: "Transaction", count: summary?.stats.classCounts.Transaction ?? 0 },
                { x: 290, y: 84, label: "Product", count: summary?.stats.classCounts.Product ?? 0 },
                { x: 290, y: 146, label: "CustomerSegment", count: summary?.stats.classCounts.CustomerSegment ?? 0 },
                { x: 565, y: 38, label: "RiskCategory", count: summary?.stats.classCounts.RiskCategory ?? 0 },
                { x: 565, y: 128, label: "RetentionPolicy", count: summary?.stats.classCounts.RetentionPolicy ?? 0 },
              ].map((n) => (
                <g key={n.label}>
                  <rect
                    x={n.x}
                    y={n.y}
                    width="145"
                    height="48"
                    rx="6"
                    fill="#ffffff"
                    stroke={n.label === "Customer" ? "#1d4ed8" : "#cbd5e1"}
                    strokeWidth={n.label === "Customer" ? 2 : 1.25}
                  />
                  <text
                    x={n.x + 72.5}
                    y={n.y + 21}
                    textAnchor="middle"
                    fontSize="11.5"
                    fontWeight="600"
                    fill="#0f172a"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {n.label}
                  </text>
                  <text
                    x={n.x + 72.5}
                    y={n.y + 37}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#64748b"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {n.count} instances
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </section>

        <section className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
            Ontology Validation Report
          </h3>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600">Cardinality & Range Status</span>
              <span className={`font-semibold ${summary?.validation.valid ? "text-emerald-700" : "text-red-700"}`}>
                {summary?.validation.valid ? "Valid" : "Invalid"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Validation Issues</span>
              <span className="font-mono tabular-nums text-slate-900">{summary?.validation.issues.length ?? 0}</span>
            </div>
            <p className="text-slate-500 pt-2 leading-relaxed">
              Verified every Customer has exactly 1 segment edge, 1 risk-level edge, mapped policy eligibility, and valid Transaction range typing.
            </p>
            <button
              type="button"
              onClick={() => setShowTurtle((s) => !s)}
              className="mt-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded cursor-pointer"
            >
              {showTurtle ? "Hide Turtle (.ttl)" : "Inspect Turtle (.ttl)"}
            </button>
          </div>
        </section>
      </div>

      {showTurtle && summary && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
          <div className="text-xs font-semibold text-slate-900">Turtle Serialization Sample (first 60 triples)</div>
          <pre className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded p-3 overflow-x-auto max-h-64 text-slate-800">
            {summary.turtleSample}
          </pre>
        </section>
      )}

      {/* SPARQL Query Console */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Interactive SPARQL Console</h3>
          <div className="flex flex-wrap gap-2">
            {summary?.presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setQuery(p.query);
                  runQuery(p.query);
                }}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded cursor-pointer"
              >
                {p.title}
              </button>
            ))}
          </div>
        </div>

        <textarea
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          rows={9}
          className="w-full font-mono text-xs border border-slate-300 rounded-md p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
        />

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => runQuery()}
            className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-md inline-flex items-center gap-2 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> Execute SPARQL
          </button>
          {result && !result.error && (
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {result.rows.length} rows · {result.executionMs.toFixed(2)} ms
            </span>
          )}
        </div>

        {result?.error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded text-xs font-mono text-red-700">
            {result.error}
          </div>
        )}

        {result && !result.error && result.rows.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-md">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-left text-slate-500 border-b border-slate-200">
                <tr>
                  {result.variables.map((v) => (
                    <th key={v} className="py-2 px-3 font-mono font-medium">?{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {result.variables.map((v) => (
                      <td key={v} className="py-2 px-3 font-mono text-slate-800 whitespace-nowrap">
                        {row[v]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
