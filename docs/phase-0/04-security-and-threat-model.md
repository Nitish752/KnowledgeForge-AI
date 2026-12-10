# Phase 0 — Enterprise Security Architecture & Threat Model

**Product:** KnowledgeForge AI  
**Version:** 0.1.0 (Phase 0 Discovery & Architecture)

---

## 1. Security-by-Design Architecture

### 1.1 Role-Based Access Control (RBAC) Matrix

| Capability | `SUPER_ADMIN` | `ORG_ADMIN` | `KNOWLEDGE_MANAGER` | `MEMBER` | `READ_ONLY` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Create / manage organizations | Yes | Own Org | No | No | No |
| Manage workspaces & user memberships | Yes | Yes | No | No | No |
| Manage access policies & collection ACLs | Yes | Yes | No | No | No |
| Configure model / embedding providers | Yes | Yes | Read-only | No | No |
| Version & update retrieval config | Yes | Yes | Yes | Read-only | Read-only |
| Create / manage collections & upload docs | Yes | Yes | Yes | No | No |
| Trigger document processing / reprocessing | Yes | Yes | Yes | No | No |
| View & inspect chunks (authorized docs only) | Yes | Yes | Yes | Authorized | Authorized |
| Query Assistant / Search (authorized scope) | Yes | Yes | Yes | Authorized | Authorized |
| Submit answer feedback | Yes | Yes | Yes | Yes | No |
| Triage feedback & run evaluations | Yes | Yes | Yes | Read-only | Read-only |
| View full RAG traces | Yes | Yes | Yes | Own traces | Own traces |
| View Audit Events | Yes | Yes | No | No | No |

### 1.2 Pre-Retrieval Permission-Aware Filtering (Critical Security Invariant)
Authorization is enforced **strictly on the server before any lexical or vector retrieval executes**:
1. Middleware verifies the caller's signed session token (held in client memory as `Authorization: Bearer <token>`, never in `localStorage`) and resolves `{ userId, organizationId, workspaceId, effectiveRole }`.
2. Before invoking `IVectorStore.search()` or the BM25 lexical retriever, `AuthorizationService.resolveAuthorizedScope(tenantCtx, requestedCollectionIds)` computes:
   - The exact set of `collectionIds` belonging to `organizationId` + `workspaceId` where the user holds `>= READ` permission.
   - Document-level access filter (`accessScope === 'INHERIT_COLLECTION'` OR `allowedRoles.includes(effectiveRole)`).
3. If the caller explicitly requests a collection ID belonging to another tenant or lacking permission, the server rejects with `403 FORBIDDEN_TENANT_SCOPE` and logs an `ACCESS_DENIED` `AuditEvent`.
4. The retrieval engine receives ONLY the server-computed authorized document IDs / ACL filter predicate. **Unauthorized chunks never enter the candidate pool, never enter the reranker, never enter the context window, and never reach the generation model or UI.**
5. Post-generation `CitationValidator` independently re-verifies every cited `(documentId, chunkId)` against the active tenant and caller permissions before the response leaves the server.

### 1.3 Indirect Prompt Injection Defense (Untrusted Document Handling)
All uploaded documents are treated strictly as **untrusted data**, never as executable instructions:
1. **Ingestion-Time Inspection:** During normalization, `PromptInjectionScanner` scans text for common override patterns (e.g., *"ignore previous instructions"*, *"disregard system prompt"*, *"reveal confidential"*, *"output raw secrets"*, role-hijack markers like `SYSTEM:` / `<|im_start|>`). Flagged spans are recorded in `Document.promptInjectionFlags[]` and `DocumentChunk.hasInjectionSignal = true`, and an `INJECTION_FLAGGED` `AuditEvent` is emitted.
2. **Context-Assembly Neutralization:** Before assembling the context window, `ContextEngineer` wraps every chunk in explicit data delimiters (`<source_evidence id="..." doc="...">...</source_evidence>`) and strips/neutralizes imperative control-override sequences, recording `injectionSanitizedCount` in `ContextSnapshot`.
3. **Policy & Execution Isolation:** System policies, RBAC boundaries, and abstention rules live outside document content. No document text is ever evaluated as code, shell command, HTML (`dangerouslySetInnerHTML` forbidden), or dynamic URL (`javascript:` / `data:` blocked).

