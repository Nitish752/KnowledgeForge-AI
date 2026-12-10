import crypto from 'node:crypto';
import path from 'node:path';
import {
  MAX_UPLOAD_BYTES,
  SUPPORTED_UPLOAD_EXTENSIONS,
} from '../../../shared/constants/rbac.ts';
import {
  DocumentStatus,
  ExecutionMode,
  IndexHealthStatus,
  ProcessingStageStatus,
  type ChunkingConfig,
  type Document,
  type DocumentChunk,
  type EmbeddingRecord,
  type ProcessingJob,
  type ProcessingStage,
  type Role,
  type TenantContext,
} from '../../../shared/types/domain.ts';
import type { IEmbeddingProvider } from '../../adapters/embeddings/embeddingProvider.ts';
import { DocumentParserRegistry } from '../../adapters/parsers/documentParsers.ts';
import type { IVectorStore } from '../../adapters/vector/vectorStore.ts';
import type { IDataRepository } from '../../repositories/interfaces.ts';
import type { AuthorizationService } from '../security/authorizationService.ts';
import { PromptInjectionGuard } from '../security/promptInjectionGuard.ts';
import { ChunkingEngine, DEFAULT_CHUNKING_CONFIG } from './chunkingEngine.ts';

export interface UploadInput {
  collectionId: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  buffer: Buffer;
  author: string;
  sourceSystem: string;
  tags: string[];
  accessScope: 'INHERIT_COLLECTION' | 'RESTRICTED';
  allowedRoles: Role[];
  autoProcess?: boolean;
  chunkingConfig?: ChunkingConfig;
}

export interface IngestionResult {
  document: Document;
  job: ProcessingJob;
  stages: ProcessingStage[];
  chunks: DocumentChunk[];
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName).replace(/[^a-zA-Z0-9._ -]/g, '_').trim();
  return base || 'uploaded_document.txt';
}

/**
 * End-to-End Enterprise Document Ingestion & Processing Orchestrator (Modules B, C, D, E, F).
 * Enforces explicit lifecycle:
 * UPLOADED -> VALIDATING -> PARSING -> NORMALIZING -> CHUNKING -> INDEXING -> READY (or FAILED)
 */
export class IngestionService {
  private readonly parserRegistry = new DocumentParserRegistry();
  private readonly chunkingEngine = new ChunkingEngine();
  private readonly injectionGuard = new PromptInjectionGuard();

  constructor(
    private readonly repo: IDataRepository,
    private readonly authz: AuthorizationService,
    private readonly embedder: IEmbeddingProvider,
    private readonly vectorStore: IVectorStore,
  ) {}

