# Phase 0 — Core Data Model & Versioned API Specification

**Product:** KnowledgeForge AI  
**Version:** 0.1.0 (Phase 0 Discovery & Architecture)

---

## 1. Normalized Tenant-Aware Domain Data Model

### 1.1 Universal Multi-Tenancy & Integrity Rules
1. **Mandatory Tenant Scope:** Every tenant-owned entity carries `organizationId` (and `workspaceId` where workspace-scoped).
2. **No Client-Only Filtering:** Every repository query method requires an explicit `TenantContext { organizationId, workspaceId?, userId, role }` parameter as its first argument.
3. **UUID Primary Keys & ISO-8601 Timestamps:** All entities use UUID v4 IDs, `createdAt`, and `updatedAt`.
4. **Retention & Deletion Behavior:**
   - Deleting a `Document` cascades synchronously (within transaction/service boundary) to `DocumentVersion`, `DocumentMetadata`, `ProcessingJob`, `ProcessingStage`, `DocumentChunk`, `EmbeddingRecord`, and removes vectors from `IVectorStore`, while preserving `AuditEvent` (immutable) and tombstoning `Citation` references (`sourceDeleted: true`) so historical traces remain auditable.
   - Deleting a `KnowledgeCollection` requires either empty collection or explicit cascade flag (`ORG_ADMIN`+ only) and writes an `AuditEvent`.
   - Deleting a `Conversation` cascades to `Message`, while retaining anonymized `RetrievalTrace` / `AuditEvent` records according to org retention policy (`retentionDays`, default 90).

### 1.2 Entity Catalog (All 31 Required Entities)

