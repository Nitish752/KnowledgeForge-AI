# Phase 0 — Product Requirements Document (PRD), Personas & Requirements

**Product:** KnowledgeForge AI — Enterprise Knowledge Intelligence Platform  
**Version:** 0.1.0 (Phase 0 Discovery & Architecture)  
**Status:** Awaiting Phase 0 Approval  
**Engineering Principle:** *No Unmeasured Expectations. No Unsupported Guarantees.*

---

## 1. Product Identity & Scope Boundary

### 1.1 Vision & Core Promise
KnowledgeForge AI transforms unstructured enterprise knowledge into a searchable, traceable, permission-aware intelligence system.

- **Primary Promise:** *"Ask questions across enterprise knowledge. Get evidence-backed answers with traceable sources."*
- **Product Independence:** KnowledgeForge AI is a completely standalone product and architecture, strictly independent of ForgePilot (separate repository, domain model, branding, and runtime).
- **What KnowledgeForge AI Is NOT:** It is not a generic chatbot wrapper, single-PDF Q&A toy, or unmeasured vector search demo.

### 1.2 Environment Scope Boundary

| Concern | Current Stage (Google AI Studio Build Mode) | Future Stage (Post-Export / Antigravity) |
| :--- | :--- | :--- |
| **Runtime** | React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Node.js/Express server (`tsx`) on port 3000 | Portable Node.js / containerized microservices + async ingestion workers |
| **Database** | Provider-independent repository interfaces backed by clearly labeled in-memory/file-backed **DEMO PERSISTENCE** (Firebase/Cloud SQL NOT provisioned without explicit approval) | PostgreSQL + `pgvector`, Qdrant, Weaviate, or Pinecone + enterprise object storage (S3/GCS) |
| **Embeddings & LLMs** | Provider-independent interfaces backed by deterministic **DEMO MODE** simulated adapters (`SIMULATED EMBEDDINGS`, `SIMULATED RERANKING`, `SIMULATED GENERATION`) requiring zero external runtime API keys | Production providers via adapter configuration (Google Gemini, OpenAI, Anthropic, Cohere/Cross-Encoder, local vLLM/Ollama) |
| **Document Parsing** | Real text extraction for TXT, Markdown, CSV, JSON, HTML; deterministic structured parser adapters for text-based PDF/DOCX where supported by pure JS/TS libraries; explicit **INTEGRATION REQUIRED** boundary for OCR / scanned PDFs / PPTX / XLSX | Dedicated OCR (Document AI / Textract / Unstructured), complex table parsers, async queues |
| **Observability** | First-class internal RAG trace store & UI trace viewer; external exporters (Langfuse, OpenTelemetry) defined as unconfigured integration boundaries | Active OpenTelemetry / Langfuse / Datadog pipelines |
| **Deployment** | Local preview inside AI Studio only — **NO deployment or public publishing** | Cloud Run / Kubernetes production deployment with KMS, VPC, SSO/SAML/SCIM |

---

## 2. User Personas

| Persona | Primary Role | Primary Goals | Key Pain Points | Primary Modules Used |
| :--- | :--- | :--- | :--- | :--- |
| **1. Elena (Platform Super Admin)** | `SUPER_ADMIN` | Provision organizations, enforce global governance, monitor audit logs and cross-org system health | Shadow AI usage, uncontrolled data exposure across tenants | A, N, R |
| **2. Marcus (Org Administrator)** | `ORG_ADMIN` | Manage workspaces, users, RBAC policies, model/embedding/retrieval settings, and compliance audits | Proving data isolation and tracking configuration drift | A, M, N, R |
| **3. Priya (Knowledge Manager)** | `KNOWLEDGE_MANAGER` | Ingest documents, organize collections, verify parsing/chunking quality, handle failed jobs, manage permissions | Broken PDF extractions, stale docs, opaque chunk splits | B, C, D, M, P |
| **4. Dev (RAG / AI Engineer)** | `KNOWLEDGE_MANAGER` / `ORG_ADMIN` | Tune hybrid weights, inspect retrieval/rerank stages, run evaluation datasets, diagnose hallucinations & regressions | Inability to measure Recall@K vs faithfulness or compare config changes | D, E, F, G, H, I, O, P, Q |
| **5. Sofia (Employee / Analyst)** | `MEMBER` | Ask natural-language questions across permitted collections, verify answers via source citations, submit feedback | Unverifiable AI answers, missing policy context, slow manual search | J, K, L, Q |
| **6. Liam (Compliance / Legal Reviewer)** | `READ_ONLY` / `ORG_ADMIN` | Audit exact source excerpts, check citation validity, inspect audit events and abstention behavior | Fabricated citations, unauthorized document leakage in answers | K, N, O, P, R |
| **7. Tariq (Support / Domain Specialist)** | `MEMBER` | Resolve customer/engineering issues quickly with procedural lookups and multi-document synthesis | Conflicting docs across product versions without conflict detection | G, I, J, K, L, Q |

