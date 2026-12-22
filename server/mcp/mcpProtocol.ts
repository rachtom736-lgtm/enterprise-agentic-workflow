import crypto from "crypto";
import type {
  MCPAuditEntry,
  MCPJsonRpcError,
  MCPJsonRpcRequest,
  MCPJsonRpcResponse,
  MCPToolSchema,
} from "../data/types.ts";

export interface MCPCallerContext {
  actor: string;
  scopes: string[];
  workflowRunId?: string;
  simulateTimeout?: boolean;
  simulateEmptyResult?: boolean;
}

export interface RegisteredMCPServer {
  name: "customer-data-mcp" | "enterprise-knowledge-mcp";
  description: string;
  version: string;
  tools: MCPToolSchema[];
  handleRequest: (
    request: MCPJsonRpcRequest,
    context: MCPCallerContext
  ) => Promise<MCPJsonRpcResponse>;
}

const AUDIT_LOG: MCPAuditEntry[] = [];
const MAX_AUDIT_ENTRIES = 600;

export function recordAudit(entry: Omit<MCPAuditEntry, "auditId" | "timestamp">): MCPAuditEntry {
  const full: MCPAuditEntry = {
    auditId: `aud_${crypto.randomBytes(4).toString("hex")}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  AUDIT_LOG.unshift(full);
  if (AUDIT_LOG.length > MAX_AUDIT_ENTRIES) {
    AUDIT_LOG.length = MAX_AUDIT_ENTRIES;
  }
  return full;
}

export function getAuditLog(limit = 100): MCPAuditEntry[] {
  return AUDIT_LOG.slice(0, Math.min(300, Math.max(1, limit)));
}

export function clearAuditLog(): void {
  AUDIT_LOG.length = 0;
}

export function makeRpcError(
  id: string,
  code: number,
  message: string,
  errorType: NonNullable<MCPJsonRpcError["data"]>["errorType"],
  retryable: boolean,
  details?: unknown
): MCPJsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: {
      code,
      message,
      data: { errorType, retryable, details },
    },
  };
}

export function hasScope(scopes: string[], required: string): boolean {
  return scopes.includes("*") || scopes.includes(required);
}

/**
 * Resilient MCP JSON-RPC client wrapper with explicit timeouts, exponential backoff
 * retries on retryable errors, and audit tracking.
 */
export async function callMcpTool<T>(
  server: RegisteredMCPServer,
  toolName: string,
  args: Record<string, unknown>,
  context: MCPCallerContext,
  options: { timeoutMs?: number; maxRetries?: number } = {}
): Promise<{
  ok: boolean;
  data?: T;
  error?: MCPJsonRpcError;
  auditId: string;
  retries: number;
  latencyMs: number;
}> {
  const toolMeta = server.tools.find((t) => t.name === toolName);
  const timeoutMs = options.timeoutMs ?? toolMeta?.timeoutMs ?? 4000;
  const maxRetries = options.maxRetries ?? toolMeta?.maxRetries ?? 2;

  const overallStart = performance.now();
  let lastError: MCPJsonRpcError | undefined;
  let retriesUsed = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    retriesUsed = attempt;
    const req: MCPJsonRpcRequest = {
      jsonrpc: "2.0",
      id: `rpc_${crypto.randomBytes(4).toString("hex")}`,
      method: "tools/call",
      params: { name: toolName, arguments: args },
    };

    try {
      const response = await withTimeout(
        server.handleRequest(req, context),
        timeoutMs,
        `MCP call ${server.name}.${toolName} exceeded ${timeoutMs}ms timeout`
      );

      if (response.error) {
        lastError = response.error;
        if (response.error.data?.retryable && attempt < maxRetries) {
          await sleep(Math.min(400, 60 * Math.pow(2, attempt)));
          continue;
        }
        break;
      }

      const latencyMs = Math.round((performance.now() - overallStart) * 100) / 100;
      const audit = recordAudit({
        server: server.name,
        toolName,
        actor: context.actor,
        scopes: context.scopes,
        args,
        status: "success",
        latencyMs,
        retries: retriesUsed,
        workflowRunId: context.workflowRunId,
      });

      return {
        ok: true,
        data: response.result as T,
        auditId: audit.auditId,
        retries: retriesUsed,
        latencyMs,
      };
    } catch (err) {
      const isTimeout = err instanceof Error && err.message.includes("timeout");
      lastError = {
        code: isTimeout ? -32004 : -32603,
        message: err instanceof Error ? err.message : "Unknown transport failure",
        data: {
          errorType: isTimeout ? "MCPTimeoutError" : "MCPInternalError",
          retryable: true,
        },
      };
      if (attempt < maxRetries) {
        await sleep(Math.min(400, 60 * Math.pow(2, attempt)));
        continue;
      }
    }
  }

  const latencyMs = Math.round((performance.now() - overallStart) * 100) / 100;
  const audit = recordAudit({
    server: server.name,
    toolName,
    actor: context.actor,
    scopes: context.scopes,
    args,
    status: "error",
    latencyMs,
    retries: retriesUsed,
    errorType: lastError?.data?.errorType ?? "MCPInternalError",
    errorMessage: lastError?.message,
    workflowRunId: context.workflowRunId,
  });

  return {
    ok: false,
    error: lastError,
    auditId: audit.auditId,
    retries: retriesUsed,
    latencyMs,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(msg)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
