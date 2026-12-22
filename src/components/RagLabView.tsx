import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface BenchmarkResult {
  k: number;
  chunkingStrategy: string;
  chunkCount: number;
  models: Array<{
    id: string;
    label: string;
    description: string;
    recallAtK: number;
    precisionAtK: number;
    mrr: number;
    avgLatencyMs: number;
    perQuery: Array<{
      queryId: string;
      query: string;
      relevantDocIds: string[];
      retrievedDocIds: string[];
      hitAtK: boolean;
      reciprocalRank: number;
      latencyMs: number;
    }>;
  }>;
}

interface SearchHit {
  chunk: { chunkId: string; docId: string; title: string; category: string; section: string; text: string; tokenCount: number };
  score: number;
  matchedTerms: string[];
  rank: number;
}

export function RagLabView() {
  const [chunking, setChunking] = useState<"section_aware" | "fixed_220" | "fixed_380">("section_aware");
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);
  const [query, setQuery] = useState("enterprise critical risk discount executive approval late payment");
  const [strategy, setStrategy] = useState<"bm25_hybrid" | "tfidf_cosine">("bm25_hybrid");
  const [segment, setSegment] = useState("");
  const [riskLevel, setRiskLevel] = useState("");
  const [minScore, setMinScore] = useState(0.08);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchMeta, setSearchMeta] = useState<{ latencyMs: number; totalChunks: number } | null>(null);

  useEffect(() => {
    fetch(`/api/rag/benchmark?chunking=${chunking}&k=3`)
      .then((r) => r.json())
      .then((data) => setBenchmark(data as BenchmarkResult));
  }, [chunking]);

  async function runSearch() {
    const res = await fetch("/api/rag/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        chunkingStrategy: chunking,
        retrievalStrategy: strategy,
        topK: 5,
        minScore,
        segment: segment || undefined,
        riskLevel: riskLevel || undefined,
      }),
    });
    const data = await res.json();
    setHits(data.hits ?? []);
    setSearchMeta({ latencyMs: data.latencyMs ?? 0, totalChunks: data.totalChunks ?? 0 });
  }

  useEffect(() => {
    runSearch();
  }, [chunking, strategy]);

  const chartData = benchmark
    ? [
        {
          metric: `Recall@${benchmark.k}`,
          "TF-IDF Cosine": Number((benchmark.models[0].recallAtK * 100).toFixed(1)),
          "BM25 + Bigram": Number((benchmark.models[1].recallAtK * 100).toFixed(1)),
        },
        {
          metric: `Precision@${benchmark.k}`,
          "TF-IDF Cosine": Number((benchmark.models[0].precisionAtK * 100).toFixed(1)),
          "BM25 + Bigram": Number((benchmark.models[1].precisionAtK * 100).toFixed(1)),
        },
        {
          metric: "MRR",
          "TF-IDF Cosine": Number((benchmark.models[0].mrr * 100).toFixed(1)),
          "BM25 + Bigram": Number((benchmark.models[1].mrr * 100).toFixed(1)),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Benchmark Comparison */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Retrieval & Embedding Strategy Benchmark</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compares two deterministic retrieval encoders across 10 labeled policy queries using Recall@3, Precision@3, MRR, and latency.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(["section_aware", "fixed_220", "fixed_380"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setChunking(mode)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                  chunking === mode ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {mode === "section_aware" ? "Section-Aware" : mode === "fixed_220" ? "Fixed 220 ch" : "Fixed 380 ch"}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="metric" tick={{ fontSize: 12, fill: "#334155" }} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: "#64748b" }} />
                <Tooltip formatter={(v: unknown) => `${v}%`} contentStyle={{ fontSize: 12, borderColor: "#e2e8f0" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="TF-IDF Cosine" fill="#64748b" radius={[3, 3, 0, 0]} />
                <Bar dataKey="BM25 + Bigram" fill="#1d4ed8" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="lg:col-span-5 divide-y divide-slate-100 text-xs">
            {benchmark?.models.map((m) => (
              <div key={m.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                <div className="font-semibold text-slate-900">{m.label}</div>
                <p className="text-slate-500">{m.description}</p>
                <div className="grid grid-cols-4 gap-2 pt-1 font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] text-slate-400">Recall@3</div>
                    <div className="font-semibold text-slate-900">{(m.recallAtK * 100).toFixed(1)}%</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Prec@3</div>
                    <div className="font-semibold text-slate-900">{(m.precisionAtK * 100).toFixed(1)}%</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">MRR</div>
                    <div className="font-semibold text-slate-900">{m.mrr.toFixed(3)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Latency</div>
                    <div className="font-semibold text-slate-900">{m.avgLatencyMs.toFixed(2)} ms</div>
                  </div>
                </div>
              </div>
            ))}
            {benchmark && (
              <div className="pt-3 text-[11px] text-slate-500">
                Active corpus: <span className="font-mono text-slate-700">{benchmark.chunkCount} chunks</span> across 8 policy documents using <span className="font-mono text-slate-700">{benchmark.chunkingStrategy}</span>.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Interactive Semantic Search Tester */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Semantic Search & Metadata Filtering</h3>
          {searchMeta && (
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {hits.length} hits · {searchMeta.totalChunks} indexed chunks · {searchMeta.latencyMs.toFixed(2)} ms
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runSearch()}
            placeholder="Search enterprise policy corpus..."
            className="lg:col-span-5 border border-slate-300 rounded-md px-3 py-2 text-xs text-slate-900"
          />
          <select
            value={strategy}
            onChange={(e) => setStrategy(e.target.value as "bm25_hybrid" | "tfidf_cosine")}
            className="lg:col-span-2 border border-slate-300 rounded-md px-2.5 py-2 text-xs bg-white text-slate-800"
          >
            <option value="bm25_hybrid">BM25 + Bigram</option>
            <option value="tfidf_cosine">TF-IDF Cosine</option>
          </select>
          <select
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            className="lg:col-span-2 border border-slate-300 rounded-md px-2.5 py-2 text-xs bg-white text-slate-800"
          >
            <option value="">All Segments</option>
            <option value="Enterprise">Enterprise</option>
            <option value="Strategic Growth">Strategic Growth</option>
            <option value="Mid-Market">Mid-Market</option>
            <option value="SMB">SMB</option>
          </select>
          <select
            value={riskLevel}
            onChange={(e) => setRiskLevel(e.target.value)}
            className="lg:col-span-1 border border-slate-300 rounded-md px-2 py-2 text-xs bg-white text-slate-800"
          >
            <option value="">Risk</option>
            <option value="Low">Low</option>
            <option value="Medium">Med</option>
            <option value="High">High</option>
            <option value="Critical">Crit</option>
          </select>
          <button
            type="button"
            onClick={runSearch}
            className="lg:col-span-2 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" /> Search
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span>Relevance threshold (<code className="font-mono text-slate-800">minScore</code>):</span>
          <input
            type="range"
            min={0}
            max={0.6}
            step={0.02}
            value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
            className="w-40"
          />
          <span className="font-mono tabular-nums font-medium text-slate-900">{minScore.toFixed(2)}</span>
        </div>

        <div className="divide-y divide-slate-100">
          {hits.length === 0 ? (
            <div className="py-6 text-xs text-slate-500 text-center">
              No chunks cleared the relevance threshold. Lower <code className="font-mono">minScore</code> or broaden metadata filters.
            </div>
          ) : (
            hits.map((hit) => (
              <div key={hit.chunk.chunkId} className="py-3.5 space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <div className="font-semibold text-slate-900">
                    <span className="font-mono text-slate-400 mr-2">#{hit.rank}</span>
                    {hit.chunk.title}
                    <span className="font-normal text-slate-500"> · {hit.chunk.section}</span>
                  </div>
                  <div className="font-mono tabular-nums text-slate-600">
                    {hit.chunk.chunkId} · score {hit.score.toFixed(3)} · {hit.chunk.tokenCount} tok
                  </div>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{hit.chunk.text}</p>
                <div className="text-[11px] text-slate-500">
                  Matched terms: {hit.matchedTerms.join(", ") || "—"}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
