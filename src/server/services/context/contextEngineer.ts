import crypto from 'node:crypto';
import {
  ContextOrderingStrategy,
  type ConflictFinding,
  type ContextSnapshot,
  type DocumentChunk,
  type RetrievalConfiguration,
} from '../../../shared/types/domain.ts';
import { tokenizeNormalized } from '../../adapters/embeddings/embeddingProvider.ts';
import type { RerankResultItem } from '../../adapters/rerankers/rerankerProvider.ts';
import { estimateTokens } from '../ingestion/chunkingEngine.ts';
import { PromptInjectionGuard } from '../security/promptInjectionGuard.ts';

export interface AssembledContextResult {
  snapshot: ContextSnapshot;
  selectedItems: Array<RerankResultItem & { sanitizedText: string }>;
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(tokenizeNormalized(a));
  const setB = new Set(tokenizeNormalized(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const tok of setA) {
    if (setB.has(tok)) inter += 1;
  }
  return inter / (setA.size + setB.size - inter);
}

/**
 * Dedicated Context Engineering Layer (Module I).
 * Enforces relevance filtering, near-duplicate suppression, source diversity,
 * strict token budget, conflict detection, ordering strategy, and indirect
 * prompt-injection neutralization before generation.
 */
export class ContextEngineer {
  private readonly injectionGuard = new PromptInjectionGuard();

  private detectConflicts(
    selected: Array<RerankResultItem & { sanitizedText: string }>,
  ): ConflictFinding[] {
    const conflicts: ConflictFinding[] = [];
    const metricPattern =
      /(\b\d+(?:\.\d+)?\s*(?:%|hours?|hrs?|minutes?|mins?|days?|ms|usd|\$|requests?\/min|rpm)\b|\$\d[\d,]*(?:\.\d+)?)/gi;

    for (let i = 0; i < selected.length; i += 1) {
      for (let j = i + 1; j < selected.length; j += 1) {
        const a = selected[i].chunk;
        const b = selected[j].chunk;
        if (a.documentId === b.documentId) continue;

        // Check topic overlap via shared domain terms
        const sim = jaccardSimilarity(a.textContent, b.textContent);
        const headingOverlap = jaccardSimilarity(
          `${a.documentTitle} ${a.sectionTitle ?? ''}`,
          `${b.documentTitle} ${b.sectionTitle ?? ''}`,
        );
        if (sim < 0.14 && headingOverlap < 0.2) continue;

        const numsA = new Set(
          (a.textContent.match(metricPattern) ?? []).map((s) => s.toLowerCase().replace(/\s+/g, ' ').trim()),
        );
        const numsB = new Set(
          (b.textContent.match(metricPattern) ?? []).map((s) => s.toLowerCase().replace(/\s+/g, ' ').trim()),
        );
        if (numsA.size === 0 || numsB.size === 0) continue;

        const onlyA = Array.from(numsA).filter((n) => !numsB.has(n));
        const onlyB = Array.from(numsB).filter((n) => !numsA.has(n));

        // Detect contrasting numeric figures (e.g., 15 minutes vs 4 hours SLA, or $75 vs $150 stipend)
        if (onlyA.length > 0 && onlyB.length > 0) {
          const sameUnitPair = onlyA.some((va) => {
            const unitA = va.replace(/[\d.,$\s]/g, '');
            return onlyB.some((vb) => {
              const unitB = vb.replace(/[\d.,$\s]/g, '');
              return (
                (va.startsWith('$') && vb.startsWith('$')) ||
                (unitA.length > 0 && unitA.slice(0, 3) === unitB.slice(0, 3)) ||
                ((unitA.includes('min') || unitA.includes('hour') || unitA.includes('hr')) &&
                  (unitB.includes('min') || unitB.includes('hour') || unitB.includes('hr')))
              );
            });
          });

          if (sameUnitPair) {
            conflicts.push({
              topic: a.sectionTitle || b.sectionTitle || 'Policy / Numeric Specification',
              sourceA: {
                documentId: a.documentId,
                documentTitle: a.documentTitle,
                chunkId: a.id,
                excerpt: a.textContent.slice(0, 180),
              },
              sourceB: {
                documentId: b.documentId,
                documentTitle: b.documentTitle,
                chunkId: b.id,
                excerpt: b.textContent.slice(0, 180),
              },
              description: `Divergent quantitative figures detected between "${a.documentTitle}" (${onlyA.slice(0, 2).join(', ')}) and "${b.documentTitle}" (${onlyB.slice(0, 2).join(', ')}). Verify document effective dates and authority.`,
            });
          }
        }
      }
    }

    return conflicts.slice(0, 3);
  }

