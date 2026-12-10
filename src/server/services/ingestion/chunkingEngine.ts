import crypto from 'node:crypto';
import {
  ChunkingStrategy,
  type ChunkingConfig,
  type Document,
  type DocumentChunk,
} from '../../../shared/types/domain.ts';
import type { ParsedSection } from '../../adapters/parsers/documentParsers.ts';
import { PromptInjectionGuard } from '../security/promptInjectionGuard.ts';

export const DEFAULT_CHUNKING_CONFIG: ChunkingConfig = {
  strategy: ChunkingStrategy.STRUCTURE_AWARE,
  targetChunkSize: 650,
  maxChunkSize: 950,
  minChunkSize: 80,
  chunkOverlap: 100,
  tokenEstimation: 'CHARS_DIV_4',
  separators: ['\n## ', '\n### ', '\n\n', '\n', '. ', ' '],
};

export function estimateTokens(
  text: string,
  mode: ChunkingConfig['tokenEstimation'] = 'CHARS_DIV_4',
): number {
  if (mode === 'WHITESPACE_WORDS') {
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.ceil(words * 1.3));
  }
  return Math.max(1, Math.ceil(text.length / 4));
}

interface RawSegment {
  text: string;
  pageNumber: number | null;
  sectionTitle: string | null;
  headingPath: string[];
}

/**
 * Intelligent Chunking Engine (Module D).
 * Supports all 7 configurable strategies, preserves source attribution & offsets,
 * and prevents empty, overly tiny, or duplicate chunks.
 */
export class ChunkingEngine {
  private readonly injectionGuard = new PromptInjectionGuard();

  private splitFixedSize(text: string, target: number, overlap: number): string[] {
    const step = Math.max(50, target - Math.min(overlap, Math.floor(target / 2)));
    const out: string[] = [];
    for (let i = 0; i < text.length; i += step) {
      const slice = text.slice(i, i + target).trim();
      if (slice) out.push(slice);
      if (i + target >= text.length) break;
    }
    return out;
  }

  private splitRecursive(text: string, maxSize: number, separators: string[]): string[] {
    if (text.length <= maxSize) return [text.trim()].filter(Boolean);
    const sep = separators.find((s) => text.includes(s));
    if (!sep) {
      return this.splitFixedSize(text, maxSize, 0);
    }

    const parts = text.split(sep).map((p, idx) => (idx === 0 ? p : `${sep.trim() ? sep : ''}${p}`));
    const merged: string[] = [];
    let buffer = '';

    for (const part of parts) {
      const candidate = buffer ? `${buffer}${sep === ' ' ? ' ' : '\n'}${part}` : part;
      if (candidate.length <= maxSize) {
        buffer = candidate;
      } else {
        if (buffer.trim()) merged.push(buffer.trim());
        if (part.length > maxSize) {
          merged.push(...this.splitRecursive(part, maxSize, separators.slice(1)));
          buffer = '';
        } else {
          buffer = part;
        }
      }
    }
    if (buffer.trim()) merged.push(buffer.trim());
    return merged;
  }

  private splitSentences(text: string, target: number, overlap: number): string[] {
    const sentences = text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const chunks: string[] = [];
    let current = '';

    for (const sent of sentences) {
      if ((current + ' ' + sent).trim().length <= target) {
        current = current ? `${current} ${sent}` : sent;
      } else {
        if (current) chunks.push(current);
        const tail = overlap > 0 && current ? current.slice(-overlap).trim() : '';
        current = tail ? `${tail} ${sent}` : sent;
      }
    }
    if (current.trim()) chunks.push(current.trim());
    return chunks;
  }

  private splitParagraphs(text: string, target: number, maxSize: number): string[] {
    const paras = text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    const chunks: string[] = [];
    let buffer = '';

    for (const para of paras) {
      if ((buffer + '\n\n' + para).trim().length <= target) {
        buffer = buffer ? `${buffer}\n\n${para}` : para;
      } else {
        if (buffer) chunks.push(buffer);
        if (para.length > maxSize) {
          chunks.push(...this.splitSentences(para, target, 60));
          buffer = '';
        } else {
          buffer = para;
        }
      }
    }
    if (buffer) chunks.push(buffer);
    return chunks;
  }

