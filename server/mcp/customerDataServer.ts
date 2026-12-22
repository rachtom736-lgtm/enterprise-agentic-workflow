import { z } from "zod";
import {
  calculateCustomerLtv,
  computeCustomerSpending,
  getCustomerById,
  getSegmentInfo,
  getTransactionsForCustomer,
} from "../data/enterpriseStore.ts";
import { getHighRiskCustomers } from "../ml/churnModel.ts";
import type { MCPJsonRpcRequest, MCPJsonRpcResponse, MCPToolSchema } from "../data/types.ts";
import {
  hasScope,
  makeRpcError,
  type MCPCallerContext,
  type RegisteredMCPServer,
} from "./mcpProtocol.ts";

const CustomerIdSchema = z.object({
  customer_id: z.string().regex(/^C\d{4}$/, "Customer ID must match format C#### (e.g., C1024)"),
});

const TxHistorySchema = z.object({
  customer_id: z.string().regex(/^C\d{4}$/, "Customer ID must match format C#### (e.g., C1024)"),
  limit: z.number().int().min(1).max(200).optional().default(25),
});

const HighRiskSchema = z.object({
  min_probability: z.number().min(0).max(1).optional().default(0.55),
});

export const CUSTOMER_DATA_TOOLS: MCPToolSchema[] = [
  {
    server: "customer-data-mcp",
    name: "get_customer_profile",
    description: "Retrieves structured CRM account metadata, active product IDs, NPS, renewal date, and ticket volume for one customer.",
    requiredScope: "customer:read",
    inputSchema: { type: "object", properties: { customer_id: { type: "string", pattern: "^C\\d{4}$" } }, required: ["customer_id"] },
    outputSummary: "CustomerRecord JSON object with segment, region, tenure, NPS, supportTickets90d, and primary contact.",
    failureCases: ["MCPAuthError (missing customer:read)", "MCPValidationError (invalid ID pattern)", "MCPNotFoundError (unknown customer_id)", "MCPTimeoutError"],
    timeoutMs: 3000,
    maxRetries: 2,
  },
  {
    server: "customer-data-mcp",
    name: "get_transaction_history",
    description: "Queries parameterized invoice ledger rows (subscriptions, expansions, refunds, late payments) sorted newest first.",
    requiredScope: "customer:read",
    inputSchema: { type: "object", properties: { customer_id: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 200 } }, required: ["customer_id"] },
    outputSummary: "Array of TransactionRecord objects plus row count.",
    failureCases: ["MCPValidationError", "MCPNotFoundError", "MCPAuthError"],
    timeoutMs: 3000,
    maxRetries: 2,
  },
  {
    server: "customer-data-mcp",
    name: "get_customer_spending",
    description: "Deterministically aggregates total spend, refunds, net spend, 90d vs prior-90d trend %, late payments, and days since last payment.",
    requiredScope: "customer:metrics",
    inputSchema: { type: "object", properties: { customer_id: { type: "string" } }, required: ["customer_id"] },
    outputSummary: "CustomerSpendingSummary with exact currency metrics computed from ledger rows.",
    failureCases: ["MCPAuthError (missing customer:metrics)", "MCPNotFoundError"],
    timeoutMs: 3000,
    maxRetries: 2,
  },
  {
    server: "customer-data-mcp",
    name: "get_high_risk_customers",
    description: "Scores all customers with the deterministic logistic churn model and returns accounts meeting or exceeding min_probability.",
    requiredScope: "customer:metrics",
    inputSchema: { type: "object", properties: { min_probability: { type: "number", minimum: 0, maximum: 1 } } },
    outputSummary: "Ranked array of high-risk accounts including probability, riskCategory, and top log-odds drivers.",
    failureCases: ["MCPValidationError", "MCPAuthError"],
    timeoutMs: 4000,
    maxRetries: 2,
  },
  {
    server: "customer-data-mcp",
    name: "calculate_customer_ltv",
    description: "Computes deterministic Net LTV using observed average monthly spend, gross margin, expected lifetime, and annual support cost.",
    requiredScope: "customer:metrics",
    inputSchema: { type: "object", properties: { customer_id: { type: "string" } }, required: ["customer_id"] },
    outputSummary: "CustomerLtvCalculation with explicit formula string and itemized profit/cost components.",
    failureCases: ["MCPNotFoundError", "MCPValidationError", "MCPAuthError"],
    timeoutMs: 3000,
    maxRetries: 2,
  },
  {
    server: "customer-data-mcp",
    name: "get_customer_segment",
    description: "Returns segment definition, SLA tier, renewal notice window, peer account count, and NPS delta vs segment average.",
    requiredScope: "customer:read",
    inputSchema: { type: "object", properties: { customer_id: { type: "string" } }, required: ["customer_id"] },
    outputSummary: "Segment benchmark metadata object.",
    failureCases: ["MCPNotFoundError", "MCPValidationError", "MCPAuthError"],
    timeoutMs: 3000,
    maxRetries: 2,
  },
];

