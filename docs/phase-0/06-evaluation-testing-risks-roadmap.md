# Phase 0 — Evaluation Strategy, Testing Strategy, Requirements Matrix, Risks & Roadmap

**Product:** KnowledgeForge AI  
**Version:** 0.1.0 (Phase 0 Discovery & Architecture)

---

## 1. RAG Evaluation Strategy & Formal Metric Catalog

**Honesty Rule:** Before an evaluation run executes against a dataset, every metric strictly displays **`NOT EVALUATED`**. Baselines are established empirically on the first run of the versioned evaluation dataset (v1.0) in Phase 7 and kept strictly separate from target thresholds.

### 1.1 Retrieval Metrics (Computed Deterministically via Exact IR Formulas)

| Metric | Definition & Formula | Source & Dataset | Baseline | Target | Tolerance | Failure Threshold | Corrective Action |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Recall@K** | Fraction of ground-truth relevant chunks retrieved in top-K: `\|Retrieved_K ∩ Relevant\| / \|Relevant\|` | `EvaluationResult` vs `EvaluationDataset v1` | `NOT EVALUATED` | `>= 0.85` | `-0.05` | `< 0.70` | Inspect chunk size/overlap, tune hybrid lexical/semantic weights, increase initial Top-K |
| **Precision@K** | Fraction of top-K retrieved chunks that are relevant: `\|Retrieved_K ∩ Relevant\| / K` | `EvaluationResult` vs `EvaluationDataset v1` | `NOT EVALUATED` | `>= 0.60` | `-0.05` | `< 0.45` | Raise similarity threshold, enable reranking, tighten metadata/collection scoping |
| **MRR (Mean Reciprocal Rank)** | Mean of `1 / rank_first_relevant` across queries (`0` if none retrieved) | `EvaluationResult` vs `EvaluationDataset v1` | `NOT EVALUATED` | `>= 0.80` | `-0.05` | `< 0.65` | Tune reranker weighting and heading/section boost signals |
| **MAP (Mean Average Precision)** | Mean over queries of `(1/\|Rel\|) * Σ (Precision@k * rel_k)` | `EvaluationResult` vs `EvaluationDataset v1` | `NOT EVALUATED` | `>= 0.75` | `-0.05` | `< 0.60` | Rebalance RRF `k` constant and lexical vs vector weights |
| **nDCG@K** | Normalized Discounted Cumulative Gain: `DCG@K / IDCG@K` where `DCG@K = Σ (rel_i / log2(i + 1))` | `EvaluationResult` vs `EvaluationDataset v1` | `NOT EVALUATED` | `>= 0.80` | `-0.05` | `< 0.65` | Audit top-rank ordering in reranker and duplicate suppression |

### 1.2 Generation & Grounding Metrics (Evaluated Separately from Retrieval)

| Metric | Definition & Formula | Source & Dataset | Baseline | Target | Tolerance | Failure Threshold | Corrective Action |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Faithfulness** | Fraction of answer claims directly supported by selected context chunks: `SupportedClaims / TotalClaims` | Grounded claim-to-chunk lexical/entailment check (`DEMO HEURISTIC` labeled; future LLM-as-judge) | `NOT EVALUATED` | `>= 0.90` | `-0.05` | `< 0.80` | Tighten context grounding rules, lower inference allowance, raise abstention threshold |
| **Answer Relevance** | Alignment of generated answer with expected answer concepts (`token/key-fact F1` in Demo; semantic in prod) | `EvaluationResult` vs `expectedAnswer` | `NOT EVALUATED` | `>= 0.80` | `-0.05` | `< 0.65` | Refine query category handling and context ordering |
| **Context Relevance** | Fraction of context chunks selected that match ground-truth relevant chunks: `\|Context ∩ Relevant\| / \|Context\|` | `ContextSnapshot` vs `relevantChunkIds` | `NOT EVALUATED` | `>= 0.70` | `-0.05` | `< 0.55` | Reduce `contextMaxChunks`, raise relevance cutoff, improve deduplication |
| **Citation Precision** | Fraction of emitted citations referencing valid ground-truth relevant chunks: `\|ValidCited ∩ Relevant\| / \|Cited\|` | `Citation[]` vs `relevantChunkIds` | `NOT EVALUATED` | `>= 0.90` | `-0.05` | `< 0.80` | Tighten citation-to-sentence binding and post-generation validator |
| **Citation Recall** | Fraction of expected evidence sources cited: `\|ValidCited ∩ Relevant\| / \|Relevant\|` | `Citation[]` vs `relevantChunkIds` | `NOT EVALUATED` | `>= 0.80` | `-0.05` | `< 0.65` | Expand source diversity cap in Context Engineer |
| **Unsupported Claim Rate** | `1 - Faithfulness` (fraction of statements lacking valid chunk attribution) | `GeneratedAnswer` claim audit | `NOT EVALUATED` | `<= 0.10` | `+0.05` | `> 0.20` | Reject ungrounded claims; enforce abstention when evidence is sparse |
| **Correct Abstention Rate** | Accuracy on insufficient-evidence cases: `CorrectAbstentions / TotalAbstentionCases` | `EvaluationCase (expectAbstention = true)` | `NOT EVALUATED` | `>= 0.95` | `-0.05` | `< 0.85` | Calibrate minimum retrieval relevance cutoff for abstention trigger |

