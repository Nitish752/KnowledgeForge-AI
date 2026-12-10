import {
  ExecutionMode,
  FusionStrategy,
  QueryCategory,
  RetrievalMethod,
  type DocumentChunk,
  type RetrievalConfiguration,
  type TenantContext,
} from '../../../shared/types/domain.ts';
import {
  tokenizeNormalized,
  type IEmbeddingProvider,
} from '../../adapters/embeddings/embeddingProvider.ts';
import type {
  IRerankerProvider,
  RerankCandidate,
  RerankResultItem,
} from '../../adapters/rerankers/rerankerProvider.ts';
import type { IVectorStore } from '../../adapters/vector/vectorStore.ts';
import type { IDataRepository } from '../../repositories/interfaces.ts';
import type { AuthorizationService } from '../security/authorizationService.ts';

const STOP_WORDS = new Set([
  'the', 'is', 'at', 'of', 'on', 'and', 'or', 'for', 'to', 'in', 'a', 'an', 'be', 'are', 'with',
  'what', 'how', 'when', 'where', 'who', 'why', 'can', 'does', 'do', 'we', 'our', 'their', 'this',
  'that', 'from', 'by', 'as', 'it', 'if', 'about', 'into', 'than', 'then', 'please', 'tell', 'me',
]);

export interface RetrievalExecutionRequest {
  query: string;
  collectionIds?: string[];
  tags?: string[];
  overrides?: Partial<
    Pick<
      RetrievalConfiguration,
      | 'retrievalMethod'
      | 'topK'
      | 'similarityThreshold'
      | 'keywordWeight'
      | 'semanticWeight'
      | 'fusionStrategy'
      | 'rrfK'
      | 'rerankEnabled'
      | 'rerankLimit'
    >
  >;
}

export interface RetrievalExecutionResult {
  queryCategory: QueryCategory;
  authorizedCollectionIds: string[];
  deniedCollectionIds: string[];
  effectiveConfig: RetrievalConfiguration;
  lexicalHits: Array<{ chunk: DocumentChunk; score: number; rank: number }>;
  semanticHits: Array<{ chunk: DocumentChunk; score: number; rank: number }>;
  fusedCandidates: RerankCandidate[];
  rerankedItems: RerankResultItem[];
  retrievalLatencyMs: number;
  rerankLatencyMs: number;
  retrievalExecutionMode: ExecutionMode;
  rerankExecutionMode: ExecutionMode;
  dimensionWarnings: string[];
}

export function classifyQueryCategory(query: string): QueryCategory {
  const q = query.toLowerCase();
  if (/\b(compare|difference|versus|vs\.?|contrast)\b/.test(q)) {
    return QueryCategory.COMPARISON;
  }
  if (/\b(summarize|summary|overview|tl;dr|key points)\b/.test(q)) {
    return QueryCategory.SUMMARIZATION;
  }
  if (/\b(how to|steps|procedure|runbook|rollback|escalate|process for)\b/.test(q)) {
    return QueryCategory.PROCEDURAL;
  }
  if (/\b(policy|compliance|gdpr|retention|expense|remote work|pto|leave|allowed|prohibited)\b/.test(q)) {
    return QueryCategory.POLICY;
  }
  if (/\b(api|rate limit|architecture|endpoint|latency|token|sso|saml|scim|oauth|pgvector)\b/.test(q)) {
    return QueryCategory.TECHNICAL;
  }
  if (/\b(across|multiple|both|combine|all documents)\b/.test(q)) {
    return QueryCategory.MULTI_DOCUMENT_SYNTHESIS;
  }
  return QueryCategory.FACTUAL_LOOKUP;
}

/**
 * Advanced Permission-Aware Retrieval Engine (Module G + Module H).
 * Enforces server-side tenant, collection, and document ACL filtering BEFORE any search runs.
 * Note: Retrieval scores are relative ranking signals, NOT calibrated correctness probabilities.
 */
