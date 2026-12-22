import { POLICY_DOCUMENTS } from "../data/enterpriseStore.ts";
import type {
  ChunkingStrategyId,
  CustomerSegmentName,
  DocumentChunk,
  PolicyDocument,
  RetrievalHit,
  RetrievalStrategyId,
  RiskCategory,
} from "../data/types.ts";

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "all", "can", "any", "into", "when",
  "who", "will", "may", "must", "than", "then", "also", "such", "their", "our",
  "its", "they", "them", "been", "only", "over", "under", "within", "without",
  "per", "each", "more", "most", "less", "being", "about", "after", "before",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9%\-\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function tokenizeWithBigrams(text: string): string[] {
  const tokens = tokenize(text);
  const bigrams: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return [...tokens, ...bigrams];
}

function buildMetadata(doc: PolicyDocument): DocumentChunk["metadata"] {
  return {
    eligibleSegments: doc.eligibleSegments,
    eligibleRiskLevels: doc.eligibleRiskLevels,
    effectiveDate: doc.effectiveDate,
    requiresHumanApproval: doc.requiresHumanApproval,
    maxDiscountPct: doc.maxDiscountPct,
    version: doc.version,
  };
}

export function chunkPolicies(strategy: ChunkingStrategyId = "section_aware"): DocumentChunk[] {
  const chunks: DocumentChunk[] = [];

  for (const doc of POLICY_DOCUMENTS) {
    if (strategy === "section_aware") {
      const sections = doc.content
        .split(/\n(?=##\s)/)
        .map((s) => s.trim())
        .filter(Boolean);

      sections.forEach((rawSection, idx) => {
        const lines = rawSection.split("\n");
        const sectionTitle = lines[0].startsWith("##")
          ? lines[0].replace(/^##\s*/, "").trim()
          : `Section ${idx + 1}`;
        const bodyText = lines[0].startsWith("##")
          ? lines.slice(1).join(" ").trim()
          : rawSection;

        const fullText = `${doc.title} — ${sectionTitle}: ${bodyText}`;
        chunks.push({
          chunkId: `${doc.id}#s${idx + 1}`,
          docId: doc.id,
          title: doc.title,
          category: doc.category,
          section: sectionTitle,
          text: fullText,
          tokenCount: tokenize(fullText).length,
          metadata: buildMetadata(doc),
        });
      });
    } else {
      const windowSize = strategy === "fixed_220" ? 220 : 380;
      const overlap = 45;
      const cleaned = doc.content.replace(/##\s*/g, "").replace(/\s+/g, " ").trim();
      let cursor = 0;
      let part = 1;
      while (cursor < cleaned.length) {
        const slice = cleaned.slice(cursor, cursor + windowSize);
        const fullText = `${doc.title}: ${slice}`;
        chunks.push({
          chunkId: `${doc.id}#c${part}`,
          docId: doc.id,
          title: doc.title,
          category: doc.category,
          section: `Window ${part}`,
          text: fullText,
          tokenCount: tokenize(fullText).length,
          metadata: buildMetadata(doc),
        });
        if (cursor + windowSize >= cleaned.length) break;
        cursor += windowSize - overlap;
        part++;
      }
    }
  }

  return chunks;
}

interface SearchFilters {
  segment?: CustomerSegmentName;
  riskLevel?: RiskCategory;
  category?: string;
}

class RagIndex {
  private strategy: ChunkingStrategyId;
  private chunks: DocumentChunk[];
  private docFreq: Map<string, number> = new Map();
  private avgDocLen = 0;

  constructor(strategy: ChunkingStrategyId = "section_aware") {
    this.strategy = strategy;
    this.chunks = chunkPolicies(strategy);
    this.buildStats();
  }

  private buildStats() {
    this.docFreq.clear();
    let totalLen = 0;
    for (const chunk of this.chunks) {
      const tokens = tokenizeWithBigrams(chunk.text);
      totalLen += tokens.length;
      const unique = new Set(tokens);
      for (const tok of unique) {
        this.docFreq.set(tok, (this.docFreq.get(tok) ?? 0) + 1);
      }
    }
    this.avgDocLen = totalLen / Math.max(1, this.chunks.length);
  }

  getChunks(): DocumentChunk[] {
    return this.chunks;
  }

  search(
    query: string,
    options: {
      topK?: number;
      minScore?: number;
      strategy?: RetrievalStrategyId;
      filters?: SearchFilters;
    } = {}
  ): { hits: RetrievalHit[]; latencyMs: number; corpusSize: number } {
    const start = performance.now();
    const topK = options.topK ?? 5;
    const minScore = options.minScore ?? 0.08;
    const retrievalStrategy = options.strategy ?? "bm25_hybrid";
    const filters = options.filters ?? {};

    const candidates = this.chunks.filter((chunk) => {
      if (filters.segment && !chunk.metadata.eligibleSegments.includes(filters.segment)) {
        return false;
      }
      if (filters.riskLevel && !chunk.metadata.eligibleRiskLevels.includes(filters.riskLevel)) {
        return false;
      }
      if (filters.category && chunk.category !== filters.category) {
        return false;
      }
      return true;
    });

    const N = Math.max(1, this.chunks.length);
    const qTokens =
      retrievalStrategy === "bm25_hybrid"
        ? tokenizeWithBigrams(query)
        : tokenize(query);

    const rawScored: Array<{ chunk: DocumentChunk; rawScore: number; matched: string[] }> = [];

    for (const chunk of candidates) {
      const dTokens =
        retrievalStrategy === "bm25_hybrid"
          ? tokenizeWithBigrams(chunk.text)
          : tokenize(chunk.text);

      const tfMap = new Map<string, number>();
      for (const t of dTokens) tfMap.set(t, (tfMap.get(t) ?? 0) + 1);

      const matched = new Set<string>();
      let score = 0;

      if (retrievalStrategy === "tfidf_cosine") {
        // Sublinear TF-IDF cosine approximation
        let qNorm = 0;
        let dNorm = 0;
        const qSet = new Map<string, number>();
        for (const qt of qTokens) qSet.set(qt, (qSet.get(qt) ?? 0) + 1);

        for (const [term, dCount] of tfMap.entries()) {
          const df = this.docFreq.get(term) ?? 1;
          const idf = Math.log(1 + N / df);
          const w = (1 + Math.log(dCount)) * idf;
          dNorm += w * w;
        }
        for (const [qt, qCount] of qSet.entries()) {
          const df = this.docFreq.get(qt) ?? 1;
          const idf = Math.log(1 + N / df);
          const qw = (1 + Math.log(qCount)) * idf;
          qNorm += qw * qw;
          const dCount = tfMap.get(qt) ?? 0;
          if (dCount > 0) {
            const dw = (1 + Math.log(dCount)) * idf;
            score += qw * dw;
            matched.add(qt);
          }
        }
        const denom = Math.sqrt(qNorm) * Math.sqrt(dNorm);
        score = denom > 0 ? score / denom : 0;
      } else {
        // BM25 + Bigram Concept boost + Title Match Signal
        const k1 = 1.4;
        const b = 0.72;
        const dl = dTokens.length || 1;
        const titleLower = chunk.title.toLowerCase();

        let rawBm25 = 0;
        for (const qt of new Set(qTokens)) {
          const df = this.docFreq.get(qt) ?? 0.5;
          const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
          const tf = tfMap.get(qt) ?? 0;
          if (tf > 0) {
            const denom = tf + k1 * (1 - b + (b * dl) / this.avgDocLen);
            const boost = qt.includes("_") ? 1.45 : titleLower.includes(qt) ? 1.25 : 1.0;
            rawBm25 += idf * ((tf * (k1 + 1)) / denom) * boost;
            if (!qt.includes("_")) matched.add(qt);
          }
        }
        // Normalize BM25 score into 0..1 band for threshold comparability
        score = rawBm25 > 0 ? 1 - Math.exp(-rawBm25 / 6.5) : 0;
      }

      if (score >= minScore) {
        rawScored.push({ chunk, rawScore: score, matched: Array.from(matched) });
      }
    }

    rawScored.sort((a, b) => b.rawScore - a.rawScore);

    const hits: RetrievalHit[] = rawScored.slice(0, topK).map((entry, idx) => ({
      chunk: entry.chunk,
      score: Math.round(entry.rawScore * 1000) / 1000,
      strategy: retrievalStrategy,
      matchedTerms: entry.matched,
      rank: idx + 1,
    }));

    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    return { hits, latencyMs, corpusSize: candidates.length };
  }
}

const defaultIndexCache = new Map<ChunkingStrategyId, RagIndex>();

export function getRagIndex(strategy: ChunkingStrategyId = "section_aware"): RagIndex {
  const existing = defaultIndexCache.get(strategy);
  if (existing) return existing;
  const created = new RagIndex(strategy);
  defaultIndexCache.set(strategy, created);
  return created;
}

export interface BenchmarkQuery {
  id: string;
  query: string;
  relevantDocIds: string[];
  filters?: SearchFilters;
}

export const RAG_BENCHMARK_QUERIES: BenchmarkQuery[] = [
  { id: "RQ-1", query: "enterprise critical churn discount executive sponsor approval", relevantDocIds: ["POL-RET-001"] },
  { id: "RQ-2", query: "strategic growth pricing lock onboarding waived", relevantDocIds: ["POL-RET-002"] },
  { id: "RQ-3", query: "SMB mid-market automated retention cap 10% tier downgrade", relevantDocIds: ["POL-RET-003"] },
  { id: "RQ-4", query: "high support tickets SLA credit post-mortem P1 incident", relevantDocIds: ["POL-RET-004"] },
  { id: "RQ-5", query: "late payments arrears installment plan controller approval", relevantDocIds: ["POL-RET-005"] },
  { id: "RQ-6", query: "low risk healthy account expansion multi-year cross-sell", relevantDocIds: ["POL-RET-006"] },
  { id: "RQ-7", query: "fabricate missing tool evidence grounding citation rule", relevantDocIds: ["POL-GOV-007"] },
  { id: "RQ-8", query: "discount stacking deal desk approval threshold tiers", relevantDocIds: ["POL-GOV-008"] },
  { id: "RQ-9", query: "maximum discount enterprise high risk renewal offer", relevantDocIds: ["POL-RET-001", "POL-GOV-008"] },
  { id: "RQ-10", query: "refund restriction overdue invoice collections de-escalation", relevantDocIds: ["POL-RET-005"] },
];

export interface EmbeddingComparisonResult {
  k: number;
  chunkingStrategy: ChunkingStrategyId;
  chunkCount: number;
  models: Array<{
    id: RetrievalStrategyId;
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

export function runRagBenchmark(
  chunkingStrategy: ChunkingStrategyId = "section_aware",
  k = 3
): EmbeddingComparisonResult {
  const index = getRagIndex(chunkingStrategy);
  const strategies: Array<{ id: RetrievalStrategyId; label: string; description: string }> = [
    {
      id: "tfidf_cosine",
      label: "TF-IDF Sublinear Cosine",
      description: "Dense-normalized lexical baseline using sublinear term frequency and inverse document frequency weighting.",
    },
    {
      id: "bm25_hybrid",
      label: "BM25 + Bigram Concept Hybrid",
      description: "Okapi BM25 ranking combined with bigram phrase signals, title boosting, and metadata filtering.",
    },
  ];

  const models = strategies.map((strat) => {
    let recallSum = 0;
    let precisionSum = 0;
    let mrrSum = 0;
    let latencySum = 0;

    const perQuery = RAG_BENCHMARK_QUERIES.map((bq) => {
      const { hits, latencyMs } = index.search(bq.query, {
        topK: k,
        minScore: 0.04,
        strategy: strat.id,
        filters: bq.filters,
      });

      // Deduplicate docIds while preserving rank order
      const uniqueDocs: string[] = [];
      for (const h of hits) {
        if (!uniqueDocs.includes(h.chunk.docId)) uniqueDocs.push(h.chunk.docId);
      }

      const relevantSet = new Set(bq.relevantDocIds);
      const matchedCount = uniqueDocs.filter((d) => relevantSet.has(d)).length;
      const recall = matchedCount / relevantSet.size;
      const precision = uniqueDocs.length > 0 ? matchedCount / uniqueDocs.length : 0;

      const firstRelevantIdx = uniqueDocs.findIndex((d) => relevantSet.has(d));
      const rr = firstRelevantIdx >= 0 ? 1 / (firstRelevantIdx + 1) : 0;

      recallSum += recall;
      precisionSum += precision;
      mrrSum += rr;
      latencySum += latencyMs;

      return {
        queryId: bq.id,
        query: bq.query,
        relevantDocIds: bq.relevantDocIds,
        retrievedDocIds: uniqueDocs,
        hitAtK: firstRelevantIdx >= 0,
        reciprocalRank: Math.round(rr * 1000) / 1000,
        latencyMs,
      };
    });

    const n = RAG_BENCHMARK_QUERIES.length;
    return {
      id: strat.id,
      label: strat.label,
      description: strat.description,
      recallAtK: Math.round((recallSum / n) * 1000) / 1000,
      precisionAtK: Math.round((precisionSum / n) * 1000) / 1000,
      mrr: Math.round((mrrSum / n) * 1000) / 1000,
      avgLatencyMs: Math.round((latencySum / n) * 100) / 100,
      perQuery,
    };
  });

  return {
    k,
    chunkingStrategy,
    chunkCount: index.getChunks().length,
    models,
  };
}
