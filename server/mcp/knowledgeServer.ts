import { z } from "zod";
import { getCustomerById, POLICY_DOCUMENTS } from "../data/enterpriseStore.ts";
import { predictChurnRisk } from "../ml/churnModel.ts";
import { knowledgeGraph } from "../ontology/knowledgeGraph.ts";
import { getRagIndex } from "../rag/ragEngine.ts";
import type {
  CustomerSegmentName,
  MCPJsonRpcRequest,
  MCPJsonRpcResponse,
  MCPToolSchema,
  RiskCategory,
} from "../data/types.ts";
import {
  hasScope,
  makeRpcError,
  type MCPCallerContext,
  type RegisteredMCPServer,
} from "./mcpProtocol.ts";

const SearchPoliciesSchema = z.object({
  query: z.string().min(2).max(400),
  top_k: z.number().int().min(1).max(10).optional().default(4),
  min_score: z.number().min(0).max(1).optional().default(0.08),
  segment: z.enum(["Enterprise", "Strategic Growth", "Mid-Market", "SMB"]).optional(),
  risk_level: z.enum(["Low", "Medium", "High", "Critical"]).optional(),
});

const DocIdSchema = z.object({
  policy_id: z.string().regex(/^POL-[A-Z]{3}-\d{3}$/, "Policy ID must match POL-XXX-###"),
});

const CustomerPolicySchema = z.object({
  customer_id: z.string().regex(/^C\d{4}$/, "Customer ID must match C####"),
});

const ContextSchema = z.object({
  query: z.string().min(2).max(400),
  customer_id: z.string().regex(/^C\d{4}$/).optional(),
  top_k: z.number().int().min(1).max(8).optional().default(4),
});

export const KNOWLEDGE_TOOLS: MCPToolSchema[] = [
  {
    server: "enterprise-knowledge-mcp",
    name: "search_company_policies",
    description: "Performs BM25/bigram hybrid RAG retrieval over enterprise policy chunks with optional segment/risk metadata filters and relevance gating.",
    requiredScope: "knowledge:read",
    inputSchema: { type: "object", properties: { query: { type: "string" }, top_k: { type: "integer" }, min_score: { type: "number" }, segment: { type: "string" }, risk_level: { type: "string" } }, required: ["query"] },
    outputSummary: "Ranked RetrievalHit list with chunkId, docId, score, matchedTerms, and latencyMs.",
    failureCases: ["MCPValidationError", "MCPAuthError"],
    timeoutMs: 3500,
    maxRetries: 2,
  },
  {
    server: "enterprise-knowledge-mcp",
    name: "retrieve_document",
    description: "Fetches the complete canonical policy document and governance metadata by policy_id.",
    requiredScope: "policy:read",
    inputSchema: { type: "object", properties: { policy_id: { type: "string", pattern: "^POL-[A-Z]{3}-\\d{3}$" } }, required: ["policy_id"] },
    outputSummary: "Full PolicyDocument record including owner, version, approval threshold, and full prose content.",
    failureCases: ["MCPNotFoundError", "MCPValidationError", "MCPAuthError"],
    timeoutMs: 2500,
    maxRetries: 2,
  },
  {
    server: "enterprise-knowledge-mcp",
    name: "search_retention_guidelines",
    description: "Retrieves retention playbook chunks scoped to discount caps, concessions, and approval workflows for a specific segment/risk pair.",
    requiredScope: "knowledge:read",
    inputSchema: { type: "object", properties: { query: { type: "string" }, segment: { type: "string" }, risk_level: { type: "string" } }, required: ["query"] },
    outputSummary: "Filtered retention guideline chunks with citation IDs.",
    failureCases: ["MCPValidationError", "MCPAuthError"],
    timeoutMs: 3500,
    maxRetries: 2,
  },
  {
    server: "enterprise-knowledge-mcp",
    name: "get_customer_policy",
    description: "Cross-queries the RDF ontology and policy store to list every policy a customer is deterministically eligible for given segment and churn risk.",
    requiredScope: "policy:read",
    inputSchema: { type: "object", properties: { customer_id: { type: "string" } }, required: ["customer_id"] },
    outputSummary: "Customer segment, risk level, and matching PolicyDocument metadata list.",
    failureCases: ["MCPNotFoundError", "MCPValidationError", "MCPAuthError"],
    timeoutMs: 3000,
    maxRetries: 2,
  },
  {
    server: "enterprise-knowledge-mcp",
    name: "retrieve_knowledge_context",
    description: "Combines semantic RAG policy chunks with RDF/OWL entity neighborhood triples for comprehensive grounded reasoning context.",
    requiredScope: "knowledge:read",
    inputSchema: { type: "object", properties: { query: { type: "string" }, customer_id: { type: "string" }, top_k: { type: "integer" } }, required: ["query"] },
    outputSummary: "Unified bundle of ragHits, ontologyContext, and eligiblePolicies.",
    failureCases: ["MCPValidationError", "MCPAuthError"],
    timeoutMs: 4000,
    maxRetries: 2,
  },
];