  private orderSelected(
    items: Array<RerankResultItem & { sanitizedText: string }>,
    strategy: ContextOrderingStrategy,
  ): Array<RerankResultItem & { sanitizedText: string }> {
    if (strategy === ContextOrderingStrategy.DOCUMENT_GROUPED) {
      return [...items].sort(
        (a, b) =>
          a.chunk.documentId.localeCompare(b.chunk.documentId) ||
          a.chunk.chunkIndex - b.chunk.chunkIndex,
      );
    }
    if (strategy === ContextOrderingStrategy.LOST_IN_MIDDLE_SAFE && items.length >= 3) {
      // Place highest-relevance evidence at start and end of context window
      const ordered: Array<RerankResultItem & { sanitizedText: string }> = new Array(items.length);
      let left = 0;
      let right = items.length - 1;
      items.forEach((item, idx) => {
        if (idx % 2 === 0) {
          ordered[left++] = item;
        } else {
          ordered[right--] = item;
        }
      });
      return ordered;
    }
    return items;
  }

  assembleContext(
    organizationId: string,
    traceId: string,
    candidates: RerankResultItem[],
    config: RetrievalConfiguration,
  ): AssembledContextResult {
    const selected: Array<RerankResultItem & { sanitizedText: string }> = [];
    const droppedChunkIds: string[] = [];
    const dropReasons: Record<string, string> = {};
    const docCounts = new Map<string, number>();

    let totalTokens = 0;
    let injectionSanitizedCount = 0;
    const topRerank = candidates[0]?.rerankScore ?? 0;

    for (const item of candidates) {
      const chunk: DocumentChunk = item.chunk;

      if (selected.length >= config.contextMaxChunks) {
        droppedChunkIds.push(chunk.id);
        dropReasons[chunk.id] = `Exceeded max chunks limit (${config.contextMaxChunks})`;
        continue;
      }

      const relFloor = Math.max(config.abstentionThreshold * 0.85, topRerank * 0.42);
      if (selected.length > 0 && item.rerankScore < relFloor && item.lexicalScore < 0.22) {
        droppedChunkIds.push(chunk.id);
        dropReasons[chunk.id] = `Below context relevance cutoff (rerank=${item.rerankScore}, floor=${relFloor.toFixed(2)})`;
        continue;
      }

      const currentDocCount = docCounts.get(chunk.documentId) ?? 0;
      if (currentDocCount >= config.sourceDiversityMaxPerDoc) {
        droppedChunkIds.push(chunk.id);
        dropReasons[chunk.id] = `Source diversity cap reached (${config.sourceDiversityMaxPerDoc} chunks/doc)`;
        continue;
      }

      const isDuplicate = selected.some(
        (existing) => jaccardSimilarity(existing.chunk.textContent, chunk.textContent) >= config.duplicateThreshold,
      );
      if (isDuplicate) {
        droppedChunkIds.push(chunk.id);
        dropReasons[chunk.id] = `Near-duplicate suppressed (similarity >= ${config.duplicateThreshold})`;
        continue;
      }

      // Neutralize indirect prompt-injection instructions before entering context
      const { sanitizedText, neutralizedCount } = this.injectionGuard.sanitizeForContext(
        chunk.textContent,
      );
      injectionSanitizedCount += neutralizedCount;

      const chunkTokens = estimateTokens(sanitizedText);
      if (totalTokens + chunkTokens > config.contextMaxTokens) {
        droppedChunkIds.push(chunk.id);
        dropReasons[chunk.id] = `Token budget exceeded (${totalTokens + chunkTokens} > ${config.contextMaxTokens})`;
        continue;
      }

      selected.push({ ...item, sanitizedText });
      totalTokens += chunkTokens;
      docCounts.set(chunk.documentId, currentDocCount + 1);
    }

    const ordered = this.orderSelected(selected, config.orderingStrategy);
    const conflictsDetected = this.detectConflicts(ordered);

    const assembledContextText = ordered
      .map(
        (item, idx) =>
          `<source_evidence index="${idx + 1}" doc_id="${item.chunk.documentId}" chunk_id="${item.chunk.id}" title="${item.chunk.documentTitle}" section="${item.chunk.sectionTitle ?? 'General'}" page="${item.chunk.pageNumber ?? 'N/A'}" version="v${item.chunk.documentVersion}">\n${item.sanitizedText}\n</source_evidence>`,
      )
      .join('\n\n');

    const snapshot: ContextSnapshot = {
      id: `ctx_${crypto.randomUUID().slice(0, 12)}`,
      organizationId,
      traceId,
      selectedChunkIds: ordered.map((s) => s.chunk.id),
      droppedChunkIds,
      dropReasons,
      totalTokens,
      maxTokenBudget: config.contextMaxTokens,
      sourceDiversityCount: new Set(ordered.map((s) => s.chunk.documentId)).size,
      conflictsDetected,
      injectionSanitizedCount,
      assembledContextText,
      createdAt: new Date().toISOString(),
    };

    return { snapshot, selectedItems: ordered };
  }
}
