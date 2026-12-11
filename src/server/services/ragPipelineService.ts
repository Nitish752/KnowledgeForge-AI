import crypto from 'node:crypto';
import {
  AnswerStatus,
  ExecutionMode,
  type Citation,
  type ContextSnapshot,
  type Conversation,
  type GeneratedAnswer,
  type Message,
  type RetrievalTrace,
  type RetrievedChunk,
  type TenantContext,
  type TraceStageRecord,
} from '../../shared/types/domain.ts';
import { tokenizeNormalized } from '../adapters/embeddings/embeddingProvider.ts';
import type { IGenerationProvider } from '../adapters/generation/generationProvider.ts';
import type { IDataRepository } from '../repositories/interfaces.ts';
import { ContextEngineer } from './context/contextEngineer.ts';
import { CitationValidator } from './generation/citationValidator.ts';
import type { RetrievalService } from './retrieval/retrievalService.ts';
import type { AuthorizationService } from './security/authorizationService.ts';

export interface RagQueryOptions {
  query: string;
  collectionIds?: string[];
  tags?: string[];
  queryMode?: 'CONCISE' | 'DETAILED';
  conversationId?: string;
  persistConversation?: boolean;
}

export interface RagExecutionBundle {
  trace: RetrievalTrace;
  retrievedChunks: RetrievedChunk[];
  contextSnapshot: ContextSnapshot;
  answer: GeneratedAnswer;
  citations: Citation[];
  rejectedCitationCount: number;
  conversation?: Conversation;
  userMessage?: Message;
  assistantMessage?: Message;
  dimensionWarnings: string[];
}

/**
 * Full 8-Stage Traced RAG Pipeline Orchestrator (Modules G-L, N, P).
 * USER_QUERY -> QUERY_PROCESSING -> RETRIEVAL -> RERANKING -> CONTEXT_ASSEMBLY
 * -> GENERATION -> CITATION_VALIDATION -> RESPONSE
 */
export class RagPipelineService {
  private readonly contextEngineer = new ContextEngineer();
  private readonly citationValidator: CitationValidator;

  constructor(
    private readonly repo: IDataRepository,
    private readonly authz: AuthorizationService,
    private readonly retrievalService: RetrievalService,
    private readonly generator: IGenerationProvider,
  ) {
    this.citationValidator = new CitationValidator(repo, authz);
  }

