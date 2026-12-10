export enum Role {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ORG_ADMIN = 'ORG_ADMIN',
  KNOWLEDGE_MANAGER = 'KNOWLEDGE_MANAGER',
  MEMBER = 'MEMBER',
  READ_ONLY = 'READ_ONLY',
}

export enum ExecutionMode {
  REAL_IMPLEMENTATION = 'REAL_IMPLEMENTATION',
  DEMO_MODE = 'DEMO_MODE',
  SIMULATED_EMBEDDINGS = 'SIMULATED_EMBEDDINGS',
  SIMULATED_RETRIEVAL = 'SIMULATED_RETRIEVAL',
  SIMULATED_RERANKING = 'SIMULATED_RERANKING',
  SIMULATED_GENERATION = 'SIMULATED_GENERATION',
  INTEGRATION_REQUIRED = 'INTEGRATION_REQUIRED',
  NOT_EVALUATED = 'NOT_EVALUATED',
}

export enum DocumentStatus {
  UPLOADED = 'UPLOADED',
  VALIDATING = 'VALIDATING',
  PARSING = 'PARSING',
  NORMALIZING = 'NORMALIZING',
  CHUNKING = 'CHUNKING',
  INDEXING = 'INDEXING',
  READY = 'READY',
  FAILED = 'FAILED',
}

export enum ProcessingStageStatus {
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}

export enum ChunkingStrategy {
  FIXED_SIZE = 'FIXED_SIZE',
  RECURSIVE_CHARACTER = 'RECURSIVE_CHARACTER',
  SENTENCE = 'SENTENCE',
  PARAGRAPH = 'PARAGRAPH',
  STRUCTURE_AWARE = 'STRUCTURE_AWARE',
  HEADING_AWARE = 'HEADING_AWARE',
  OVERLAPPING = 'OVERLAPPING',
}

export enum RetrievalMethod {
  SEMANTIC = 'SEMANTIC',
  KEYWORD = 'KEYWORD',
  LEXICAL = 'LEXICAL',
  HYBRID = 'HYBRID',
}

export enum FusionStrategy {
  RRF = 'RRF',
  WEIGHTED = 'WEIGHTED',
}

export enum ContextOrderingStrategy {
  RELEVANCE_DESC = 'RELEVANCE_DESC',
  DOCUMENT_GROUPED = 'DOCUMENT_GROUPED',
  LOST_IN_MIDDLE_SAFE = 'LOST_IN_MIDDLE_SAFE',
}

export enum QueryCategory {
  FACTUAL_LOOKUP = 'FACTUAL_LOOKUP',
  SUMMARIZATION = 'SUMMARIZATION',
  COMPARISON = 'COMPARISON',
  PROCEDURAL = 'PROCEDURAL',
  POLICY = 'POLICY',
  TECHNICAL = 'TECHNICAL',
  MULTI_DOCUMENT_SYNTHESIS = 'MULTI_DOCUMENT_SYNTHESIS',
  INSUFFICIENT_EVIDENCE = 'INSUFFICIENT_EVIDENCE',
}

export enum AnswerStatus {
  EVIDENCE_BACKED = 'EVIDENCE_BACKED',
  INSUFFICIENT_EVIDENCE = 'INSUFFICIENT_EVIDENCE',
  FAILED = 'FAILED',
}

export enum CitationValidationStatus {
  VALID = 'VALID',
  REJECTED_MISSING = 'REJECTED_MISSING',
  REJECTED_UNAUTHORIZED = 'REJECTED_UNAUTHORIZED',
  REJECTED_OUT_OF_CONTEXT = 'REJECTED_OUT_OF_CONTEXT',
}

export enum FeedbackCategory {
  HELPFUL = 'HELPFUL',
  NOT_HELPFUL = 'NOT_HELPFUL',
  INCORRECT_ANSWER = 'INCORRECT_ANSWER',
  MISSING_INFORMATION = 'MISSING_INFORMATION',
  WRONG_CITATION = 'WRONG_CITATION',
  IRRELEVANT_RETRIEVAL = 'IRRELEVANT_RETRIEVAL',
  CONFLICTING_INFORMATION = 'CONFLICTING_INFORMATION',
}

