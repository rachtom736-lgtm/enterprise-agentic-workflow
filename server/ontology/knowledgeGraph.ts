import {
  CUSTOMERS,
  getCustomerById,
  POLICY_DOCUMENTS,
  PRODUCTS,
  SEGMENT_DEFINITIONS,
  TRANSACTIONS,
} from "../data/enterpriseStore.ts";
import { predictChurnRisk } from "../ml/churnModel.ts";
import type { OntologyValidationIssue, RDFTriple } from "../data/types.ts";

export const ONTOLOGY_NS = "https://enterprise.example/ontology#";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const RDFS_LABEL = "http://www.w3.org/2000/01/rdf-schema#label";

function uri(localName: string): string {
  return `${ONTOLOGY_NS}${encodeURIComponent(localName.replace(/\s+/g, "_"))}`;
}

function compact(val: string): string {
  if (val.startsWith(ONTOLOGY_NS)) return `ent:${decodeURIComponent(val.slice(ONTOLOGY_NS.length))}`;
  if (val === RDF_TYPE) return "rdf:type";
  if (val === RDFS_LABEL) return "rdfs:label";
  return val;
}

class EnterpriseKnowledgeGraph {
  private triples: RDFTriple[] = [];

  constructor() {
    this.build();
  }

  private add(
    subject: string,
    predicate: string,
    object: string,
    objectType: "uri" | "literal" = "uri",
    datatype?: string
  ) {
    this.triples.push({ subject, predicate, object, objectType, datatype });
  }

  private build() {
    this.triples = [];

    // Classes
    const classes = [
      "Customer",
      "Transaction",
      "Product",
      "CustomerSegment",
      "RiskCategory",
      "RetentionPolicy",
    ];
    for (const cls of classes) {
      this.add(uri(cls), RDF_TYPE, "http://www.w3.org/2002/07/owl#Class", "uri");
      this.add(uri(cls), RDFS_LABEL, cls, "literal");
    }

    // Segments
    for (const segName of Object.keys(SEGMENT_DEFINITIONS)) {
      const segUri = uri(`Segment_${segName}`);
      this.add(segUri, RDF_TYPE, uri("CustomerSegment"));
      this.add(segUri, RDFS_LABEL, segName, "literal");
    }

    // Risk categories
    for (const level of ["Low", "Medium", "High", "Critical"]) {
      const riskUri = uri(`Risk_${level}`);
      this.add(riskUri, RDF_TYPE, uri("RiskCategory"));
      this.add(riskUri, RDFS_LABEL, level, "literal");
    }

    // Products
    for (const product of PRODUCTS) {
      const pUri = uri(`Product_${product.id}`);
      this.add(pUri, RDF_TYPE, uri("Product"));
      this.add(pUri, RDFS_LABEL, product.name, "literal");
      this.add(pUri, uri("category"), product.category, "literal");
      this.add(pUri, uri("monthlyPriceUsd"), String(product.monthlyPriceUsd), "literal", "xsd:decimal");
    }

    // Retention Policies
    for (const policy of POLICY_DOCUMENTS) {
      const polUri = uri(`Policy_${policy.id}`);
      this.add(polUri, RDF_TYPE, uri("RetentionPolicy"));
      this.add(polUri, RDFS_LABEL, policy.title, "literal");
      this.add(polUri, uri("maxDiscountPct"), String(policy.maxDiscountPct), "literal", "xsd:decimal");
      this.add(polUri, uri("requiresHumanApproval"), String(policy.requiresHumanApproval), "literal", "xsd:boolean");
      for (const seg of policy.eligibleSegments) {
        this.add(polUri, uri("APPLIES_TO_SEGMENT"), uri(`Segment_${seg}`));
      }
      for (const risk of policy.eligibleRiskLevels) {
        this.add(polUri, uri("APPLIES_TO_RISK"), uri(`Risk_${risk}`));
      }
    }

    // Customers, risk levels, products, eligible policies
    for (const customer of CUSTOMERS) {
      const cUri = uri(`Customer_${customer.id}`);
      const prediction = predictChurnRisk(customer.id)!;

      this.add(cUri, RDF_TYPE, uri("Customer"));
      this.add(cUri, RDFS_LABEL, customer.name, "literal");
      this.add(cUri, uri("customerId"), customer.id, "literal");
      this.add(cUri, uri("industry"), customer.industry, "literal");
      this.add(cUri, uri("region"), customer.region, "literal");
      this.add(cUri, uri("BELONGS_TO_SEGMENT"), uri(`Segment_${customer.segment}`));
      this.add(cUri, uri("HAS_RISK_LEVEL"), uri(`Risk_${prediction.riskCategory}`));
      this.add(cUri, uri("riskProbability"), String(prediction.riskProbability), "literal", "xsd:decimal");

      for (const productId of customer.activeProducts) {
        this.add(cUri, uri("PURCHASED_PRODUCT"), uri(`Product_${productId}`));
      }

      for (const policy of POLICY_DOCUMENTS) {
        if (
          policy.eligibleSegments.includes(customer.segment) &&
          policy.eligibleRiskLevels.includes(prediction.riskCategory)
        ) {
          this.add(cUri, uri("ELIGIBLE_FOR_POLICY"), uri(`Policy_${policy.id}`));
        }
      }
    }

    // Transactions (most recent 6 per customer to keep graph compact & fast)
    for (const customer of CUSTOMERS) {
      const cUri = uri(`Customer_${customer.id}`);
      const custTxs = TRANSACTIONS.filter((t) => t.customerId === customer.id).slice(0, 6);
      for (const tx of custTxs) {
        const txUri = uri(`Transaction_${tx.id}`);
        this.add(txUri, RDF_TYPE, uri("Transaction"));
        this.add(txUri, RDFS_LABEL, tx.invoiceNumber, "literal");
        this.add(txUri, uri("amountUsd"), String(tx.amountUsd), "literal", "xsd:decimal");
        this.add(txUri, uri("status"), tx.status, "literal");
        this.add(cUri, uri("HAS_TRANSACTION"), txUri);
      }
    }
  }

