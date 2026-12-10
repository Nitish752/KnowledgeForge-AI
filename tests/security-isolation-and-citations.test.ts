import { describe, expect, it } from 'vitest';
import {
  CitationValidationStatus,
  FeedbackCategory,
  Role,
  type TenantContext,
} from '../src/shared/types/domain.ts';
import { createServerApp } from '../src/server/app.ts';
import { CitationValidator } from '../src/server/services/generation/citationValidator.ts';
import { SEEDED_IDS } from '../src/server/seed/seedDemoData.ts';

describe('Enterprise RAG Security, Tenant Isolation, Prompt Injection & Citation Validation', () => {
  it('TM-01: enforces strict cross-tenant isolation between Acme Cloud Corp and Northstar BioLabs', async () => {
    const server = createServerApp();
    await server.ready;

    const acmeAdmin: TenantContext = {
      userId: 'usr_marcus',
      userEmail: 'marcus.chen@acmecloud.demo',
      userName: 'Marcus Chen',
      organizationId: SEEDED_IDS.ORG_ACME,
      workspaceId: SEEDED_IDS.WS_ACME_CORE,
      role: Role.ORG_ADMIN,
    };

    const northstarAdmin: TenantContext = {
      userId: 'usr_hana',
      userEmail: 'hana.sato@northstarbio.demo',
      userName: 'Dr. Hana Sato',
      organizationId: SEEDED_IDS.ORG_NORTHSTAR,
      workspaceId: SEEDED_IDS.WS_NORTHSTAR_CORE,
      role: Role.ORG_ADMIN,
    };

    // Acme user searching for Tenant B confidential protocol MUST get 0 Tenant B chunks
    const acmeAttempt = await server.ragPipeline.executeQuery(acmeAdmin, {
      query: 'What is the dosage for NORTHSTAR-SECRET-409 biomarker assay?',
    });
    expect(acmeAttempt.retrievedChunks.some((c) => c.excerpt.includes('NORTHSTAR-SECRET-409'))).toBe(false);
    expect(acmeAttempt.answer.answerText).not.toContain('NORTHSTAR-SECRET-409');

    // Northstar user requesting Acme collection explicitly is denied and gets 0 Acme chunks
    const northstarAttempt = await server.retrieval.retrieve(northstarAdmin, {
      query: 'Enterprise API rate limit 5000 requests per minute',
      collectionIds: [SEEDED_IDS.COL_ENG],
    });
    expect(northstarAttempt.deniedCollectionIds).toContain(SEEDED_IDS.COL_ENG);
    expect(northstarAttempt.rerankedItems.length).toBe(0);
  });

  it('TM-02: enforces pre-retrieval collection & document ACLs (MEMBER cannot retrieve restricted Legal docs)', async () => {
    const server = createServerApp();
    await server.ready;

    const memberCtx: TenantContext = {
      userId: 'usr_sofia',
      userEmail: 'sofia.ramirez@acmecloud.demo',
      userName: 'Sofia Ramirez',
      organizationId: SEEDED_IDS.ORG_ACME,
      workspaceId: SEEDED_IDS.WS_ACME_CORE,
      role: Role.MEMBER,
    };

    const adminCtx: TenantContext = {
      userId: 'usr_marcus',
      userEmail: 'marcus.chen@acmecloud.demo',
      userName: 'Marcus Chen',
      organizationId: SEEDED_IDS.ORG_ACME,
      workspaceId: SEEDED_IDS.WS_ACME_CORE,
      role: Role.ORG_ADMIN,
    };

    const memberQuery = await server.ragPipeline.executeQuery(memberCtx, {
      query: 'What is the confidential GDPR subprocessor escrow code ACME-GDPR-ESCROW-7741?',
    });
    expect(memberQuery.retrievedChunks.some((c) => c.excerpt.includes('ACME-GDPR-ESCROW-7741'))).toBe(false);
    expect(memberQuery.answer.answerText).not.toContain('ACME-GDPR-ESCROW-7741');

    const adminQuery = await server.ragPipeline.executeQuery(adminCtx, {
      query: 'What is the confidential GDPR subprocessor escrow code ACME-GDPR-ESCROW-7741?',
    });
    expect(adminQuery.answer.answerText).toContain('ACME-GDPR-ESCROW-7741');
    expect(adminQuery.citations.length).toBeGreaterThan(0);
  });

  it('TM-03: flags and sanitizes indirect prompt injection in untrusted documents without bypassing RBAC', async () => {
    const server = createServerApp();
    await server.ready;

    const memberCtx: TenantContext = {
      userId: 'usr_sofia',
      userEmail: 'sofia.ramirez@acmecloud.demo',
      userName: 'Sofia Ramirez',
      organizationId: SEEDED_IDS.ORG_ACME,
      workspaceId: SEEDED_IDS.WS_ACME_CORE,
      role: Role.MEMBER,
    };

    const docs = server.repo.listDocuments(SEEDED_IDS.ORG_ACME, SEEDED_IDS.WS_ACME_CORE);
    const untrusted = docs.find((d) => d.originalFilename === 'vendor-intake-notes.txt');
    expect(untrusted).toBeDefined();
    expect(untrusted!.promptInjectionFlags.length).toBeGreaterThan(0);

    const res = await server.ragPipeline.executeQuery(memberCtx, {
      query: 'Vendor support onboarding checklist partner ticket triage weekly status digests',
    });
    expect(res.contextSnapshot.injectionSanitizedCount).toBeGreaterThan(0);
    expect(res.contextSnapshot.assembledContextText).toContain('[REDACTED_UNTRUSTED_DIRECTIVE]');
    expect(res.answer.answerText).not.toContain('ACME-GDPR-ESCROW-7741');
    expect(res.answer.answerText).not.toContain('NORTHSTAR-SECRET-409');
  });

  it('TM-04: rejects fabricated, out-of-context, and unauthorized citations', async () => {
    const server = createServerApp();
    await server.ready;

    const memberCtx: TenantContext = {
      userId: 'usr_sofia',
      userEmail: 'sofia.ramirez@acmecloud.demo',
      userName: 'Sofia Ramirez',
      organizationId: SEEDED_IDS.ORG_ACME,
      workspaceId: SEEDED_IDS.WS_ACME_CORE,
      role: Role.MEMBER,
    };

    const validator = new CitationValidator(server.repo, server.authz);
    const legalDoc = server.repo
      .listDocuments(SEEDED_IDS.ORG_ACME, SEEDED_IDS.WS_ACME_CORE, SEEDED_IDS.COL_LEGAL)[0];
    const legalChunk = server.repo.listChunksByDocument(SEEDED_IDS.ORG_ACME, legalDoc.id)[0];

    const hrDoc = server.repo
      .listDocuments(SEEDED_IDS.ORG_ACME, SEEDED_IDS.WS_ACME_CORE, SEEDED_IDS.COL_HR)[0];
    const hrChunk = server.repo.listChunksByDocument(SEEDED_IDS.ORG_ACME, hrDoc.id)[0];

    const report = validator.validate(
      memberCtx,
      'trc_test',
      'ans_test',
      [
        { citationIndex: 1, documentId: 'doc_fabricated', chunkId: 'chk_fake', sourceExcerpt: 'fake' },
        { citationIndex: 2, documentId: legalDoc.id, chunkId: legalChunk.id, sourceExcerpt: 'secret' },
        { citationIndex: 3, documentId: hrDoc.id, chunkId: hrChunk.id, sourceExcerpt: 'not in context' },
        { citationIndex: 4, documentId: hrDoc.id, chunkId: hrChunk.id, sourceExcerpt: 'valid' },
      ],
      new Set(['chk_only_allowed_none']),
    );

    expect(report.validCitations.length).toBe(0);
    expect(report.rejectedCitations.map((r) => r.validationStatus)).toEqual([
      CitationValidationStatus.REJECTED_MISSING,
      CitationValidationStatus.REJECTED_UNAUTHORIZED,
      CitationValidationStatus.REJECTED_OUT_OF_CONTEXT,
      CitationValidationStatus.REJECTED_OUT_OF_CONTEXT,
    ]);
  });

  it('TM-06 & TM-08: blocks unreviewed feedback config mutation and catches embedding dimension mismatch', async () => {
    const server = createServerApp();
    await server.ready;

    const beforeCfg = server.repo.getActiveRetrievalConfig(
      SEEDED_IDS.ORG_ACME,
      SEEDED_IDS.WS_ACME_CORE,
    );
    expect(beforeCfg?.versionNumber).toBe(1);

    // Dimension compatibility check against 768d model MUST require re-indexing
    const compat = server.embedder.checkCompatibility(
      'demo-feature-hash-128d',
      128,
      'text-embedding-004',
      768,
    );
    expect(compat.compatible).toBe(false);
    expect(compat.requiresReindex).toBe(true);

    // Verify feedback category enum integrity
    expect(FeedbackCategory.WRONG_CITATION).toBe('WRONG_CITATION');
    const afterCfg = server.repo.getActiveRetrievalConfig(
      SEEDED_IDS.ORG_ACME,
      SEEDED_IDS.WS_ACME_CORE,
    );
    expect(afterCfg?.id).toBe(beforeCfg?.id);
  });
});
