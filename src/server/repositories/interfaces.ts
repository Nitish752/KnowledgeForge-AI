import type {
  AuditEvent,
  Citation,
  CollectionPermission,
  ContextSnapshot,
  Conversation,
  Document,
  DocumentChunk,
  DocumentMetadata,
  DocumentVersion,
  EmbeddingProvider,
  EmbeddingRecord,
  EvaluationCase,
  EvaluationDataset,
  EvaluationResult,
  EvaluationRun,
  GeneratedAnswer,
  KnowledgeCollection,
  Message,
  ModelProvider,
  Organization,
  OrganizationMembership,
  ProcessingJob,
  ProcessingStage,
  RetrievalConfiguration,
  RetrievalTrace,
  RetrievedChunk,
  User,
  UserFeedback,
  VectorIndex,
  Workspace,
  WorkspaceMembership,
} from '../../shared/types/domain.ts';

/**
 * Provider-independent persistence boundary (UD-01).
 * Implemented in AI Studio via DemoRepository (in-memory, non-durable).
 * Designed for drop-in replacement with PostgreSQL + pgvector post-export.
 */
export interface IDataRepository {
  readonly persistenceMode: 'DEMO_IN_MEMORY_NON_DURABLE';

  // Organizations & Users
  listOrganizationsForUser(userId: string, isSuperAdmin: boolean): Organization[];
  getOrganization(orgId: string): Organization | undefined;
  createOrganization(org: Organization): Organization;
  updateOrganization(orgId: string, updater: (o: Organization) => Organization): Organization | undefined;

  listUsers(): User[];
  getUserById(userId: string): User | undefined;
  getUserByEmail(email: string): User | undefined;
  upsertUser(user: User): User;

  listOrgMemberships(orgId: string): OrganizationMembership[];
  getOrgMembership(orgId: string, userId: string): OrganizationMembership | undefined;
  listMembershipsForUser(userId: string): OrganizationMembership[];
  upsertOrgMembership(membership: OrganizationMembership): OrganizationMembership;

  // Workspaces
  listWorkspaces(orgId: string): Workspace[];
  getWorkspace(orgId: string, workspaceId: string): Workspace | undefined;
  createWorkspace(ws: Workspace): Workspace;
  listWorkspaceMemberships(orgId: string, workspaceId: string): WorkspaceMembership[];
  getWorkspaceMembership(orgId: string, workspaceId: string, userId: string): WorkspaceMembership | undefined;
  upsertWorkspaceMembership(membership: WorkspaceMembership): WorkspaceMembership;

  // Collections & Permissions
  listCollections(orgId: string, workspaceId?: string): KnowledgeCollection[];
  getCollection(orgId: string, collectionId: string): KnowledgeCollection | undefined;
  upsertCollection(col: KnowledgeCollection): KnowledgeCollection;
  deleteCollection(orgId: string, collectionId: string): boolean;

  listCollectionPermissions(orgId: string, collectionId: string): CollectionPermission[];
  replaceCollectionPermissions(orgId: string, collectionId: string, perms: CollectionPermission[]): void;

  // Documents, Versions, Metadata, Jobs, Stages, Chunks
  listDocuments(orgId: string, workspaceId?: string, collectionId?: string): Document[];
  getDocument(orgId: string, documentId: string): Document | undefined;
  findDocumentByChecksum(orgId: string, collectionId: string, checksumSha256: string): Document | undefined;
  upsertDocument(doc: Document): Document;
  deleteDocumentCascade(orgId: string, documentId: string): boolean;

  listDocumentVersions(orgId: string, documentId: string): DocumentVersion[];
  addDocumentVersion(version: DocumentVersion): DocumentVersion;

  getDocumentMetadata(orgId: string, documentId: string): DocumentMetadata | undefined;
  upsertDocumentMetadata(meta: DocumentMetadata): DocumentMetadata;

  listProcessingJobs(orgId: string, documentId?: string): ProcessingJob[];
  upsertProcessingJob(job: ProcessingJob): ProcessingJob;
  listProcessingStages(orgId: string, jobId: string): ProcessingStage[];
  addProcessingStage(stage: ProcessingStage): ProcessingStage;