  getStats() {
    const classCounts: Record<string, number> = {};
    for (const t of this.triples) {
      if (t.predicate === RDF_TYPE && t.object.startsWith(ONTOLOGY_NS)) {
        const cls = t.object.slice(ONTOLOGY_NS.length);
        classCounts[cls] = (classCounts[cls] ?? 0) + 1;
      }
    }
    return {
      totalTriples: this.triples.length,
      namespace: ONTOLOGY_NS,
      classCounts,
    };
  }

  getCustomerOntologyContext(customerId: string) {
    const customer = getCustomerById(customerId);
    if (!customer) return null;
    const cUri = uri(`Customer_${customer.id}`);
    const out = this.triples.filter((t) => t.subject === cUri);

    const segmentUri = compact(
      out.find((t) => t.predicate === uri("BELONGS_TO_SEGMENT"))?.object ?? ""
    );
    const riskUri = compact(
      out.find((t) => t.predicate === uri("HAS_RISK_LEVEL"))?.object ?? ""
    );
    const eligiblePolicyIds = out
      .filter((t) => t.predicate === uri("ELIGIBLE_FOR_POLICY"))
      .map((t) => decodeURIComponent(t.object.slice(`${ONTOLOGY_NS}Policy_`.length)));
    const productIds = out
      .filter((t) => t.predicate === uri("PURCHASED_PRODUCT"))
      .map((t) => decodeURIComponent(t.object.slice(`${ONTOLOGY_NS}Product_`.length)));
    const productNames = productIds.map((pid) => PRODUCTS.find((p) => p.id === pid)?.name ?? pid);

    return {
      subjectUri: compact(cUri),
      segmentUri,
      riskUri,
      eligiblePolicyIds,
      productNames,
      triples: out.map((t) => ({
        subject: compact(t.subject),
        predicate: compact(t.predicate),
        object: compact(t.object),
        objectType: t.objectType,
      })),
    };
  }

  validate(): { valid: boolean; issues: OntologyValidationIssue[] } {
    const issues: OntologyValidationIssue[] = [];
    const typeMap = new Map<string, string>();
    for (const t of this.triples) {
      if (t.predicate === RDF_TYPE) typeMap.set(t.subject, t.object);
    }

    // Domain/range & cardinality validation
    for (const customer of CUSTOMERS) {
      const cUri = uri(`Customer_${customer.id}`);
      const segTriples = this.triples.filter(
        (t) => t.subject === cUri && t.predicate === uri("BELONGS_TO_SEGMENT")
      );
      if (segTriples.length !== 1) {
        issues.push({
          severity: "error",
          rule: "exact_one_segment",
          subject: compact(cUri),
          message: `Expected 1 BELONGS_TO_SEGMENT edge, found ${segTriples.length}.`,
        });
      }

      const riskTriples = this.triples.filter(
        (t) => t.subject === cUri && t.predicate === uri("HAS_RISK_LEVEL")
      );
      if (riskTriples.length !== 1) {
        issues.push({
          severity: "error",
          rule: "exact_one_risk_level",
          subject: compact(cUri),
          message: `Expected 1 HAS_RISK_LEVEL edge, found ${riskTriples.length}.`,
        });
      }

      const polTriples = this.triples.filter(
        (t) => t.subject === cUri && t.predicate === uri("ELIGIBLE_FOR_POLICY")
      );
      if (polTriples.length === 0) {
        issues.push({
          severity: "warning",
          rule: "policy_eligibility_coverage",
          subject: compact(cUri),
          message: "Customer has no eligible retention policies mapped in graph.",
        });
      }
    }

    // Verify range of HAS_TRANSACTION points to Transaction
    for (const t of this.triples) {
      if (t.predicate === uri("HAS_TRANSACTION") && typeMap.get(t.object) !== uri("Transaction")) {
        issues.push({
          severity: "error",
          rule: "transaction_range_check",
          subject: compact(t.subject),
          message: `Object ${compact(t.object)} is not typed as ent:Transaction.`,
        });
      }
    }

    return {
      valid: issues.filter((i) => i.severity === "error").length === 0,
      issues,
    };
  }