export class RetrievalService {
  constructor(
    private readonly repo: IDataRepository,
    private readonly authz: AuthorizationService,
    private readonly embedder: IEmbeddingProvider,
    private readonly vectorStore: IVectorStore,
    private readonly reranker: IRerankerProvider,
  ) {}

  private scoreBm25(
    query: string,
    chunks: DocumentChunk[],
    exactLexicalOnly: boolean,
  ): Array<{ chunk: DocumentChunk; score: number; rank: number }> {
    const queryTerms = tokenizeNormalized(query).filter((t) => !STOP_WORDS.has(t));
    if (queryTerms.length === 0 || chunks.length === 0) return [];

    const lowerQuery = query.toLowerCase().trim();
    const tokenizedDocs = chunks.map((c) => tokenizeNormalized(`${c.documentTitle} ${c.sectionTitle ?? ''} ${c.textContent}`));
    const avgDocLen =
      tokenizedDocs.reduce((acc, toks) => acc + toks.length, 0) / Math.max(1, tokenizedDocs.length);

    // Document frequency per query term
    const df = new Map<string, number>();
    for (const term of new Set(queryTerms)) {
      let count = 0;
      for (const toks of tokenizedDocs) {
        if (toks.includes(term)) count += 1;
      }
      df.set(term, count);
    }

    const k1 = 1.5;
    const b = 0.75;
    const rawScored: Array<{ chunk: DocumentChunk; raw: number }> = [];

    for (let i = 0; i < chunks.length; i += 1) {
      const toks = tokenizedDocs[i];
      const docLen = Math.max(1, toks.length);
      const tfMap = new Map<string, number>();
      for (const t of toks) tfMap.set(t, (tfMap.get(t) ?? 0) + 1);

      let score = 0;
      for (const term of queryTerms) {
        const tf = tfMap.get(term) ?? 0;
        if (tf === 0) continue;
        const termDf = df.get(term) ?? 0;
        const idf = Math.log(1 + (chunks.length - termDf + 0.5) / (termDf + 0.5));
        score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (docLen / avgDocLen))));
      }

      if (chunks[i].textContent.toLowerCase().includes(lowerQuery)) {
        score += exactLexicalOnly ? 4.0 : 1.5;
      }

      if (score > 0) {
        rawScored.push({ chunk: chunks[i], raw: score });
      }
    }

    if (rawScored.length === 0) return [];
    const maxRaw = Math.max(...rawScored.map((s) => s.raw), 1);

    return rawScored
      .map((s) => ({
        chunk: s.chunk,
        score: Number(Math.min(1, s.raw / Math.max(maxRaw, 3.5)).toFixed(4)),
      }))
      .sort((a, b) => b.score - a.score)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));
  }

  async retrieve(
    ctx: TenantContext,
    request: RetrievalExecutionRequest,
  ): Promise<RetrievalExecutionResult> {
    const tStart = performance.now();
    const baseConfig = this.repo.getActiveRetrievalConfig(ctx.organizationId, ctx.workspaceId);
    if (!baseConfig) {
      throw new Error('RETRIEVAL_CONFIG_MISSING');
    }

    const effectiveConfig: RetrievalConfiguration = {
      ...baseConfig,
      ...(request.overrides ?? {}),
    };

    const queryCategory = classifyQueryCategory(request.query);

    // Step 1: Mandatory pre-retrieval server-side permission filtering
    const scope = this.authz.resolveAuthorizedScope(ctx, request.collectionIds);
    const dimensionWarnings: string[] = [];

    // Check collection embedding compatibility before searching
    const compatibleCollectionIds: string[] = [];
    for (const colId of scope.authorizedCollectionIds) {
      const col = this.repo.getCollection(ctx.organizationId, colId);
      if (!col) continue;
      const compat = this.embedder.checkCompatibility(col.embeddingModelId, col.vectorDimensions);
      if (!compat.compatible) {
        dimensionWarnings.push(`${col.name}: ${compat.reason}`);
      } else {
        compatibleCollectionIds.push(colId);
      }
    }

    // Build exact set of authorized READY documents (enforcing document-level ACLs + optional tag filters)
    const authorizedDocIds = new Set<string>();
    const filterTags = request.tags && request.tags.length > 0 ? new Set(request.tags.map((t) => t.toLowerCase())) : null;

    for (const colId of compatibleCollectionIds) {
      const docs = this.repo.listDocuments(ctx.organizationId, ctx.workspaceId, colId);
      for (const doc of docs) {
        if (doc.status !== 'READY') continue;
        if (!this.authz.canReadDocument(ctx, doc)) continue;
        if (filterTags) {
          const meta = this.repo.getDocumentMetadata(ctx.organizationId, doc.id);
          const docTags = (meta?.tags ?? []).map((t) => t.toLowerCase());
          const matchesTag = docTags.some((t) => filterTags.has(t));
          if (!matchesTag) continue;
        }
        authorizedDocIds.add(doc.id);
      }
    }

    const authorizedChunks = this.repo
      .listChunksByCollections(ctx.organizationId, ctx.workspaceId, compatibleCollectionIds)
      .filter((c) => authorizedDocIds.has(c.documentId));

    const chunkById = new Map<string, DocumentChunk>(authorizedChunks.map((c) => [c.id, c]));

    // Step 2: Execute Lexical / Keyword branch (REAL BM25)
    let lexicalHits: Array<{ chunk: DocumentChunk; score: number; rank: number }> = [];
    if (
      effectiveConfig.retrievalMethod === RetrievalMethod.KEYWORD ||
      effectiveConfig.retrievalMethod === RetrievalMethod.LEXICAL ||
      effectiveConfig.retrievalMethod === RetrievalMethod.HYBRID
    ) {
      lexicalHits = this.scoreBm25(
        request.query,
        authorizedChunks,
        effectiveConfig.retrievalMethod === RetrievalMethod.LEXICAL,
      ).slice(0, effectiveConfig.topK * 2);
    }

    // Step 3: Execute Semantic Vector branch (SIMULATED EMBEDDINGS + SIMULATED VECTOR STORE)
    let semanticHits: Array<{ chunk: DocumentChunk; score: number; rank: number }> = [];
    if (
      effectiveConfig.retrievalMethod === RetrievalMethod.SEMANTIC ||
      effectiveConfig.retrievalMethod === RetrievalMethod.HYBRID
    ) {
      const queryVec = await this.embedder.embedQuery(request.query);
      const vectorHits = await this.vectorStore.search(
        queryVec,
        {
          organizationId: ctx.organizationId,
          collectionIds: compatibleCollectionIds,
          allowedDocumentIds: authorizedDocIds,
        },
        effectiveConfig.topK * 2,
        effectiveConfig.similarityThreshold,
      );
      semanticHits = vectorHits
        .map((hit, idx) => {
          const chunk = chunkById.get(hit.chunkId);
          return chunk ? { chunk, score: hit.similarityScore, rank: idx + 1 } : null;
        })
        .filter((x): x is { chunk: DocumentChunk; score: number; rank: number } => x !== null);
    }

    // Step 4: Candidate Fusion (RRF or Weighted Blend)
    const lexicalMap = new Map(lexicalHits.map((h) => [h.chunk.id, h]));
    const semanticMap = new Map(semanticHits.map((h) => [h.chunk.id, h]));
    const candidateIds = new Set([...lexicalMap.keys(), ...semanticMap.keys()]);

    const fusedList: Array<{
      chunk: DocumentChunk;
      lexicalScore: number;
      semanticScore: number;
      fusedScore: number;
    }> = [];

    for (const chunkId of candidateIds) {
      const chunk = chunkById.get(chunkId);
      if (!chunk) continue;
      const lex = lexicalMap.get(chunkId);
      const sem = semanticMap.get(chunkId);
      const lexScore = lex?.score ?? 0;
      const semScore = sem?.score ?? 0;

      let fusedScore = 0;
      if (effectiveConfig.retrievalMethod === RetrievalMethod.KEYWORD || effectiveConfig.retrievalMethod === RetrievalMethod.LEXICAL) {
        fusedScore = lexScore;
      } else if (effectiveConfig.retrievalMethod === RetrievalMethod.SEMANTIC) {
        fusedScore = semScore;
      } else if (effectiveConfig.fusionStrategy === FusionStrategy.RRF) {
        const k = effectiveConfig.rrfK;
        const rrfLex = lex ? effectiveConfig.keywordWeight / (k + lex.rank) : 0;
        const rrfSem = sem ? effectiveConfig.semanticWeight / (k + sem.rank) : 0;
        // Scale RRF smoothly while preserving exact rank ordering
        fusedScore = Number(((rrfLex + rrfSem) * (k + 1)).toFixed(4));
      } else {
        const weightSum = Math.max(0.001, effectiveConfig.keywordWeight + effectiveConfig.semanticWeight);
        fusedScore = Number(
          (
            (lexScore * effectiveConfig.keywordWeight + semScore * effectiveConfig.semanticWeight) /
            weightSum
          ).toFixed(4),
        );
      }

      fusedList.push({
        chunk,
        lexicalScore: lexScore,
        semanticScore: semScore,
        fusedScore,
      });
    }

    fusedList.sort((a, b) => b.fusedScore - a.fusedScore || b.lexicalScore - a.lexicalScore);
    const fusedCandidates: RerankCandidate[] = fusedList
      .slice(0, effectiveConfig.topK)
      .map((item, idx) => ({
        ...item,
        initialRank: idx + 1,
      }));

    const retrievalLatencyMs = Math.max(1, Math.round(performance.now() - tStart));

    // Step 5: Reranking stage
    let rerankedItems: RerankResultItem[];
    let rerankLatencyMs = 0;
    let rerankExecutionMode = ExecutionMode.REAL_IMPLEMENTATION;

    if (effectiveConfig.rerankEnabled && fusedCandidates.length > 0) {
      const rerankRes = await this.reranker.rerank(
        request.query,
        fusedCandidates,
        effectiveConfig.rerankLimit,
      );
      const topRerank = rerankRes.items[0]?.rerankScore ?? 0;
      const minAbsScore = Math.max(0.22, effectiveConfig.abstentionThreshold * 0.9);
      const minRelScore = topRerank * 0.45;
      // Prune low-signal tail noise while preserving genuinely relevant multi-document & conflict candidates
      rerankedItems = rerankRes.items.filter((item, idx) => {
        if (idx === 0) return item.rerankScore >= 0.12 || item.lexicalScore >= 0.15;
        if (item.lexicalScore < 0.05 && item.semanticScore < Math.max(0.22, effectiveConfig.similarityThreshold)) {
          return false;
        }
        return (
          item.rerankScore >= minAbsScore &&
          (item.rerankScore >= minRelScore || item.lexicalScore >= 0.25)
        );
      });
      rerankLatencyMs = rerankRes.latencyMs;
      rerankExecutionMode = rerankRes.executionMode;
    } else {
      rerankedItems = fusedCandidates.slice(0, effectiveConfig.rerankLimit).map((c) => ({
        chunk: c.chunk,
        initialRank: c.initialRank,
        finalRank: c.initialRank,
        rankDelta: 0,
        lexicalScore: c.lexicalScore,
        semanticScore: c.semanticScore,
        fusedScore: c.fusedScore,
        rerankScore: c.fusedScore,
      }));
    }

    const retrievalExecutionMode =
      effectiveConfig.retrievalMethod === RetrievalMethod.KEYWORD ||
      effectiveConfig.retrievalMethod === RetrievalMethod.LEXICAL
        ? ExecutionMode.REAL_IMPLEMENTATION
        : ExecutionMode.SIMULATED_RETRIEVAL;

    return {
      queryCategory,
      authorizedCollectionIds: compatibleCollectionIds,
      deniedCollectionIds: scope.deniedCollectionIds,
      effectiveConfig,
      lexicalHits,
      semanticHits,
      fusedCandidates,
      rerankedItems,
      retrievalLatencyMs,
      rerankLatencyMs,
      retrievalExecutionMode,
      rerankExecutionMode,
      dimensionWarnings,
    };
  }
}
