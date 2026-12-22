import { useEffect, useState } from "react";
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
import type { ChurnFeatureContribution, RiskCategory } from "../types";

interface CustomerRow {
  id: string;
  name: string;
  industry: string;
  region: string;
  segment: string;
  tenureMonths: number;
  npsScore: number;
  supportTickets90d: number;
  netSpentUsd: number;
  spendTrendPct: number;
  netLtvUsd: number;
  riskProbability: number;
  riskCategory: RiskCategory;
}

interface CustomerDetail {
  profile: CustomerRow & { contractRenewalDate: string; accountManager: string; latePaymentCount12m: number };
  transactions: Array<{ id: string; date: string; amountUsd: number; type: string; status: string; invoiceNumber: string }>;
  spending: { totalSpentUsd: number; totalRefundedUsd: number; netSpentUsd: number; avgMonthlySpendUsd: number; spendTrendPct: number; daysSinceLastTransaction: number };
  ltv: { formula: string; netLtvUsd: number; projectedGrossRevenueUsd: number; projectedGrossProfitUsd: number; totalSupportCostUsd: number };
  risk: { modelVersion: string; riskProbability: number; riskCategory: RiskCategory; contributingFeatures: ChurnFeatureContribution[] };
  ontology: { subjectUri: string; segmentUri: string; riskUri: string; eligiblePolicyIds: string[]; productNames: string[] };
}

function riskTextClass(cat: RiskCategory): string {
  if (cat === "Critical") return "text-red-700";
  if (cat === "High") return "text-amber-700";
  if (cat === "Medium") return "text-slate-700";
  return "text-emerald-700";
}

