import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { z } from "zod";
import { createServer as createViteServer } from "vite";
import {
  calculateCustomerLtv,
  computeCustomerSpending,
  CUSTOMERS,
  getCustomerById,
  getSegmentInfo,
  getTransactionsForCustomer,
  POLICY_DOCUMENTS,
  PRODUCTS,
  REFERENCE_DATE_ISO,
} from "./server/data/enterpriseStore.ts";
import { ARCHITECTURE_DOCS } from "./server/data/architectureDocs.ts";
import { getHighRiskCustomers, predictChurnRisk } from "./server/ml/churnModel.ts";
import { getRagIndex, runRagBenchmark } from "./server/rag/ragEngine.ts";
import { knowledgeGraph, PRESET_SPARQL_QUERIES } from "./server/ontology/knowledgeGraph.ts";
import { callMcpTool, getAuditLog } from "./server/mcp/mcpProtocol.ts";
import { CUSTOMER_DATA_TOOLS, customerDataMcpServer } from "./server/mcp/customerDataServer.ts";
import { enterpriseKnowledgeMcpServer, KNOWLEDGE_TOOLS } from "./server/mcp/knowledgeServer.ts";
import {
  decideHumanReview,
  executeWorkflow,
  getWorkflowHistory,
  getWorkflowRun,
  seedInitialWorkflows,
} from "./server/graph/workflowEngine.ts";
import {
  getEvaluationHistory,
  getLatestEvaluationReport,
  REGRESSION_THRESHOLDS,
  runGoldenEvaluation,
} from "./server/eval/evalRunner.ts";
import { GOLDEN_DATASET } from "./server/eval/goldenDataset.ts";
import type { ChunkingStrategyId, RetrievalStrategyId } from "./server/data/types.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  // Seed initial workflow traces and golden evaluation report on startup
  await seedInitialWorkflows();
  await runGoldenEvaluation();

  // --- Overview ---
  app.get("/api/overview", (_req, res) => {
    const history = getWorkflowHistory(50);
    const latestEval = getLatestEvaluationReport();
    const audit = getAuditLog(300);
    const ontoStats = knowledgeGraph.getStats();
    const highRisk = getHighRiskCustomers(0.55);

    res.json({
      referenceDate: REFERENCE_DATE_ISO,
      counts: {
        customers: CUSTOMERS.length,
        products: PRODUCTS.length,
        policies: POLICY_DOCUMENTS.length,
        mcpTools: CUSTOMER_DATA_TOOLS.length + KNOWLEDGE_TOOLS.length,
        mcpServers: 2,
        rdfTriples: ontoStats.totalTriples,
        goldenCases: GOLDEN_DATASET.length,
        workflowRuns: history.length,
        pendingApprovals: history.filter((r) => r.status === "awaiting_human_review").length,
        auditEntries: audit.length,
        highRiskCustomers: highRisk.length,
      },
      latestEval: latestEval
        ? {
            reportId: latestEval.reportId,
            executedAt: latestEval.executedAt,
            overallPassRate: latestEval.overallPassRate,
            ciGatePassed: latestEval.ciGatePassed,
            passedCount: latestEval.passedCount,
            datasetSize: latestEval.datasetSize,
            metrics: latestEval.metrics,
          }
        : null,
      recentRuns: history.slice(0, 8).map((r) => ({
        runId: r.runId,
        query: r.query,
        customerId: r.customerId,
        intent: r.intent,
        status: r.status,
        totalDurationMs: r.totalDurationMs,
        createdAt: r.createdAt,
        checkpointCount: r.checkpoints.length,
      })),
    });
  });

  // --- Customers & Deterministic Risk ---
  app.get("/api/customers", (_req, res) => {
    const rows = CUSTOMERS.map((c) => {
      const spending = computeCustomerSpending(c.id)!;
      const ltv = calculateCustomerLtv(c.id)!;
      const risk = predictChurnRisk(c.id)!;
      return {
        ...c,
        netSpentUsd: spending.netSpentUsd,
        spendTrendPct: spending.spendTrendPct,
        netLtvUsd: ltv.netLtvUsd,
        riskProbability: risk.riskProbability,
        riskCategory: risk.riskCategory,
      };
    });
    res.json({ customers: rows });
  });

  app.get("/api/customers/:id", (req, res) => {
    const id = req.params.id.toUpperCase();
    const profile = getCustomerById(id);
    if (!profile) {
      res.status(404).json({ error: `Customer '${id}' not found` });
      return;
    }
    res.json({
      profile,
      transactions: getTransactionsForCustomer(id, 40),
      spending: computeCustomerSpending(id),
      ltv: calculateCustomerLtv(id),
      segment: getSegmentInfo(id),
      risk: predictChurnRisk(id),
      ontology: knowledgeGraph.getCustomerOntologyContext(id),
      products: profile.activeProducts
        .map((pid) => PRODUCTS.find((p) => p.id === pid))
        .filter(Boolean),
    });
  });

  // --- Agentic Workflow Execution & HITL ---
  const RunWorkflowSchema = z.object({
    query: z.string().min(3).max(800),
    synthesisMode: z.enum(["gemini", "deterministic"]).optional().default("deterministic"),
    faultInjection: z
      .object({
        simulateCustomerMcpTimeout: z.boolean().optional(),
        simulateKnowledgeMcpEmpty: z.boolean().optional(),
        simulateMalformedLlmResponse: z.boolean().optional(),
      })
      .optional(),
  });

  app.post("/api/workflows/run", async (req, res) => {
    const parsed = RunWorkflowSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid workflow request", details: parsed.error.flatten() });
      return;
    }
    try {
      const run = await executeWorkflow({
        query: parsed.data.query,
        synthesisMode: parsed.data.synthesisMode,
        faultInjection: parsed.data.faultInjection,
        persist: true,
      });
      res.json(run);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Workflow execution failed" });
    }
  });

  app.get("/api/workflows", (req, res) => {
    const limit = Number(req.query.limit ?? 30);
    res.json({ runs: getWorkflowHistory(Number.isFinite(limit) ? limit : 30) });
  });

  app.get("/api/workflows/:runId", (req, res) => {
    const run = getWorkflowRun(req.params.runId);
    if (!run) {
      res.status(404).json({ error: "Workflow run not found" });
      return;
    }
    res.json(run);
  });

  const ReviewSchema = z.object({
    decision: z.enum(["approved", "rejected"]),
    reviewer: z.string().min(1).max(80),
    notes: z.string().max(400).optional().default(""),
  });

  app.post("/api/workflows/:runId/review", (req, res) => {
    const parsed = ReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid review payload", details: parsed.error.flatten() });
      return;
    }
    const updated = decideHumanReview(
      req.params.runId,
      parsed.data.decision,
      parsed.data.reviewer,
      parsed.data.notes
    );
    if (!updated) {
      res.status(404).json({ error: "Workflow run not found or not awaiting human review" });
      return;
    }
    res.json(updated);
  });

  // --- MCP Servers & Audit ---
  app.get("/api/mcp/tools", (_req, res) => {
    res.json({
      servers: [
        {
          name: customerDataMcpServer.name,
          version: customerDataMcpServer.version,
          description: customerDataMcpServer.description,
          tools: CUSTOMER_DATA_TOOLS,
        },
        {
          name: enterpriseKnowledgeMcpServer.name,
          version: enterpriseKnowledgeMcpServer.version,
          description: enterpriseKnowledgeMcpServer.description,
          tools: KNOWLEDGE_TOOLS,
        },
      ],
    });
  });

  const McpCallSchema = z.object({
    server: z.enum(["customer-data-mcp", "enterprise-knowledge-mcp"]),
    toolName: z.string().min(1),
    args: z.record(z.string(), z.unknown()).optional().default({}),
    scopes: z.array(z.string()).optional().default(["customer:read", "customer:metrics", "knowledge:read", "policy:read"]),
    simulateTimeout: z.boolean().optional().default(false),
  });

  app.post("/api/mcp/call", async (req, res) => {
    const parsed = McpCallSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid MCP call payload", details: parsed.error.flatten() });
      return;
    }
    const target =
      parsed.data.server === "customer-data-mcp"
        ? customerDataMcpServer
        : enterpriseKnowledgeMcpServer;

    const result = await callMcpTool(target, parsed.data.toolName, parsed.data.args, {
      actor: "monitoring-console-tester",
      scopes: parsed.data.scopes,
      simulateTimeout: parsed.data.simulateTimeout,
    });
    res.json(result);
  });

  app.get("/api/mcp/audit", (req, res) => {
    const limit = Number(req.query.limit ?? 80);
    res.json({ entries: getAuditLog(Number.isFinite(limit) ? limit : 80) });
  });

  // --- RAG Pipeline & Benchmark ---
  app.get("/api/rag/documents", (_req, res) => {
    res.json({ documents: POLICY_DOCUMENTS });
  });

  const RagSearchSchema = z.object({
    query: z.string().min(2).max(400),
    chunkingStrategy: z.enum(["section_aware", "fixed_220", "fixed_380"]).optional().default("section_aware"),
    retrievalStrategy: z.enum(["tfidf_cosine", "bm25_hybrid"]).optional().default("bm25_hybrid"),
    topK: z.number().int().min(1).max(12).optional().default(5),
    minScore: z.number().min(0).max(1).optional().default(0.06),
    segment: z.enum(["Enterprise", "Strategic Growth", "Mid-Market", "SMB"]).optional(),
    riskLevel: z.enum(["Low", "Medium", "High", "Critical"]).optional(),
  });

  app.post("/api/rag/search", (req, res) => {
    const parsed = RagSearchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid RAG search payload", details: parsed.error.flatten() });
      return;
    }
    const index = getRagIndex(parsed.data.chunkingStrategy as ChunkingStrategyId);
    const result = index.search(parsed.data.query, {
      topK: parsed.data.topK,
      minScore: parsed.data.minScore,
      strategy: parsed.data.retrievalStrategy as RetrievalStrategyId,
      filters: {
        segment: parsed.data.segment,
        riskLevel: parsed.data.riskLevel,
      },
    });
    res.json({
      chunkingStrategy: parsed.data.chunkingStrategy,
      retrievalStrategy: parsed.data.retrievalStrategy,
      totalChunks: index.getChunks().length,
      ...result,
    });
  });

  app.get("/api/rag/benchmark", (req, res) => {
    const chunking = (req.query.chunking as ChunkingStrategyId) || "section_aware";
    const allowed: ChunkingStrategyId[] = ["section_aware", "fixed_220", "fixed_380"];
    const safeChunking = allowed.includes(chunking) ? chunking : "section_aware";
    const k = Math.max(1, Math.min(5, Number(req.query.k ?? 3)));
    res.json(runRagBenchmark(safeChunking, k));
  });

  // --- Ontology & SPARQL ---
  app.get("/api/ontology/summary", (_req, res) => {
    res.json({
      stats: knowledgeGraph.getStats(),
      validation: knowledgeGraph.validate(),
      turtleSample: knowledgeGraph.toTurtle(60),
      presets: PRESET_SPARQL_QUERIES,
    });
  });

  const SparqlSchema = z.object({
    query: z.string().min(10).max(2500),
  });

  app.post("/api/ontology/sparql", (req, res) => {
    const parsed = SparqlSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid SPARQL query", details: parsed.error.flatten() });
      return;
    }
    res.json(knowledgeGraph.runSparql(parsed.data.query));
  });

  // --- Evaluations ---
  app.get("/api/evaluations/latest", (_req, res) => {
    res.json({
      report: getLatestEvaluationReport(),
      history: getEvaluationHistory().map((r) => ({
        reportId: r.reportId,
        executedAt: r.executedAt,
        overallPassRate: r.overallPassRate,
        ciGatePassed: r.ciGatePassed,
        passedCount: r.passedCount,
        failedCount: r.failedCount,
        durationMs: r.durationMs,
      })),
      thresholds: REGRESSION_THRESHOLDS,
      datasetSize: GOLDEN_DATASET.length,
    });
  });

  app.post("/api/evaluations/run", async (_req, res) => {
    try {
      const report = await runGoldenEvaluation();
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Evaluation failed" });
    }
  });

  // --- Architecture & Reference Docs ---
  app.get("/api/docs", (_req, res) => {
    res.json(ARCHITECTURE_DOCS);
  });

  // Vite dev middleware or production static assets
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Enterprise Customer Intelligence Platform listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error("Failed to bootstrap server:", err);
  process.exit(1);
});
