# KnowledgeForge AI

**Enterprise Knowledge Intelligence Platform**

> *"Ask questions across enterprise knowledge. Get evidence-backed answers with traceable sources."*

**Engineering Principle:** *No Unmeasured Expectations. No Unsupported Guarantees.*

---

## Runtime & Capability Honesty Notice

This build operates in **Google AI Studio Demo Mode** with zero external runtime API keys, zero external paid services, and zero fabricated production claims. Every execution boundary is explicitly labeled in API payloads and UI surfaces:

| Capability | Current Runtime Mode | Disclosure & Production Path |
| :--- | :--- | :--- |
| **Persistence** | `DEMO_IN_MEMORY_NON_DURABLE` | Server-side in-memory `DemoRepository` behind provider-independent `IDataRepository` interfaces. Deterministic dual-tenant seed data restores on restart. Portable to PostgreSQL + `pgvector`. |
| **Authentication** | `DEMO_AUTHENTICATION` | Server-issued HMAC-SHA256 signed in-memory Bearer tokens covering all 5 RBAC roles and 2 isolated tenants (`Acme Cloud Corp`, `Northstar BioLabs`). Not a production IdP; ready for SAML/OIDC + SCIM post-export. |
| **Document Parsing** | `REAL_IMPLEMENTATION` | Real parsers for `.txt`, `.md`, `.csv`, `.json`, `.html`, `.docx` (`fflate` ZIP XML), and text-layer `.pdf` (`zlib` FlateDecode). Scanned/image PDFs explicitly fail with `OCR_INTEGRATION_REQUIRED`. |
| **Keyword Retrieval** | `REAL_IMPLEMENTATION` | Real pre-retrieval permission-filtered BM25 + exact lexical scoring. |
| **Embeddings & Vector Store** | `SIMULATED_EMBEDDINGS` / `SIMULATED_RETRIEVAL` | Deterministic 128-dim lexical/subword feature projection + cosine similarity over tenant/ACL-filtered vectors. Ready for `text-embedding-004` / `text-embedding-3-large` + `pgvector`/Qdrant. |
| **Reranking** | `SIMULATED_RERANKING` | Deterministic multi-signal cross-encoder simulator (term coverage, phrase proximity, heading match, fused score, injection penalty) emitting before/after rank deltas and latency. |
| **Grounded Generation** | `SIMULATED_GENERATION` | Deterministic extractive-grounded synthesizer enforcing direct-evidence grounding, conflict surfacing, and strict `INSUFFICIENT_EVIDENCE` abstention. Ready for Gemini / OpenAI / Anthropic server-side adapters. |
| **OCR & External Tracing** | `INTEGRATION_REQUIRED` | Explicitly unconfigured (`UnconfiguredOcrAdapter`, Langfuse, OpenTelemetry OTLP). |

---

## Platform Capabilities (26 Screens · 18 Engineering Modules)

- **Multi-Tenant Organization & Workspace Management:** Strict tenant isolation verified across two seeded enterprises (`Acme Cloud Corp` and `Northstar BioLabs`), 5-role RBAC (`SUPER_ADMIN`, `ORG_ADMIN`, `KNOWLEDGE_MANAGER`, `MEMBER`, `READ_ONLY`), collection-level and document-level ACLs, and immutable security audit logging.
- **Enterprise Document Intelligence Pipeline:** 7-stage tracked ingestion (`UPLOADED → VALIDATING → PARSING → NORMALIZING → CHUNKING → INDEXING → READY` or explicit `FAILED`), SHA-256 duplicate detection, 7 configurable chunking strategies (`FIXED_SIZE`, `RECURSIVE_CHARACTER`, `SENTENCE`, `PARAGRAPH`, `STRUCTURE_AWARE`, `HEADING_AWARE`, `OVERLAPPING`), live re-chunking, and cascade deletion with historical citation tombstoning (`sourceDeleted: true`).
- **Permission-Aware Hybrid Retrieval & Reranking:** Pre-retrieval server-side scope resolution prevents unauthorized chunks from ever reaching BM25, dense vector search, RRF/weighted fusion, or reranking. Includes interactive Retrieval Playground, side-by-side Retrieval Inspection, and versioned Retrieval Configuration history.
- **Context Engineering Layer:** Relevance cutoff filtering, Jaccard near-duplicate suppression, per-document source diversity cap, strict token budget accounting, quantitative/policy conflict detection (e.g., 2026 v3.0 15-minute SLA vs. archived 2023 v1.2 4-hour SLA), lost-in-the-middle-safe ordering, and indirect prompt-injection sanitization.
- **Grounded Generation & Citation Verification:** Every answer separates Direct Evidence, Inferences, Conflicts, and Missing Information. Server-side `CitationValidator` rejects fabricated, out-of-context, cross-tenant, or unauthorized citations before responding. Off-topic or unsupported queries strictly abstain (`INSUFFICIENT_EVIDENCE`, 0 citations).
- **RAG Evaluation & LLMOps Observability:** Versioned evaluation datasets (`NOT EVALUATED` prior to execution), exact IR metrics (`Recall@K`, `Precision@K`, `MRR`, `MAP`, `nDCG@K`) separated from grounding/citation/abstention metrics, 8-stage `RetrievalTrace` waterfall inspection, and 6-stage feedback governance workflow (`NEW → CLASSIFIED → ROOT_CAUSE_IDENTIFIED → ACTION_PLANNED → EVALUATED → VERIFIED`).