export const customerDataMcpServer: RegisteredMCPServer = {
  name: "customer-data-mcp",
  description: "Least-privilege MCP server exposing parameterized customer CRM, billing ledger, and deterministic LTV calculations.",
  version: "1.4.0",
  tools: CUSTOMER_DATA_TOOLS,
  async handleRequest(
    request: MCPJsonRpcRequest,
    context: MCPCallerContext
  ): Promise<MCPJsonRpcResponse> {
    if (request.method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: { tools: CUSTOMER_DATA_TOOLS },
      };
    }

    if (request.method !== "tools/call" || !request.params?.name) {
      return makeRpcError(request.id, -32601, "Method or tool name missing", "MCPValidationError", false);
    }

    const toolName = request.params.name;
    const toolMeta = CUSTOMER_DATA_TOOLS.find((t) => t.name === toolName);
    if (!toolMeta) {
      return makeRpcError(request.id, -32601, `Unknown tool: ${toolName}`, "MCPNotFoundError", false);
    }

    // Least-privilege authorization check
    if (!hasScope(context.scopes, toolMeta.requiredScope)) {
      return makeRpcError(
        request.id,
        -32001,
        `Forbidden: caller '${context.actor}' lacks required scope '${toolMeta.requiredScope}'`,
        "MCPAuthError",
        false
      );
    }

    // Optional fault injection for resilience & recovery verification
    if (context.simulateTimeout) {
      return makeRpcError(
        request.id,
        -32004,
        `Upstream PostgreSQL read pool timeout on ${toolName} (injected fault)`,
        "MCPTimeoutError",
        true
      );
    }

    const args = request.params.arguments ?? {};

    switch (toolName) {
      case "get_customer_profile": {
        const parsed = CustomerIdSchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        const profile = getCustomerById(parsed.data.customer_id);
        if (!profile) {
          return makeRpcError(request.id, -32002, `Customer '${parsed.data.customer_id}' not found`, "MCPNotFoundError", false);
        }
        return { jsonrpc: "2.0", id: request.id, result: profile };
      }

      case "get_transaction_history": {
        const parsed = TxHistorySchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        if (!getCustomerById(parsed.data.customer_id)) {
          return makeRpcError(request.id, -32002, `Customer '${parsed.data.customer_id}' not found`, "MCPNotFoundError", false);
        }
        const transactions = getTransactionsForCustomer(parsed.data.customer_id, parsed.data.limit);
        return {
          jsonrpc: "2.0",
          id: request.id,
          result: { customerId: parsed.data.customer_id, count: transactions.length, transactions },
        };
      }

      case "get_customer_spending": {
        const parsed = CustomerIdSchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        const spending = computeCustomerSpending(parsed.data.customer_id);
        if (!spending) {
          return makeRpcError(request.id, -32002, `Customer '${parsed.data.customer_id}' not found`, "MCPNotFoundError", false);
        }
        return { jsonrpc: "2.0", id: request.id, result: spending };
      }

      case "get_high_risk_customers": {
        const parsed = HighRiskSchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        const cohort = getHighRiskCustomers(parsed.data.min_probability).map((row) => ({
          ...row,
          netLtvUsd: calculateCustomerLtv(row.customerId)?.netLtvUsd ?? 0,
        }));
        return {
          jsonrpc: "2.0",
          id: request.id,
          result: { minProbability: parsed.data.min_probability, count: cohort.length, customers: cohort },
        };
      }

      case "calculate_customer_ltv": {
        const parsed = CustomerIdSchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        const ltv = calculateCustomerLtv(parsed.data.customer_id);
        if (!ltv) {
          return makeRpcError(request.id, -32002, `Customer '${parsed.data.customer_id}' not found`, "MCPNotFoundError", false);
        }
        return { jsonrpc: "2.0", id: request.id, result: ltv };
      }

      case "get_customer_segment": {
        const parsed = CustomerIdSchema.safeParse(args);
        if (!parsed.success) {
          return makeRpcError(request.id, -32602, "Invalid arguments", "MCPValidationError", false, parsed.error.flatten());
        }
        const seg = getSegmentInfo(parsed.data.customer_id);
        if (!seg) {
          return makeRpcError(request.id, -32002, `Customer '${parsed.data.customer_id}' not found`, "MCPNotFoundError", false);
        }
        return { jsonrpc: "2.0", id: request.id, result: seg };
      }

      default:
        return makeRpcError(request.id, -32601, `Unhandled tool: ${toolName}`, "MCPNotFoundError", false);
    }
  },
};