---

## 3. Functional Requirements Summary (Modules A–R)

- **FR-A (Organization & Workspace Management):** CRUD for organizations, workspaces, memberships, 5-tier RBAC (`SUPER_ADMIN`, `ORG_ADMIN`, `KNOWLEDGE_MANAGER`, `MEMBER`, `READ_ONLY`), org-level configuration, activity history, strict tenant scoping on every record.
- **FR-B (Enterprise Document Management):** Upload, MIME/extension & size validation, SHA-256 checksum calculation, duplicate detection per collection, metadata & tag assignment, explicit 7-stage lifecycle (`UPLOADED → VALIDATING → PARSING → NORMALIZING → CHUNKING → INDEXING → READY`) plus explicit `FAILED` state with stage-level error details, reprocessing, deletion, version history, extracted content preview.
- **FR-C (Document Parsing & Normalization):** Modular 10-stage parser pipeline preserving title, filename, page number, heading hierarchy, section title, table boundaries, source location, metadata, and version. Explicit OCR adapter boundary (`INTEGRATION REQUIRED`) for scanned PDFs/images—never falsely claiming OCR capability.
- **FR-D (Intelligent Chunking Engine):** Configurable strategies (`FIXED_SIZE`, `RECURSIVE_CHARACTER`, `SENTENCE`, `PARAGRAPH`, `STRUCTURE_AWARE`, `HEADING_AWARE`, `OVERLAPPING`) with target/max/min size, overlap, token estimation strategy, and separator hierarchy. Prevents empty/tiny/duplicate chunks and broken document boundaries. Interactive Chunk Explorer UI.
- **FR-E (Embedding Architecture):** Provider-independent `EmbeddingProvider` interface tracking provider, model, version, vector dimensions, batching, retry/rate-limit hooks, status, and explicit dimension-mismatch compatibility guard requiring re-indexing on change. Deterministic `DEMO ONLY` embedding adapter for AI Studio.
- **FR-F (Vector Database & Knowledge Index):** Provider-independent `VectorStoreAdapter` supporting insert, update, delete, similarity search, metadata filtering, collection management, batch ops, index/health status. Future targets: PostgreSQL+pgvector, Qdrant, Weaviate, Pinecone. Clearly labeled `SIMULATED` in-memory demo store.
- **FR-G (Advanced Retrieval Engine):** Modular pipeline supporting semantic (vector), keyword (BM25/TF-IDF), lexical exact-match, hybrid retrieval with configurable weights, Reciprocal Rank Fusion (RRF), metadata filtering, collection scoping, and **mandatory pre-retrieval permission filtering**. Exposes Top-K, threshold, weights, and rerank limit. Scores never represented as calibrated probabilities.
- **FR-H (Reranking Engine):** Dedicated stage (`QUERY → INITIAL RETRIEVAL → CANDIDATE FUSION → RERANKING → CONTEXT SELECTION`) supporting cross-encoder and provider-based adapters, candidate limits, before/after rank delta inspection, score inspection, and latency measurement. Deterministic clearly labeled simulated reranker in Demo Mode.
- **FR-I (Context Engineering):** Dedicated assembly layer handling chunk selection, near-duplicate removal, strict token budget enforcement, source diversity, ordering strategy, conflict detection, and boundary preservation. Pre-generation Context Inspector UI.
- **FR-J (Grounded Answer Generation):** Provider-independent `GenerationProvider` (future Gemini/OpenAI/Anthropic/local adapters; deterministic simulated grounded generator in Demo Mode). Outputs structured answer, supporting evidence, citations, direct-vs-inference separation, conflict flags, missing info notes, and explicit **`INSUFFICIENT_EVIDENCE` abstention state**. Never labels unsourced answers as evidence-backed.
- **FR-K (Citation & Source Traceability):** Structured citations referencing document ID, title, filename, page, section, chunk ID, excerpt, and version. Server-side citation validator confirms document existence, chunk existence, active tenant ownership, and user access permission; rejects fabricated or cross-tenant citations.
- **FR-L (Conversational Knowledge Assistant):** Multi-turn chat, conversation history, collection scoping, follow-up context (never overriding tenant permissions), evidence panel, retrieval/context inspection drawer, citation viewer, feedback submission, new/delete conversation, and support for 8 query categories including insufficient-evidence queries.
- **FR-M (Knowledge Collections):** Collection CRUD, descriptions, document assignment, per-collection ACL permissions, metadata filters, indexing status, collection-scoped search, and collection analytics.
- **FR-N (Access Control & Enterprise Security):** Server-side RBAC + tenant/workspace/collection/document permission checks enforced **before** retrieved evidence reaches generation or UI. Untrusted document handling & indirect prompt injection defenses (instruction stripping/quarantining, data-instruction boundary isolation, injection pattern detection). Audit logging and rate-limiting interfaces.
- **FR-O (RAG Evaluation Framework):** Versioned evaluation datasets (`EvaluationDataset`, `EvaluationCase`), separate Retrieval (`Recall@K`, `Precision@K`, `MRR`, `MAP`, `nDCG@K`), Generation (`Faithfulness`, `Answer Relevance`, `Context Relevance`, `Citation Precision`, `Citation Recall`, `Unsupported Claim Rate`, `Correct Abstention Rate`), and System metrics. Explicit `NOT EVALUATED` state before execution. Historical comparisons & threshold alerting.
- **FR-P (RAG Observability & LLMOps):** End-to-end 8-stage execution trace (`USER QUERY → QUERY PROCESSING → RETRIEVAL → RERANKING → CONTEXT ASSEMBLY → GENERATION → CITATION VALIDATION → RESPONSE`), ingestion/chunking/indexing monitoring, latency/error tracking, and unconfigured future Langfuse/OpenTelemetry exporter interfaces.
- **FR-Q (Human Feedback & Continuous Improvement):** Structured feedback taxonomy (`HELPFUL`, `NOT_HELPFUL`, `INCORRECT_ANSWER`, `MISSING_INFORMATION`, `WRONG_CITATION`, `IRRELEVANT_RETRIEVAL`, `CONFLICTING_INFORMATION`) tied to `traceId`. Controlled improvement workflow (`FEEDBACK → ISSUE CLASSIFICATION → ROOT CAUSE → CORRECTIVE ACTION → EVALUATION → VERIFIED IMPROVEMENT`); never auto-mutates production config.
- **FR-R (Administration & Governance):** Unified governance for orgs, users, workspaces, collections, documents, jobs, access policies, model/embedding/retrieval configs, evaluation results, audit logs, and versioned configuration change history.