| # | Entity | Primary Key | Foreign Keys / Tenant Scope | Key Required Fields & Status Enums | Indexing Strategy (Future Postgres / Current Demo) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `Organization` | `id` | Root tenant | `name`, `slug` (unique), `plan`, `status` (`ACTIVE\|SUSPENDED`), `retentionDays`, `settingsJson` | Unique `(slug)` |
| 2 | `User` | `id` | Global identity | `email` (unique), `displayName`, `passwordHash?`, `authProvider` (`DEMO\|LOCAL\|SSO`), `status` (`ACTIVE\|DISABLED`) | Unique `(email)` |
| 3 | `OrganizationMembership` | `id` | `organizationId`, `userId` | `role` (`SUPER_ADMIN\|ORG_ADMIN\|KNOWLEDGE_MANAGER\|MEMBER\|READ_ONLY`), `joinedAt` | Unique `(organizationId, userId)` |
| 4 | `Workspace` | `id` | `organizationId` | `name`, `slug`, `description`, `defaultRetrievalConfigId?`, `status` (`ACTIVE\|ARCHIVED`) | Unique `(organizationId, slug)` |
| 5 | `WorkspaceMembership` | `id` | `organizationId`, `workspaceId`, `userId` | `role` (overrides/scopes org role within workspace) | Unique `(workspaceId, userId)` |
| 6 | `KnowledgeCollection` | `id` | `organizationId`, `workspaceId` | `name`, `description`, `visibility` (`WORKSPACE\|RESTRICTED`), `embeddingModelId`, `vectorDimensions`, `indexStatus` (`EMPTY\|INDEXING\|READY\|REINDEX_REQUIRED\|DEGRADED`) | Index `(organizationId, workspaceId)` |
| 7 | `CollectionPermission` | `id` | `organizationId`, `collectionId`, `principalId?` | `principalType` (`ROLE\|USER`), `role?`, `accessLevel` (`NONE\|READ\|WRITE\|ADMIN`) | Index `(organizationId, collectionId, principalType)` |
| 8 | `Document` | `id` | `organizationId`, `workspaceId`, `collectionId`, `uploadedByUserId` | `title`, `originalFilename`, `mimeType`, `fileExtension`, `sizeBytes`, `checksumSha256`, `status` (`UPLOADED\|VALIDATING\|PARSING\|NORMALIZING\|CHUNKING\|INDEXING\|READY\|FAILED`), `currentVersion`, `accessScope` (`INHERIT_COLLECTION\|RESTRICTED`), `allowedRoles[]`, `promptInjectionFlags[]`, `errorMessage?`, `failedStage?` | Index `(organizationId, collectionId, status)`, Unique `(collectionId, checksumSha256)` |
| 9 | `DocumentVersion` | `id` | `organizationId`, `documentId` | `versionNumber`, `checksumSha256`, `sizeBytes`, `rawTextExcerpt`, `normalizedCharCount`, `pageCount?`, `chunkCount`, `createdByUserId` | Unique `(documentId, versionNumber)` |
| 10 | `DocumentMetadata` | `id` | `organizationId`, `documentId` | `author?`, `sourceSystem?`, `tags[]`, `language`, `effectiveDate?`, `customAttributesJson`, `extractedHeadings[]`, `tableCount` | GIN/inverted index on `tags` |
| 11 | `ProcessingJob` | `id` | `organizationId`, `workspaceId`, `documentId` | `jobType` (`INGEST\|REPROCESS\|REINDEX`), `status` (`QUEUED\|RUNNING\|COMPLETED\|FAILED`), `chunkingConfigSnapshot`, `startedAt`, `completedAt?`, `errorMessage?` | Index `(organizationId, documentId, createdAt DESC)` |
| 12 | `ProcessingStage` | `id` | `organizationId`, `jobId`, `documentId` | `stage` (`UPLOADED\|VALIDATING\|PARSING\|NORMALIZING\|CHUNKING\|INDEXING\|READY`), `status` (`PENDING\|RUNNING\|COMPLETED\|FAILED\|SKIPPED`), `durationMs`, `metricsJson`, `errorDetail?` | Index `(jobId, stage)` |
| 13 | `DocumentChunk` | `id` | `organizationId`, `workspaceId`, `collectionId`, `documentId` | `documentVersion`, `chunkIndex`, `textContent`, `pageNumber?`, `sectionTitle?`, `headingPath[]`, `charStart`, `charEnd`, `tokenEstimate`, `contentChecksum`, `metadataJson`, `hasInjectionSignal` | Index `(organizationId, collectionId, documentId)`, Unique `(documentId, documentVersion, chunkIndex)` |
| 14 | `EmbeddingRecord` | `id` | `organizationId`, `collectionId`, `documentId`, `chunkId` | `providerId`, `modelName`, `modelVersion`, `dimensions`, `vector[]`, `executionMode` (`SIMULATED_EMBEDDINGS\|REAL`), `status` (`PENDING\|INDEXED\|STALE\|FAILED`) | Index `(organizationId, collectionId, modelName, dimensions)` |
| 15 | `VectorIndex` | `id` | `organizationId`, `collectionId` | `adapterType` (`DEMO_MEMORY\|PGVECTOR\|QDRANT\|WEAVIATE\|PINECONE`), `embeddingModel`, `dimensions`, `vectorCount`, `healthStatus` (`HEALTHY\|DEGRADED\|REINDEX_REQUIRED\|UNCONFIGURED`), `lastIndexedAt` | Unique `(collectionId)` |
| 16 | `Conversation` | `id` | `organizationId`, `workspaceId`, `userId` | `title`, `collectionIds[]`, `queryMode` (`CONCISE\|DETAILED`), `archived` | Index `(organizationId, workspaceId, userId, updatedAt DESC)` |
| 17 | `Message` | `id` | `organizationId`, `conversationId` | `role` (`USER\|ASSISTANT`), `content`, `queryCategory?`, `traceId?`, `answerId?` | Index `(conversationId, createdAt ASC)` |
| 18 | `RetrievalTrace` | `id` | `organizationId`, `workspaceId`, `userId`, `conversationId?` | `query`, `queryCategory`, `authorizedCollectionIds[]`, `retrievalConfigSnapshot`, `stages[]` (8 stage timings & statuses), `totalLatencyMs`, `executionModes` (per stage), `status` (`COMPLETED\|ABSTAINED\|FAILED`), `errorMessage?` | Index `(organizationId, workspaceId, createdAt DESC)` |
| 19 | `RetrievedChunk` | `id` | `organizationId`, `traceId`, `chunkId`, `documentId` | `stage` (`LEXICAL\|SEMANTIC\|FUSED\|RERANKED`), `lexicalScore?`, `semanticScore?`, `fusedScore?`, `rerankScore?`, `initialRank`, `finalRank`, `rankDelta`, `selectedForContext` | Index `(traceId, stage, finalRank)` |
| 20 | `ContextSnapshot` | `id` | `organizationId`, `traceId` | `selectedChunkIds[]`, `droppedChunkIds[]`, `dropReasonsJson`, `totalTokens`, `maxTokenBudget`, `sourceDiversityCount`, `conflictsDetected[]`, `injectionSanitizedCount`, `assembledContextText` | Unique `(traceId)` |
| 21 | `GeneratedAnswer` | `id` | `organizationId`, `traceId` | `status` (`EVIDENCE_BACKED\|INSUFFICIENT_EVIDENCE\|FAILED`), `answerText`, `directEvidence[]`, `inferences[]`, `conflicts[]`, `missingInformation[]`, `uncertaintyExplanation`, `providerId`, `modelName`, `executionMode`, `tokenUsageJson?`, `latencyMs` | Unique `(traceId)` |
| 22 | `Citation` | `id` | `organizationId`, `traceId`, `answerId`, `documentId`, `chunkId` | `citationIndex`, `documentTitle`, `originalFilename`, `pageNumber?`, `sectionTitle?`, `sourceExcerpt`, `documentVersion`, `validationStatus` (`VALID\|REJECTED_MISSING\|REJECTED_UNAUTHORIZED\|REJECTED_OUT_OF_CONTEXT`), `sourceDeleted` | Index `(answerId, citationIndex)` |
| 23 | `UserFeedback` | `id` | `organizationId`, `workspaceId`, `traceId`, `userId` | `category` (`HELPFUL\|NOT_HELPFUL\|INCORRECT_ANSWER\|MISSING_INFORMATION\|WRONG_CITATION\|IRRELEVANT_RETRIEVAL\|CONFLICTING_INFORMATION`), `comment`, `workflowStatus` (`NEW\|CLASSIFIED\|ROOT_CAUSE_IDENTIFIED\|ACTION_PLANNED\|EVALUATED\|VERIFIED`), `rootCause?`, `correctiveAction?`, `linkedEvalRunId?` | Index `(organizationId, workflowStatus, createdAt DESC)` |
| 24 | `EvaluationDataset` | `id` | `organizationId`, `workspaceId` | `name`, `version`, `description`, `collectionIds[]`, `caseCount`, `createdByUserId` | Unique `(workspaceId, name, version)` |
| 25 | `EvaluationCase` | `id` | `organizationId`, `datasetId` | `question`, `expectedAnswer`, `relevantDocumentIds[]`, `relevantChunkIds[]`, `expectedEvidenceExcerpts[]`, `expectAbstention` (`boolean`), `queryCategory`, `difficulty` (`EASY\|MEDIUM\|HARD\|ADVERSARIAL`) | Index `(datasetId, queryCategory)` |
| 26 | `EvaluationRun` | `id` | `organizationId`, `workspaceId`, `datasetId` | `status` (`NOT_EVALUATED\|RUNNING\|COMPLETED\|FAILED`), `retrievalConfigVersionId`, `embeddingModel`, `generationModel`, `executionMode`, `aggregateMetricsJson`, `thresholdsPassed`, `startedAt`, `completedAt?` | Index `(organizationId, datasetId, createdAt DESC)` |
| 27 | `EvaluationResult` | `id` | `organizationId`, `runId`, `caseId`, `traceId` | `retrievalMetricsJson` (`recallAtK`, `precisionAtK`, `mrr`, `map`, `ndcgAtK`), `generationMetricsJson` (`faithfulness`, `answerRelevance`, `contextRelevance`, `citationPrecision`, `citationRecall`, `unsupportedClaimRate`, `abstentionCorrect`), `systemMetricsJson` (`latencyMs`), `passed` | Index `(runId, passed)` |
| 28 | `ModelProvider` | `id` | `organizationId` | `providerType` (`DEMO_SIMULATED\|GEMINI\|OPENAI\|ANTHROPIC\|LOCAL`), `displayName`, `modelName`, `status` (`ACTIVE_DEMO\|CONFIGURED\|INTEGRATION_REQUIRED`), `isDefault`, `configJson` (no raw secrets stored) | Index `(organizationId, isDefault)` |
| 29 | `EmbeddingProvider` | `id` | `organizationId` | `providerType` (`DEMO_SIMULATED\|GEMINI\|OPENAI\|VOYAGE\|LOCAL`), `modelName`, `modelVersion`, `dimensions`, `batchSize`, `status` (`ACTIVE_DEMO\|CONFIGURED\|INTEGRATION_REQUIRED`), `isDefault` | Index `(organizationId, isDefault)` |
| 30 | `RetrievalConfiguration` | `id` | `organizationId`, `workspaceId` | `versionNumber`, `name`, `retrievalMethod` (`SEMANTIC\|KEYWORD\|LEXICAL\|HYBRID`), `topK`, `similarityThreshold`, `keywordWeight`, `semanticWeight`, `fusionStrategy` (`RRF\|WEIGHTED`), `rrfK`, `rerankEnabled`, `rerankLimit`, `contextMaxTokens`, `contextMaxChunks`, `duplicateThreshold`, `orderingStrategy`, `changeSummary`, `createdByUserId`, `isActive` | Unique `(workspaceId, versionNumber)` |
| 31 | `AuditEvent` | `id` | `organizationId`, `workspaceId?`, `actorUserId` | `action` (e.g. `DOC_UPLOAD`, `ACCESS_DENIED`, `CONFIG_UPDATED`, `EVAL_RUN`, `INJECTION_FLAGGED`), `resourceType`, `resourceId`, `outcome` (`SUCCESS\|DENIED\|FAILURE`), `metadataJson`, `ipAddress?`, `timestamp` | Append-only; Index `(organizationId, timestamp DESC)` |