  chunkDocument(
    doc: Document,
    sections: ParsedSection[],
    config: ChunkingConfig = DEFAULT_CHUNKING_CONFIG,
    tags: string[] = [],
  ): DocumentChunk[] {
    const safeSections: ParsedSection[] =
      sections.length > 0
        ? sections
        : [
            {
              pageNumber: 1,
              sectionTitle: doc.title,
              headingPath: [doc.title],
              text: doc.normalizedContent,
              isTable: false,
            },
          ];

    const rawSegments: RawSegment[] = [];

    for (const section of safeSections) {
      let pieces: string[] = [];
      switch (config.strategy) {
        case ChunkingStrategy.FIXED_SIZE:
          pieces = this.splitFixedSize(section.text, config.targetChunkSize, 0);
          break;
        case ChunkingStrategy.OVERLAPPING:
          pieces = this.splitFixedSize(
            section.text,
            config.targetChunkSize,
            Math.max(50, config.chunkOverlap),
          );
          break;
        case ChunkingStrategy.RECURSIVE_CHARACTER:
          pieces = this.splitRecursive(section.text, config.maxChunkSize, config.separators);
          break;
        case ChunkingStrategy.SENTENCE:
          pieces = this.splitSentences(section.text, config.targetChunkSize, config.chunkOverlap);
          break;
        case ChunkingStrategy.PARAGRAPH:
          pieces = this.splitParagraphs(section.text, config.targetChunkSize, config.maxChunkSize);
          break;
        case ChunkingStrategy.HEADING_AWARE:
          pieces =
            section.text.length <= config.maxChunkSize
              ? [section.text]
              : this.splitParagraphs(section.text, config.targetChunkSize, config.maxChunkSize);
          break;
        case ChunkingStrategy.STRUCTURE_AWARE:
        default:
          // Keep tables intact up to 1.5x maxChunkSize to preserve row/column boundaries
          if (section.isTable && section.text.length <= Math.floor(config.maxChunkSize * 1.5)) {
            pieces = [section.text];
          } else {
            pieces = this.splitRecursive(section.text, config.targetChunkSize, config.separators);
          }
          break;
      }

      for (const piece of pieces) {
        const trimmed = piece.trim();
        if (!trimmed) continue;
        rawSegments.push({
          text: trimmed,
          pageNumber: section.pageNumber,
          sectionTitle: section.sectionTitle,
          headingPath: section.headingPath,
        });
      }
    }

    // Merge tiny trailing fragments to prevent excessively small fragments while respecting maxChunkSize
    const consolidated: RawSegment[] = [];
    for (const seg of rawSegments) {
      const prev = consolidated[consolidated.length - 1];
      if (
        prev &&
        seg.text.length < config.minChunkSize &&
        prev.text.length + seg.text.length + 2 <= config.maxChunkSize
      ) {
        prev.text = `${prev.text}\n\n${seg.text}`;
      } else {
        consolidated.push({ ...seg });
      }
    }

    // Apply overlap prefix for strategies that don't natively overlap if configured
    const seenChecksums = new Set<string>();
    const chunks: DocumentChunk[] = [];
    let searchOffset = 0;

    for (const seg of consolidated) {
      const content = seg.text.trim();
      if (!content) continue;

      const contentChecksum = crypto.createHash('sha256').update(content).digest('hex');
      if (seenChecksums.has(contentChecksum)) {
        continue; // Prevent duplicate chunks
      }
      seenChecksums.add(contentChecksum);

      const foundIdx = doc.normalizedContent.indexOf(content.slice(0, 48), searchOffset);
      const charStart = foundIdx >= 0 ? foundIdx : searchOffset;
      const charEnd = charStart + content.length;
      searchOffset = Math.max(searchOffset, charStart + Math.floor(content.length / 2));

      const injectionFlags = this.injectionGuard.scanDocumentText(content);

      chunks.push({
        id: `chk_${doc.id}_${doc.currentVersion}_${chunks.length}`,
        organizationId: doc.organizationId,
        workspaceId: doc.workspaceId,
        collectionId: doc.collectionId,
        documentId: doc.id,
        documentTitle: doc.title,
        originalFilename: doc.originalFilename,
        documentVersion: doc.currentVersion,
        chunkIndex: chunks.length,
        textContent: content,
        pageNumber: seg.pageNumber,
        sectionTitle: seg.sectionTitle,
        headingPath: seg.headingPath,
        charStart,
        charEnd,
        tokenEstimate: estimateTokens(content, config.tokenEstimation),
        contentChecksum,
        metadata: {
          strategy: config.strategy,
          tags,
          fileExtension: doc.fileExtension,
        },
        hasInjectionSignal: injectionFlags.length > 0,
        createdAt: new Date().toISOString(),
      });
    }

    return chunks;
  }
}
