import crypto from 'node:crypto';
import {
  AnswerStatus,
  ExecutionMode,
  QueryCategory,
  type ConflictFinding,
  type DocumentChunk,
  type GeneratedAnswer,
} from '../../../shared/types/domain.ts';
import { tokenizeNormalized } from '../embeddings/embeddingProvider.ts';
import { estimateTokens } from '../../services/ingestion/chunkingEngine.ts';

export interface ProposedCitation {
  citationIndex: number;
  documentId: string;
  chunkId: string;
  sourceExcerpt: string;
}

export interface GroundedGenerationRequest {
  organizationId: string;
  traceId: string;
  query: string;
  queryCategory: QueryCategory;
  queryMode: 'CONCISE' | 'DETAILED';
  selectedEvidence: Array<{
    chunk: DocumentChunk;
    sanitizedText: string;
    rerankScore: number;
    lexicalScore: number;
  }>;
  conflicts: ConflictFinding[];
  abstentionThreshold: number;
  conversationSummary?: string;
}

export interface GroundedGenerationOutput {
  answer: GeneratedAnswer;
  proposedCitations: ProposedCitation[];
}

export interface IGenerationProvider {
  readonly providerId: string;
  readonly modelName: string;
  readonly executionMode: ExecutionMode;
  generateGrounded(request: GroundedGenerationRequest): Promise<GroundedGenerationOutput>;
}

const STOP_WORDS = new Set([
  'the', 'is', 'at', 'of', 'on', 'and', 'or', 'for', 'to', 'in', 'a', 'an', 'be', 'are', 'with',
  'what', 'how', 'when', 'where', 'who', 'why', 'can', 'does', 'do', 'we', 'our', 'their', 'this',
  'that', 'from', 'by', 'as', 'it', 'if', 'about', 'into', 'than', 'then', 'please', 'tell', 'me',
]);

function extractRelevantSentences(text: string, queryTerms: string[], maxSentences: number): string[] {
  const rawLines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  // Identify markdown table header rows (a pipe row immediately followed by a | --- | separator)
  const bodyLines: string[] = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    if (/^#+\s+/.test(line)) continue;
    if (/^\|[\s:-]+\|/.test(line)) continue;
    if (line.includes('[REDACTED_UNTRUSTED_DIRECTIVE]')) continue;
    const nextLine = rawLines[i + 1] ?? '';
    const isTableHeader = /^\|.+\|$/.test(line) && /^\|[\s:-]+\|/.test(nextLine);
    if (isTableHeader) continue;
    bodyLines.push(line);
  }

  const sourceText = bodyLines.length > 0 ? bodyLines.join('\n') : text.replace(/^#+\s+/gm, '');

  const sentences = sourceText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16 && !/^\|[\s:-]+\|/.test(s) && !s.includes('[REDACTED_UNTRUSTED_DIRECTIVE]'));

  const scored = sentences.map((sentence, idx) => {
    const lower = sentence.toLowerCase();
    const sentTokens = new Set(tokenizeNormalized(sentence));
    const matchedTerms = new Set<string>();
    let identifierHits = 0;
    for (const term of queryTerms) {
      if (sentTokens.has(term) || (term.length >= 6 && lower.includes(term))) {
        matchedTerms.add(term);
        if (/\d/.test(term) || term.includes('-')) {
          identifierHits += 1;
        }
      }
    }
    const isDataRow = /^\|.+\|$/.test(sentence) && /\d/.test(sentence);
    const factualBonus = (/[.!?:]/.test(sentence) ? 0.15 : 0) + (isDataRow ? 0.6 : 0);
    return {
      sentence,
      idx,
      matchedTerms,
      hits: matchedTerms.size,
      score: matchedTerms.size + identifierHits * 1.5 + factualBonus,
    };
  });

  scored.sort((a, b) => b.score - a.score || b.hits - a.hits || a.idx - b.idx);
  const matched = scored.filter((s) => s.hits > 0);
  if (matched.length === 0) return [];

  // Greedy coverage selection: pick best sentence first, then any additional sentence
  // that covers distinct query terms or complementary table/prose facts up to maxSentences.
  const chosen: typeof matched = [matched[0]];
  const covered = new Set<string>(matched[0].matchedTerms);

  for (const cand of matched.slice(1)) {
    if (chosen.length >= maxSentences) break;
    const newTerms = Array.from(cand.matchedTerms).filter((t) => !covered.has(t));
    if (newTerms.length > 0 || (cand.hits >= 2 && cand.score >= matched[0].score * 0.6)) {
      chosen.push(cand);
      for (const t of cand.matchedTerms) covered.add(t);
    }
  }

  // Keep document order for natural readability
  chosen.sort((a, b) => a.idx - b.idx);
  return chosen.map((c) => c.sentence);
}