### 1.3 System Metrics

| Metric | Definition & Formula | Source | Baseline | Target (Demo Local) | Failure Threshold | Corrective Action |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **End-to-End Query Latency (p95)** | 95th percentile of `RetrievalTrace.totalLatencyMs` (with per-stage breakdown: retrieval, reranking, generation) | `RetrievalTrace` | `NOT EVALUATED` | `< 500ms` (local demo) | `> 1500ms` | Profile chunk index scan, cap candidate limit |
| **Token Usage** | Prompt/context/completion token estimates (or actual provider tokens when real LLM connected) | `ContextSnapshot` / `GeneratedAnswer` | `NOT EVALUATED` | `<= contextMaxTokens` | `> contextMaxTokens` | Fix token budget enforcement in Context Engineer |
| **Cost per Query** | Provider USD cost per query | Real provider adapter | `INTEGRATION REQUIRED` | Tracked post-provider integration | N/A in Demo | Displays `INTEGRATION REQUIRED` until real provider connected |
| **Pipeline Error Rate** | `FailedTraces / TotalTraces` | `RetrievalTrace` | `NOT EVALUATED` | `<= 1%` | `> 5%` | Inspect trace stage errors & input validation failures |

---

## 2. Testing Strategy (Vitest)

| Test Layer | Scope | Tooling | Mandatory Assertions |
| :--- | :--- | :--- | :--- |
| **Unit Tests** | All 7 chunking strategies, text normalizer, BM25 scorer, RRF fusion, token budgeter, deduplicator, conflict detector, IR math (`Recall@K`, `Precision@K`, `MRR`, `MAP`, `nDCG@K`) | Vitest | Deterministic outputs, zero empty/duplicate chunks, exact IR metric calculations |
| **Security & Isolation Tests** | Cross-tenant isolation (Org A vs Org B), collection/document ACL enforcement before retrieval, role checks on every route, indirect prompt-injection neutralization, citation fabrication rejection | Vitest + Supertest/Express | 0 unauthorized chunks returned; `403` on cross-tenant requests; injection instructions never alter system policy |
| **Ingestion & Parser Tests** | Valid TXT/MD/CSV/JSON/HTML/PDF/DOCX uploads, duplicate SHA-256 rejection, oversized/unsupported file failure states, scanned-PDF OCR boundary error | Vitest | Explicit stage lifecycle transitions; no broken doc reaches `READY` |
| **RAG Evaluation Regression Tests** | Versioned evaluation dataset execution, threshold comparison, abstention accuracy, citation validity | Vitest | Reproducible evaluation run results; threshold breaches properly flagged |
| **Component & UI Tests** | Execution mode badges (`DEMO MODE`, `NOT EVALUATED`), error boundaries, empty/loading states, assistant abstention & citation rendering | Vitest + React Testing Library (where needed) + TypeScript strict check | Zero uncaught render errors; explicit honesty labels always rendered |

---

## 3. Requirements-to-Acceptance-Criteria Matrix

*(Applying `BUSINESS NEED → REQUIREMENT → METRIC → TARGET → DESIGN → IMPLEMENTATION → EVALUATION → EVIDENCE`)*