  listChunksByDocument(orgId: string, documentId: string): DocumentChunk[];
  listChunksByCollections(orgId: string, workspaceId: string, collectionIds: string[]): DocumentChunk[];
  getChunk(orgId: string, chunkId: string): DocumentChunk | undefined;
  replaceDocumentChunks(orgId: string, documentId: string, chunks: DocumentChunk[]): void;

  // Embeddings & Vector Indexes
  listEmbeddingsByCollection(orgId: string, collectionId: string): EmbeddingRecord[];
  replaceDocumentEmbeddings(orgId: string, documentId: string, records: EmbeddingRecord[]): void;
  getVectorIndex(orgId: string, collectionId: string): VectorIndex | undefined;
  listVectorIndexes(orgId: string): VectorIndex[];
  upsertVectorIndex(index: VectorIndex): VectorIndex;

  // Conversations & Messages
  listConversations(orgId: string, workspaceId: string, userId: string): Conversation[];
  getConversation(orgId: string, conversationId: string): Conversation | undefined;
  upsertConversation(conv: Conversation): Conversation;
  deleteConversation(orgId: string, conversationId: string): boolean;
  listMessages(orgId: string, conversationId: string): Message[];
  addMessage(msg: Message): Message;

  // Traces, Retrieved Chunks, Context, Answers, Citations
  listTraces(orgId: string, workspaceId?: string): RetrievalTrace[];
  getTrace(orgId: string, traceId: string): RetrievalTrace | undefined;
  addTrace(trace: RetrievalTrace): RetrievalTrace;
  listRetrievedChunks(orgId: string, traceId: string): RetrievedChunk[];
  addRetrievedChunks(chunks: RetrievedChunk[]): void;
  getContextSnapshot(orgId: string, traceId: string): ContextSnapshot | undefined;
  addContextSnapshot(snapshot: ContextSnapshot): ContextSnapshot;
  getGeneratedAnswer(orgId: string, traceId: string): GeneratedAnswer | undefined;
  addGeneratedAnswer(answer: GeneratedAnswer): GeneratedAnswer;
  listCitations(orgId: string, traceId: string): Citation[];
  addCitations(citations: Citation[]): void;

  // Feedback
  listFeedback(orgId: string, workspaceId?: string): UserFeedback[];
  getFeedback(orgId: string, feedbackId: string): UserFeedback | undefined;
  upsertFeedback(feedback: UserFeedback): UserFeedback;

  // Evaluation
  listEvaluationDatasets(orgId: string, workspaceId?: string): EvaluationDataset[];
  getEvaluationDataset(orgId: string, datasetId: string): EvaluationDataset | undefined;
  upsertEvaluationDataset(dataset: EvaluationDataset): EvaluationDataset;
  listEvaluationCases(orgId: string, datasetId: string): EvaluationCase[];
  replaceEvaluationCases(orgId: string, datasetId: string, cases: EvaluationCase[]): void;
  listEvaluationRuns(orgId: string, datasetId?: string): EvaluationRun[];
  getEvaluationRun(orgId: string, runId: string): EvaluationRun | undefined;
  upsertEvaluationRun(run: EvaluationRun): EvaluationRun;
  listEvaluationResults(orgId: string, runId: string): EvaluationResult[];
  addEvaluationResults(results: EvaluationResult[]): void;

  // Providers & Retrieval Configuration
  listModelProviders(orgId: string): ModelProvider[];
  upsertModelProvider(provider: ModelProvider): ModelProvider;
  listEmbeddingProviders(orgId: string): EmbeddingProvider[];
  upsertEmbeddingProvider(provider: EmbeddingProvider): EmbeddingProvider;

  listRetrievalConfigs(orgId: string, workspaceId: string): RetrievalConfiguration[];
  getActiveRetrievalConfig(orgId: string, workspaceId: string): RetrievalConfiguration | undefined;
  addRetrievalConfig(config: RetrievalConfiguration): RetrievalConfiguration;

  // Audit Events (Append-Only)
  listAuditEvents(orgId: string): AuditEvent[];
  addAuditEvent(event: AuditEvent): AuditEvent;

  reset(): void;
}
