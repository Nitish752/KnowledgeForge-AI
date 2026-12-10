import { ExecutionMode, type DocumentChunk } from '../../../shared/types/domain.ts';
import { tokenizeNormalized } from '../embeddings/embeddingProvider.ts';

export interface RerankCandidate {
  chunk: DocumentChunk;
  initialRank: number;
  lexicalScore: number;
  semanticScore: number;
  fusedScore: number;
}

export interface RerankResultItem {
  chunk: DocumentChunk;
  initialRank: number;
  finalRank: number;
  rankDelta: number;
  lexicalScore: number;
  semanticScore: number;
  fusedScore: number;
  rerankScore: number;
}

export interface RerankOutput {
  items: RerankResultItem[];
  latencyMs: number;
  providerName: string;
  executionMode: ExecutionMode;
}

export interface IRerankerProvider {
  readonly providerName: string;
  readonly executionMode: ExecutionMode;
  rerank(query: string, candidates: RerankCandidate[], limit: number): Promise<RerankOutput>;
}

const STOP_WORDS = new Set([
  'the', 'is', 'at', 'of', 'on', 'and', 'or', 'for', 'to', 'in', 'a', 'an', 'be', 'are', 'with',
  'what', 'how', 'when', 'where', 'who', 'why', 'can', 'does', 'do', 'we', 'our', 'their', 'this',
  'that', 'from', 'by', 'as', 'it', 'if', 'about', 'into', 'than', 'then',
]);

/**
 * DEMO / SIMULATED RERANKER (Module H).
 * Deterministic multi-signal scorer combining term coverage, phrase proximity,
 * section heading match, and prior fusion signal. Clearly labeled SIMULATED_RERANKING.
 */
export class DemoDeterministicReranker implements IRerankerProvider {
  readonly providerName = 'DemoDeterministicReranker (Simulated Cross-Encoder)';
  readonly executionMode = ExecutionMode.SIMULATED_RERANKING;

  async rerank(
    query: string,
    candidates: RerankCandidate[],
    limit: number,
  ): Promise<RerankOutput> {
    const start = performance.now();
    const queryTokens = tokenizeNormalized(query).filter((t) => !STOP_WORDS.has(t));
    const uniqueQueryTerms = Array.from(new Set(queryTokens));
    const lowerQuery = query.toLowerCase().trim();

    const scored = candidates.map((cand) => {
      const lowerText = cand.chunk.textContent.toLowerCase();
      const lowerHeading = `${cand.chunk.documentTitle} ${cand.chunk.sectionTitle ?? ''}`.toLowerCase();
      const chunkTokenSet = new Set(tokenizeNormalized(cand.chunk.textContent));
      const headingTokenSet = new Set(tokenizeNormalized(lowerHeading));

      let matchedTerms = 0;
      let headingMatches = 0;
      for (const term of uniqueQueryTerms) {
        if (chunkTokenSet.has(term) || (term.length >= 6 && lowerText.includes(term))) {
          matchedTerms += 1;
        }
        if (headingTokenSet.has(term) || (term.length >= 6 && lowerHeading.includes(term))) {
          headingMatches += 1;
        }
      }

      const termCoverage = uniqueQueryTerms.length > 0 ? matchedTerms / uniqueQueryTerms.length : 0;
      const headingSignal = uniqueQueryTerms.length > 0 ? headingMatches / uniqueQueryTerms.length : 0;

      // Check adjacent query bigrams in chunk
      let bigramHits = 0;
      const totalBigrams = Math.max(1, queryTokens.length - 1);
      for (let i = 0; i < queryTokens.length - 1; i += 1) {
        if (lowerText.includes(`${queryTokens[i]} ${queryTokens[i + 1]}`)) {
          bigramHits += 1;
        }
      }
      const phraseSignal = queryTokens.length > 1 ? bigramHits / totalBigrams : termCoverage;
      const exactBonus = lowerQuery.length >= 6 && lowerText.includes(lowerQuery) ? 0.12 : 0;

      // Penalize chunks containing untrusted prompt-injection patterns slightly so clean facts rank higher
      const injectionPenalty = cand.chunk.hasInjectionSignal ? 0.08 : 0;

      // Freshness awareness: mildly demote archived/legacy docs when user is asking for current policy
      // (preserve full rank when user explicitly asks about legacy/archived versions or comparisons)
      const querySeeksHistorical = /\b(legacy|archived|old|previous|2023|v1\.2|compare|difference|versus|vs\.?)\b/i.test(
        lowerQuery,
      );
      const rawTags = cand.chunk.metadata?.tags;
      const tagList = Array.isArray(rawTags) ? rawTags : [];
      const docIsArchived =
        /\b(legacy|archived|deprecated|superseded)\b/i.test(cand.chunk.documentTitle) ||
        tagList.some((t: string) => /^(legacy|archived|deprecated)$/i.test(t));
      const archivePenalty = docIsArchived && !querySeeksHistorical ? 0.08 : 0;

      const rawScore =
        termCoverage * 0.48 +
        phraseSignal * 0.22 +
        headingSignal * 0.14 +
        Math.min(1, cand.fusedScore * 2.5) * 0.16 +
        exactBonus -
        injectionPenalty -
        archivePenalty;

      return {
        ...cand,
        rerankScore: Number(Math.max(0, Math.min(1, rawScore)).toFixed(4)),
      };
    });

    scored.sort((a, b) => b.rerankScore - a.rerankScore || a.initialRank - b.initialRank);

    const limited = scored.slice(0, limit).map((item, idx) => {
      const finalRank = idx + 1;
      return {
        chunk: item.chunk,
        initialRank: item.initialRank,
        finalRank,
        rankDelta: item.initialRank - finalRank,
        lexicalScore: item.lexicalScore,
        semanticScore: item.semanticScore,
        fusedScore: item.fusedScore,
        rerankScore: item.rerankScore,
      };
    });

    return {
      items: limited,
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      providerName: this.providerName,
      executionMode: this.executionMode,
    };
  }
}