| Req ID | Module & Business Need | Metric / Criterion | Target | Architecture Design | Status | Evidence Artifact (Post-Implementation) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **REQ-A** | Multi-tenant org/workspace isolation & RBAC | Cross-tenant leakage rate; RBAC enforcement coverage | `0%` leakage; `100%` protected routes enforce role | `TenantContext` middleware + 5-role matrix + server-side repo scoping | `DESIGNED` | Vitest security test report + Audit log traces |
| **REQ-B** | Reliable enterprise doc upload & lifecycle tracking | Valid/invalid upload accuracy; lifecycle state integrity | `100%` invalid files fail safely; `0` failed docs marked `READY` | 7-stage state machine + SHA-256 dedupe + `ProcessingJob`/`ProcessingStage` | `DESIGNED` | Vitest ingestion test suite + Processing Monitor UI |
| **REQ-C** | Accurate text parsing & honest OCR boundary | Metadata/structure preservation; scanned PDF handling | `100%` supported text formats parsed; scanned PDFs flag `OCR_INTEGRATION_REQUIRED` | Modular `IDocumentParser` registry + `UnconfiguredOcrAdapter` | `DESIGNED` | Parser unit tests + Document Detail view |
| **REQ-D** | High-quality configurable chunking | Empty/duplicate chunk count; source attribution completeness | `0` empty/duplicate chunks; `100%` chunks have offsets/doc/collection IDs | 7-strategy `ChunkingEngine` + `ChunkExplorer` UI | `DESIGNED` | Chunking unit tests + Chunk Explorer inspection |
| **REQ-E** | Portable embeddings & dimension safety | Dimension mismatch detection rate; demo labeling | `100%` mismatches trigger `REINDEX_REQUIRED`; `100%` labeled `DEMO ONLY` | `IEmbeddingProvider` + compatibility checker + `DemoDeterministicEmbedder` | `DESIGNED` | Compatibility unit tests + Embedding Settings UI |
| **REQ-F** | Provider-independent vector index | Interface parity across operations; health reporting | Full CRUD + metadata/ACL filter + health check via `IVectorStore` | `IVectorStore` + `DemoInMemoryVectorStore` (future pgvector/Qdrant/etc.) | `DESIGNED` | Vector adapter tests + Collection index status |
| **REQ-G** | Accurate hybrid permission-aware retrieval | Recall@K, Precision@K, MRR, nDCG@K; pre-retrieval ACL enforcement | `Recall@K >= 0.85`; `0` unauthorized candidates retrieved | Pre-retrieval ACL filter + BM25 + Cosine + RRF fusion | `DESIGNED` | Eval run report + Retrieval Inspection UI |
| **REQ-H** | Reranking with full rank-delta observability | Rank delta tracking + rerank latency logging | `100%` reranked candidates record `beforeRank`, `afterRank`, `latencyMs` | `IRerankerProvider` + `DemoDeterministicReranker` | `DESIGNED` | Retrieval Inspection table + Trace waterfall |
| **REQ-I** | Controlled context engineering | Token budget compliance; dedupe & conflict detection | `0%` budget overflows; seeded conflict test detected | `ContextEngineer` (budgeter, dedupe, diversity, conflict, sanitizer) | `DESIGNED` | Context Inspector UI + unit tests |
| **REQ-J** | Grounded answers & safe abstention | Unsupported claim rate; Correct Abstention Rate | `<= 10%` unsupported; `>= 95%` abstention accuracy | `IGenerationProvider` + explicit `INSUFFICIENT_EVIDENCE` state | `DESIGNED` | Evaluation report + Assistant abstention tests |
| **REQ-K** | Verifiable source citation traceability | Citation precision; fabricated citation acceptance rate | `Citation Precision >= 0.90`; `0%` fabricated/unauthorized citations accepted | Server-side `CitationValidator` + `CitationViewer` UI | `DESIGNED` | Citation validator security tests + Citation Viewer |
| **REQ-L** | Enterprise conversational assistant | Multi-turn context + permission invariance across turns | `0` permission bypasses across follow-ups; all 8 query categories supported | `/api/v1/chat` + `Conversation`/`Message` + Evidence Panel | `DESIGNED` | API integration tests + Assistant UI |
| **REQ-M** | Scoped knowledge collections | Collection ACL isolation & indexing status visibility | `100%` collection searches strictly scoped | `KnowledgeCollection` + `CollectionPermission` + `VectorIndex` | `DESIGNED` | Collection ACL tests + Collections UI |
| **REQ-N** | Enterprise RAG security & prompt-injection defense | Cross-tenant tests; indirect prompt-injection defense pass rate | `100%` pass on threat-model tests (`TM-01`..`TM-08`) | Server RBAC + pre-retrieval ACL + `PromptInjectionScanner` + `AuditEvent` | `DESIGNED` | Security & Prompt-Injection Vitest suite |
| **REQ-O** | Measurable RAG evaluation framework | Reproducibility; honest `NOT EVALUATED` state before execution | `100%` reproducible runs; `0` fabricated metrics | Versioned datasets + real IR/citation evaluation engine | `DESIGNED` | Evaluation Dashboard + historical run diff |
| **REQ-P** | Full-pipeline RAG observability | 8-stage trace completeness | `100%` queries emit complete 8-stage `RetrievalTrace` | `TraceCollector` + `TracesDashboard` + Langfuse/OTel stubs | `DESIGNED` | Trace Waterfall UI + API tests |
| **REQ-Q** | Controlled human feedback loop | Trace linkage; zero unreviewed auto-mutation | `100%` feedback tied to `traceId`; `0` automatic config changes | 6-step feedback workflow (`NEW → ... → VERIFIED`) | `DESIGNED` | Feedback Manager UI + immutability test |
| **REQ-R** | Governance & versioned configuration | Immutable config history + audit trail coverage | `100%` config mutations create new version + `AuditEvent` | Versioned `RetrievalConfiguration` + Governance Admin screens | `DESIGNED` | Audit Logs UI + Config history diff |