export enum FeedbackWorkflowStatus {
  NEW = 'NEW',
  CLASSIFIED = 'CLASSIFIED',
  ROOT_CAUSE_IDENTIFIED = 'ROOT_CAUSE_IDENTIFIED',
  ACTION_PLANNED = 'ACTION_PLANNED',
  EVALUATED = 'EVALUATED',
  VERIFIED = 'VERIFIED',
}

export enum AccessLevel {
  NONE = 'NONE',
  READ = 'READ',
  WRITE = 'WRITE',
  ADMIN = 'ADMIN',
}

export enum IndexHealthStatus {
  HEALTHY = 'HEALTHY',
  DEGRADED = 'DEGRADED',
  REINDEX_REQUIRED = 'REINDEX_REQUIRED',
  UNCONFIGURED = 'UNCONFIGURED',
}

export enum EvaluationDifficulty {
  EASY = 'EASY',
  MEDIUM = 'MEDIUM',
  HARD = 'HARD',
  ADVERSARIAL = 'ADVERSARIAL',
}

export interface TenantContext {
  userId: string;
  userEmail: string;
  userName: string;
  organizationId: string;
  workspaceId: string;
  role: Role;
}

// 1. Organization
export interface Organization {
  id: string;
  name: string;
  slug: string;
  plan: 'ENTERPRISE_DEMO' | 'STANDARD' | 'ENTERPRISE';
  status: 'ACTIVE' | 'SUSPENDED';
  retentionDays: number;
  settings: {
    enforcePromptInjectionDefense: boolean;
    requireVerifiedCitations: boolean;
    allowDemoPersonaSwitch: boolean;
    ssoStatus: ExecutionMode.INTEGRATION_REQUIRED;
  };
  createdAt: string;
  updatedAt: string;
}

// 2. User
export interface User {
  id: string;
  email: string;
  displayName: string;
  title: string;
  authProvider: 'DEMO_AUTHENTICATION' | 'LOCAL' | 'SSO';
  status: 'ACTIVE' | 'DISABLED';
  createdAt: string;
  updatedAt: string;
}

// 3. OrganizationMembership
export interface OrganizationMembership {
  id: string;
  organizationId: string;
  userId: string;
  role: Role;
  joinedAt: string;
}

// 4. Workspace
export interface Workspace {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string;
  defaultRetrievalConfigId: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
}

// 5. WorkspaceMembership
export interface WorkspaceMembership {
  id: string;
  organizationId: string;
  workspaceId: string;
  userId: string;
  role: Role;
  joinedAt: string;
}

