import crypto from 'node:crypto';
import {
  CitationValidationStatus,
  type Citation,
  type TenantContext,
} from '../../../shared/types/domain.ts';
import type { ProposedCitation } from '../../adapters/generation/generationProvider.ts';
import type { IDataRepository } from '../../repositories/interfaces.ts';
import type { AuthorizationService } from '../security/authorizationService.ts';

export interface CitationValidationReport {
  validCitations: Citation[];
  rejectedCitations: Citation[];
  allRecords: Citation[];
}

/**
 * Mandatory Post-Generation Citation Validator (Module K + Module N).
 * Independently verifies that every citation references an existing document & chunk
 * belonging to the active tenant, authorized for the caller, and present in assembled context.
 */
export class CitationValidator {
  constructor(
    private readonly repo: IDataRepository,
    private readonly authz: AuthorizationService,
  ) {}

  validate(
    ctx: TenantContext,
    traceId: string,
    answerId: string,
    proposed: ProposedCitation[],
    allowedContextChunkIds: Set<string>,
  ): CitationValidationReport {
    const validCitations: Citation[] = [];
    const rejectedCitations: Citation[] = [];

    for (const item of proposed) {
      const doc = this.repo.getDocument(ctx.organizationId, item.documentId);
      const chunk = this.repo.getChunk(ctx.organizationId, item.chunkId);

      // 1. Confirm referenced document & chunk exist in active tenant and match each other
      if (!doc || !chunk || chunk.documentId !== doc.id) {
        rejectedCitations.push({
          id: `cit_${crypto.randomUUID().slice(0, 10)}`,
          organizationId: ctx.organizationId,
          traceId,
          answerId,
          citationIndex: item.citationIndex,
          documentId: item.documentId,
          documentTitle: 'Rejected Citation Reference',
          originalFilename: 'unknown',
          pageNumber: null,
          sectionTitle: null,
          chunkId: item.chunkId,
          sourceExcerpt: '',
          documentVersion: 0,
          validationStatus: CitationValidationStatus.REJECTED_MISSING,
          sourceDeleted: false,
        });
        continue;
      }

      // 2. Confirm caller has server-verified read permission for this document
      if (!this.authz.canReadDocument(ctx, doc)) {
        this.authz.logAudit(ctx, {
          action: 'CITATION_UNAUTHORIZED_BLOCKED',
          resourceType: 'Document',
          resourceId: doc.id,
          outcome: 'DENIED',
          metadata: { traceId, chunkId: chunk.id },
        });
        rejectedCitations.push({
          id: `cit_${crypto.randomUUID().slice(0, 10)}`,
          organizationId: ctx.organizationId,
          traceId,
          answerId,
          citationIndex: item.citationIndex,
          documentId: doc.id,
          documentTitle: 'Unauthorized Source Blocked',
          originalFilename: 'restricted',
          pageNumber: null,
          sectionTitle: null,
          chunkId: chunk.id,
          sourceExcerpt: '',
          documentVersion: doc.currentVersion,
          validationStatus: CitationValidationStatus.REJECTED_UNAUTHORIZED,
          sourceDeleted: false,
        });
        continue;
      }

      // 3. Confirm cited chunk was genuinely inside the assembled context window
      if (!allowedContextChunkIds.has(chunk.id)) {
        rejectedCitations.push({
          id: `cit_${crypto.randomUUID().slice(0, 10)}`,
          organizationId: ctx.organizationId,
          traceId,
          answerId,
          citationIndex: item.citationIndex,
          documentId: doc.id,
          documentTitle: doc.title,
          originalFilename: doc.originalFilename,
          pageNumber: chunk.pageNumber,
          sectionTitle: chunk.sectionTitle,
          chunkId: chunk.id,
          sourceExcerpt: '',
          documentVersion: doc.currentVersion,
          validationStatus: CitationValidationStatus.REJECTED_OUT_OF_CONTEXT,
          sourceDeleted: false,
        });
        continue;
      }

      validCitations.push({
        id: `cit_${crypto.randomUUID().slice(0, 10)}`,
        organizationId: ctx.organizationId,
        traceId,
        answerId,
        citationIndex: validCitations.length + 1,
        documentId: doc.id,
        documentTitle: doc.title,
        originalFilename: doc.originalFilename,
        pageNumber: chunk.pageNumber,
        sectionTitle: chunk.sectionTitle,
        chunkId: chunk.id,
        sourceExcerpt: item.sourceExcerpt || chunk.textContent.slice(0, 260),
        documentVersion: doc.currentVersion,
        validationStatus: CitationValidationStatus.VALID,
        sourceDeleted: false,
      });
    }

    return {
      validCitations,
      rejectedCitations,
      allRecords: [...validCitations, ...rejectedCitations],
    };
  }
}