export const enterpriseKnowledgeMcpServer: RegisteredMCPServer = {
  name: "enterprise-knowledge-mcp",
  description: "Enterprise Knowledge MCP server wrapping the chunked policy RAG index and RDF/OWL customer ontology.",
  version: "1.4.0",
  tools: KNOWLEDGE_TOOLS,
  async handleRequest(
    request: MCPJsonRpcRequest,
    context: MCPCallerContext
  ): Promise<MCPJsonRpcResponse> {
    if (request.method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: { tools: KNOWLEDGE_TOOLS },
      };
    }

    if (request.method !== "tools/call" || !request.params?.name) {
      return makeRpcError(request.id, -32601, "Method or tool name missing", "MCPValidationError", false);
    }

    const toolName = request.params.name;
    const toolMeta = KNOWLEDGE_TOOLS.find((t) => t.name === toolName);
    if (!toolMeta) {
      return makeRpcError(request.id, -32601, `Unknown tool: ${toolName}`, "MCPNotFoundError", false);
    }

    if (!hasScope(context.scopes, toolMeta.requiredScope)) {
      return makeRpcError(
        request.id,
        -32001,
        `Forbidden: caller '${context.actor}' lacks required scope '${toolMeta.requiredScope}'`,
        "MCPAuthError",
        false
      );
    }

    const args = request.params.arguments ?? {};
    const index = getRagIndex("section_aware");

    switch (toolName) {
      case "search_company_policies": {
        const parsed = SearchPoliciesSchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        if (context.simulateEmptyResult) {
          return { jsonrpc: "2.0", id: request.id, result: { hits: [], latencyMs: 1.2, corpusSize: index.getChunks().length, warning: "Simulated empty RAG retrieval" } };
        }
        const res = index.search(parsed.data.query, {
          topK: parsed.data.top_k,
          minScore: parsed.data.min_score,
          strategy: "bm25_hybrid",
          filters: {
            segment: parsed.data.segment as CustomerSegmentName | undefined,
            riskLevel: parsed.data.risk_level as RiskCategory | undefined,
          },
        });
        return { jsonrpc: "2.0", id: request.id, result: res };
      }

      case "retrieve_document": {
        const parsed = DocIdSchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        const doc = POLICY_DOCUMENTS.find((d) => d.id === parsed.data.policy_id);
        if (!doc) {
          return makeRpcError(request.id, -32002, `Policy '${parsed.data.policy_id}' not found`, "MCPNotFoundError", false);
        }
        return { jsonrpc: "2.0", id: request.id, result: doc };
      }

      case "search_retention_guidelines": {
        const parsed = SearchPoliciesSchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        if (context.simulateEmptyResult) {
          return { jsonrpc: "2.0", id: request.id, result: { hits: [], latencyMs: 0.9, corpusSize: index.getChunks().length } };
        }
        const res = index.search(parsed.data.query, {
          topK: parsed.data.top_k,
          minScore: parsed.data.min_score,
          strategy: "bm25_hybrid",
          filters: {
            segment: parsed.data.segment as CustomerSegmentName | undefined,
            riskLevel: parsed.data.risk_level as RiskCategory | undefined,
          },
        });
        return { jsonrpc: "2.0", id: request.id, result: res };
      }

      case "get_customer_policy": {
        const parsed = CustomerPolicySchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        const customer = getCustomerById(parsed.data.customer_id);
        if (!customer) {
          return makeRpcError(request.id, -32002, `Customer '${parsed.data.customer_id}' not found`, "MCPNotFoundError", false);
        }
        const risk = predictChurnRisk(customer.id)!;
        const onto = knowledgeGraph.getCustomerOntologyContext(customer.id)!;
        const policies = POLICY_DOCUMENTS.filter((p) => onto.eligiblePolicyIds.includes(p.id));
        return {
          jsonrpc: "2.0",
          id: request.id,
          result: {
            customerId: customer.id,
            segment: customer.segment,
            riskCategory: risk.riskCategory,
            riskProbability: risk.riskProbability,
            policies,
          },
        };
      }

      case "retrieve_knowledge_context": {
        const parsed = ContextSchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        const onto = parsed.data.customer_id
          ? knowledgeGraph.getCustomerOntologyContext(parsed.data.customer_id)
          : null;
        const customer = parsed.data.customer_id ? getCustomerById(parsed.data.customer_id) : null;
        const risk = customer ? predictChurnRisk(customer.id) : null;

        const rag = context.simulateEmptyResult
          ? { hits: [], latencyMs: 1.1, corpusSize: index.getChunks().length }
          : index.search(parsed.data.query, {
              topK: parsed.data.top_k,
              minScore: 0.08,
              strategy: "bm25_hybrid",
              filters: {
                segment: customer?.segment,
                riskLevel: risk?.riskCategory,
              },
            });

        const eligiblePolicies = onto
          ? POLICY_DOCUMENTS.filter((p) => onto.eligiblePolicyIds.includes(p.id))
          : [];

        return {
          jsonrpc: "2.0",
          id: request.id,
          result: {
            ragHits: rag.hits,
            latencyMs: rag.latencyMs,
            ontologyContext: onto,
            eligiblePolicies,
          },
        };
      }

      default:
        return makeRpcError(request.id, -32601, `Unhandled tool: ${toolName}`, "MCPNotFoundError", false);
    }
  },
};