---

## 4. Non-Functional Requirements (NFRs)

| ID | Category | Requirement | Measurable Acceptance Criterion |
| :--- | :--- | :--- | :--- |
| **NFR-01** | **Tenant Isolation** | Zero cross-tenant or unauthorized data exposure in retrieval, generation, citations, traces, or APIs | 100% pass rate on automated cross-tenant and permission-boundary security tests (0 unauthorized chunks leaked) |
| **NFR-02** | **Honesty & Labeling** | Zero misrepresentation of simulated components or unrun metrics | 100% of simulated stages carry explicit `DEMO MODE` / `SIMULATED_*` badges; unrun metrics strictly render `NOT EVALUATED` |
| **NFR-03** | **Validation & Type Safety** | Strict TypeScript compilation and runtime Zod validation on all API boundaries | `tsc --noEmit` exits with 0 errors; 100% of `/api/v1/*` routes validate payloads via Zod and return structured 400/422 errors |
| **NFR-04** | **Portability** | Zero lock-in to AI Studio runtime internals | All storage, vector, embedding, rerank, generation, OCR, and tracing calls pass through TypeScript interfaces under `src/server/adapters/` |
| **NFR-05** | **Determinism (Demo)** | Demo mode produces reproducible retrieval, chunking, and evaluation results | Identical queries against identical demo corpus/config produce deterministic ranks, citations, and evaluation metrics across runs |
| **NFR-06** | **Performance (Demo)** | Responsive local pipeline execution for interactive inspection | Demo retrieval + rerank + context + generation pipeline completes in `< 500ms` p95 on bundled enterprise corpus (measured locally, not claimed as production scale) |
| **NFR-07** | **Responsiveness & A11y** | Enterprise SaaS usability across desktop and tablet viewports | Zero horizontal overflow at `1280px` and `768px`; keyboard-navigable controls, semantic landmarks, clear loading/empty/error states |
| **NFR-08** | **Testability** | Automated verification via Vitest across unit, service, security, and RAG evaluation suites | `vitest run` executes cleanly with passing tests for chunking, hybrid fusion, citation validation, RBAC/tenant isolation, prompt injection defense, and evaluation metrics |