  async executeQuery(ctx: TenantContext, options: RagQueryOptions): Promise<RagExecutionBundle> {
    const pipelineStart = performance.now();
    const traceId = `trc_${crypto.randomUUID().slice(0, 12)}`;
    const stages: TraceStageRecord[] = [];

    // Resolve conversation context (never overrides tenant permissions)
    let conversation: Conversation | undefined;
    let conversationSummary: string | undefined;

    if (options.persistConversation) {
      if (options.conversationId) {
        const existing = this.repo.getConversation(ctx.organizationId, options.conversationId);
        if (existing && existing.userId === ctx.userId) {
          conversation = existing;
          const history = this.repo.listMessages(ctx.organizationId, existing.id);
          const priorUsers = history
            .filter((m) => m.role === 'USER')
            .slice(-2)
            .map((m) => m.content);
          if (priorUsers.length > 0) {
            conversationSummary = priorUsers.join(' | ');
          }
        }
      }

      if (!conversation) {
        const now = new Date().toISOString();
        conversation = this.repo.upsertConversation({
          id: `conv_${crypto.randomUUID().slice(0, 12)}`,
          organizationId: ctx.organizationId,
          workspaceId: ctx.workspaceId,
          userId: ctx.userId,
          title: options.query.slice(0, 64),
          collectionIds: options.collectionIds ?? [],
          queryMode: options.queryMode ?? 'CONCISE',
          archived: false,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    // Stage 1: USER_QUERY
    stages.push({
      stage: 'USER_QUERY',
      status: 'COMPLETED',
      executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      durationMs: 1,
      metadata: {
        queryLength: options.query.length,
        queryMode: options.queryMode ?? 'CONCISE',
        hasConversationContext: Boolean(conversationSummary),
      },
    });

    // Stage 2 & 3 & 4: QUERY_PROCESSING + PERMISSION-AWARE RETRIEVAL + RERANKING
    const retrieval = await this.retrievalService.retrieve(ctx, {
      query: options.query,
      collectionIds: options.collectionIds,
      tags: options.tags,
    });

    const normalizedQuery = options.query.normalize('NFC').replace(/\s+/g, ' ').trim();
    const extractedTerms = tokenizeNormalized(normalizedQuery);

    stages.push({
      stage: 'QUERY_PROCESSING',
      status: 'COMPLETED',
      executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      durationMs: 1,
      metadata: {
        queryCategory: retrieval.queryCategory,
        normalizedQuery: normalizedQuery.toLowerCase(),
        extractedTermsCount: extractedTerms.length,
        authorizedCollections: retrieval.authorizedCollectionIds.length,
        deniedCollections: retrieval.deniedCollectionIds.length,
      },
    });

    stages.push({
      stage: 'RETRIEVAL',
      status: 'COMPLETED',
      executionMode: retrieval.retrievalExecutionMode,
      durationMs: retrieval.retrievalLatencyMs,
      metadata: {
        method: retrieval.effectiveConfig.retrievalMethod,
        fusion: retrieval.effectiveConfig.fusionStrategy,
        lexicalHits: retrieval.lexicalHits.length,
        semanticHits: retrieval.semanticHits.length,
        fusedCount: retrieval.fusedCandidates.length,
      },
    });

    stages.push({
      stage: 'RERANKING',
      status: retrieval.effectiveConfig.rerankEnabled ? 'COMPLETED' : 'SKIPPED',
      executionMode: retrieval.rerankExecutionMode,
      durationMs: retrieval.rerankLatencyMs,
      metadata: {
        enabled: retrieval.effectiveConfig.rerankEnabled,
        rerankedCount: retrieval.rerankedItems.length,
      },
    });

    // Stage 5: CONTEXT_ASSEMBLY
    const tCtx = performance.now();
    const { snapshot, selectedItems } = this.contextEngineer.assembleContext(
      ctx.organizationId,
      traceId,
      retrieval.rerankedItems,
      retrieval.effectiveConfig,
    );
    const contextLatencyMs = Math.max(1, Math.round(performance.now() - tCtx));

    stages.push({
      stage: 'CONTEXT_ASSEMBLY',
      status: 'COMPLETED',
      executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      durationMs: contextLatencyMs,
      metadata: {
        selectedChunks: snapshot.selectedChunkIds.length,
        droppedChunks: snapshot.droppedChunkIds.length,
        totalTokens: snapshot.totalTokens,
        maxTokens: snapshot.maxTokenBudget,
        conflictsDetected: snapshot.conflictsDetected.length,
        injectionSanitized: snapshot.injectionSanitizedCount,
      },
    });

    const selectedSet = new Set(snapshot.selectedChunkIds);
    const retrievedRecords: RetrievedChunk[] = retrieval.rerankedItems.map((item) => ({
      id: `rc_${crypto.randomUUID().slice(0, 10)}`,
      organizationId: ctx.organizationId,
      traceId,
      chunkId: item.chunk.id,
      documentId: item.chunk.documentId,
      documentTitle: item.chunk.documentTitle,
      sectionTitle: item.chunk.sectionTitle,
      pageNumber: item.chunk.pageNumber,
      excerpt: item.chunk.textContent.slice(0, 220),
      stage: 'RERANKED',
      lexicalScore: item.lexicalScore,
      semanticScore: item.semanticScore,
      fusedScore: item.fusedScore,
      rerankScore: item.rerankScore,
      initialRank: item.initialRank,
      finalRank: item.finalRank,
      rankDelta: item.rankDelta,
      selectedForContext: selectedSet.has(item.chunk.id),
    }));

    // Stage 6: GROUNDED GENERATION
    const genOutput = await this.generator.generateGrounded({
      organizationId: ctx.organizationId,
      traceId,
      query: options.query,
      queryCategory: retrieval.queryCategory,
      queryMode: options.queryMode ?? 'CONCISE',
      selectedEvidence: selectedItems.map((s) => ({
        chunk: s.chunk,
        sanitizedText: s.sanitizedText,
        rerankScore: s.rerankScore,
        lexicalScore: s.lexicalScore,
      })),
      conflicts: snapshot.conflictsDetected,
      abstentionThreshold: retrieval.effectiveConfig.abstentionThreshold,
      conversationSummary,
    });

    stages.push({
      stage: 'GENERATION',
      status:
        genOutput.answer.status === AnswerStatus.INSUFFICIENT_EVIDENCE ? 'ABSTAINED' : 'COMPLETED',
      executionMode: genOutput.answer.executionMode,
      durationMs: genOutput.answer.latencyMs,
      metadata: {
        provider: genOutput.answer.providerId,
        answerStatus: genOutput.answer.status,
        proposedCitations: genOutput.proposedCitations.length,
      },
    });

    // Stage 7: CITATION_VALIDATION
    const tCit = performance.now();
    const validation = this.citationValidator.validate(
      ctx,
      traceId,
      genOutput.answer.id,
      genOutput.proposedCitations,
      selectedSet,
    );

    // Critical grounding invariant: an answer without valid supporting sources must NEVER be labeled EVIDENCE_BACKED
    let finalAnswer = genOutput.answer;
    if (
      finalAnswer.status === AnswerStatus.EVIDENCE_BACKED &&
      validation.validCitations.length === 0
    ) {
      finalAnswer = {
        ...finalAnswer,
        status: AnswerStatus.INSUFFICIENT_EVIDENCE,
        answerText:
          'Insufficient verified evidence: candidate citations failed tenant/source validation. The response has been withheld to prevent unsupported claims.',
        directEvidence: [],
      };
    }

    stages.push({
      stage: 'CITATION_VALIDATION',
      status: 'COMPLETED',
      executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      durationMs: Math.max(1, Math.round(performance.now() - tCit)),
      metadata: {
        validCitations: validation.validCitations.length,
        rejectedCitations: validation.rejectedCitations.length,
      },
    });

    const totalLatencyMs = Math.max(1, Math.round(performance.now() - pipelineStart));

    // Stage 8: RESPONSE
    stages.push({
      stage: 'RESPONSE',
      status: finalAnswer.status === AnswerStatus.INSUFFICIENT_EVIDENCE ? 'ABSTAINED' : 'COMPLETED',
      executionMode: ExecutionMode.REAL_IMPLEMENTATION,
      durationMs: 1,
      metadata: {
        totalLatencyMs,
        finalStatus: finalAnswer.status,
      },
    });

    const trace: RetrievalTrace = {
      id: traceId,
      organizationId: ctx.organizationId,
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      conversationId: conversation?.id ?? null,
      query: options.query,
      queryCategory: retrieval.queryCategory,
      authorizedCollectionIds: retrieval.authorizedCollectionIds,
      retrievalConfigSnapshot: retrieval.effectiveConfig,
      stages,
      totalLatencyMs,
      status: finalAnswer.status === AnswerStatus.INSUFFICIENT_EVIDENCE ? 'ABSTAINED' : 'COMPLETED',
      createdAt: new Date().toISOString(),
    };

    // Persist full observability records
    this.repo.addTrace(trace);
    this.repo.addRetrievedChunks(retrievedRecords);
    this.repo.addContextSnapshot(snapshot);
    this.repo.addGeneratedAnswer(finalAnswer);
    this.repo.addCitations(validation.allRecords);

    let userMessage: Message | undefined;
    let assistantMessage: Message | undefined;

    if (conversation) {
      const now = new Date().toISOString();
      userMessage = this.repo.addMessage({
        id: `msg_${crypto.randomUUID().slice(0, 12)}`,
        organizationId: ctx.organizationId,
        conversationId: conversation.id,
        role: 'USER',
        content: options.query,
        queryCategory: retrieval.queryCategory,
        createdAt: now,
      });
      assistantMessage = this.repo.addMessage({
        id: `msg_${crypto.randomUUID().slice(0, 12)}`,
        organizationId: ctx.organizationId,
        conversationId: conversation.id,
        role: 'ASSISTANT',
        content: finalAnswer.answerText,
        queryCategory: retrieval.queryCategory,
        traceId,
        answerId: finalAnswer.id,
        createdAt: new Date().toISOString(),
      });
      this.repo.upsertConversation({ ...conversation, updatedAt: new Date().toISOString() });
    }

    return {
      trace,
      retrievedChunks: retrievedRecords,
      contextSnapshot: snapshot,
      answer: finalAnswer,
      citations: validation.validCitations,
      rejectedCitationCount: validation.rejectedCitations.length,
      conversation,
      userMessage,
      assistantMessage,
      dimensionWarnings: retrieval.dimensionWarnings,
    };
  }
}
