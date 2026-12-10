# Phase 0 — UI Sitemap & Frontend Component Architecture

**Product:** KnowledgeForge AI  
**Version:** 0.1.0 (Phase 0 Discovery & Architecture)

---

## 1. Visual & Design Direction

- **Aesthetic:** Crisp, high-density enterprise technical workbench (inspired by Linear, Stripe Dashboard, and Datadog) — high-contrast neutral surfaces (`slate`/`zinc`), structured hairlines, restrained cobalt/indigo primary accent, monospace typography for IDs, scores, token budgets, checksums, and latency traces, and semantic color-coding solely for operational states (`READY`, `PROCESSING`, `FAILED`, `INSUFFICIENT_EVIDENCE`, `DEMO MODE`, `NOT EVALUATED`).
- **Explicit Honesty Chrome:** A slim persistent runtime-mode indicator in the top application bar displays the active tenant, workspace, role, and explicit `DEMO MODE` status (clickable to inspect which modules are `REAL IMPLEMENTATION` vs `SIMULATED` vs `INTEGRATION REQUIRED`).
- **Zero Decorative Fake Data:** No invented production gauges or fake charts. Every chart or KPI reflects actual deterministic state from the backend store or explicitly renders `NOT EVALUATED`.

---

## 2. Complete UI Sitemap (All 26 Required Screens)

| # | Screen Name | Route Path | Navigation Section | Required Roles | Key State & Mode Indicators |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Landing / Product Overview** | `/` | Public / Entry | Public | Product architecture overview, interactive pipeline diagram, Demo Mode disclaimer, CTA to Sign In / Enter Workbench |
| 2 | **Authentication Interface** | `/auth` | Public / Entry | Public | Role/Org Demo Persona Switcher (`SUPER_ADMIN`, `ORG_ADMIN`, `KNOWLEDGE_MANAGER`, `MEMBER`, `READ_ONLY` across 2 tenants) + future SSO/SAML boundary note |
| 3 | **Organization Dashboard** | `/org` | Overview | `ORG_ADMIN`+ | Multi-workspace summary, indexed document counts, active policies, recent audit events, tenant health |
| 4 | **Workspace Dashboard** | `/workspace` | Overview | All Auth | Workspace collections, document pipeline status breakdown, recent traces, latest evaluation status (`NOT EVALUATED` until run) |
| 5 | **Knowledge Assistant** | `/assistant` | Intelligence | All Auth | Multi-turn chat, collection selector, concise/detailed toggle, inline verified citations, Evidence Panel, Retrieval/Context drawer, Abstention state, Feedback buttons |
| 6 | **Document Library** | `/documents` | Knowledge | All Auth | Filterable table (collection, status, tags, injection flags), duplicate/version metadata, quick reprocess/delete actions |
| 7 | **Document Upload** | `/documents/upload` | Knowledge | `KNOWLEDGE_MANAGER`+ | Drag/drop & paste upload, supported format matrix (`REAL` vs `OCR INTEGRATION REQUIRED`), metadata/tags/ACL form, SHA-256 duplicate feedback |
| 8 | **Document Processing Monitor** | `/documents/processing` | Knowledge | `KNOWLEDGE_MANAGER`+ | Live 7-stage lifecycle pipeline board (`UPLOADED → ... → READY` / `FAILED`), stage durations, explicit failure diagnostics, retry action |
| 9 | **Document Detail** | `/documents/:id` | Knowledge | Authorized | Metadata, version history, extracted normalized text, detected headings/tables, prompt-injection scan report, chunk link |
| 10 | **Chunk Explorer** | `/documents/:id/chunks` | Knowledge | Authorized | Side-by-side chunk list & inspector showing chunk ID, page, section, char offsets, token estimate, overlap highlights, strategy re-chunk preview |
| 11 | **Knowledge Collections** | `/collections` | Knowledge | All Auth | Collection cards/table, indexing health (`READY` / `REINDEX_REQUIRED`), ACL summary, collection-scoped search trigger |
| 12 | **Retrieval Playground** | `/retrieval/playground` | Retrieval Lab | All Auth | Interactive query workbench comparing Keyword (BM25), Semantic (`SIMULATED`), and Hybrid (RRF) with live parameter sliders |
| 13 | **Retrieval Inspection** | `/retrieval/inspect` | Retrieval Lab | All Auth | Stage-by-stage score breakdown: Lexical rank, Semantic rank, RRF fused score, Rerank before/after delta table (`SIMULATED RERANKING`) |
| 14 | **Context Inspector** | `/retrieval/context` | Retrieval Lab | All Auth | Token budget bar, selected vs dropped chunks with drop reasons (dedupe/diversity/threshold/budget), conflict alerts, injection sanitization count |
| 15 | **Citation Viewer** | `/citations/:traceId` | Retrieval Lab | Authorized | Full citation traceability view linking every claim to exact document, page, section, chunk excerpt, version, and validation badge |
| 16 | **Evaluation Dashboard** | `/evaluation` | Evaluation | All Auth | Retrieval (`Recall@K`, `Precision@K`, `MRR`, `MAP`, `nDCG@K`), Generation & System metric cards (`NOT EVALUATED` before run), run trigger, historical diff, threshold pass/fail |
| 17 | **Evaluation Dataset Manager** | `/evaluation/datasets` | Evaluation | `KNOWLEDGE_MANAGER`+ | Versioned datasets, case editor (question, expected docs/chunks, abstention flag, query category, difficulty) |
| 18 | **RAG Tracing Dashboard** | `/observability/traces` | LLMOps | `KNOWLEDGE_MANAGER`+ | Filterable trace list + 8-stage waterfall timeline (`USER QUERY → ... → RESPONSE`) with stage latencies, statuses, and Langfuse/OTel unconfigured boundary panel |
| 19 | **Feedback Manager** | `/observability/feedback` | LLMOps | `KNOWLEDGE_MANAGER`+ | Triage queue across 7 feedback categories, linked `traceId`, structured workflow advancement (`NEW → ... → VERIFIED`), linked eval run verification |
| 20 | **Model & Provider Settings** | `/settings/models` | Configuration | `ORG_ADMIN`+ | Provider registry (`Demo Grounded Generator` active; `Gemini`, `OpenAI`, `Anthropic`, `Local` marked `INTEGRATION REQUIRED` with adapter docs) |
| 21 | **Embedding Settings** | `/settings/embeddings` | Configuration | `ORG_ADMIN`+ | Active model metadata, dimensions (`128` demo), compatibility checker button, explicit `REINDEX_REQUIRED` warning banner on dimension changes |
| 22 | **Retrieval Configuration** | `/settings/retrieval` | Configuration | `KNOWLEDGE_MANAGER`+ | Versioned retrieval config editor (Top-K, threshold, weights, RRF `k`, rerank limit, context budget) + immutable version history & diff |
| 23 | **User Management** | `/admin/users` | Governance | `ORG_ADMIN`+ | Org/workspace user directory, role assignments, membership management |
| 24 | **Access Control** | `/admin/access-control` | Governance | `ORG_ADMIN`+ | RBAC matrix view, collection permission editor, document access policies, live permission-simulation preview |
| 25 | **Audit Logs** | `/admin/audit-logs` | Governance | `ORG_ADMIN`+ | Immutable filterable audit trail (`DOC_UPLOAD`, `ACCESS_DENIED`, `INJECTION_FLAGGED`, `CONFIG_UPDATED`, `EVAL_RUN`) |
| 26 | **Organization Settings** | `/admin/org-settings` | Governance | `ORG_ADMIN`+ | Organization metadata, retention policy, workspace creation, future SSO/SAML/SCIM integration status |