---

## System & 8-Stage Traced RAG Architecture

```text
User Query (Authenticated Bearer Session -> Server-Resolved TenantContext)
   │
   ▼
[1. USER_QUERY]            Zod input validation + sliding-window rate limiting
   │
   ▼
[2. QUERY_PROCESSING]      Query category classification + pre-retrieval ACL scope resolution
   │                       (Tenant ID + Workspace + Collection ACL + Document ACL + Embedding dim check)
   ▼
[3. RETRIEVAL]             Authorized-only BM25 (REAL) + Simulated Vector Search (128d cosine)
   │                       -> Reciprocal Rank Fusion (RRF) or Weighted Score Fusion
   ▼
[4. RERANKING]             Multi-signal reranker -> before/after rank deltas + latency tracking
   │
   ▼
[5. CONTEXT_ASSEMBLY]      Cutoff -> Jaccard dedup -> source diversity -> token budget ->
   │                       prompt-injection sanitization -> conflict detection -> ordering
   ▼
[6. GENERATION]            Extractive grounded synthesis OR strict INSUFFICIENT_EVIDENCE abstention
   │
   ▼
[7. CITATION_VALIDATION]   Server-side check: doc exists, chunk exists, tenant matches,
   │                       caller still authorized, chunk present in assembled context snapshot
   ▼
[8. RESPONSE]              Persisted Trace + ContextSnapshot + Answer + Validated Citations + Audit Log
```

---

## RAG Engineering Design Rationale

1. **Why RAG over Fine-Tuning:** Enterprise knowledge changes continuously (policies, SLAs, runbooks) and obeys strict per-user access controls. Fine-tuning bakes stale or restricted data into model weights without revocable tenant/document ACLs or verifiable inline citations. RAG keeps knowledge mutable, auditable, revocable, and permission-filtered at query time.
2. **Parsing & OCR Honesty Boundary:** Pure-TypeScript parsers handle structured/text formats reliably in constrained environments, while image-only/scanned PDFs explicitly fail at the `PARSING` stage with `OCR_INTEGRATION_REQUIRED` instead of indexing empty or garbled text as `READY`.
3. **Chunking Trade-Offs:** `STRUCTURE_AWARE` and `HEADING_AWARE` preserve section headers and provenance for technical runbooks and policies; `SENTENCE` and `PARAGRAPH` preserve semantic cohesion; `OVERLAPPING` mitigates boundary splits at modest index-size cost. All 7 strategies are selectable per upload or re-indexing job.
4. **Embedding Compatibility Guards:** Mixing vector dimensions (e.g., 128d demo index vs. 768d Gemini `text-embedding-004` or 3072d OpenAI `text-embedding-3-large`) silently corrupts cosine search. `IEmbeddingProvider.checkCompatibility()` enforces dimension and model verification before retrieval and exposes a compatibility checker in Embedding Settings.
5. **Hybrid Retrieval + Reranking:** BM25 excels on exact error codes, SKUs, and legal identifiers (`ACME-GDPR-ESCROW-7741`, `HTTP 429`), while dense vector search captures paraphrase similarity. Reciprocal Rank Fusion (`1 / (k + rank)`) combines uncalibrated score scales robustly before reranking optimizes top-N precision.
6. **Context Engineering & Lost-in-the-Middle Mitigation:** Strict token budgeting, per-document diversity caps, and `LOST_IN_MIDDLE_SAFE` ordering place highest-evidence passages at context boundaries while flagging conflicting quantitative figures across document versions.
7. **Security & Defense-in-Depth:** Client-supplied `tenantId` or `role` headers are never trusted; Bearer tokens are HMAC-SHA256 verified and re-resolved against server membership records. Untrusted document text is scanned at ingestion and sanitized at context assembly to neutralize indirect prompt-injection directives without bypassing RBAC.
8. **Evaluation Discipline:** Retrieval quality (`Recall@K`, `Precision@K`, `MRR`, `MAP`, `nDCG@K`) is measured separately from answer grounding (`Faithfulness`, `Citation Precision/Recall`, `Unsupported Claim Rate`, `Correct Abstention Rate`) so engineers can diagnose whether failures stem from chunking/retrieval or generation.

