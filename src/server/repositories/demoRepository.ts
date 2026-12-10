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
import type { IDataRepository } from './interfaces.ts';

/**
 * DEMO PERSISTENCE ONLY (UD-01):
 * Server-side in-memory store strictly scoped by organizationId on every tenant method.
 * Non-durable across server restarts; restored via deterministic seed on startup.
 */
export class DemoRepository implements IDataRepository {
  readonly persistenceMode = 'DEMO_IN_MEMORY_NON_DURABLE' as const;

  private organizations = new Map<string, Organization>();
  private users = new Map<string, User>();
  private orgMemberships = new Map<string, OrganizationMembership>();
  private workspaces = new Map<string, Workspace>();
  private workspaceMemberships = new Map<string, WorkspaceMembership>();
  private collections = new Map<string, KnowledgeCollection>();
  private collectionPermissions = new Map<string, CollectionPermission[]>();
  private documents = new Map<string, Document>();
  private documentVersions = new Map<string, DocumentVersion[]>();
  private documentMetadata = new Map<string, DocumentMetadata>();
  private processingJobs = new Map<string, ProcessingJob>();
  private processingStages = new Map<string, ProcessingStage[]>();
  private chunks = new Map<string, DocumentChunk>();
  private embeddings = new Map<string, EmbeddingRecord>();
  private vectorIndexes = new Map<string, VectorIndex>();
  private conversations = new Map<string, Conversation>();
  private messages = new Map<string, Message[]>();
  private traces = new Map<string, RetrievalTrace>();
  private retrievedChunks = new Map<string, RetrievedChunk[]>();
  private contextSnapshots = new Map<string, ContextSnapshot>();
  private generatedAnswers = new Map<string, GeneratedAnswer>();
  private citations = new Map<string, Citation[]>();
  private feedback = new Map<string, UserFeedback>();
  private evalDatasets = new Map<string, EvaluationDataset>();
  private evalCases = new Map<string, EvaluationCase[]>();
  private evalRuns = new Map<string, EvaluationRun>();
  private evalResults = new Map<string, EvaluationResult[]>();
  private modelProviders = new Map<string, ModelProvider>();
  private embeddingProviders = new Map<string, EmbeddingProvider>();
  private retrievalConfigs = new Map<string, RetrievalConfiguration>();
  private auditEvents: AuditEvent[] = [];

  reset(): void {
    this.organizations.clear();
    this.users.clear();
    this.orgMemberships.clear();
    this.workspaces.clear();
    this.workspaceMemberships.clear();
    this.collections.clear();
    this.collectionPermissions.clear();
    this.documents.clear();
    this.documentVersions.clear();
    this.documentMetadata.clear();
    this.processingJobs.clear();
    this.processingStages.clear();
    this.chunks.clear();
    this.embeddings.clear();
    this.vectorIndexes.clear();
    this.conversations.clear();
    this.messages.clear();
    this.traces.clear();
    this.retrievedChunks.clear();
    this.contextSnapshots.clear();
    this.generatedAnswers.clear();
    this.citations.clear();
    this.feedback.clear();
    this.evalDatasets.clear();
    this.evalCases.clear();
    this.evalRuns.clear();
    this.evalResults.clear();
    this.modelProviders.clear();
    this.embeddingProviders.clear();
    this.retrievalConfigs.clear();
    this.auditEvents = [];
  }

  listOrganizationsForUser(userId: string, isSuperAdmin: boolean): Organization[] {
    if (isSuperAdmin) return Array.from(this.organizations.values());
    const memberOrgIds = new Set(
      Array.from(this.orgMemberships.values())
        .filter((m) => m.userId === userId)
        .map((m) => m.organizationId),
    );
    return Array.from(this.organizations.values()).filter((o) => memberOrgIds.has(o.id));
  }

  getOrganization(orgId: string): Organization | undefined {
    return this.organizations.get(orgId);
  }