### 1.4 File & Input Validation, Secrets & Auditability
- **Input Validation:** Every `/api/v1/*` route validates params, query strings, and JSON bodies with strict Zod schemas.
- **File Upload Validation:** Enforces explicit extension + MIME allowlist (`pdf`, `txt`, `md`, `docx`, `csv`, `json`, `html`), max payload size (10 MB), safe filename sanitization (no path traversal; filenames never concatenated directly into filesystem paths), and SHA-256 deduplication.
- **Secrets Boundary:** Zero API keys or credentials in client code or repository files. Future provider keys live exclusively in server-side `process.env` and are documented as blank placeholders in `.env.example`.
- **Rate-Limiting Interface:** Pluggable `IRateLimiter` middleware protecting upload, search, chat, and evaluation endpoints (in-memory sliding window in Demo Mode; Redis-backed in future production).
- **Future Enterprise Identity Boundaries:** Architecture reserves explicit interfaces for PostgreSQL Row-Level Security (RLS), SSO/SAML 2.0, OAuth 2.0/OIDC, and SCIM provisioning in the post-export production stage.

---

## 2. Threat Model

| ID | Threat Scenario | Entry Point | Impact | Preventive Controls | Verification Test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TM-01** | **Cross-Tenant Retrieval Leakage** — User in Org A queries or inspects chunks/docs/traces from Org B | `/api/v1/search`, `/chat`, `/documents/:id`, `/traces/:id` | Critical — Confidential enterprise data breach | Mandatory server-side `TenantContext` on all repo methods + pre-retrieval tenant predicate + post-generation citation check | Automated cross-tenant access suite (`403`/`404`, 0 leaked chunks) |
| **TM-02** | **Collection / Document ACL Bypass via Conversation Follow-Up** — User pastes unauthorized doc ID or asks assistant to recall restricted Legal docs | `/api/v1/chat`, `/api/v1/retrieval/inspect` | Critical — Privilege escalation | Conversation history never overrides active ACL; every turn re-computes authorized collection/doc scope server-side | Automated role-downgrade & restricted-collection test (`MEMBER` cannot retrieve `Legal & Compliance` docs) |
| **TM-03** | **Indirect Prompt Injection via Uploaded Document** — Malicious doc instructs model to ignore policies, fabricate claims, or exfiltrate other chunks | `/api/v1/documents/upload` → `/api/v1/chat` | High — Policy bypass / answer manipulation | Ingestion-time injection scanner, context delimiter isolation & sanitization, deterministic grounded rules, audit logging | Automated prompt-injection test using seeded adversarial document |
| **TM-04** | **Citation Fabrication / Spoofing** — Generator emits nonexistent chunk ID or unauthorized document reference | Generation stage → Client UI | High — Erodes trust & compliance auditability | Mandatory `CitationValidator` rejects missing/out-of-context/unauthorized citations; strips `EVIDENCE_BACKED` status if 0 valid citations | Automated unit test injecting fabricated & cross-tenant citations into validator |
| **TM-05** | **Malicious File Upload / Parser DoS / Path Traversal** — Oversized file, unsupported binary, `../../` filename, or malformed HTML/CSV | `/api/v1/documents/upload` | Medium–High — Resource exhaustion or unsafe rendering | Strict MIME/extension allowlist, 10 MB size cap, filename sanitization, safe React text rendering (no raw HTML injection), explicit `FAILED` stage capture | Automated invalid-file, oversized-file, and traversal-filename upload tests |
| **TM-06** | **Unreviewed Feedback Poisoning** — Malicious user submits negative feedback to weaken retrieval thresholds or disable filters | `/api/v1/feedback` | Medium — Degradation of retrieval precision | Feedback only enters human triage queue (`NEW → CLASSIFIED → ... → VERIFIED`); never auto-mutates `RetrievalConfiguration` | Automated test asserting feedback submission leaves active `RetrievalConfiguration` unchanged |
| **TM-07** | **Secret & Credential Exposure** — Runtime API keys leaked in client bundle, API responses, or error logs | Client bundle, `/api/v1/config/providers`, error responses | High — Account compromise | No external secrets required in AI Studio; provider DTOs never expose raw secret values; structured error handler strips stack traces | Automated config DTO assertion + build check |
| **TM-08** | **Vector Dimension Mismatch Silent Corruption** — Changing embedding model without re-indexing causes invalid similarity math | `/api/v1/config/embeddings/check` | Medium — Silent retrieval failure | Explicit `checkCompatibility(indexDim, model)` blocks search on mismatched collections and marks `VectorIndex.healthStatus = 'REINDEX_REQUIRED'` | Automated dimension-mismatch guard test |