  /** Export a readable Turtle sample of the RDF graph */
  toTurtle(limit = 65): string {
    const header = [
      `@prefix ent: <${ONTOLOGY_NS}> .`,
      `@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .`,
      `@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .`,
      `@prefix owl: <http://www.w3.org/2002/07/owl#> .`,
      ``,
    ];
    const body = this.triples.slice(0, limit).map((t) => {
      const obj =
        t.objectType === "literal"
          ? `"${t.object.replace(/"/g, '\\"')}"`
          : compact(t.object);
      return `${compact(t.subject)} ${compact(t.predicate)} ${obj} .`;
    });
    return [...header, ...body].join("\n");
  }

  /**
   * Lightweight deterministic SPARQL SELECT query engine over the in-memory RDF graph.
   * Supports PREFIX, SELECT vars, basic graph patterns in WHERE { ... }, simple CONTAINS/== FILTER, and LIMIT.
   */
  runSparql(queryText: string): {
    variables: string[];
    rows: Array<Record<string, string>>;
    executionMs: number;
    error?: string;
  } {
    const start = performance.now();
    try {
      const selectMatch = queryText.match(/SELECT\s+(DISTINCT\s+)?(.+?)\s+WHERE\s*\{([\s\S]*?)\}/i);
      if (!selectMatch) {
        return {
          variables: [],
          rows: [],
          executionMs: 0,
          error: "Query must contain a valid SELECT ... WHERE { ... } clause.",
        };
      }

      const distinct = Boolean(selectMatch[1]);
      const rawVars = selectMatch[2].trim();
      const whereBody = selectMatch[3].trim();
      const limitMatch = queryText.match(/LIMIT\s+(\d+)/i);
      const limit = limitMatch ? Math.min(200, Math.max(1, parseInt(limitMatch[1], 10))) : 50;

      // Expand prefixes
      const prefixes: Record<string, string> = {
        ent: ONTOLOGY_NS,
        rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
        rdfs: "http://www.w3.org/2000/01/rdf-schema#",
      };
      const prefixRegex = /PREFIX\s+([a-zA-Z0-9_]+):\s*<([^>]+)>/gi;
      let pm: RegExpExecArray | null;
      while ((pm = prefixRegex.exec(queryText)) !== null) {
        prefixes[pm[1]] = pm[2];
      }

      const resolveTerm = (tok: string): string => {
        const cleaned = tok.trim();
        if (cleaned.startsWith("?")) return cleaned;
        if (cleaned.startsWith('"') && cleaned.endsWith('"')) return cleaned.slice(1, -1);
        if (cleaned.startsWith("<") && cleaned.endsWith(">")) return cleaned.slice(1, -1);
        const colon = cleaned.indexOf(":");
        if (colon > 0) {
          const p = cleaned.slice(0, colon);
          const local = cleaned.slice(colon + 1);
          if (prefixes[p]) return `${prefixes[p]}${local}`;
        }
        return cleaned;
      };

      // Extract FILTER clauses
      const filters: string[] = [];
      const cleanedWhere = whereBody.replace(/FILTER\s*\(([^)]+)\)/gi, (_, expr: string) => {
        filters.push(expr.trim());
        return "";
      });

      const patterns = cleanedWhere
        .split(/\s*\.\s*/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.match(/"[^"]*"|<[^>]+>|\S+/g) ?? [];
          const [sPart, pPart, oPart] = parts;
          if (!sPart || !pPart || !oPart) return null;
          return {
            s: resolveTerm(sPart),
            p: resolveTerm(pPart),
            o: resolveTerm(oPart),
          };
        })
        .filter((x): x is { s: string; p: string; o: string } => x !== null);

      if (patterns.length === 0) {
        return {
          variables: [],
          rows: [],
          executionMs: 0,
          error: "No valid triple patterns found in WHERE block.",
        };
      }