---

## 2. Versioned REST API Specification (`/api/v1`)

### 2.1 Standard Response Envelope & Error Contract
Every endpoint returns JSON with consistent structure and explicit execution metadata:
```ts
// Success Envelope
{
  "ok": true,
  "data": { ... },
  "meta": {
    "requestId": "uuid",
    "tenantId": "org-uuid",
    "executionMode": "REAL_IMPLEMENTATION | DEMO_MODE | SIMULATED_GENERATION",
    "timestamp": "2026-12-09T18:30:00Z"
  }
}

// Error Envelope (400 / 401 / 403 / 404 / 409 / 422 / 429 / 500)
{
  "ok": false,
  "error": {
    "code": "FORBIDDEN_TENANT_SCOPE | VALIDATION_ERROR | UNSUPPORTED_FILE_TYPE | DIMENSION_MISMATCH | ...",
    "message": "Plain-language safe error message",
    "details": [ /* Zod field issues when 400/422; never stack traces */ ]
  },
  "meta": { "requestId": "uuid", "timestamp": "..." }
}
```

### 2.2 Endpoint Catalog

| Domain | Method & Path | Minimum Role | Request Validation (Zod) | Core Behavior & Authorization |
| :--- | :--- | :--- | :--- | :--- |
| **Auth / Session** | `POST /api/v1/auth/session` | Public (Demo) | `{ email, organizationId? }` | Issues in-memory signed Bearer session token for active demo persona or authenticated user; verifies org membership |
| | `GET /api/v1/auth/me` | Authenticated | — | Returns current user, active org, workspaces, role, and effective permissions |
| **Organizations** | `GET /api/v1/organizations` | Authenticated | — | Returns only organizations the caller belongs to (`SUPER_ADMIN` sees all) |
| | `POST /api/v1/organizations` | `SUPER_ADMIN` | `CreateOrgSchema` | Creates org + default workspace + audit event |
| | `PATCH /api/v1/organizations/:id` | `ORG_ADMIN` | `UpdateOrgSchema` | Updates org settings & retention policy; records audit event |
| **Workspaces** | `GET /api/v1/workspaces` | Authenticated | `?organizationId` | Scoped strictly to active tenant & user membership |
| | `POST /api/v1/workspaces` | `ORG_ADMIN` | `CreateWorkspaceSchema` | Creates workspace + default `RetrievalConfiguration` v1 |
| **Users & RBAC** | `GET /api/v1/users` | `ORG_ADMIN` | `?workspaceId` | Lists tenant members and roles |
| | `POST /api/v1/users/memberships` | `ORG_ADMIN` | `UpsertMembershipSchema` | Assigns/updates org or workspace role; audit logged |
| **Collections** | `GET /api/v1/collections` | Authenticated | `?workspaceId` | Returns ONLY collections where caller has `>= READ` permission |
| | `POST /api/v1/collections` | `KNOWLEDGE_MANAGER` | `CreateCollectionSchema` | Creates collection + `VectorIndex` record + initial `CollectionPermission`s |
| | `PUT /api/v1/collections/:id/permissions` | `ORG_ADMIN` | `UpdateCollectionPermsSchema` | Updates collection ACL rules; writes `AuditEvent` |
| **Documents** | `POST /api/v1/documents/upload` | `KNOWLEDGE_MANAGER` | `UploadDocumentSchema` | Validates extension/MIME/size (max 10 MB), computes SHA-256, checks duplicate, stores `UPLOADED` doc |
| | `GET /api/v1/documents` | Authenticated | `?collectionId&status&tag` | Filters strictly to tenant + collections/docs caller is authorized to read |
| | `GET /api/v1/documents/:id` | Authenticated | — | Server-side document ACL check; returns metadata, versions, extracted preview, injection flags |
| | `DELETE /api/v1/documents/:id` | `KNOWLEDGE_MANAGER` | — | Deletes doc, chunks, embeddings, vectors; tombstones citations; logs audit event |
| | `POST /api/v1/documents/:id/process` | `KNOWLEDGE_MANAGER` | `ChunkingConfigSchema?` | Runs 7-stage ingestion pipeline; returns `ProcessingJob` + `ProcessingStage[]` |
| | `GET /api/v1/documents/:id/status` | Authenticated | — | Returns latest `ProcessingJob` and per-stage status/errors |
| | `GET /api/v1/documents/:id/chunks` | Authenticated | `?page&limit` | Server-side doc permission check; returns chunks with offsets, section titles, token estimates |
| **Retrieval** | `POST /api/v1/search` | Authenticated | `SearchRequestSchema` | Executes permission-aware semantic/keyword/lexical/hybrid search + optional rerank |
| | `POST /api/v1/retrieval/inspect` | Authenticated | `RetrievalInspectSchema` | Returns full stage-by-stage breakdown: lexical, semantic, fused (RRF), reranked (with rank deltas), and assembled `ContextSnapshot` |
| **Assistant** | `POST /api/v1/chat` | Authenticated | `ChatRequestSchema` | Executes full RAG pipeline (permission filter → hybrid → rerank → context → grounded generation → citation validation); returns `Message`, `GeneratedAnswer`, `Citation[]`, `traceId` |
| | `GET /api/v1/conversations` | Authenticated | `?workspaceId` | Lists caller's conversations in active workspace |
| | `DELETE /api/v1/conversations/:id` | Authenticated | — | Verifies ownership (`conversation.userId === caller.userId` or `ORG_ADMIN`) before delete |
| **Feedback** | `POST /api/v1/feedback` | Authenticated | `CreateFeedbackSchema` | Links structured feedback category to `traceId` after verifying tenant ownership |
| | `GET /api/v1/feedback` | `KNOWLEDGE_MANAGER` | `?workflowStatus` | Lists feedback queue for triage |
| | `PATCH /api/v1/feedback/:id` | `KNOWLEDGE_MANAGER` | `UpdateFeedbackWorkflowSchema` | Advances improvement workflow (`CLASSIFIED → ROOT_CAUSE → ACTION → EVALUATED → VERIFIED`); never auto-mutates config |
| **Evaluation** | `GET /api/v1/evaluations/datasets` | Authenticated | `?workspaceId` | Lists versioned evaluation datasets & case counts |
| | `POST /api/v1/evaluations/datasets` | `KNOWLEDGE_MANAGER` | `CreateDatasetSchema` | Creates/versions dataset with ground-truth cases |
| | `POST /api/v1/evaluations/run` | `KNOWLEDGE_MANAGER` | `RunEvaluationSchema` | Executes dataset against active retrieval/generation pipeline; computes real IR & citation metrics |
| | `GET /api/v1/evaluations/results` | Authenticated | `?datasetId` | Returns historical `EvaluationRun[]` and per-case `EvaluationResult[]` (or `NOT_EVALUATED`) |
| **Observability** | `GET /api/v1/traces` | `KNOWLEDGE_MANAGER` | `?status&limit` | Lists `RetrievalTrace[]` for active tenant |
| | `GET /api/v1/traces/:id` | Authenticated | — | Returns 8-stage trace, `RetrievedChunk[]`, `ContextSnapshot`, `GeneratedAnswer`, `Citation[]` (caller must own trace or be `KNOWLEDGE_MANAGER`+) |
| | `GET /api/v1/audit-events` | `ORG_ADMIN` | `?action&outcome` | Returns append-only tenant audit log |
| **Configuration** | `GET /api/v1/config/providers` | `ORG_ADMIN` | — | Returns model/embedding/vector/OCR/tracing provider statuses (`ACTIVE_DEMO` vs `INTEGRATION_REQUIRED`) |
| | `GET /api/v1/config/retrieval` | Authenticated | `?workspaceId` | Returns active `RetrievalConfiguration` and version history |
| | `POST /api/v1/config/retrieval` | `KNOWLEDGE_MANAGER` | `RetrievalConfigSchema` | Creates new immutable versioned config + audit event |
| | `POST /api/v1/config/embeddings/check` | `ORG_ADMIN` | `EmbeddingCheckSchema` | Runs dimension/model compatibility check and flags collections requiring re-indexing |
