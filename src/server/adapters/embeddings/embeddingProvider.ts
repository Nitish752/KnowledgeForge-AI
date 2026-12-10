import { ExecutionMode } from '../../../shared/types/domain.ts';

export interface EmbeddingMetadata {
  providerId: string;
  providerName: string;
  modelName: string;
  modelVersion: string;
  dimensions: number;
  batchSize: number;
  executionMode: ExecutionMode.SIMULATED_EMBEDDINGS | ExecutionMode.REAL_IMPLEMENTATION;
  limitations: string;
}

export interface DimensionCompatibilityResult {
  compatible: boolean;
  indexDimensions: number;
  targetDimensions: number;
  indexModel: string;
  targetModel: string;
  requiresReindex: boolean;
  reason: string;
}

export interface IEmbeddingProvider {
  getMetadata(): EmbeddingMetadata;
  embedBatch(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
  checkCompatibility(
    indexModel: string,
    indexDimensions: number,
    targetModel?: string,
    targetDimensions?: number,
  ): DimensionCompatibilityResult;
}

function fnv1aHash(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function tokenizeNormalized(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

const EMBEDDING_STOP_WORDS = new Set([
  'the', 'is', 'at', 'of', 'on', 'and', 'or', 'for', 'to', 'in', 'an', 'be', 'are', 'with',
  'what', 'how', 'when', 'where', 'who', 'why', 'can', 'does', 'do', 'we', 'our', 'their', 'this',
  'that', 'from', 'by', 'as', 'it', 'if', 'about', 'into', 'than', 'then', 'all', 'any', 'has',
  'have', 'had', 'not', 'must', 'may', 'will', 'within', 'under', 'across', 'which', 'were',
]);

/**
 * DEMO ONLY — Deterministic Simulated Embedding Provider (Module E).
 * Projects unigrams, bigrams, and character 4-grams into a normalized 128-dim vector.
 * Clearly labeled SIMULATED_EMBEDDINGS: does not represent neural semantic understanding.
 */
export class DemoDeterministicEmbeddingProvider implements IEmbeddingProvider {
  private readonly metadata: EmbeddingMetadata = {
    providerId: 'emb_demo_deterministic',
    providerName: 'Demo Deterministic Feature Hasher (DEMO ONLY)',
    modelName: 'demo-feature-hash-128d',
    modelVersion: '1.0.0-demo',
    dimensions: 128,
    batchSize: 64,
    executionMode: ExecutionMode.SIMULATED_EMBEDDINGS,
    limitations:
      'Deterministic lexical/subword feature projection for AI Studio Demo Mode. Cannot infer latent neural synonyms without an external embedding provider (e.g., Gemini text-embedding-004 or OpenAI text-embedding-3-large).',
  };

  getMetadata(): EmbeddingMetadata {
    return this.metadata;
  }

  private vectorize(text: string): number[] {
    const dim = this.metadata.dimensions;
    const vec = new Float64Array(dim);
    const rawTokens = tokenizeNormalized(text);
    const filtered = rawTokens.filter((t) => !EMBEDDING_STOP_WORDS.has(t));
    const tokens = filtered.length > 0 ? filtered : rawTokens;

    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i];
      // Unigram feature
      const h1 = fnv1aHash(`u:${tok}`);
      const sign1 = h1 & 1 ? 1 : -1;
      vec[h1 % dim] += sign1 * 1.5;

      // Stem prefix feature (captures morphological variants deterministically)
      if (tok.length >= 5) {
        const stem = tok.slice(0, 5);
        const hs = fnv1aHash(`s:${stem}`);
        vec[hs % dim] += (hs & 1 ? 1 : -1) * 0.9;
      }

      // Bigram feature
      if (i + 1 < tokens.length) {
        const bg = `${tok}_${tokens[i + 1]}`;
        const h2 = fnv1aHash(`b:${bg}`);
        vec[h2 % dim] += (h2 & 1 ? 1 : -1) * 1.2;
      }
    }

    // L2 normalize
    let normSq = 0;
    for (let i = 0; i < dim; i += 1) normSq += vec[i] * vec[i];
    const norm = Math.sqrt(normSq) || 1;
    const result: number[] = new Array(dim);
    for (let i = 0; i < dim; i += 1) {
      result[i] = Number((vec[i] / norm).toFixed(6));
    }
    return result;
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    const batches: number[][] = [];
    for (let i = 0; i < texts.length; i += this.metadata.batchSize) {
      const slice = texts.slice(i, i + this.metadata.batchSize);
      for (const text of slice) {
        batches.push(this.vectorize(text));
      }
    }
    return batches;
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.vectorize(text);
  }

  checkCompatibility(
    indexModel: string,
    indexDimensions: number,
    targetModel = this.metadata.modelName,
    targetDimensions = this.metadata.dimensions,
  ): DimensionCompatibilityResult {
    const dimMatch = indexDimensions === targetDimensions;
    const modelMatch = indexModel === targetModel;
    const compatible = dimMatch && modelMatch;
    return {
      compatible,
      indexDimensions,
      targetDimensions,
      indexModel,
      targetModel,
      requiresReindex: !compatible,
      reason: compatible
        ? `Compatible: index and target both use ${targetModel} (${targetDimensions}d).`
        : !dimMatch
          ? `Dimension mismatch: index has ${indexDimensions}d vectors but target requires ${targetDimensions}d. Explicit re-indexing required.`
          : `Model version drift: index built with ${indexModel}, target is ${targetModel}. Re-indexing recommended to prevent vector-space skew.`,
    };
  }
}