  createOrganization(org: Organization): Organization {
    this.organizations.set(org.id, org);
    return org;
  }

  updateOrganization(orgId: string, updater: (o: Organization) => Organization): Organization | undefined {
    const existing = this.organizations.get(orgId);
    if (!existing) return undefined;
    const updated = updater(existing);
    this.organizations.set(orgId, updated);
    return updated;
  }

  listUsers(): User[] {
    return Array.from(this.users.values());
  }

  getUserById(userId: string): User | undefined {
    return this.users.get(userId);
  }

  getUserByEmail(email: string): User | undefined {
    const normalized = email.trim().toLowerCase();
    return Array.from(this.users.values()).find((u) => u.email.toLowerCase() === normalized);
  }

  upsertUser(user: User): User {
    this.users.set(user.id, user);
    return user;
  }

  listOrgMemberships(orgId: string): OrganizationMembership[] {
    return Array.from(this.orgMemberships.values()).filter((m) => m.organizationId === orgId);
  }

  getOrgMembership(orgId: string, userId: string): OrganizationMembership | undefined {
    return Array.from(this.orgMemberships.values()).find(
      (m) => m.organizationId === orgId && m.userId === userId,
    );
  }

  listMembershipsForUser(userId: string): OrganizationMembership[] {
    return Array.from(this.orgMemberships.values()).filter((m) => m.userId === userId);
  }

  upsertOrgMembership(membership: OrganizationMembership): OrganizationMembership {
    const existing = this.getOrgMembership(membership.organizationId, membership.userId);
    if (existing) {
      const updated = { ...existing, role: membership.role };
      this.orgMemberships.set(existing.id, updated);
      return updated;
    }
    this.orgMemberships.set(membership.id, membership);
    return membership;
  }

  listWorkspaces(orgId: string): Workspace[] {
    return Array.from(this.workspaces.values()).filter((w) => w.organizationId === orgId);
  }

  getWorkspace(orgId: string, workspaceId: string): Workspace | undefined {
    const ws = this.workspaces.get(workspaceId);
    return ws && ws.organizationId === orgId ? ws : undefined;
  }

  createWorkspace(ws: Workspace): Workspace {
    this.workspaces.set(ws.id, ws);
    return ws;
  }

  listWorkspaceMemberships(orgId: string, workspaceId: string): WorkspaceMembership[] {
    return Array.from(this.workspaceMemberships.values()).filter(
      (m) => m.organizationId === orgId && m.workspaceId === workspaceId,
    );
  }

  getWorkspaceMembership(
    orgId: string,
    workspaceId: string,
    userId: string,
  ): WorkspaceMembership | undefined {
    return Array.from(this.workspaceMemberships.values()).find(
      (m) => m.organizationId === orgId && m.workspaceId === workspaceId && m.userId === userId,
    );
  }

  upsertWorkspaceMembership(membership: WorkspaceMembership): WorkspaceMembership {
    const existing = this.getWorkspaceMembership(
      membership.organizationId,
      membership.workspaceId,
      membership.userId,
    );
    if (existing) {
      const updated = { ...existing, role: membership.role };
      this.workspaceMemberships.set(existing.id, updated);
      return updated;
    }
    this.workspaceMemberships.set(membership.id, membership);
    return membership;
  }

  listCollections(orgId: string, workspaceId?: string): KnowledgeCollection[] {
    return Array.from(this.collections.values()).filter(
      (c) => c.organizationId === orgId && (!workspaceId || c.workspaceId === workspaceId),
    );
  }

  getCollection(orgId: string, collectionId: string): KnowledgeCollection | undefined {
    const col = this.collections.get(collectionId);
    return col && col.organizationId === orgId ? col : undefined;
  }

  upsertCollection(col: KnowledgeCollection): KnowledgeCollection {
    this.collections.set(col.id, col);
    return col;
  }

