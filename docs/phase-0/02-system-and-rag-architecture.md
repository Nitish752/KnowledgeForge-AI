# Phase 0 — System Architecture, RAG Pipeline, Provider Abstractions & Demo Strategy

**Product:** KnowledgeForge AI  
**Version:** 0.1.0 (Phase 0 Discovery & Architecture)

---

## 1. High-Level System Architecture

KnowledgeForge AI uses a strictly layered, portable full-stack TypeScript architecture designed to run cleanly in Google AI Studio today (Vite + React SPA served alongside an Express Node.js backend on port 3000 via `tsx server.ts`) and migrate seamlessly to Antigravity/Cloud production infrastructure later.

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                         CLIENT (React 19 + TypeScript + Tailwind v4)         │
│  ┌──────────────┐  ┌───────────────────┐  ┌───────────────────────────────┐  │
│  │ App Shell &  │  │ 26 Enterprise     │  │ Typed API Client + Zod DTOs   │  │
│  │ Route Guard  │  │ Feature Modules   │  │ (Bearer Auth Header in Mem)   │  │
│  └──────┬───────┘  └─────────┬─────────┘  └───────────────┬───────────────┘  │
└─────────┼────────────────────┼────────────────────────────┼──────────────────┘
          │                    │ HTTP / JSON (/api/v1/*)    │
          ▼                    ▼                            ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                     SERVER RUNTIME (Express + Node.js + Zod)                 │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │ Middleware Pipeline: Request ID → Auth Resolver → Tenant Scope Guard   │  │
│  │ → RBAC Policy Enforcer → Rate Limiter Interface → Zod Payload Validator│  │
│  └──────────────────────────────────┬─────────────────────────────────────┘  │
│                                     ▼                                        │
│  ┌────────────────────┐  ┌─────────────────────┐  ┌───────────────────────┐  │
│  │ Ingestion Pipeline │  │ RAG Query Pipeline  │  │ Governance & LLMOps   │  │
│  │ - Validator        │  │ - Query Processor   │  │ - Eval Runner         │  │
│  │ - Parser Registry  │  │ - Permission Filter │  │ - Trace Collector     │  │
│  │ - Normalizer       │  │ - Hybrid Retriever  │  │ - Feedback Workflow   │  │
│  │ - Chunking Engine  │  │ - RRF Fusion        │  │ - Config Versioning   │  │
│  │ - Embedder Orchestr│  │ - Reranker Stage    │  │ - Audit Logger        │  │
│  │ - Vector Indexer   │  │ - Context Engineer  │  │                       │  │
│  └─────────┬──────────┘  │ - Prompt Guard      │  └───────────┬───────────┘  │
│            │             │ - Grounded Generator│              │              │
│            │             │ - Citation Validator│              │              │
│            │             └──────────┬──────────┘              │              │
│            ▼                        ▼                         ▼              │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │               PROVIDER & PERSISTENCE ABSTRACTION INTERFACES            │  │
│  │  IRepository | IVectorStore | IEmbeddingProvider | IRerankerProvider   │  │
│  │  IGenerationProvider | IDocumentParser | IOcrAdapter | ITraceExporter  │  │
│  └──────────────────────────────────┬─────────────────────────────────────┘  │
└─────────────────────────────────────┼────────────────────────────────────────┘
                                      │
          ┌───────────────────────────┴───────────────────────────┐
          ▼                                                       ▼
┌──────────────────────────────────────┐   ┌──────────────────────────────────┐
│  ACTIVE IN AI STUDIO (DEMO MODE)     │   │  FUTURE ADAPTER BOUNDARIES       │
│  - DemoMemoryStore (seeded + state)  │   │  - PostgreSQL + pgvector         │
│  - SimulatedEmbeddingAdapter         │   │  - Qdrant / Weaviate / Pinecone  │
│  - SimulatedVectorStore (cosine+BM25)│   │  - Gemini / OpenAI / Anthropic   │
│  - SimulatedRerankerAdapter          │   │  - Cohere / Cross-Encoder Rerank │
│  - SimulatedGroundedGenerator        │   │  - Cloud OCR / Unstructured      │
│  - Pure JS/TS Text Parsers           │   │  - Langfuse / OpenTelemetry      │
│  - Internal Trace Store              │   │  - S3 / GCS Object Storage       │
└──────────────────────────────────────┘   └──────────────────────────────────┘
```

### Target Repository Layout (Portable & Modular)
```text
/
├── server.ts                          # Express + Vite middleware dev entry & prod server
├── docs/phase-0/                      # Architecture, PRD, Security, Eval, Roadmap docs
├── src/
│   ├── shared/                        # Isomorphic TypeScript domain types & Zod schemas
│   │   ├── types/                     # Entities, enums, execution mode badges, API DTOs
│   │   ├── schemas/                   # Zod validators shared by client & server
│   │   └── constants/                 # Role matrices, status enums, metric formulas
│   ├── server/
│   │   ├── middleware/                # Auth, tenant isolation, RBAC, rate-limit, errors
│   │   ├── repositories/              # IDataRepository + DemoRepository (future Postgres)
│   │   ├── adapters/                  # Provider interfaces + Demo adapters + Stub boundaries
│   │   │   ├── parsers/               # TXT, MD, CSV, JSON, HTML, PDF/DOCX, OCR boundary
│   │   │   ├── embeddings/            # IEmbeddingProvider + DemoDeterministicEmbedder
│   │   │   ├── vector/                # IVectorStore + DemoVectorIndex
│   │   │   ├── rerankers/             # IRerankerProvider + DemoReranker
│   │   │   ├── generation/            # IGenerationProvider + DemoGroundedGenerator
│   │   │   └── telemetry/             # ITraceExporter (Internal + Langfuse/OTel stubs)
│   │   ├── services/
│   │   │   ├── ingestion/             # Lifecycle state machine, parsing, normalizing, chunking
│   │   │   ├── retrieval/             # Keyword (BM25), semantic, hybrid, RRF, permission filter
│   │   │   ├── context/               # Budgeter, deduplicator, diversity, conflict detector
│   │   │   ├── generation/            # Prompt-injection guard, grounded synthesis, citation verifier
│   │   │   ├── evaluation/            # Dataset runner, IR & generation metrics engine
│   │   │   └── governance/            # Org/workspace/collection/RBAC/audit/config versioning
│   │   ├── routes/v1/                 # Versioned Express routers (/api/v1/*)
│   │   └── seed/                      # Deterministic enterprise sample corpus & eval datasets
│   └── client/
│       ├── api/                       # Typed API client with in-memory Bearer token
│       ├── context/                   # Auth/Tenant context, Mode status context
│       ├── components/                # Design system primitives, badges, layout shell
│       └── pages/                     # Modular views for all 26 required screens
└── tests/                             # Vitest suites (unit, service, security, eval, API)
```

---

## 2. End-to-End 17-Stage RAG Pipeline Architecture

### 2.1 Ingestion Pipeline (Write Path)
```text
[1. DOCUMENT INGESTION]
   Upload payload -> MIME/extension/size check -> SHA-256 checksum -> Duplicate check
   Status: UPLOADED -> VALIDATING
        │
        ▼
[2. PARSING]
   Route by file type -> Real parser (TXT/MD/CSV/JSON/HTML) or text-layer parser (PDF/DOCX)
   Scanned PDF / Image -> Explicit OCR_INTEGRATION_REQUIRED failure/flag (never faked)
   Status: PARSING
        │
        ▼
[3. NORMALIZATION]
   Unicode NFC, whitespace cleanup, heading hierarchy extraction, page & table boundary markers,
   prompt-injection risk tagging (quarantine flags on suspicious instruction patterns)
   Status: NORMALIZING
        │
        ▼
[4. CHUNKING]
   Configurable strategy (Fixed / Recursive / Sentence / Paragraph / Structure / Heading / Overlap)
   Enforce min/max chunk size, dedupe checksum, preserve offsets, pageNumber, sectionTitle, metadata
   Status: CHUNKING
        │
        ▼
[5. EMBEDDING]
   Validate model & vector dimension compatibility -> Batch via IEmbeddingProvider
   (Demo Mode: deterministic hashed n-gram/semantic-feature projection vector labeled DEMO ONLY)
   Status: INDEXING (sub-step: embedding)
        │
        ▼
[6. INDEXING]
   Upsert vectors + inverted lexical index terms with mandatory tenant/workspace/collection/ACL metadata
   Verify vector count === chunk count before transitioning to READY
   Status: READY (or explicit FAILED with failedStage + errorMessage)
```

### 2.2 Query & Generation Pipeline (Read Path)
```text
[7. QUERY UNDERSTANDING]
   Validate query -> Classify query category (Factual / Policy / Procedural / Comparison / etc.)
   -> Normalize & tokenize -> Create RetrievalTrace record
        │
        ▼
[8. PERMISSION CHECKING (PRE-RETRIEVAL — NON-NEGOTIABLE)]
   Resolve authenticated user -> Verify OrganizationMembership + WorkspaceMembership
   -> Compute authorized CollectionIds & Document access scope on server
   -> Inject hard tenant + ACL filter into ALL retrieval queries
        │
        ▼
[9. HYBRID RETRIEVAL]
   Branch A: Lexical/Keyword Retrieval (BM25 + exact phrase boost) over authorized scope
   Branch B: Semantic Vector Retrieval (cosine similarity via IVectorStore) over authorized scope
   Fusion: Reciprocal Rank Fusion (RRF: score = Σ w_i / (k + rank_i)) or weighted score blend
   Note: Scores explicitly tagged as relative retrieval signals, NOT calibrated probabilities
        │
        ▼
[10. RERANKING]
   Pass top-N fused candidates to IRerankerProvider (Demo: deterministic lexical+coverage+section reranker)
   Record beforeRank, afterRank, rankDelta, rerankScore, and rerankLatencyMs
        │
        ▼
[11. CONTEXT ENGINEERING]
   Apply relevance threshold -> Near-duplicate removal (Jaccard/cosine dedup) -> Source diversity cap
   -> Strict token budget enforcement -> Conflict detection across docs -> Structured XML/JSON context
   -> Strip/neutralize indirect prompt-injection instructions inside retrieved document chunks
        │
        ▼
[12. GROUNDED GENERATION]
   If selectedChunks.length === 0 OR maxRelevance < abstentionThreshold -> Return INSUFFICIENT_EVIDENCE
   Else invoke IGenerationProvider -> Produce structured output:
   { answer, directEvidence[], inferences[], citations[], conflicts[], missingInfo[], uncertaintyNote }
        │
        ▼
[13. CITATION VALIDATION (POST-GENERATION GUARD)]
   For every citation returned by generator:
   Verify (a) document exists, (b) chunk exists, (c) belongs to active tenant, (d) user has read access,
   (e) chunk was in selected context. Reject/strip invalid citations; downgrade evidence-backed flag if 0 valid.
        │
        ▼
[14. USER RESPONSE] -> Persist Message + RetrievalTrace + ContextSnapshot + GeneratedAnswer + Citations
        │
        ▼
[15. FEEDBACK] -> User flags trace (Helpful / Wrong Citation / Irrelevant Retrieval / etc.)
        │
        ▼
[16. EVALUATION] -> Run versioned EvaluationDatasets (Retrieval + Generation + System metrics)
        │
        ▼
[17. CONTINUOUS IMPROVEMENT] -> Triage feedback -> Root cause -> Config version -> Re-evaluate -> Verify
```

---

## 3. Provider Abstraction Design

Every external or replaceable capability is isolated behind a clean TypeScript contract in `src/server/adapters/`:

| Interface | Key Methods | Demo Mode Implementation | Future Production Adapters |
| :--- | :--- | :--- | :--- |
| `IEmbeddingProvider` | `getMetadata()`, `embedBatch(texts)`, `checkCompatibility(indexDim, indexModel)` | `DemoDeterministicEmbeddingProvider` (`mode: 'SIMULATED'`, 128-dim deterministic feature-hash vectors) | `GeminiEmbeddingAdapter`, `OpenAIEmbeddingAdapter`, `VoyageAdapter`, `LocalEmbeddingAdapter` |
| `IVectorStore` | `upsert(records)`, `deleteByDocument(tenant, docId)`, `search(vector, filter, topK)`, `getHealth()`, `getIndexStatus(collectionId)` | `DemoInMemoryVectorStore` (`mode: 'SIMULATED'`, exact cosine scan + tenant/ACL filter) | `PgVectorStore`, `QdrantVectorStore`, `WeaviateVectorStore`, `PineconeVectorStore` |
| `IRerankerProvider` | `getMetadata()`, `rerank(query, candidates, limit)` | `DemoDeterministicReranker` (`mode: 'SIMULATED'`, phrase-proximity + heading-match + coverage scoring) | `CohereRerankAdapter`, `BgeCrossEncoderAdapter`, `VertexRankingAdapter` |
| `IGenerationProvider` | `getMetadata()`, `generateGrounded(request)` | `DemoGroundedGenerator` (`mode: 'SIMULATED'`, extractive-synthesized template grounded strictly in selected chunks + abstention + conflict flags) | `GeminiGenerationAdapter`, `OpenAIGenerationAdapter`, `AnthropicGenerationAdapter`, `LocalLlmAdapter` |
| `IDocumentParser` | `supports(mime, ext)`, `parse(buffer, meta)` | Real pure-TS parsers for `TXT`, `MD`, `CSV`, `JSON`, `HTML`; structured text-layer adapters for `PDF`/`DOCX` | `UnstructuredParserAdapter`, `ApacheTikaAdapter` |
| `IOcrAdapter` | `isConfigured()`, `extractScanned(buffer)` | `UnconfiguredOcrAdapter` (returns explicit `OCR_INTEGRATION_REQUIRED` state) | `GoogleDocumentAiOcr`, `AwsTextractOcr`, `TesseractWorkerOcr` |
| `ITraceExporter` | `isConfigured()`, `exportTrace(trace)` | `InternalTraceStoreExporter` + unconfigured stubs for `LangfuseExporter` & `OpenTelemetryExporter` | Active `Langfuse` & `OTLP` HTTP exporters |
| `IDataRepository` | Tenant-scoped CRUD methods for all 31 domain entities | `DemoSeededRepository` (explicitly labeled `DEMO PERSISTENCE`, in-memory with deterministic seed & reset) | `PostgresDrizzleRepository`, optional `FirestoreRepository` (only if explicitly approved) |

---

## 4. Demo-Mode Strategy & Honesty Contract

KnowledgeForge AI must be genuinely inspectable and testable in Google AI Studio without external runtime API keys while **never** misleading users about what is real versus simulated.

### 4.1 Explicit Mode Labels (Standardized UI & API Enum)
Every API response envelope and UI panel carries an execution metadata block (`executionMode`):
- `REAL_IMPLEMENTATION` — Deterministic real software logic (RBAC enforcement, tenant isolation, file validation, SHA-256 checksums, TXT/MD/CSV/JSON/HTML parsing, all 7 chunking strategies, BM25 keyword retrieval, RRF rank fusion, token-budget context assembly, indirect prompt-injection scanner, citation verification, IR metric math: Recall@K, Precision@K, MRR, MAP, nDCG@K, audit logging, config versioning).
- `DEMO_MODE` — Overall runtime environment banner when external infrastructure is not connected.
- `SIMULATED_EMBEDDINGS` — Deterministic feature-hashed vectors (cannot capture true neural semantics like synonyms unless terms overlap; clearly explained in UI tooltip & Embedding Settings).
- `SIMULATED_RETRIEVAL` — In-memory cosine scan combined with real BM25 lexical retrieval.
- `SIMULATED_RERANKING` — Deterministic multi-signal lexical/structural reranker demonstrating rank deltas and latency tracing.
- `SIMULATED_GENERATION` — Deterministic extractive-grounded synthesizer demonstrating strict citation binding, direct-vs-inference separation, conflict flagging, and `INSUFFICIENT_EVIDENCE` abstention.
- `INTEGRATION_REQUIRED` — Unconfigured external capabilities (OCR for scanned PDFs, pgvector/Qdrant, Langfuse/OpenTelemetry, SSO/SAML/SCIM, production LLM API keys).
- `NOT_EVALUATED` — Displayed for every evaluation metric until an evaluation run has actually executed against a dataset.

### 4.2 Bundled Deterministic Enterprise Corpus
To make demo exploration immediate and meaningful, the Demo Seed includes two distinct organizations (`Acme Cloud Corp` and `Northstar BioLabs` — enabling live multi-tenant isolation testing) and five rich knowledge collections in the default workspace:
1. **Engineering Knowledge** (API Architecture Spec, Incident Response Runbook, Deployment & Rollback SOP)
2. **HR Policies** (Global Remote Work & Expense Policy v2.4, Security Clearance & Onboarding Policy)
3. **Product Documentation** (Enterprise SSO & Permissions Guide, Rate Limits & SLA Tier Matrix)
4. **Legal & Compliance** (Data Retention & GDPR Subprocessor Addendum — restricted to `ORG_ADMIN` / `KNOWLEDGE_MANAGER` to demonstrate permission-aware retrieval!)
5. **Customer Support Knowledge** (Tier-2 Escalation Playbook + a **deliberately contradictory** legacy SLA doc to test Conflict Detection + an **untrusted document containing an indirect prompt-injection payload** to demonstrate Prompt Injection Defense!)
