import { useEffect, useState } from "react";
import { Play, RefreshCw } from "lucide-react";
import type { MCPAuditEntry, MCPToolSchema } from "../types";

interface ServerGroup {
  name: "customer-data-mcp" | "enterprise-knowledge-mcp";
  version: string;
  description: string;
  tools: MCPToolSchema[];
}

const DEFAULT_ARGS: Record<string, string> = {
  get_customer_profile: JSON.stringify({ customer_id: "C1024" }, null, 2),
  get_transaction_history: JSON.stringify({ customer_id: "C1024", limit: 8 }, null, 2),
  get_customer_spending: JSON.stringify({ customer_id: "C1024" }, null, 2),
  get_high_risk_customers: JSON.stringify({ min_probability: 0.55 }, null, 2),
  calculate_customer_ltv: JSON.stringify({ customer_id: "C1024" }, null, 2),
  get_customer_segment: JSON.stringify({ customer_id: "C1024" }, null, 2),
  search_company_policies: JSON.stringify({ query: "enterprise churn retention discount", segment: "Enterprise", top_k: 3 }, null, 2),
  retrieve_document: JSON.stringify({ policy_id: "POL-RET-001" }, null, 2),
  search_retention_guidelines: JSON.stringify({ query: "late payment approval", risk_level: "Critical" }, null, 2),
  get_customer_policy: JSON.stringify({ customer_id: "C1024" }, null, 2),
  retrieve_knowledge_context: JSON.stringify({ query: "retention approval threshold", customer_id: "C1024", top_k: 3 }, null, 2),
};

const ALL_SCOPES = ["customer:read", "customer:metrics", "knowledge:read", "policy:read"];