// 6. KnowledgeCollection
export interface KnowledgeCollection {
  id: string;
  organizationId: string;
  workspaceId: string;
  name: string;
  description: string;
  visibility: 'WORKSPACE' | 'RESTRICTED';
  embeddingModelId: string;
  vectorDimensions: number;
  indexStatus: 'EMPTY' | 'INDEXING' | 'READY' | 'REINDEX_REQUIRED' | 'DEGRADED';
  documentCount: number;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

// 7. CollectionPermission
export interface CollectionPermission {
  id: string;
  organizationId: string;
  collectionId: string;
  principalType: 'ROLE' | 'USER';
  role?: Role;
  principalId?: string;
  accessLevel: AccessLevel;
  createdAt: string;
}

export interface PromptInjectionFlag {
  patternName: string;
  matchedExcerpt: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  charOffset: number;
}

// 8. Document
export interface Document {
  id: string;
  organizationId: string;
  workspaceId: string;
  collectionId: string;
  uploadedByUserId: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  fileExtension: string;
  sizeBytes: number;
  checksumSha256: string;
  status: DocumentStatus;
  currentVersion: number;
  accessScope: 'INHERIT_COLLECTION' | 'RESTRICTED';
  allowedRoles: Role[];
  promptInjectionFlags: PromptInjectionFlag[];
  errorCode?: string;
  errorMessage?: string;
  failedStage?: DocumentStatus;
  rawContent: string;
  normalizedContent: string;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

// 9. DocumentVersion
export interface DocumentVersion {
  id: string;
  organizationId: string;
  documentId: string;
  versionNumber: number;
  checksumSha256: string;
  sizeBytes: number;
  rawTextExcerpt: string;
  normalizedCharCount: number;
  pageCount: number | null;
  chunkCount: number;
  createdByUserId: string;
  createdAt: string;
}

// 10. DocumentMetadata
export interface DocumentMetadata {
  id: string;
  organizationId: string;
  documentId: string;
  author: string;
  sourceSystem: string;
  tags: string[];
  language: string;
  effectiveDate: string | null;
  customAttributes: Record<string, string>;
  extractedHeadings: string[];
  tableCount: number;
  updatedAt: string;
}

export interface ChunkingConfig {
  strategy: ChunkingStrategy;
  targetChunkSize: number;
  maxChunkSize: number;
  minChunkSize: number;
  chunkOverlap: number;
  tokenEstimation: 'CHARS_DIV_4' | 'WHITESPACE_WORDS';
  separators: string[];
}

// 11. ProcessingJob
export interface ProcessingJob {
  id: string;
  organizationId: string;
  workspaceId: string;
  documentId: string;
  documentTitle: string;
  jobType: 'INGEST' | 'REPROCESS' | 'REINDEX';
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  chunkingConfigSnapshot: ChunkingConfig;
  startedAt: string;
  completedAt: string | null;
  errorCode?: string;
  errorMessage?: string;
}

// 12. ProcessingStage
export interface ProcessingStage {
  id: string;
  organizationId: string;
  jobId: string;
  documentId: string;
  stage: DocumentStatus;
  status: ProcessingStageStatus;
  durationMs: number;
  metrics: Record<string, string | number | boolean>;
  errorDetail?: string;
  timestamp: string;
}

// 13. DocumentChunk
export interface DocumentChunk {
  id: string;
  organizationId: string;
  workspaceId: string;
  collectionId: string;
  documentId: string;
  documentTitle: string;
  originalFilename: string;
  documentVersion: number;
  chunkIndex: number;
  textContent: string;
  pageNumber: number | null;
  sectionTitle: string | null;
  headingPath: string[];
  charStart: number;
  charEnd: number;
  tokenEstimate: number;
  contentChecksum: string;
  metadata: Record<string, string | number | boolean | string[]>;
  hasInjectionSignal: boolean;
  createdAt: string;
}

// 14. EmbeddingRecord
export interface EmbeddingRecord {
  id: string;
  organizationId: string;
  collectionId: string;
  documentId: string;
  chunkId: string;
  providerId: string;
  modelName: string;
  modelVersion: string;
  dimensions: number;
  vector: number[];
  executionMode: ExecutionMode.SIMULATED_EMBEDDINGS | ExecutionMode.REAL_IMPLEMENTATION;
  status: 'PENDING' | 'INDEXED' | 'STALE' | 'FAILED';
  createdAt: string;
}

// 15. VectorIndex
export interface VectorIndex {
  id: string;
  organizationId: string;
  collectionId: string;
  adapterType: 'DEMO_MEMORY' | 'PGVECTOR' | 'QDRANT' | 'WEAVIATE' | 'PINECONE';
  executionMode: ExecutionMode.SIMULATED_RETRIEVAL | ExecutionMode.INTEGRATION_REQUIRED;
  embeddingModel: string;
  dimensions: number;
  vectorCount: number;
  healthStatus: IndexHealthStatus;
  lastIndexedAt: string | null;
}

// 16. Conversation
export interface Conversation {
  id: string;
  organizationId: string;
  workspaceId: string;
  userId: string;
  title: string;
  collectionIds: string[];
  queryMode: 'CONCISE' | 'DETAILED';
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

// 17. Message
export interface Message {
  id: string;
  organizationId: string;
  conversationId: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  queryCategory?: QueryCategory;
  traceId?: string;
  answerId?: string;
  createdAt: string;
}

export interface TraceStageRecord {
  stage:
    | 'USER_QUERY'
    | 'QUERY_PROCESSING'
    | 'RETRIEVAL'
    | 'RERANKING'
    | 'CONTEXT_ASSEMBLY'
    | 'GENERATION'
    | 'CITATION_VALIDATION'
    | 'RESPONSE';
  status: 'COMPLETED' | 'SKIPPED' | 'FAILED' | 'ABSTAINED';
  executionMode: ExecutionMode;
  durationMs: number;
  metadata: Record<string, string | number | boolean>;
}

// 18. RetrievalTrace
export interface RetrievalTrace {
  id: string;
  organizationId: string;
  workspaceId: string;
  userId: string;
  conversationId: string | null;
  query: string;
  queryCategory: QueryCategory;
  authorizedCollectionIds: string[];
  retrievalConfigSnapshot: RetrievalConfiguration;
  stages: TraceStageRecord[];
  totalLatencyMs: number;
  status: 'COMPLETED' | 'ABSTAINED' | 'FAILED';
  errorMessage?: string;
  createdAt: string;
}

// 19. RetrievedChunk
export interface RetrievedChunk {
  id: string;
  organizationId: string;
  traceId: string;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  sectionTitle: string | null;
  pageNumber: number | null;
  excerpt: string;
  stage: 'LEXICAL' | 'SEMANTIC' | 'FUSED' | 'RERANKED';
  lexicalScore: number;
  semanticScore: number;
  fusedScore: number;
  rerankScore: number;
  initialRank: number;
  finalRank: number;
  rankDelta: number;
  selectedForContext: boolean;
}

export interface ConflictFinding {
  topic: string;
  sourceA: { documentId: string; documentTitle: string; chunkId: string; excerpt: string };
  sourceB: { documentId: string; documentTitle: string; chunkId: string; excerpt: string };
  description: string;
}

// 20. ContextSnapshot
export interface ContextSnapshot {
  id: string;
  organizationId: string;
  traceId: string;
  selectedChunkIds: string[];
  droppedChunkIds: string[];
  dropReasons: Record<string, string>;
  totalTokens: number;
  maxTokenBudget: number;
  sourceDiversityCount: number;
  conflictsDetected: ConflictFinding[];
  injectionSanitizedCount: number;
  assembledContextText: string;
  createdAt: string;
}

// 21. GeneratedAnswer
export interface GeneratedAnswer {
  id: string;
  organizationId: string;
  traceId: string;
  status: AnswerStatus;
  answerText: string;
  directEvidence: Array<{ statement: string; citationIndex: number; chunkId: string }>;
  inferences: string[];
  conflicts: ConflictFinding[];
  missingInformation: string[];
  uncertaintyExplanation: string;
  providerId: string;
  modelName: string;
  executionMode: ExecutionMode;
  tokenUsage: { promptTokensEstimate: number; completionTokensEstimate: number };
  latencyMs: number;
  createdAt: string;
}

// 22. Citation
export interface Citation {
  id: string;
  organizationId: string;
  traceId: string;
  answerId: string;
  citationIndex: number;
  documentId: string;
  documentTitle: string;
  originalFilename: string;
  pageNumber: number | null;
  sectionTitle: string | null;
  chunkId: string;
  sourceExcerpt: string;
  documentVersion: number;
  validationStatus: CitationValidationStatus;
  sourceDeleted: boolean;
}

// 23. UserFeedback
export interface UserFeedback {
  id: string;
  organizationId: string;
  workspaceId: string;
  traceId: string;
  userId: string;
  userName: string;
  queryExcerpt: string;
  category: FeedbackCategory;
  comment: string;
  workflowStatus: FeedbackWorkflowStatus;
  issueClassification?: string;
  rootCause?: string;
  correctiveAction?: string;
  linkedEvalRunId?: string;
  createdAt: string;
  updatedAt: string;
}

// 24. EvaluationDataset
export interface EvaluationDataset {
  id: string;
  organizationId: string;
  workspaceId: string;
  name: string;
  version: string;
  description: string;
  collectionIds: string[];
  caseCount: number;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

// 25. EvaluationCase
export interface EvaluationCase {
  id: string;
  organizationId: string;
  datasetId: string;
  question: string;
  expectedAnswer: string;
  relevantDocumentIds: string[];
  relevantChunkIds: string[];
  expectedEvidenceKeywords: string[];
  expectAbstention: boolean;
  queryCategory: QueryCategory;
  difficulty: EvaluationDifficulty;
}

export interface EvaluationAggregateMetrics {
  recallAtK: number;
  precisionAtK: number;
  mrr: number;
  map: number;
  ndcgAtK: number;
  faithfulness: number;
  answerRelevance: number;
  contextRelevance: number;
  citationPrecision: number;
  citationRecall: number;
  unsupportedClaimRate: number;
  correctAbstentionRate: number | null;
  avgLatencyMs: number;
  p95LatencyMs: number;
  errorRate: number;
}

// 26. EvaluationRun
export interface EvaluationRun {
  id: string;
  organizationId: string;
  workspaceId: string;
  datasetId: string;
  datasetName: string;
  datasetVersion: string;
  status: 'NOT_EVALUATED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  retrievalConfigVersionId: string;
  retrievalConfigVersion: number;
  embeddingModel: string;
  generationModel: string;
  executionMode: ExecutionMode;
  aggregateMetrics: EvaluationAggregateMetrics | null;
  thresholdsPassed: boolean | null;
  failedThresholds: string[];
  startedAt: string;
  completedAt: string | null;
}

// 27. EvaluationResult
export interface EvaluationResult {
  id: string;
  organizationId: string;
  runId: string;
  caseId: string;
  question: string;
  queryCategory: QueryCategory;
  difficulty: EvaluationDifficulty;
  traceId: string;
  expectAbstention: boolean;
  actualStatus: AnswerStatus;
  retrievalMetrics: {
    recallAtK: number;
    precisionAtK: number;
    mrr: number;
    map: number;
    ndcgAtK: number;
  };
  generationMetrics: {
    faithfulness: number;
    answerRelevance: number;
    contextRelevance: number;
    citationPrecision: number;
    citationRecall: number;
    unsupportedClaimRate: number;
    abstentionCorrect: boolean | null;
  };
  latencyMs: number;
  passed: boolean;
}

// 28. ModelProvider
export interface ModelProvider {
  id: string;
  organizationId: string;
  providerType: 'DEMO_SIMULATED' | 'GEMINI' | 'OPENAI' | 'ANTHROPIC' | 'LOCAL';
  displayName: string;
  modelName: string;
  status: 'ACTIVE_DEMO' | 'INTEGRATION_REQUIRED';
  executionMode: ExecutionMode;
  isDefault: boolean;
  capabilities: string[];
  limitations: string;
  futureIntegrationPoint: string;
}

// 29. EmbeddingProvider
export interface EmbeddingProvider {
  id: string;
  organizationId: string;
  providerType: 'DEMO_SIMULATED' | 'GEMINI' | 'OPENAI' | 'VOYAGE' | 'LOCAL';
  displayName: string;
  modelName: string;
  modelVersion: string;
  dimensions: number;
  batchSize: number;
  status: 'ACTIVE_DEMO' | 'INTEGRATION_REQUIRED';
  executionMode: ExecutionMode;
  isDefault: boolean;
  limitations: string;
}

// 30. RetrievalConfiguration
export interface RetrievalConfiguration {
  id: string;
  organizationId: string;
  workspaceId: string;
  versionNumber: number;
  name: string;
  retrievalMethod: RetrievalMethod;
  topK: number;
  similarityThreshold: number;
  keywordWeight: number;
  semanticWeight: number;
  fusionStrategy: FusionStrategy;
  rrfK: number;
  rerankEnabled: boolean;
  rerankLimit: number;
  contextMaxTokens: number;
  contextMaxChunks: number;
  sourceDiversityMaxPerDoc: number;
  duplicateThreshold: number;
  orderingStrategy: ContextOrderingStrategy;
  abstentionThreshold: number;
  changeSummary: string;
  createdByUserId: string;
  isActive: boolean;
  createdAt: string;
}

// 31. AuditEvent
export interface AuditEvent {
  id: string;
  organizationId: string;
  workspaceId: string | null;
  actorUserId: string;
  actorEmail: string;
  actorRole: Role;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
  metadata: Record<string, string | number | boolean>;
  timestamp: string;
}

export interface ApiMeta {
  requestId: string;
  tenantId?: string;
  executionMode: ExecutionMode;
  persistenceMode: 'DEMO_IN_MEMORY_NON_DURABLE';
  timestamp: string;
}

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  meta: ApiMeta;
}

export interface ApiError {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: Array<{ path: string; message: string }>;
  };
  meta: Pick<ApiMeta, 'requestId' | 'timestamp'>;
}