---

## Tech Stack & Project Structure

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide icons (`src/client/`)
- **Backend:** Express 4 + `tsx` unified dev/prod server (`server.ts`, `src/server/`)
- **Validation & Testing:** Zod v4 (`src/shared/schemas/api.ts`), Vitest v5 (`tests/`)
- **Document Parsing:** Pure TypeScript + `fflate` for `.docx` XML (`src/server/adapters/parsers/`)

```text
/
├── server.ts                          # Unified Express API + Vite middleware server (port 3000)
├── src/
│   ├── shared/                        # Domain entities (31 types), RBAC matrix, Zod schemas
│   ├── server/
│   │   ├── adapters/                  # Parsers/OCR, Embeddings, VectorStore, Reranker, Generation
│   │   ├── middleware/                # Bearer auth, RBAC, sliding-window rate limiter, error handler
│   │   ├── repositories/              # IDataRepository interface + DemoRepository
│   │   ├── seed/                      # Deterministic dual-tenant seed + Benchmark Dataset v1.0
│   │   └── services/                  # Ingestion, Chunking, Retrieval, Context, Citations, Eval, Security
│   └── client/                        # 26-screen Enterprise UI (Assistant, Knowledge, Retrieval, Eval, Ops, Admin)
├── tests/                             # 5 automated Vitest suites (15 tests)
└── docs/
    ├── phase-0/                       # PRD, Architecture, Data Model/API, Threat Model, UI Spec, Roadmap
    └── engineering/                   # Decision Log, Execution Tracker, Audit Report, 17-Stage RAG Spec, Release Readiness
```

---

## Local Development & Verification

```bash
# Install dependencies
npm install

# Run unified dev server (Express API + Vite frontend on port 3000)
npm run dev

# Run TypeScript typecheck
npm run lint

# Run automated Vitest suites (ingestion, security/isolation, RAG/eval, lifecycle/governance)
npm test

# Production bundle check
npm run build
```

### Environment Variables (Post-Export Production Reference)

See `.env.example` for all post-export production variables (`DATABASE_URL`, `VECTOR_STORE_PROVIDER`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OCR_PROVIDER`, `AUTH_OIDC_ISSUER`, `LANGFUSE_PUBLIC_KEY`, `OTEL_EXPORTER_OTLP_ENDPOINT`). No secrets are committed or required in Demo Mode.

---

## Post-Export Production Migration Plan (Antigravity / Cloud Deployment)

1. Implement `PostgresRepository` against `IDataRepository` using PostgreSQL 16 + Row-Level Security (RLS) keyed on `organization_id`.
2. Swap `DemoInMemoryVectorStore` with `PgVectorStore` (`HNSW` cosine index with mandatory `WHERE organization_id = $1 AND collection_id = ANY($2)` pre-filtering) or Qdrant/Weaviate adapter.
3. Plug production `GeminiEmbeddingProvider` / `OpenAIEmbeddingProvider` and `GeminiGenerationProvider` behind existing `IEmbeddingProvider` and `IGenerationProvider` interfaces, running full collection re-indexing via the built-in compatibility checker.
4. Connect production OCR (`Google Document AI` / `AWS Textract`) behind `IOcrAdapter` and enterprise IdP (SAML 2.0 / OIDC + SCIM 2.0) behind `IAuthService`.
5. Enable OpenTelemetry (OTLP) and Langfuse trace exporters and execute external staging load/penetration testing prior to public launch.