export function McpServersView() {
  const [servers, setServers] = useState<ServerGroup[]>([]);
  const [audit, setAudit] = useState<MCPAuditEntry[]>([]);
  const [selectedTool, setSelectedTool] = useState<MCPToolSchema | null>(null);
  const [argsJson, setArgsJson] = useState(DEFAULT_ARGS.get_customer_profile);
  const [scopes, setScopes] = useState<string[]>([...ALL_SCOPES]);
  const [simTimeout, setSimTimeout] = useState(false);
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState<unknown>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  async function loadAll() {
    const [tRes, aRes] = await Promise.all([
      fetch("/api/mcp/tools"),
      fetch("/api/mcp/audit?limit=50"),
    ]);
    if (tRes.ok) {
      const td = (await tRes.json()) as { servers: ServerGroup[] };
      setServers(td.servers);
      if (!selectedTool && td.servers[0]?.tools[0]) {
        setSelectedTool(td.servers[0].tools[0]);
      }
    }
    if (aRes.ok) {
      const ad = (await aRes.json()) as { entries: MCPAuditEntry[] };
      setAudit(ad.entries);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function pickTool(tool: MCPToolSchema) {
    setSelectedTool(tool);
    setArgsJson(DEFAULT_ARGS[tool.name] ?? "{}");
    setResponse(null);
    setParseError(null);
  }

  function toggleScope(scope: string) {
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  async function invokeTool() {
    if (!selectedTool) return;
    setParseError(null);
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = JSON.parse(argsJson);
    } catch {
      setParseError("Arguments must be valid JSON.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/mcp/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          server: selectedTool.server,
          toolName: selectedTool.name,
          args: parsedArgs,
          scopes,
          simulateTimeout: simTimeout,
        }),
      });
      setResponse(await res.json());
      const aRes = await fetch("/api/mcp/audit?limit=50");
      if (aRes.ok) {
        const ad = (await aRes.json()) as { entries: MCPAuditEntry[] };
        setAudit(ad.entries);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Tool Catalog + Live JSON-RPC Tester */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-6 space-y-4">
          {servers.map((srv) => (
            <div key={srv.name} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-sm font-semibold font-mono text-slate-900">{srv.name}</h2>
                  <span className="text-xs text-slate-500 font-mono">
                    v{srv.version} · {srv.tools.length} tools
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">{srv.description}</p>
              </div>
              <div className="divide-y divide-slate-100">
                {srv.tools.map((tool) => {
                  const isActive = selectedTool?.name === tool.name;
                  return (
                    <button
                      key={tool.name}
                      type="button"
                      onClick={() => pickTool(tool)}
                      className={`w-full text-left px-5 py-3 transition-colors cursor-pointer ${
                        isActive ? "bg-blue-50/60" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-slate-900">
                          {tool.name}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          scope: {tool.requiredScope}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 line-clamp-2">{tool.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>

        <section className="xl:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4 h-fit">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">Interactive JSON-RPC 2.0 Tool Tester</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Uncheck a scope below to verify least-privilege authorization (<code className="font-mono text-slate-700">MCPAuthError -32001</code>).
            </p>
          </div>

          {selectedTool && (
            <>
              <div className="text-xs space-y-1">
                <div className="font-mono font-semibold text-slate-900">
                  {selectedTool.server} / {selectedTool.name}
                </div>
                <div className="text-slate-600">
                  Timeout {selectedTool.timeoutMs} ms · Max retries {selectedTool.maxRetries} · Output: {selectedTool.outputSummary}
                </div>
                <div className="text-[11px] text-slate-500">
                  Failure modes: {selectedTool.failureCases.join(" · ")}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-700">Caller RBAC Scopes</div>
                <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-700">
                  {ALL_SCOPES.map((sc) => (
                    <label key={sc} className="inline-flex items-center gap-1.5 cursor-pointer font-mono text-[11px]">
                      <input
                        type="checkbox"
                        checked={scopes.includes(sc)}
                        onChange={() => toggleScope(sc)}
                        className="rounded border-slate-300 text-blue-700"
                      />
                      {sc}
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">Arguments (Zod-validated JSON)</span>
                  <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simTimeout}
                      onChange={(e) => setSimTimeout(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    Inject timeout fault
                  </label>
                </div>
                <textarea
                  value={argsJson}
                  onChange={(e) => setArgsJson(e.target.value)}
                  rows={5}
                  className="w-full font-mono text-xs border border-slate-300 rounded-md p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
                {parseError && <div className="text-xs text-red-700">{parseError}</div>}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={invokeTool}
                className="px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-medium rounded-md inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                {busy ? "Invoking..." : "Invoke MCP Tool"}
              </button>

              {response !== null && (
                <div>
                  <div className="text-xs font-medium text-slate-600 mb-1">JSON-RPC Response Envelope</div>
                  <pre className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-md p-3 overflow-x-auto max-h-72 text-slate-800">
                    {JSON.stringify(response, null, 2)}
                  </pre>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Immutable Audit Log */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Immutable Tool Audit Trail</h3>
            <p className="text-xs text-slate-500">Every MCP invocation logged with actor, scopes, latency, retries, and error classification.</p>
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-left text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-5 font-medium">Audit ID</th>
                <th className="py-2.5 px-3 font-medium">Server</th>
                <th className="py-2.5 px-3 font-medium">Tool</th>
                <th className="py-2.5 px-3 font-medium">Actor</th>
                <th className="py-2.5 px-3 font-medium text-right">Retries</th>
                <th className="py-2.5 px-3 font-medium text-right">Latency</th>
                <th className="py-2.5 px-5 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {audit.map((row) => (
                <tr key={row.auditId} className="hover:bg-slate-50">
                  <td className="py-2 px-5 font-mono text-slate-500 whitespace-nowrap">{row.auditId}</td>
                  <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">{row.server}</td>
                  <td className="py-2 px-3 font-mono font-medium text-slate-900 whitespace-nowrap">{row.toolName}</td>
                  <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{row.actor}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">{row.retries}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">{row.latencyMs.toFixed(2)} ms</td>
                  <td className={`py-2 px-5 text-right font-semibold whitespace-nowrap ${row.status === "success" ? "text-emerald-700" : "text-red-700"}`}>
                    {row.status === "success" ? "Success" : row.errorType ?? "Error"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