---

## 3. Modular Frontend Component Architecture

```text
src/client/
├── App.tsx                           # Router, ErrorBoundary, AuthProvider, TenantProvider
├── api/
│   ├── client.ts                     # Typed fetch wrapper (Bearer token in memory, requestId, error normalization)
│   └── endpoints.ts                  # Typed endpoint functions mirroring /api/v1/*
├── context/
│   ├── AuthContext.tsx               # Active session, role, persona switcher, permissions helper
│   └── WorkspaceContext.tsx          # Active org, workspace, collections cache
├── components/
│   ├── layout/
│   │   ├── AppShell.tsx              # Collapsible sidebar, top context bar, main viewport
│   │   ├── TopContextBar.tsx         # Org/Workspace switcher, role badge, DEMO MODE drawer trigger
│   │   └── SidebarNav.tsx            # Grouped navigation with RBAC visibility filtering
│   ├── primitives/
│   │   ├── ExecutionModeBadge.tsx    # Standardized badges: DEMO MODE, SIMULATED_*, REAL, INTEGRATION_REQUIRED, NOT_EVALUATED
│   │   ├── StatusBadge.tsx           # Document lifecycle & job status badges
│   │   ├── DataTable.tsx             # Sortable, filterable enterprise table with empty/loading states
│   │   ├── MetricCard.tsx            # Value + formula tooltip + target/threshold bar (or NOT EVALUATED)
│   │   ├── ErrorBoundary.tsx         # Route-level React error boundary
│   │   └── EmptyState.tsx            # Clear actionable empty & error states
│   └── rag/
│       ├── CitationChip.tsx          # Interactive citation badge opening CitationDrawer / Viewer
│       ├── EvidencePanel.tsx         # Supporting chunks, direct vs inference, conflicts, missing info
│       ├── TraceWaterfall.tsx        # 8-stage execution timeline with latency breakdown
│       └── PipelineStepper.tsx       # 7-stage document ingestion status indicator
└── pages/                            # 26 clean route-level page modules grouped by domain
    ├── overview/                     # LandingPage, AuthPage, OrgDashboardPage, WorkspaceDashboardPage
    ├── assistant/                    # AssistantPage
    ├── knowledge/                    # DocumentLibraryPage, DocumentUploadPage, ProcessingMonitorPage, DocumentDetailPage, ChunkExplorerPage, CollectionsPage
    ├── retrieval/                    # RetrievalPlaygroundPage, RetrievalInspectionPage, ContextInspectorPage, CitationViewerPage
    ├── evaluation/                   # EvaluationDashboardPage, EvaluationDatasetManagerPage
    ├── observability/                # TracesDashboardPage, FeedbackManagerPage
    ├── settings/                     # ModelSettingsPage, EmbeddingSettingsPage, RetrievalConfigPage
    └── governance/                   # UserManagementPage, AccessControlPage, AuditLogsPage, OrgSettingsPage
```