      // Join bindings
      let bindings: Array<Record<string, string>> = [{}];
      for (const pat of patterns) {
        const next: Array<Record<string, string>> = [];
        for (const env of bindings) {
          for (const triple of this.triples) {
            const matchSlot = (patTok: string, val: string, acc: Record<string, string>) => {
              if (patTok.startsWith("?")) {
                const v = patTok.slice(1);
                if (acc[v] !== undefined) return acc[v] === val;
                acc[v] = val;
                return true;
              }
              return patTok === val;
            };

            const clone = { ...env };
            if (
              matchSlot(pat.s, triple.subject, clone) &&
              matchSlot(pat.p, triple.predicate, clone) &&
              matchSlot(pat.o, triple.object, clone)
            ) {
              next.push(clone);
            }
          }
        }
        bindings = next;
        if (bindings.length > 5000) {
          bindings = bindings.slice(0, 5000);
        }
      }

      // Apply basic equality/CONTAINS filters
      for (const fExpr of filters) {
        const eqMatch = fExpr.match(/^\?([a-zA-Z0-9_]+)\s*=\s*"([^"]+)"$/);
        const containsMatch = fExpr.match(/^CONTAINS\s*\(\s*\?([a-zA-Z0-9_]+)\s*,\s*"([^"]+)"\s*\)$/i);
        if (eqMatch) {
          const [, varName, expected] = eqMatch;
          if (varName && expected !== undefined) {
            bindings = bindings.filter((b) => (b[varName] ?? "") === expected);
          }
        } else if (containsMatch) {
          const [, varName, needle] = containsMatch;
          if (varName && needle !== undefined) {
            bindings = bindings.filter((b) =>
              (b[varName] ?? "").toLowerCase().includes(needle.toLowerCase())
            );
          }
        }
      }

      const variables =
        rawVars === "*"
          ? Array.from(new Set(bindings.flatMap((b) => Object.keys(b))))
          : rawVars
              .split(/\s+/)
              .map((v) => v.replace(/^\?/, "").trim())
              .filter(Boolean);

      const seen = new Set<string>();
      const rows: Array<Record<string, string>> = [];
      for (const env of bindings) {
        const row: Record<string, string> = {};
        for (const v of variables) {
          row[v] = env[v] ? compact(env[v]) : "";
        }
        const key = JSON.stringify(row);
        if (distinct && seen.has(key)) continue;
        seen.add(key);
        rows.push(row);
        if (rows.length >= limit) break;
      }

      return {
        variables,
        rows,
        executionMs: Math.round((performance.now() - start) * 100) / 100,
      };
    } catch (err) {
      return {
        variables: [],
        rows: [],
        executionMs: Math.round((performance.now() - start) * 100) / 100,
        error: err instanceof Error ? err.message : "Failed to parse SPARQL query.",
      };
    }
  }
}

export const knowledgeGraph = new EnterpriseKnowledgeGraph();

export const PRESET_SPARQL_QUERIES = [
  {
    id: "high-risk-eligible",
    title: "High & Critical Risk Customers + Eligible Policies",
    description: "Retrieves Enterprise/Strategic customers at Critical or High risk alongside mapped retention policies.",
    query: `PREFIX ent: <https://enterprise.example/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT DISTINCT ?customer ?name ?risk ?policy
WHERE {
  ?customer rdf:type ent:Customer .
  ?customer rdfs:label ?name .
  ?customer ent:HAS_RISK_LEVEL ?risk .
  ?customer ent:ELIGIBLE_FOR_POLICY ?policy .
  FILTER(?risk = "https://enterprise.example/ontology#Risk_Critical")
}
LIMIT 25`,
  },
  {
    id: "c1024-neighborhood",
    title: "Customer C1024 Full Ontology Neighborhood",
    description: "Inspects every RDF edge connected to customer C1024 (Northwind Logistics Group).",
    query: `PREFIX ent: <https://enterprise.example/ontology#>
SELECT ?predicate ?object
WHERE {
  ent:Customer_C1024 ?predicate ?object .
}
LIMIT 40`,
  },
  {
    id: "enterprise-products",
    title: "Products Purchased by Enterprise Segment",
    description: "Traverses BELONGS_TO_SEGMENT and PURCHASED_PRODUCT edges to list active product footprints.",
    query: `PREFIX ent: <https://enterprise.example/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT DISTINCT ?customer ?name ?product
WHERE {
  ?customer ent:BELONGS_TO_SEGMENT ent:Segment_Enterprise .
  ?customer rdfs:label ?name .
  ?customer ent:PURCHASED_PRODUCT ?product .
}
LIMIT 30`,
  },
];