export function CustomersView() {
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("all");
  const [selectedId, setSelectedId] = useState("C1024");
  const [detail, setDetail] = useState<CustomerDetail | null>(null);

  useEffect(() => {
    fetch("/api/customers")
      .then((r) => r.json())
      .then((d: { customers: CustomerRow[] }) => setRows(d.customers));
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    fetch(`/api/customers/${selectedId}`)
      .then((r) => r.json())
      .then((d: CustomerDetail) => setDetail(d));
  }, [selectedId]);

  const filtered = rows.filter((r) => {
    if (segmentFilter !== "all" && r.segment !== segmentFilter) return false;
    if (
      search.trim() &&
      !`${r.id} ${r.name} ${r.industry}`.toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Synthetic Enterprise Accounts ({filtered.length})</h2>
            <p className="text-xs text-slate-500">Click any account to inspect deterministic LTV, ledger, churn features, and ontology edges.</p>
          </div>
          <div className="flex items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter ID or name..."
              className="border border-slate-200 rounded px-2.5 py-1.5 text-xs text-slate-900 w-36"
            />
            <select
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
              className="border border-slate-200 rounded px-2 py-1.5 text-xs bg-white text-slate-700"
            >
              <option value="all">All Segments</option>
              <option value="Enterprise">Enterprise</option>
              <option value="Strategic Growth">Strategic Growth</option>
              <option value="Mid-Market">Mid-Market</option>
              <option value="SMB">SMB</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-left text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-5 font-medium">Account</th>
                <th className="py-2.5 px-2 font-medium">Segment</th>
                <th className="py-2.5 px-2 font-medium text-right">Net Spent</th>
                <th className="py-2.5 px-2 font-medium text-right">Net LTV</th>
                <th className="py-2.5 px-5 font-medium text-right">Churn Risk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setSelectedId(row.id)}
                  className={`cursor-pointer transition-colors ${
                    selectedId === row.id ? "bg-blue-50/60" : "hover:bg-slate-50"
                  }`}
                >
                  <td className="py-2.5 px-5">
                    <span className="font-mono text-slate-500 mr-2">{row.id}</span>
                    <span className="font-medium text-slate-900">{row.name}</span>
                  </td>
                  <td className="py-2.5 px-2 text-slate-600 whitespace-nowrap">{row.segment}</td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    ${row.netSpentUsd.toLocaleString("en-US")}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                    ${row.netLtvUsd.toLocaleString("en-US")}
                  </td>
                  <td className={`py-2.5 px-5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${riskTextClass(row.riskCategory)}`}>
                    {(row.riskProbability * 100).toFixed(1)}% · {row.riskCategory}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4 h-fit">
        {detail && (
          <>
            <div className="border-b border-slate-100 pb-3">
              <div className="text-xs font-mono text-slate-500">
                {detail.profile.id} · {detail.profile.segment} · {detail.profile.region}
              </div>
              <h3 className="text-base font-semibold text-slate-900 mt-0.5">{detail.profile.name}</h3>
              <div className="text-xs text-slate-500 mt-0.5">
                {detail.profile.industry} · Renewal {detail.profile.contractRenewalDate} · Owner {detail.profile.accountManager}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-slate-500">Net LTV</div>
                <div className="text-base font-mono tabular-nums font-semibold text-slate-900">
                  ${detail.ltv.netLtvUsd.toLocaleString("en-US")}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Churn Probability</div>
                <div className={`text-base font-mono tabular-nums font-semibold ${riskTextClass(detail.risk.riskCategory)}`}>
                  {(detail.risk.riskProbability * 100).toFixed(1)}% ({detail.risk.riskCategory})
                </div>
              </div>
              <div>
                <div className="text-slate-500">Avg Monthly Spend</div>
                <div className="font-mono tabular-nums font-medium text-slate-900">
                  ${detail.spending.avgMonthlySpendUsd.toLocaleString("en-US")}
                </div>
              </div>
              <div>
                <div className="text-slate-500">90d Spend Trend</div>
                <div className={`font-mono tabular-nums font-medium ${detail.spending.spendTrendPct < 0 ? "text-red-700" : "text-emerald-700"}`}>
                  {detail.spending.spendTrendPct >= 0 ? "+" : ""}
                  {detail.spending.spendTrendPct}%
                </div>
              </div>
            </div>

            <div className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded p-2.5 text-slate-600">
              {detail.ltv.formula}
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-800 mb-1">
                Logistic Regression Drivers ({detail.risk.modelVersion})
              </div>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    layout="vertical"
                    data={detail.risk.contributingFeatures}
                    margin={{ top: 2, right: 14, bottom: 2, left: 4 }}
                  >
                    <XAxis type="number" tick={{ fontSize: 10, fill: "#64748b" }} />
                    <YAxis type="category" dataKey="label" width={120} tick={{ fontSize: 10, fill: "#334155" }} />
                    <ReferenceLine x={0} stroke="#cbd5e1" />
                    <Tooltip formatter={(v: unknown) => [`${Number(v).toFixed(3)} log-odds`, "Impact"]} contentStyle={{ fontSize: 11 }} />
                    <Bar dataKey="contributionLogOdds" radius={[0, 3, 3, 0]}>
                      {detail.risk.contributingFeatures.map((f) => (
                        <Cell key={f.feature} fill={f.contributionLogOdds >= 0 ? "#b91c1c" : "#15803d"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="text-xs border-t border-slate-100 pt-3 space-y-1">
              <div className="font-semibold text-slate-800">RDF Ontology Context</div>
              <div className="font-mono text-[11px] text-slate-600">
                Segment: {detail.ontology.segmentUri} · Risk: {detail.ontology.riskUri}
              </div>
              <div className="text-slate-600">
                Eligible Policies: <span className="font-mono text-slate-900">{detail.ontology.eligiblePolicyIds.join(", ") || "None"}</span>
              </div>
              <div className="text-slate-600">
                Products: {detail.ontology.productNames.join(" · ")}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <div className="text-xs font-semibold text-slate-800 mb-2">Recent Invoices (newest 6)</div>
              <table className="w-full text-[11px]">
                <tbody className="divide-y divide-slate-100">
                  {detail.transactions.slice(0, 6).map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-1.5 font-mono text-slate-600">{tx.date}</td>
                      <td className="py-1.5 font-mono text-slate-700">{tx.invoiceNumber}</td>
                      <td className="py-1.5 text-slate-600">{tx.type}</td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-slate-900">
                        ${tx.amountUsd.toLocaleString("en-US")}
                      </td>
                      <td className={`py-1.5 text-right font-medium ${tx.status === "late" || tx.status === "refunded" ? "text-red-700" : "text-slate-600"}`}>
                        {tx.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