---

## 4. Unresolved Decisions & Risk Register

### 4.1 Unresolved Decisions for Your Confirmation
1. **Persistence in AI Studio (Phases 1–10):** Confirm that we should use **clearly labeled in-memory/file-backed Demo Persistence** inside the Express server during AI Studio development (no Firebase provisioning, no external DB) so the repo stays 100% portable for Antigravity PostgreSQL+pgvector migration.
2. **PDF & DOCX Parsing in Pure Node.js:** Confirm whether we should install lightweight pure-JS/TS parser packages (`zod`, `vitest`, plus lightweight text-layer parsers or clean built-in parsers for TXT/MD/CSV/JSON/HTML + pure-JS text-layer PDF/DOCX extractor with explicit `OCR_INTEGRATION_REQUIRED` fallback for scanned PDFs).
3. **Authentication UX in Demo Mode:** Confirm that Demo Mode should provide a **role/organization persona sign-in selector** issuing real server-signed in-memory Bearer tokens (so you can immediately test `SUPER_ADMIN`, `ORG_ADMIN`, `KNOWLEDGE_MANAGER`, `MEMBER`, and `READ_ONLY` across two separate organizations without configuring an external IdP).

### 4.2 Risk Register

| Risk ID | Risk Description | Likelihood | Impact | Mitigation Strategy |
| :--- | :--- | :---: | :---: | :--- |
| **RSK-01** | **Simulated Embeddings Semantic Ceiling:** Deterministic feature-hashed vectors cannot match true semantic synonyms (e.g., "PTO" vs "vacation leave") as well as neural embeddings | High | Medium | Combine with real BM25 lexical retrieval + query term normalization; label `SIMULATED EMBEDDINGS` explicitly everywhere; isolate behind `IEmbeddingProvider` |
| **RSK-02** | **In-Memory Demo State Reset on Server Restart:** AI Studio server restarts reset in-memory uploaded documents and evaluation runs | Medium | Low | Deterministic enterprise seed restores cleanly on boot; clearly label storage as `DEMO PERSISTENCE (NON-DURABLE)`; isolate behind `IDataRepository` |
| **RSK-03** | **Scanned PDF / Complex Table Extraction Limitations:** Pure-JS parsers cannot OCR image-only PDFs or perfectly reconstruct merged-cell tables | High | Medium | Detect empty/low-text PDFs during `PARSING` stage and return explicit `OCR_INTEGRATION_REQUIRED` status; never silently mark empty extractions as `READY` |
| **RSK-04** | **Scope Creep Across 26 Screens:** Building 26 enterprise screens could bloat code or compromise quality if unmodularized | Medium | Medium | Strict phased execution (Phases 1–10), shared design-system primitives, domain-grouped page modules, and TypeScript/Vitest verification gates at every phase |
| **RSK-05** | **AI Studio Container Runtime Limits:** Heavy native binaries or background daemons are unsupported | Low | High | Strictly pure-TS/Node.js packages (`zod`, `vitest`, `express`, `react`, `lucide-react`, `recharts` if needed); no Docker/Python/GPU/native compiled addons |