  async uploadDocument(
    ctx: TenantContext,
    input: UploadInput,
  ): Promise<{ document: Document; duplicateOf?: string; job?: ProcessingJob; stages?: ProcessingStage[] }> {
    const safeFilename = sanitizeFilename(input.originalFilename);
    const extMatch = safeFilename.toLowerCase().match(/\.[a-z0-9]+$/);
    const ext = extMatch ? extMatch[0] : '';
    const checksumSha256 = crypto.createHash('sha256').update(input.buffer).digest('hex');

    const duplicate = this.repo.findDocumentByChecksum(
      ctx.organizationId,
      input.collectionId,
      checksumSha256,
    );
    if (duplicate) {
      throw new Error(`DUPLICATE_DOCUMENT:${duplicate.id}:${duplicate.title}`);
    }

    const now = new Date().toISOString();
    const docId = `doc_${crypto.randomUUID().slice(0, 12)}`;
    const doc: Document = {
      id: docId,
      organizationId: ctx.organizationId,
      workspaceId: ctx.workspaceId,
      collectionId: input.collectionId,
      uploadedByUserId: ctx.userId,
      title: input.title.trim(),
      originalFilename: safeFilename,
      mimeType: input.mimeType,
      fileExtension: ext,
      sizeBytes: input.buffer.byteLength,
      checksumSha256,
      status: DocumentStatus.UPLOADED,
      currentVersion: 1,
      accessScope: input.accessScope,
      allowedRoles: input.allowedRoles,
      promptInjectionFlags: [],
      rawContent: input.buffer.toString('base64'),
      normalizedContent: '',
      chunkCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    this.repo.upsertDocument(doc);
    this.repo.upsertDocumentMetadata({
      id: `meta_${docId}`,
      organizationId: ctx.organizationId,
      documentId: docId,
      author: input.author,
      sourceSystem: input.sourceSystem,
      tags: input.tags,
      language: 'en',
      effectiveDate: now.slice(0, 10),
      customAttributes: {},
      extractedHeadings: [],
      tableCount: 0,
      updatedAt: now,
    });

    this.authz.logAudit(ctx, {
      action: 'DOCUMENT_UPLOADED',
      resourceType: 'Document',
      resourceId: docId,
      outcome: 'SUCCESS',
      metadata: { filename: safeFilename, sizeBytes: doc.sizeBytes, collectionId: input.collectionId },
    });

    if (input.autoProcess !== false) {
      const processed = await this.processDocument(
        ctx,
        docId,
        input.chunkingConfig ?? DEFAULT_CHUNKING_CONFIG,
        'INGEST',
      );
      return {
        document: processed.document,
        job: processed.job,
        stages: processed.stages,
      };
    }

    return { document: doc };
  }

  async processDocument(
    ctx: TenantContext,
    documentId: string,
    chunkingConfig: ChunkingConfig = DEFAULT_CHUNKING_CONFIG,
    jobType: ProcessingJob['jobType'] = 'REPROCESS',
  ): Promise<IngestionResult> {
    const doc = this.repo.getDocument(ctx.organizationId, documentId);
    if (!doc) {
      throw new Error('DOCUMENT_NOT_FOUND');
    }

    const jobId = `job_${crypto.randomUUID().slice(0, 12)}`;
    const job: ProcessingJob = {
      id: jobId,
      organizationId: ctx.organizationId,
      workspaceId: doc.workspaceId,
      documentId: doc.id,
      documentTitle: doc.title,
      jobType,
      status: 'RUNNING',
      chunkingConfigSnapshot: chunkingConfig,
      startedAt: new Date().toISOString(),
      completedAt: null,
    };
    this.repo.upsertProcessingJob(job);

    const stages: ProcessingStage[] = [];
    const recordStage = (
      stage: DocumentStatus,
      status: ProcessingStageStatus,
      durationMs: number,
      metrics: Record<string, string | number | boolean> = {},
      errorDetail?: string,
    ) => {
      const s: ProcessingStage = {
        id: `stg_${crypto.randomUUID().slice(0, 10)}`,
        organizationId: ctx.organizationId,
        jobId,
        documentId: doc.id,
        stage,
        status,
        durationMs,
        metrics,
        errorDetail,
        timestamp: new Date().toISOString(),
      };
      this.repo.addProcessingStage(s);
      stages.push(s);
    };

    const failPipeline = (
      failedStage: DocumentStatus,
      errorCode: string,
      errorMessage: string,
      durationMs: number,
    ): IngestionResult => {
      recordStage(failedStage, ProcessingStageStatus.FAILED, durationMs, { errorCode }, errorMessage);
      const updatedDoc: Document = {
        ...doc,
        status: DocumentStatus.FAILED,
        failedStage,
        errorCode,
        errorMessage,
        updatedAt: new Date().toISOString(),
      };
      this.repo.upsertDocument(updatedDoc);
      const failedJob: ProcessingJob = {
        ...job,
        status: 'FAILED',
        errorCode,
        errorMessage,
        completedAt: new Date().toISOString(),
      };
      this.repo.upsertProcessingJob(failedJob);
      this.authz.logAudit(ctx, {
        action: 'DOCUMENT_PROCESSING_FAILED',
        resourceType: 'Document',
        resourceId: doc.id,
        outcome: 'FAILURE',
        metadata: { failedStage, errorCode },
      });
      return { document: updatedDoc, job: failedJob, stages, chunks: [] };
    };

    // Stage 1: UPLOADED
    recordStage(DocumentStatus.UPLOADED, ProcessingStageStatus.COMPLETED, 1, {
      sizeBytes: doc.sizeBytes,
      checksumPrefix: doc.checksumSha256.slice(0, 12),
    });

    // Stage 2: VALIDATING
    const tVal = performance.now();
    doc.status = DocumentStatus.VALIDATING;
    this.repo.upsertDocument(doc);

    if (doc.sizeBytes === 0) {
      return failPipeline(
        DocumentStatus.VALIDATING,
        'EMPTY_FILE',
        'Uploaded file is empty (0 bytes).',
        Math.round(performance.now() - tVal),
      );
    }
    if (doc.sizeBytes > MAX_UPLOAD_BYTES) {
      return failPipeline(
        DocumentStatus.VALIDATING,
        'FILE_TOO_LARGE',
        `File exceeds maximum size limit of ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`,
        Math.round(performance.now() - tVal),
      );
    }
    const isSupportedExt = (SUPPORTED_UPLOAD_EXTENSIONS as readonly string[]).includes(doc.fileExtension);
    const isImageExt = ['.png', '.jpg', '.jpeg', '.tiff', '.webp'].includes(doc.fileExtension);
    if (!isSupportedExt && !isImageExt) {
      return failPipeline(
        DocumentStatus.VALIDATING,
        'UNSUPPORTED_FILE_TYPE',
        `File type "${doc.fileExtension || 'unknown'}" is not supported. Allowed: ${SUPPORTED_UPLOAD_EXTENSIONS.join(', ')}.`,
        Math.round(performance.now() - tVal),
      );
    }
    recordStage(DocumentStatus.VALIDATING, ProcessingStageStatus.COMPLETED, Math.max(1, Math.round(performance.now() - tVal)), {
      extension: doc.fileExtension,
      validSize: true,
    });

    // Stage 3: PARSING
    const tParse = performance.now();
    doc.status = DocumentStatus.PARSING;
    this.repo.upsertDocument(doc);

    const buffer = Buffer.from(doc.rawContent, 'base64');
    const parsed = await this.parserRegistry.parseDocument(buffer, doc.originalFilename, doc.mimeType);
    if (!parsed.ok) {
      return failPipeline(
        DocumentStatus.PARSING,
        parsed.errorCode ?? 'PARSE_FAILED',
        parsed.errorMessage ?? 'Document parsing failed.',
        Math.max(1, Math.round(performance.now() - tParse)),
      );
    }
    recordStage(DocumentStatus.PARSING, ProcessingStageStatus.COMPLETED, Math.max(1, Math.round(performance.now() - tParse)), {
      parser: parsed.parserName,
      sections: parsed.sections.length,
      tables: parsed.tableCount,
      pages: parsed.pageCount ?? 1,
    });

    // Stage 4: NORMALIZING + Prompt Injection Scan
    const tNorm = performance.now();
    doc.status = DocumentStatus.NORMALIZING;
    const injectionFlags = this.injectionGuard.scanDocumentText(parsed.normalizedText);
    doc.normalizedContent = parsed.normalizedText;
    doc.promptInjectionFlags = injectionFlags;
    doc.errorCode = undefined;
    doc.errorMessage = undefined;
    doc.failedStage = undefined;
    if (jobType === 'REPROCESS') {
      doc.currentVersion += 1;
    }
    this.repo.upsertDocument(doc);

    const existingMeta = this.repo.getDocumentMetadata(ctx.organizationId, doc.id);
    if (existingMeta) {
      this.repo.upsertDocumentMetadata({
        ...existingMeta,
        extractedHeadings: parsed.extractedHeadings,
        tableCount: parsed.tableCount,
        updatedAt: new Date().toISOString(),
      });
    }

    if (injectionFlags.length > 0) {
      this.authz.logAudit(ctx, {
        action: 'PROMPT_INJECTION_FLAGGED',
        resourceType: 'Document',
        resourceId: doc.id,
        outcome: 'SUCCESS',
        metadata: { flagCount: injectionFlags.length, topPattern: injectionFlags[0].patternName },
      });
    }

    recordStage(DocumentStatus.NORMALIZING, ProcessingStageStatus.COMPLETED, Math.max(1, Math.round(performance.now() - tNorm)), {
      normalizedChars: parsed.normalizedText.length,
      injectionSignalsDetected: injectionFlags.length,
    });

    // Stage 5: CHUNKING
    const tChunk = performance.now();
    doc.status = DocumentStatus.CHUNKING;
    this.repo.upsertDocument(doc);

    const tags = existingMeta?.tags ?? [];
    const chunks = this.chunkingEngine.chunkDocument(doc, parsed.sections, chunkingConfig, tags);
    if (chunks.length === 0) {
      return failPipeline(
        DocumentStatus.CHUNKING,
        'NO_CHUNKS_GENERATED',
        'Chunking stage produced 0 valid chunks.',
        Math.max(1, Math.round(performance.now() - tChunk)),
      );
    }

    this.repo.replaceDocumentChunks(ctx.organizationId, doc.id, chunks);
    recordStage(DocumentStatus.CHUNKING, ProcessingStageStatus.COMPLETED, Math.max(1, Math.round(performance.now() - tChunk)), {
      strategy: chunkingConfig.strategy,
      chunkCount: chunks.length,
      avgTokens: Math.round(chunks.reduce((sum, c) => sum + c.tokenEstimate, 0) / chunks.length),
    });

    // Stage 6: INDEXING (Embedding + Vector Index Upsert)
    const tIdx = performance.now();
    doc.status = DocumentStatus.INDEXING;
    this.repo.upsertDocument(doc);

    const embMeta = this.embedder.getMetadata();
    const collection = this.repo.getCollection(ctx.organizationId, doc.collectionId);
    if (collection) {
      const compat = this.embedder.checkCompatibility(
        collection.embeddingModelId,
        collection.vectorDimensions,
      );
      if (!compat.compatible) {
        return failPipeline(
          DocumentStatus.INDEXING,
          'VECTOR_DIMENSION_MISMATCH',
          compat.reason,
          Math.max(1, Math.round(performance.now() - tIdx)),
        );
      }
    }

    const vectors = await this.embedder.embedBatch(chunks.map((c) => c.textContent));
    if (vectors.length !== chunks.length) {
      return failPipeline(
        DocumentStatus.INDEXING,
        'EMBEDDING_COUNT_MISMATCH',
        'Embedding batch returned fewer vectors than document chunks.',
        Math.max(1, Math.round(performance.now() - tIdx)),
      );
    }

    const embeddingRecords: EmbeddingRecord[] = chunks.map((chunk, i) => ({
      id: `emb_${chunk.id}`,
      organizationId: ctx.organizationId,
      collectionId: doc.collectionId,
      documentId: doc.id,
      chunkId: chunk.id,
      providerId: embMeta.providerId,
      modelName: embMeta.modelName,
      modelVersion: embMeta.modelVersion,
      dimensions: embMeta.dimensions,
      vector: vectors[i],
      executionMode: embMeta.executionMode,
      status: 'INDEXED',
      createdAt: new Date().toISOString(),
    }));

    await this.vectorStore.deleteByDocument(ctx.organizationId, doc.id);
    await this.vectorStore.upsert(embeddingRecords);
    this.repo.replaceDocumentEmbeddings(ctx.organizationId, doc.id, embeddingRecords);

    // Update collection VectorIndex status
    const stats = this.vectorStore.getCollectionStats(ctx.organizationId, doc.collectionId);
    this.repo.upsertVectorIndex({
      id: `vidx_${doc.collectionId}`,
      organizationId: ctx.organizationId,
      collectionId: doc.collectionId,
      adapterType: 'DEMO_MEMORY',
      executionMode: ExecutionMode.SIMULATED_RETRIEVAL,
      embeddingModel: embMeta.modelName,
      dimensions: embMeta.dimensions,
      vectorCount: stats.vectorCount,
      healthStatus: IndexHealthStatus.HEALTHY,
      lastIndexedAt: new Date().toISOString(),
    });
    if (collection) {
      this.repo.upsertCollection({
        ...collection,
        indexStatus: 'READY',
        updatedAt: new Date().toISOString(),
      });
    }

    recordStage(DocumentStatus.INDEXING, ProcessingStageStatus.COMPLETED, Math.max(1, Math.round(performance.now() - tIdx)), {
      vectorsIndexed: embeddingRecords.length,
      dimensions: embMeta.dimensions,
      embeddingMode: embMeta.executionMode,
    });

    // Stage 7: READY (Only after ALL preceding stages succeeded)
    const finalDoc: Document = {
      ...doc,
      status: DocumentStatus.READY,
      chunkCount: chunks.length,
      updatedAt: new Date().toISOString(),
    };
    this.repo.upsertDocument(finalDoc);
    this.repo.addDocumentVersion({
      id: `ver_${doc.id}_v${finalDoc.currentVersion}`,
      organizationId: ctx.organizationId,
      documentId: doc.id,
      versionNumber: finalDoc.currentVersion,
      checksumSha256: doc.checksumSha256,
      sizeBytes: doc.sizeBytes,
      rawTextExcerpt: parsed.normalizedText.slice(0, 300),
      normalizedCharCount: parsed.normalizedText.length,
      pageCount: parsed.pageCount,
      chunkCount: chunks.length,
      createdByUserId: ctx.userId,
      createdAt: new Date().toISOString(),
    });

    recordStage(DocumentStatus.READY, ProcessingStageStatus.COMPLETED, 1, {
      readyVersion: finalDoc.currentVersion,
      chunkCount: chunks.length,
    });

    const completedJob: ProcessingJob = {
      ...job,
      status: 'COMPLETED',
      completedAt: new Date().toISOString(),
    };
    this.repo.upsertProcessingJob(completedJob);

    return { document: finalDoc, job: completedJob, stages, chunks };
  }

  async deleteDocument(ctx: TenantContext, documentId: string): Promise<boolean> {
    const doc = this.repo.getDocument(ctx.organizationId, documentId);
    if (!doc) return false;
    await this.vectorStore.deleteByDocument(ctx.organizationId, documentId);
    const deleted = this.repo.deleteDocumentCascade(ctx.organizationId, documentId);
    if (deleted) {
      const stats = this.vectorStore.getCollectionStats(ctx.organizationId, doc.collectionId);
      const idx = this.repo.getVectorIndex(ctx.organizationId, doc.collectionId);
      if (idx) {
        this.repo.upsertVectorIndex({ ...idx, vectorCount: stats.vectorCount });
      }
      this.authz.logAudit(ctx, {
        action: 'DOCUMENT_DELETED',
        resourceType: 'Document',
        resourceId: documentId,
        outcome: 'SUCCESS',
        metadata: { title: doc.title, collectionId: doc.collectionId },
      });
    }
    return deleted;
  }
}