  deleteCollection(orgId: string, collectionId: string): boolean {
    const col = this.getCollection(orgId, collectionId);
    if (!col) return false;
    this.collections.delete(collectionId);
    this.collectionPermissions.delete(collectionId);
    this.vectorIndexes.delete(collectionId);
    return true;
  }

  listCollectionPermissions(orgId: string, collectionId: string): CollectionPermission[] {
    const col = this.getCollection(orgId, collectionId);
    if (!col) return [];
    return this.collectionPermissions.get(collectionId) ?? [];
  }

  replaceCollectionPermissions(
    orgId: string,
    collectionId: string,
    perms: CollectionPermission[],
  ): void {
    const col = this.getCollection(orgId, collectionId);
    if (!col) return;
    this.collectionPermissions.set(
      collectionId,
      perms.map((p) => ({ ...p, organizationId: orgId, collectionId })),
    );
  }

  listDocuments(orgId: string, workspaceId?: string, collectionId?: string): Document[] {
    return Array.from(this.documents.values())
      .filter(
        (d) =>
          d.organizationId === orgId &&
          (!workspaceId || d.workspaceId === workspaceId) &&
          (!collectionId || d.collectionId === collectionId),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getDocument(orgId: string, documentId: string): Document | undefined {
    const doc = this.documents.get(documentId);
    return doc && doc.organizationId === orgId ? doc : undefined;
  }

  findDocumentByChecksum(
    orgId: string,
    collectionId: string,
    checksumSha256: string,
  ): Document | undefined {
    return Array.from(this.documents.values()).find(
      (d) =>
        d.organizationId === orgId &&
        d.collectionId === collectionId &&
        d.checksumSha256 === checksumSha256,
    );
  }

  upsertDocument(doc: Document): Document {
    this.documents.set(doc.id, doc);
    this.recomputeCollectionCounts(doc.organizationId, doc.collectionId);
    return doc;
  }

  deleteDocumentCascade(orgId: string, documentId: string): boolean {
    const doc = this.getDocument(orgId, documentId);
    if (!doc) return false;
    this.documents.delete(documentId);
    this.documentVersions.delete(documentId);
    this.documentMetadata.delete(documentId);

    for (const [chunkId, chunk] of this.chunks.entries()) {
      if (chunk.organizationId === orgId && chunk.documentId === documentId) {
        this.chunks.delete(chunkId);
      }
    }
    for (const [embId, emb] of this.embeddings.entries()) {
      if (emb.organizationId === orgId && emb.documentId === documentId) {
        this.embeddings.delete(embId);
      }
    }
    // Tombstone historical citations while preserving trace auditability
    for (const [traceId, list] of this.citations.entries()) {
      this.citations.set(
        traceId,
        list.map((c) =>
          c.organizationId === orgId && c.documentId === documentId
            ? { ...c, sourceDeleted: true }
            : c,
        ),
      );
    }

    this.recomputeCollectionCounts(orgId, doc.collectionId);
    return true;
  }

  private recomputeCollectionCounts(orgId: string, collectionId: string): void {
    const col = this.getCollection(orgId, collectionId);
    if (!col) return;
    const docs = Array.from(this.documents.values()).filter(
      (d) => d.organizationId === orgId && d.collectionId === collectionId,
    );
    const chunksCount = Array.from(this.chunks.values()).filter(
      (c) => c.organizationId === orgId && c.collectionId === collectionId,
    ).length;
    this.collections.set(collectionId, {
      ...col,
      documentCount: docs.length,
      chunkCount: chunksCount,
      updatedAt: new Date().toISOString(),
    });
  }

  listDocumentVersions(orgId: string, documentId: string): DocumentVersion[] {
    const doc = this.getDocument(orgId, documentId);
    if (!doc) return [];
    return this.documentVersions.get(documentId) ?? [];
  }

  addDocumentVersion(version: DocumentVersion): DocumentVersion {
    const existing = this.documentVersions.get(version.documentId) ?? [];
    this.documentVersions.set(version.documentId, [...existing, version]);
    return version;
  }

  getDocumentMetadata(orgId: string, documentId: string): DocumentMetadata | undefined {
    const meta = this.documentMetadata.get(documentId);
    return meta && meta.organizationId === orgId ? meta : undefined;
  }

  upsertDocumentMetadata(meta: DocumentMetadata): DocumentMetadata {
    this.documentMetadata.set(meta.documentId, meta);
    return meta;
  }

  listProcessingJobs(orgId: string, documentId?: string): ProcessingJob[] {
    return Array.from(this.processingJobs.values())
      .filter((j) => j.organizationId === orgId && (!documentId || j.documentId === documentId))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  upsertProcessingJob(job: ProcessingJob): ProcessingJob {
    this.processingJobs.set(job.id, job);
    return job;
  }

  listProcessingStages(orgId: string, jobId: string): ProcessingStage[] {
    return (this.processingStages.get(jobId) ?? []).filter((s) => s.organizationId === orgId);
  }

  addProcessingStage(stage: ProcessingStage): ProcessingStage {
    const existing = this.processingStages.get(stage.jobId) ?? [];
    this.processingStages.set(stage.jobId, [...existing, stage]);
    return stage;
  }

  listChunksByDocument(orgId: string, documentId: string): DocumentChunk[] {
    return Array.from(this.chunks.values())
      .filter((c) => c.organizationId === orgId && c.documentId === documentId)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
  }

  listChunksByCollections(
    orgId: string,
    workspaceId: string,
    collectionIds: string[],
  ): DocumentChunk[] {
    const allowed = new Set(collectionIds);
    return Array.from(this.chunks.values()).filter(
      (c) =>
        c.organizationId === orgId &&
        c.workspaceId === workspaceId &&
        allowed.has(c.collectionId),
    );
  }

  getChunk(orgId: string, chunkId: string): DocumentChunk | undefined {
    const chunk = this.chunks.get(chunkId);
    return chunk && chunk.organizationId === orgId ? chunk : undefined;
  }

  replaceDocumentChunks(orgId: string, documentId: string, newChunks: DocumentChunk[]): void {
    const doc = this.getDocument(orgId, documentId);
    for (const [id, chunk] of this.chunks.entries()) {
      if (chunk.organizationId === orgId && chunk.documentId === documentId) {
        this.chunks.delete(id);
      }
    }
    for (const chunk of newChunks) {
      this.chunks.set(chunk.id, chunk);
    }
    if (doc) {
      this.recomputeCollectionCounts(orgId, doc.collectionId);
    }
  }

  listEmbeddingsByCollection(orgId: string, collectionId: string): EmbeddingRecord[] {
    return Array.from(this.embeddings.values()).filter(
      (e) => e.organizationId === orgId && e.collectionId === collectionId,
    );
  }

  replaceDocumentEmbeddings(
    orgId: string,
    documentId: string,
    records: EmbeddingRecord[],
  ): void {
    for (const [id, emb] of this.embeddings.entries()) {
      if (emb.organizationId === orgId && emb.documentId === documentId) {
        this.embeddings.delete(id);
      }
    }
    for (const rec of records) {
      this.embeddings.set(rec.id, rec);
    }
  }

  getVectorIndex(orgId: string, collectionId: string): VectorIndex | undefined {
    const idx = this.vectorIndexes.get(collectionId);
    return idx && idx.organizationId === orgId ? idx : undefined;
  }

  listVectorIndexes(orgId: string): VectorIndex[] {
    return Array.from(this.vectorIndexes.values()).filter((v) => v.organizationId === orgId);
  }

  upsertVectorIndex(index: VectorIndex): VectorIndex {
    this.vectorIndexes.set(index.collectionId, index);
    return index;
  }

  listConversations(orgId: string, workspaceId: string, userId: string): Conversation[] {
    return Array.from(this.conversations.values())
      .filter(
        (c) =>
          c.organizationId === orgId &&
          c.workspaceId === workspaceId &&
          c.userId === userId &&
          !c.archived,
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getConversation(orgId: string, conversationId: string): Conversation | undefined {
    const conv = this.conversations.get(conversationId);
    return conv && conv.organizationId === orgId ? conv : undefined;
  }

  upsertConversation(conv: Conversation): Conversation {
    this.conversations.set(conv.id, conv);
    return conv;
  }

  deleteConversation(orgId: string, conversationId: string): boolean {
    const conv = this.getConversation(orgId, conversationId);
    if (!conv) return false;
    this.conversations.delete(conversationId);
    this.messages.delete(conversationId);
    return true;
  }

  listMessages(orgId: string, conversationId: string): Message[] {
    const conv = this.getConversation(orgId, conversationId);
    if (!conv) return [];
    return this.messages.get(conversationId) ?? [];
  }

  addMessage(msg: Message): Message {
    const existing = this.messages.get(msg.conversationId) ?? [];
    this.messages.set(msg.conversationId, [...existing, msg]);
    return msg;
  }

  listTraces(orgId: string, workspaceId?: string): RetrievalTrace[] {
    return Array.from(this.traces.values())
      .filter((t) => t.organizationId === orgId && (!workspaceId || t.workspaceId === workspaceId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getTrace(orgId: string, traceId: string): RetrievalTrace | undefined {
    const trace = this.traces.get(traceId);
    return trace && trace.organizationId === orgId ? trace : undefined;
  }

  addTrace(trace: RetrievalTrace): RetrievalTrace {
    this.traces.set(trace.id, trace);
    return trace;
  }

  listRetrievedChunks(orgId: string, traceId: string): RetrievedChunk[] {
    return (this.retrievedChunks.get(traceId) ?? []).filter((r) => r.organizationId === orgId);
  }

  addRetrievedChunks(chunks: RetrievedChunk[]): void {
    if (chunks.length === 0) return;
    const traceId = chunks[0].traceId;
    const existing = this.retrievedChunks.get(traceId) ?? [];
    this.retrievedChunks.set(traceId, [...existing, ...chunks]);
  }

  getContextSnapshot(orgId: string, traceId: string): ContextSnapshot | undefined {
    const snap = this.contextSnapshots.get(traceId);
    return snap && snap.organizationId === orgId ? snap : undefined;
  }

  addContextSnapshot(snapshot: ContextSnapshot): ContextSnapshot {
    this.contextSnapshots.set(snapshot.traceId, snapshot);
    return snapshot;
  }

  getGeneratedAnswer(orgId: string, traceId: string): GeneratedAnswer | undefined {
    const ans = this.generatedAnswers.get(traceId);
    return ans && ans.organizationId === orgId ? ans : undefined;
  }

  addGeneratedAnswer(answer: GeneratedAnswer): GeneratedAnswer {
    this.generatedAnswers.set(answer.traceId, answer);
    return answer;
  }

  listCitations(orgId: string, traceId: string): Citation[] {
    return (this.citations.get(traceId) ?? []).filter((c) => c.organizationId === orgId);
  }

  addCitations(citations: Citation[]): void {
    if (citations.length === 0) return;
    const traceId = citations[0].traceId;
    this.citations.set(traceId, citations);
  }

  listFeedback(orgId: string, workspaceId?: string): UserFeedback[] {
    return Array.from(this.feedback.values())
      .filter((f) => f.organizationId === orgId && (!workspaceId || f.workspaceId === workspaceId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getFeedback(orgId: string, feedbackId: string): UserFeedback | undefined {
    const fb = this.feedback.get(feedbackId);
    return fb && fb.organizationId === orgId ? fb : undefined;
  }

  upsertFeedback(feedback: UserFeedback): UserFeedback {
    this.feedback.set(feedback.id, feedback);
    return feedback;
  }

  listEvaluationDatasets(orgId: string, workspaceId?: string): EvaluationDataset[] {
    return Array.from(this.evalDatasets.values())
      .filter((d) => d.organizationId === orgId && (!workspaceId || d.workspaceId === workspaceId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getEvaluationDataset(orgId: string, datasetId: string): EvaluationDataset | undefined {
    const ds = this.evalDatasets.get(datasetId);
    return ds && ds.organizationId === orgId ? ds : undefined;
  }

  upsertEvaluationDataset(dataset: EvaluationDataset): EvaluationDataset {
    this.evalDatasets.set(dataset.id, dataset);
    return dataset;
  }

  listEvaluationCases(orgId: string, datasetId: string): EvaluationCase[] {
    return (this.evalCases.get(datasetId) ?? []).filter((c) => c.organizationId === orgId);
  }

  replaceEvaluationCases(orgId: string, datasetId: string, cases: EvaluationCase[]): void {
    this.evalCases.set(
      datasetId,
      cases.map((c) => ({ ...c, organizationId: orgId, datasetId })),
    );
  }

  listEvaluationRuns(orgId: string, datasetId?: string): EvaluationRun[] {
    return Array.from(this.evalRuns.values())
      .filter((r) => r.organizationId === orgId && (!datasetId || r.datasetId === datasetId))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  getEvaluationRun(orgId: string, runId: string): EvaluationRun | undefined {
    const run = this.evalRuns.get(runId);
    return run && run.organizationId === orgId ? run : undefined;
  }

  upsertEvaluationRun(run: EvaluationRun): EvaluationRun {
    this.evalRuns.set(run.id, run);
    return run;
  }

  listEvaluationResults(orgId: string, runId: string): EvaluationResult[] {
    return (this.evalResults.get(runId) ?? []).filter((r) => r.organizationId === orgId);
  }

  addEvaluationResults(results: EvaluationResult[]): void {
    if (results.length === 0) return;
    this.evalResults.set(results[0].runId, results);
  }

  listModelProviders(orgId: string): ModelProvider[] {
    return Array.from(this.modelProviders.values()).filter((p) => p.organizationId === orgId);
  }

  upsertModelProvider(provider: ModelProvider): ModelProvider {
    this.modelProviders.set(provider.id, provider);
    return provider;
  }

  listEmbeddingProviders(orgId: string): EmbeddingProvider[] {
    return Array.from(this.embeddingProviders.values()).filter((p) => p.organizationId === orgId);
  }

  upsertEmbeddingProvider(provider: EmbeddingProvider): EmbeddingProvider {
    this.embeddingProviders.set(provider.id, provider);
    return provider;
  }

  listRetrievalConfigs(orgId: string, workspaceId: string): RetrievalConfiguration[] {
    return Array.from(this.retrievalConfigs.values())
      .filter((c) => c.organizationId === orgId && c.workspaceId === workspaceId)
      .sort((a, b) => b.versionNumber - a.versionNumber);
  }

  getActiveRetrievalConfig(orgId: string, workspaceId: string): RetrievalConfiguration | undefined {
    return this.listRetrievalConfigs(orgId, workspaceId).find((c) => c.isActive);
  }

  addRetrievalConfig(config: RetrievalConfiguration): RetrievalConfiguration {
    if (config.isActive) {
      for (const existing of this.listRetrievalConfigs(config.organizationId, config.workspaceId)) {
        this.retrievalConfigs.set(existing.id, { ...existing, isActive: false });
      }
    }
    this.retrievalConfigs.set(config.id, config);
    return config;
  }

  listAuditEvents(orgId: string): AuditEvent[] {
    return this.auditEvents
      .filter((e) => e.organizationId === orgId)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }

  addAuditEvent(event: AuditEvent): AuditEvent {
    this.auditEvents.push(event);
    return event;
  }
}