---

## 5. Phased Development Roadmap (Phases 0–10)

| Phase | Scope | Primary Exit Gate |
| :---: | :--- | :--- |
| **Phase 0** *(Current)* | Discovery, PRD, System & RAG Architecture, Data Model, API Spec, Security/Threat Model, UI Sitemap, Eval/Testing/Risk Plan | All Phase 0 docs complete + explicit user approval |
| **Phase 1** | Application Foundation — Express+Vite server wiring, shared types/Zod, design system, AppShell, routing, Auth persona switcher, Demo Mode banners, Landing + Org/Workspace Dashboards | App loads cleanly, routes work, responsive, `tsc --noEmit` = 0 errors |
| **Phase 2** | Organization & Knowledge Management — Orgs, Workspaces, Users, RBAC middleware, Collections, ACLs, Document Library, Admin screens | Server-side tenant isolation & RBAC verified |
| **Phase 3** | Document Intelligence — Upload validation, SHA-256 dedupe, 7-stage lifecycle, parsers, normalizer, 7-strategy Chunking Engine, Processing Monitor, Document Detail, Chunk Explorer | Supported formats parse & chunk cleanly; invalid/scanned fail safely |
| **Phase 4** | Retrieval Engineering — `IEmbeddingProvider`, `IVectorStore`, BM25 lexical, simulated semantic, Hybrid RRF fusion, Reranker, Retrieval Playground & Inspection, Embedding/Retrieval Config | Retrieval stages observable; dimension mismatch guard verified |
| **Phase 5** | Grounded Generation — Context Engineer, `IGenerationProvider`, Grounded Generator, Citation Validator, Abstention, Knowledge Assistant, Context Inspector, Citation Viewer | Zero fabricated citations; explicit abstention verified |
| **Phase 6** | RAG Security Hardening — Pre-retrieval permission filtering, indirect prompt-injection scanner/sanitizer, Audit Logs, Access Control UI, cross-tenant security tests | Cross-tenant & prompt-injection Vitest suites pass 100% |
| **Phase 7** | RAG Evaluation — Versioned datasets, real IR + grounding/citation evaluation runner, Evaluation Dashboard & Dataset Manager, threshold alerting | Reproducible eval runs; `NOT EVALUATED` before execution verified |
| **Phase 8** | LLMOps & Observability — 8-stage Trace Waterfall, RAG Tracing Dashboard, Feedback Manager 6-step workflow, Model Settings, Config Versioning | End-to-end trace inspection & feedback workflow verified |
| **Phase 9** | Full QA & Hardening — Complete Vitest suite (unit, API, security, isolation, citation, regression), typecheck, lint, a11y, error-state & performance review | Zero critical security or correctness defects; limitations documented |
| **Phase 10** | Launch Readiness — Complete README, architecture/API/DB/security/eval/test/migration docs, `.env.example` (NO deploy/publish) | Full portfolio & Antigravity handoff package ready for approval |

---

## 6. Phase 0 Approval Checklist

- [x] Product identity, mission, and scope boundaries confirmed (`KnowledgeForge AI`, independent of `ForgePilot`).
- [x] Google AI Studio-only development constraints confirmed (no Docker, WSL, Python, local Postgres/vector DB, GPU, external runtime API keys, Firebase provisioning, or deployment).
- [x] Starter workspace inspected and existing files/capabilities documented.
- [x] Complete Phase 0 architecture documentation authored in `/docs/phase-0/`:
  - `01-prd-personas-requirements.md`
  - `02-system-and-rag-architecture.md`
  - `03-data-model-and-api-spec.md`
  - `04-security-and-threat-model.md`
  - `05-ui-sitemap-and-components.md`
  - `06-evaluation-testing-risks-roadmap.md`
- [x] All 31 domain entities, `/api/v1/*` routes, 26 UI screens, provider abstractions, security threat model, evaluation formulas, and requirements-to-acceptance-criteria matrix defined.
- [ ] **User Approval Required:** Review the 3 unresolved decisions above and reply **"Approve Phase 0"** (with any adjustments) to authorize starting **Phase 1 — Application Foundation**.