/**
 * DEMO / SIMULATED GROUNDED GENERATOR (Module J).
 * Deterministic extractive-grounded answer generator requiring zero external runtime API keys.
 * Strictly grounded in selected context chunks; abstains explicitly on insufficient evidence.
 */
export class DemoGroundedGenerator implements IGenerationProvider {
  readonly providerId = 'gen_demo_grounded';
  readonly modelName = 'demo-grounded-extractive-v1 (SIMULATED)';
  readonly executionMode = ExecutionMode.SIMULATED_GENERATION;

  async generateGrounded(request: GroundedGenerationRequest): Promise<GroundedGenerationOutput> {
    const tStart = performance.now();
    const queryTerms = Array.from(
      new Set(tokenizeNormalized(request.query).filter((t) => !STOP_WORDS.has(t))),
    );

    const topScore = request.selectedEvidence[0]?.rerankScore ?? 0;
    const topLexical = request.selectedEvidence[0]?.lexicalScore ?? 0;

    // Measure exact token coverage across best single evidence chunk and combined evidence
    const combinedTokens = new Set(
      request.selectedEvidence.flatMap((e) => tokenizeNormalized(e.sanitizedText)),
    );
    const combinedLower = request.selectedEvidence.map((e) => e.sanitizedText.toLowerCase()).join(' ');
    const matchedQueryTerms = queryTerms.filter(
      (t) => combinedTokens.has(t) || (t.length >= 6 && combinedLower.includes(t)),
    );
    const missingTerms = queryTerms.filter((t) => !matchedQueryTerms.includes(t));
    const termCoverage = queryTerms.length > 0 ? matchedQueryTerms.length / queryTerms.length : 0;

    let bestChunkCoverage = 0;
    let hasExactIdentifierMatch = false;
    for (const ev of request.selectedEvidence) {
      const evTokens = new Set(tokenizeNormalized(ev.sanitizedText));
      const evLower = ev.sanitizedText.toLowerCase();
      let chunkHits = 0;
      for (const t of queryTerms) {
        if (evTokens.has(t) || (t.length >= 6 && evLower.includes(t))) {
          chunkHits += 1;
          if (/\d/.test(t) && t.length >= 3) {
            hasExactIdentifierMatch = true;
          }
        }
      }
      bestChunkCoverage = Math.max(
        bestChunkCoverage,
        queryTerms.length > 0 ? chunkHits / queryTerms.length : 0,
      );
    }

    // Explicit Insufficient Evidence Abstention Check
    const shouldAbstain =
      request.selectedEvidence.length === 0 ||
      (topScore < request.abstentionThreshold && topLexical < 0.25 && !hasExactIdentifierMatch) ||
      (queryTerms.length >= 3 && bestChunkCoverage < 0.35 && !hasExactIdentifierMatch) ||
      (queryTerms.length >= 2 && termCoverage < 0.34 && !hasExactIdentifierMatch);

    const promptTokensEstimate = estimateTokens(
      request.query + request.selectedEvidence.map((e) => e.sanitizedText).join('\n'),
    );

    if (shouldAbstain) {
      const abstentionText =
        'Insufficient evidence in the authorized knowledge collections to answer this question reliably. No verifiable source chunks met the required relevance criteria.';
      const answer: GeneratedAnswer = {
        id: `ans_${crypto.randomUUID().slice(0, 12)}`,
        organizationId: request.organizationId,
        traceId: request.traceId,
        status: AnswerStatus.INSUFFICIENT_EVIDENCE,
        answerText: abstentionText,
        directEvidence: [],
        inferences: [],
        conflicts: [],
        missingInformation: [
          request.selectedEvidence.length === 0
            ? 'No authorized indexed chunks matched your query within the selected collections.'
            : `Missing authoritative evidence for key query terms: ${missingTerms.slice(0, 6).join(', ') || 'requested topic'}.`,
        ],
        uncertaintyExplanation:
          'Abstained by grounding policy: responses without verified supporting sources are never labeled evidence-backed.',
        providerId: this.providerId,
        modelName: this.modelName,
        executionMode: this.executionMode,
        tokenUsage: {
          promptTokensEstimate,
          completionTokensEstimate: estimateTokens(abstentionText),
        },
        latencyMs: Math.max(1, Math.round(performance.now() - tStart)),
        createdAt: new Date().toISOString(),
      };
      return { answer, proposedCitations: [] };
    }

    const maxSources =
      request.queryMode === 'DETAILED'
        ? Math.min(5, request.selectedEvidence.length)
        : Math.min(4, request.selectedEvidence.length);
    const sentencesPerSource = request.queryMode === 'DETAILED' ? 3 : 2;
    const conflictChunkIds = new Set(
      request.conflicts.flatMap((c) => [c.sourceA.chunkId, c.sourceB.chunkId]),
    );

    const directEvidence: GeneratedAnswer['directEvidence'] = [];
    const proposedCitations: ProposedCitation[] = [];
    const answerParagraphs: string[] = [];

    for (let i = 0; i < request.selectedEvidence.length && proposedCitations.length < maxSources; i += 1) {
      const item = request.selectedEvidence[i];
      const isConflictEvidence = conflictChunkIds.has(item.chunk.id);
      // Avoid blindly citing weak filler chunks when a strong primary match already exists
      if (
        proposedCitations.length > 0 &&
        !isConflictEvidence &&
        item.rerankScore < Math.max(0.28, topScore * 0.5) &&
        item.lexicalScore < 0.28
      ) {
        continue;
      }

      const sentences = extractRelevantSentences(item.sanitizedText, queryTerms, sentencesPerSource);
      if (sentences.length === 0) continue;

      const citationIndex = proposedCitations.length + 1;
      const joined = sentences.join(' ');
      directEvidence.push({
        statement: joined,
        citationIndex,
        chunkId: item.chunk.id,
      });
      proposedCitations.push({
        citationIndex,
        documentId: item.chunk.documentId,
        chunkId: item.chunk.id,
        sourceExcerpt: joined.slice(0, 280),
      });

      const sectionLabel = item.chunk.sectionTitle ? ` (${item.chunk.sectionTitle})` : '';
      answerParagraphs.push(
        `${joined} [${citationIndex}: ${item.chunk.documentTitle}${sectionLabel}]`,
      );
    }

    const inferences: string[] = [];
    if (request.queryCategory === QueryCategory.COMPARISON && directEvidence.length >= 2) {
      inferences.push(
        'Comparison synthesis: Differences above are drawn directly from multiple distinct source passages; confirm document version effective dates before operationalizing.',
      );
    } else if (request.conflicts.length > 0) {
      inferences.push(
        `Conflict warning: ${request.conflicts.length} potential discrepancy detected across retrieved documents. Prefer the latest authoritative document version.`,
      );
    }

    const missingInformation: string[] = [];
    if (missingTerms.length > 0 && missingTerms.length <= 4) {
      missingInformation.push(
        `Query terms with limited or no direct match in retrieved passages: ${missingTerms.join(', ')}.`,
      );
    }

    const answerText =
      request.queryMode === 'DETAILED'
        ? `Based on ${proposedCitations.length} verified enterprise source passage(s):\n\n${answerParagraphs.map((p) => `- ${p}`).join('\n')}${
            request.conflicts.length > 0
              ? `\n\nConflicting Evidence Notice: ${request.conflicts[0].description}`
              : ''
          }`
        : `${answerParagraphs.join(' ')}${
            request.conflicts.length > 0
              ? ` Note: Conflicting figures were detected across sources (${request.conflicts[0].sourceA.documentTitle} vs. ${request.conflicts[0].sourceB.documentTitle}).`
              : ''
          }`;

    const answer: GeneratedAnswer = {
      id: `ans_${crypto.randomUUID().slice(0, 12)}`,
      organizationId: request.organizationId,
      traceId: request.traceId,
      status: AnswerStatus.EVIDENCE_BACKED,
      answerText,
      directEvidence,
      inferences,
      conflicts: request.conflicts,
      missingInformation,
      uncertaintyExplanation:
        'Generated in SIMULATED GENERATION mode using deterministic extractive grounding. Retrieval scores reflect relative match strength, not a statistically calibrated probability of correctness.',
      providerId: this.providerId,
      modelName: this.modelName,
      executionMode: this.executionMode,
      tokenUsage: {
        promptTokensEstimate,
        completionTokensEstimate: estimateTokens(answerText),
      },
      latencyMs: Math.max(1, Math.round(performance.now() - tStart)),
      createdAt: new Date().toISOString(),
    };

    return { answer, proposedCitations };
  }
}
