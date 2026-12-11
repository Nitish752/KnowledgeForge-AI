# KnowledgeForge AI — Complete 17-Stage RAG Pipeline Specification & Verification

**Product:** KnowledgeForge AI (Enterprise Knowledge Intelligence Platform)  
**Source of Truth:** `src/shared/constants/rbac.ts` (`RAG_17_STAGE_PIPELINE`), `src/server/services/ingestion/ingestionService.ts`, `src/server/services/ragPipelineService.ts`, `src/server/services/evaluation/evaluationService.ts`  
**Runtime Disclosure:** Simulated components (`SIMULATED_EMBEDDINGS`, `SIMULATED_RETRIEVAL`, `SIMULATED_RERANKING`, `SIMULATED_GENERATION`) and unconfigured boundaries (`OCR_INTEGRATION_REQUIRED`) are explicitly labeled in both API responses and UI surfaces.

---

## 1. Write Path — Document Ingestion & Indexing (Stages 1–6)

| Stage | Name | Module | Execution Mode | Verified Behavior |
| :---: | :--- | :--- | :--- | :--- |
| **1** | Document Ingestion | `IngestionService.uploadDocument()` | `REAL_IMPLEMENTATION` | Sanitizes filenames, enforces MIME/extension/10MB size limits, computes SHA-256 checksum, rejects duplicates (`409 DUPLICATE_DOCUMENT`), persists `UPLOADED` state. |
| **2** | Parsing & Extraction | `DocumentParserRegistry` / `UnconfiguredOcrAdapter` | `REAL_IMPLEMENTATION` / `INTEGRATION_REQUIRED` | Parses `.txt`, `.md`, `.csv`, `.json`, `.html`, `.docx` (`fflate`), and text-layer `.pdf` (`zlib`). Scanned/image PDFs explicitly fail with `OCR_INTEGRATION_REQUIRED`. |
| **3** | Normalization | `IngestionService` + `PromptInjectionGuard` | `REAL_IMPLEMENTATION` | Applies Unicode NFC normalization, whitespace cleanup, heading extraction, and flags indirect prompt-injection directives (`promptInjectionFlags`). |
| **4** | Chunking | `ChunkingEngine` | `REAL_IMPLEMENTATION` | Supports 7 strategies (`FIXED_SIZE`, `RECURSIVE_CHARACTER`, `SENTENCE`, `PARAGRAPH`, `STRUCTURE_AWARE`, `HEADING_AWARE`, `OVERLAPPING`), table preservation, min-size merging, offsets, and SHA-256 chunk dedup. |
| **5** | Embedding | `IEmbeddingProvider` (`DemoDeterministicEmbeddingProvider`) | `SIMULATED_EMBEDDINGS` | Checks model/dimension compatibility (`checkCompatibility()`) and produces normalized 128-dim deterministic lexical/subword feature vectors. |
| **6** | Indexing | `IVectorStore` (`DemoInMemoryVectorStore`) + `IDataRepository` | `HYBRID` | Upserts vectors and lexical chunks with mandatory `organizationId`, `workspaceId`, `collectionId`, and document ACL metadata before transitioning to `READY`. |

---

## 2. Read Path — Query, Retrieval, Context & Grounded Generation (Stages 7–14)

| Stage | Name | Module | Execution Mode | Verified Behavior |
| :---: | :--- | :--- | :--- | :--- |
| **7** | Query Understanding & Normalization | `RagPipelineService` + `RetrievalService.classifyQueryCategory()` | `REAL_IMPLEMENTATION` | Validates payload via Zod, normalizes Unicode NFC & whitespace (`normalizedQuery`), tokenizes terms (`extractedTermsCount`), and classifies query category. |
| **8** | Permission Checking (Pre-Retrieval) | `AuthorizationService` | `REAL_IMPLEMENTATION` | Resolves `TenantContext` from HMAC-SHA256 Bearer token and computes authorized `collectionIds` and `documentIds` **before** any search executes. |
| **9** | Hybrid Retrieval | `RetrievalService.retrieve()` | `HYBRID` | Executes BM25 (`REAL_IMPLEMENTATION`) + 128-dim cosine vector search (`SIMULATED_RETRIEVAL`) strictly over pre-filtered authorized chunks, fused via RRF or weighted blend. |
| **10** | Reranking | `IRerankerProvider` (`DemoDeterministicReranker`) | `SIMULATED_RERANKING` | Scores top-N candidates on term coverage, phrase proximity, heading match, fused score, injection penalty, and freshness; emits `initialRank`, `finalRank`, `rankDelta`, and latency. |
| **11** | Context Engineering | `ContextEngineer.assembleContext()` | `REAL_IMPLEMENTATION` | Enforces relevance cutoff, Jaccard near-duplicate suppression, per-document diversity cap, token budget, prompt-injection sanitization, quantitative conflict detection, and `LOST_IN_MIDDLE_SAFE` ordering. |
| **12** | Grounded Generation | `IGenerationProvider` (`DemoGroundedGenerator`) | `SIMULATED_GENERATION` | Synthesizes extractive grounded answer separating Direct Evidence, Inferences, and Conflicts, or strictly abstains (`INSUFFICIENT_EVIDENCE`, 0 citations) when evidence is insufficient. |
| **13** | Citation Validation | `CitationValidator.validate()` | `REAL_IMPLEMENTATION` | Post-generation guard verifying document/chunk existence, active tenant match, caller read ACL, and assembled context membership; downgrades to `INSUFFICIENT_EVIDENCE` if 0 valid citations remain. |
| **14** | User Response & Trace Persistence | `RagPipelineService.executeQuery()` | `REAL_IMPLEMENTATION` | Persists `RetrievalTrace`, `RetrievedChunk[]`, `ContextSnapshot`, `GeneratedAnswer`, `Citation[]`, and conversation `Message` records. |

---

## 3. Observability & Continuous Improvement (Stages 15–17)

| Stage | Name | Module | Execution Mode | Verified Behavior |
| :---: | :--- | :--- | :--- | :--- |
| **15** | User Feedback | `POST /api/v1/feedback` | `REAL_IMPLEMENTATION` | Captures trace-linked feedback (`HELPFUL`, `WRONG_CITATION`, `IRRELEVANT_RETRIEVAL`, etc.) guarded by `canReadTrace()` to prevent trace IDOR. |
| **16** | Evaluation | `EvaluationService.runEvaluation()` | `REAL_IMPLEMENTATION` | Runs versioned datasets (`NOT EVALUATED` prior to execution) and computes exact IR metrics (`Recall@K`, `Precision@K`, `MRR`, `MAP`, `nDCG@K`) alongside grounding, citation, and abstention metrics. |
| **17** | Continuous Improvement | `PATCH /api/v1/feedback/:id` + `POST /api/v1/config/retrieval` | `REAL_IMPLEMENTATION` | 6-stage feedback governance workflow (`NEW → CLASSIFIED → ROOT_CAUSE_IDENTIFIED → ACTION_PLANNED → EVALUATED → VERIFIED`) paired with versioned retrieval config updates and re-evaluation. |
