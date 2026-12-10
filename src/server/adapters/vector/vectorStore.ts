import {
  ExecutionMode,
  IndexHealthStatus,
  type EmbeddingRecord,
  type VectorIndex,
} from '../../../shared/types/domain.ts';

export interface VectorSearchFilter {
  organizationId: string;
  collectionIds: string[];
  allowedDocumentIds?: Set<string>;
}

export interface VectorSearchHit {
  chunkId: string;
  documentId: string;
  collectionId: string;
  similarityScore: number;
}

export interface IVectorStore {
  readonly adapterName: string;
  readonly executionMode: ExecutionMode.SIMULATED_RETRIEVAL | ExecutionMode.INTEGRATION_REQUIRED;

  upsert(records: EmbeddingRecord[]): Promise<void>;
  deleteByDocument(organizationId: string, documentId: string): Promise<number>;
  search(
    queryVector: number[],
    filter: VectorSearchFilter,
    topK: number,
    minSimilarity?: number,
  ): Promise<VectorSearchHit[]>;
  getHealth(): { healthy: boolean; totalVectors: number; adapter: string; executionMode: ExecutionMode };
  getCollectionStats(organizationId: string, collectionId: string): Pick<VectorIndex, 'vectorCount' | 'healthStatus'>;
  reset(): void;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  // Clamp cosine similarity to [0, 1] so orthogonal/unrelated vectors score 0 instead of 0.50
  return Math.max(0, Math.min(1, dot / denom));
}

/**
 * DEMO / SIMULATED VECTOR STORE (Module F).
 * Mirrors future PostgreSQL+pgvector / Qdrant / Weaviate / Pinecone interface
 * with mandatory tenant + collection + document-ACL pre-filtering.
 */
export class DemoInMemoryVectorStore implements IVectorStore {
  readonly adapterName = 'DemoInMemoryVectorStore (Simulated — Future pgvector / Qdrant)';
  readonly executionMode = ExecutionMode.SIMULATED_RETRIEVAL;

  private records = new Map<string, EmbeddingRecord>();

  reset(): void {
    this.records.clear();
  }

  async upsert(records: EmbeddingRecord[]): Promise<void> {
    for (const rec of records) {
      this.records.set(rec.chunkId, rec);
    }
  }

  async deleteByDocument(organizationId: string, documentId: string): Promise<number> {
    let removed = 0;
    for (const [chunkId, rec] of this.records.entries()) {
      if (rec.organizationId === organizationId && rec.documentId === documentId) {
        this.records.delete(chunkId);
        removed += 1;
      }
    }
    return removed;
  }

  async search(
    queryVector: number[],
    filter: VectorSearchFilter,
    topK: number,
    minSimilarity = 0,
  ): Promise<VectorSearchHit[]> {
    const allowedCols = new Set(filter.collectionIds);
    const hits: VectorSearchHit[] = [];

    for (const rec of this.records.values()) {
      // Mandatory hard tenant + collection + document-ACL boundary
      if (rec.organizationId !== filter.organizationId) continue;
      if (!allowedCols.has(rec.collectionId)) continue;
      if (filter.allowedDocumentIds && !filter.allowedDocumentIds.has(rec.documentId)) continue;
      if (rec.status !== 'INDEXED') continue;
      if (rec.dimensions !== queryVector.length) continue;

      const score = cosineSimilarity(queryVector, rec.vector);
      if (score >= minSimilarity) {
        hits.push({
          chunkId: rec.chunkId,
          documentId: rec.documentId,
          collectionId: rec.collectionId,
          similarityScore: Number(score.toFixed(4)),
        });
      }
    }

    hits.sort((a, b) => b.similarityScore - a.similarityScore);
    return hits.slice(0, topK);
  }

  getHealth() {
    return {
      healthy: true,
      totalVectors: this.records.size,
      adapter: this.adapterName,
      executionMode: this.executionMode,
    };
  }

  getCollectionStats(organizationId: string, collectionId: string) {
    let count = 0;
    for (const rec of this.records.values()) {
      if (rec.organizationId === organizationId && rec.collectionId === collectionId) {
        count += 1;
      }
    }
    return {
      vectorCount: count,
      healthStatus: count > 0 ? IndexHealthStatus.HEALTHY : IndexHealthStatus.DEGRADED,
    };
  }
}
