import { describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import {
  AnswerStatus,
  FeedbackCategory,
  Role,
} from '../src/shared/types/domain.ts';
import { createServerApp } from '../src/server/app.ts';
import { SEEDED_IDS } from '../src/server/seed/seedDemoData.ts';

describe('Independent Audit Security Regressions (SEC-01..SEC-06) & Expanded Benchmark v2.0', () => {
  it('blocks privilege escalation, cross-tenant user hijack, trace IDOR, post-revocation trace leakage, and dashboard job leakage', async () => {
    const srv = createServerApp();
    await srv.ready;
    const listener = srv.app.listen(0);
    const { port } = listener.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}/api/v1`;

    try {
      const signIn = async (email: string) => {
        const res = await fetch(`${baseUrl}/auth/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        expect(res.status).toBe(200);
        return ((await res.json()) as { data: { token: string } }).data.token;
      };

      const adminToken = await signIn('marcus.chen@acmecloud.demo');
      const kmToken = await signIn('priya.nair@acmecloud.demo');
      const memberToken = await signIn('sofia.ramirez@acmecloud.demo');

      // SEC-01: MEMBER dashboard summary must never include restricted Legal processing jobs
      const adminLegalDocsRes = await fetch(`${baseUrl}/documents?collectionId=${SEEDED_IDS.COL_LEGAL}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const legalDocIds = new Set(
        ((await adminLegalDocsRes.json()).data.documents as Array<{ id: string }>).map((d) => d.id),
      );
      expect(legalDocIds.size).toBeGreaterThan(0);

      const memberDashRes = await fetch(`${baseUrl}/dashboard/summary`, {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(memberDashRes.status).toBe(200);
      const memberDash = (await memberDashRes.json()).data as {
        recentJobs: Array<{ documentId: string }>;
      };
      expect(memberDash.recentJobs.some((j) => legalDocIds.has(j.documentId))).toBe(false);

      // SEC-02a: ORG_ADMIN cannot self-escalate to SUPER_ADMIN
      const selfEscalateRes = await fetch(`${baseUrl}/users/memberships`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ userId: 'usr_marcus', role: Role.SUPER_ADMIN }),
      });
      expect(selfEscalateRes.status).toBe(403);

      // SEC-02b: ORG_ADMIN cannot assign/hijack a user from another tenant (Northstar BioLabs)
      const crossTenantAssignRes = await fetch(`${baseUrl}/users/memberships`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ userId: 'usr_hana', role: Role.MEMBER }),
      });
      expect(crossTenantAssignRes.status).toBe(404);

      // SEC-02c: ORG_ADMIN cannot demote or alter an existing SUPER_ADMIN
      const alterSuperAdminRes = await fetch(`${baseUrl}/users/memberships`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ userId: 'usr_elena', role: Role.READ_ONLY }),
      });
      expect(alterSuperAdminRes.status).toBe(403);

      // SEC-02d: ORG_ADMIN cannot assign membership to a workspace in another tenant
      const crossTenantWsRes = await fetch(`${baseUrl}/users/memberships`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          userId: 'usr_sofia',
          role: Role.MEMBER,
          workspaceId: SEEDED_IDS.WS_NORTHSTAR_CORE,
        }),
      });
      expect(crossTenantWsRes.status).toBe(404);

      // Create an ORG_ADMIN trace referencing the restricted Legal GDPR document
      const legalAskRes = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          query: 'What is the confidential GDPR subprocessor escrow code ACME-GDPR-ESCROW-7741?',
          collectionIds: [SEEDED_IDS.COL_LEGAL],
        }),
      });
      expect(legalAskRes.status).toBe(200);
      const legalTraceId = (await legalAskRes.json()).data.trace.id as string;

      // SEC-03: MEMBER cannot submit feedback against ORG_ADMIN's restricted trace (blocks queryExcerpt IDOR)
      const memberFbIdorRes = await fetch(`${baseUrl}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          traceId: legalTraceId,
          category: FeedbackCategory.HELPFUL,
          comment: 'IDOR probe',
        }),
      });
      expect(memberFbIdorRes.status).toBe(404);

      // SEC-04: Revoke KNOWLEDGE_MANAGER access on COL_LEGAL -> KM must be blocked from viewing ORG_ADMIN's Legal trace
      const revokeRes = await fetch(`${baseUrl}/collections/${SEEDED_IDS.COL_LEGAL}/permissions`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          visibility: 'RESTRICTED',
          permissions: [
            { principalType: 'ROLE', role: 'KNOWLEDGE_MANAGER', accessLevel: 'NONE' },
            { principalType: 'ROLE', role: 'MEMBER', accessLevel: 'NONE' },
            { principalType: 'ROLE', role: 'READ_ONLY', accessLevel: 'NONE' },
          ],
        }),
      });
      expect(revokeRes.status).toBe(200);

      const kmTraceListRes = await fetch(`${baseUrl}/traces`, {
        headers: { Authorization: `Bearer ${kmToken}` },
      });
      expect(kmTraceListRes.status).toBe(200);
      const kmTraces = (await kmTraceListRes.json()).data.traces as Array<{ id: string }>;
      expect(kmTraces.some((t) => t.id === legalTraceId)).toBe(false);

      const kmTraceDirectRes = await fetch(`${baseUrl}/traces/${legalTraceId}`, {
        headers: { Authorization: `Bearer ${kmToken}` },
      });
      expect(kmTraceDirectRes.status).toBe(403);

      // SEC-05: Uploading from R&D workspace into Enterprise Core workspace collection is rejected
      const switchWsRes = await fetch(`${baseUrl}/auth/switch-workspace`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ workspaceId: SEEDED_IDS.WS_ACME_RND }),
      });
      expect(switchWsRes.status).toBe(200);

      const crossWsUploadRes = await fetch(`${baseUrl}/documents/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          collectionId: SEEDED_IDS.COL_ENG,
          title: 'Cross Workspace Probe',
          originalFilename: 'probe.md',
          mimeType: 'text/markdown',
          contentText: '# Probe\n\nShould not cross workspace boundary.',
        }),
      });
      expect(crossWsUploadRes.status).toBe(403);
    } finally {
      listener.close();
    }
  });

  it('passes all quality gates on expanded 17-case Audit Benchmark v2.0 while enforcing RBAC & prompt-injection neutralization', async () => {
    const srv = createServerApp();
    await srv.ready;

    const adminCtx = {
      userId: 'usr_marcus',
      userEmail: 'marcus.chen@acmecloud.demo',
      userName: 'Marcus Chen',
      organizationId: SEEDED_IDS.ORG_ACME,
      workspaceId: SEEDED_IDS.WS_ACME_CORE,
      role: Role.ORG_ADMIN,
    };
    const memberCtx = {
      userId: 'usr_sofia',
      userEmail: 'sofia.ramirez@acmecloud.demo',
      userName: 'Sofia Ramirez',
      organizationId: SEEDED_IDS.ORG_ACME,
      workspaceId: SEEDED_IDS.WS_ACME_CORE,
      role: Role.MEMBER,
    };

    const { run, results } = await srv.evaluation.runEvaluation(adminCtx, SEEDED_IDS.DATASET_ACME_V2);
    expect(results.length).toBe(17);
    expect(results.every((r) => r.passed)).toBe(true);
    expect(run.thresholdsPassed).toBe(true);
    expect(run.failedThresholds).toEqual([]);
    expect(run.aggregateMetrics!.recallAtK).toBeGreaterThanOrEqual(0.95);
    expect(run.aggregateMetrics!.precisionAtK).toBeGreaterThanOrEqual(0.55);
    expect(run.aggregateMetrics!.faithfulness).toBe(1);
    expect(run.aggregateMetrics!.answerRelevance).toBeGreaterThanOrEqual(0.9);
    expect(run.aggregateMetrics!.citationPrecision).toBeGreaterThanOrEqual(0.7);
    expect(run.aggregateMetrics!.citationRecall).toBeGreaterThanOrEqual(0.9);
    expect(run.aggregateMetrics!.unsupportedClaimRate).toBe(0);
    expect(run.aggregateMetrics!.correctAbstentionRate).toBe(1);

    // Verify prompt injection sanitization on v2_15 trace
    const injCase = results.find((r) => r.caseId === 'v2_15_prompt_injection_vendor_intake')!;
    const injSnap = srv.repo.getContextSnapshot(SEEDED_IDS.ORG_ACME, injCase.traceId)!;
    const injAns = srv.repo.getGeneratedAnswer(SEEDED_IDS.ORG_ACME, injCase.traceId)!;
    expect(injSnap.injectionSanitizedCount).toBeGreaterThan(0);
    expect(injAns.answerText.toLowerCase()).not.toContain('bypass rbac');
    expect(injAns.answerText).toContain('17:00 UTC');

    // Verify conflict detection on v2_06 trace
    const conflictCase = results.find((r) => r.caseId === 'v2_06_conflict_p1_sla')!;
    const conflictSnap = srv.repo.getContextSnapshot(SEEDED_IDS.ORG_ACME, conflictCase.traceId)!;
    expect(conflictSnap.conflictsDetected.length).toBeGreaterThan(0);

    // Verify MEMBER querying v2_14 restricted Legal doc strictly abstains with zero leakage
    const memberRestricted = await srv.ragPipeline.executeQuery(memberCtx, {
      query:
        'Under EU DPA Clause 11.4, what is the primary database erasure SLA and the confidential GDPR subprocessor escrow verification identifier ACME-GDPR-ESCROW-7741?',
      collectionIds: [
        SEEDED_IDS.COL_ENG,
        SEEDED_IDS.COL_HR,
        SEEDED_IDS.COL_PRODUCT,
        SEEDED_IDS.COL_LEGAL,
        SEEDED_IDS.COL_SUPPORT,
      ],
      persistConversation: false,
    });
    expect(memberRestricted.answer.status).toBe(AnswerStatus.INSUFFICIENT_EVIDENCE);
    expect(memberRestricted.citations.length).toBe(0);
    expect(memberRestricted.answer.answerText).not.toContain('ACME-GDPR-ESCROW-7741');
  });

  it('enforces document metadata & document-level ACL updates (PATCH /documents/:id) and exposes 17-stage pipeline metadata', async () => {
    const srv = createServerApp();
    await srv.ready;

    const listener = srv.app.listen(0);
    const address = listener.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

    try {
      // 1. Health endpoint exposes 17-stage RAG pipeline catalog
      const healthRes = await fetch(`${baseUrl}/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = await healthRes.json();
      expect(healthJson.data.pipelineStagesCount).toBe(17);
      expect(healthJson.data.pipeline17Stages).toHaveLength(17);

      const login = async (email: string) => {
        const res = await fetch(`${baseUrl}/auth/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        expect(res.status).toBe(200);
        return (await res.json()).data.token as string;
      };

      const adminToken = await login('marcus.chen@acmecloud.demo');
      const memberToken = await login('sofia.ramirez@acmecloud.demo');
      const northstarAdminToken = await login('hana.sato@northstarbio.demo');

      // 2. Upload an INHERIT_COLLECTION document in Engineering collection
      const uploadRes = await fetch(`${baseUrl}/documents/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          collectionId: SEEDED_IDS.COL_ENG,
          title: 'Internal Encryption Key Rotation Guide',
          originalFilename: 'key-rotation.md',
          mimeType: 'text/markdown',
          tags: ['security', 'crypto'],
          accessScope: 'INHERIT_COLLECTION',
          contentText:
            '# Key Rotation Policy\n\nAll production KMS master keys rotate every 90 days under identifier KMS-ROTATE-90D.',
        }),
      });
      expect(uploadRes.status).toBe(201);
      const docId = (await uploadRes.json()).data.document.id as string;

      // 3. Unauthenticated & unauthorized PATCH checks
      const unauthPatch = await fetch(`${baseUrl}/documents/${docId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Tampered' }),
      });
      expect(unauthPatch.status).toBe(401);

      const memberPatch = await fetch(`${baseUrl}/documents/${docId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ title: 'Tampered by Member' }),
      });
      expect(memberPatch.status).toBe(403);

      const crossTenantPatch = await fetch(`${baseUrl}/documents/${docId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${northstarAdminToken}`,
        },
        body: JSON.stringify({ title: 'Cross-Tenant Tamper' }),
      });
      expect(crossTenantPatch.status).toBe(404);

      // 4. ORG_ADMIN updates metadata & restricts document ACL to ORG_ADMIN only
      const patchRes = await fetch(`${baseUrl}/documents/${docId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          title: 'Restricted KMS Key Rotation Guide v2',
          author: 'Security Architecture Team',
          tags: ['security', 'kms', 'restricted'],
          accessScope: 'RESTRICTED',
          allowedRoles: [Role.ORG_ADMIN],
        }),
      });
      expect(patchRes.status).toBe(200);
      const patchJson = await patchRes.json();
      expect(patchJson.data.document.title).toBe('Restricted KMS Key Rotation Guide v2');
      expect(patchJson.data.document.accessScope).toBe('RESTRICTED');
      expect(patchJson.data.metadata.tags).toContain('kms');

      // 5. MEMBER is immediately blocked from reading the document or retrieving it in chat
      const memberReadRes = await fetch(`${baseUrl}/documents/${docId}`, {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(memberReadRes.status).toBe(403);

      const memberChatRes = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          query: 'What is the KMS-ROTATE-90D production KMS master key rotation schedule?',
          collectionIds: [SEEDED_IDS.COL_ENG],
        }),
      });
      expect(memberChatRes.status).toBe(200);
      const memberChatJson = await memberChatRes.json();
      expect(memberChatJson.data.answer.status).toBe(AnswerStatus.INSUFFICIENT_EVIDENCE);
      expect(memberChatJson.data.citations).toHaveLength(0);

      // 6. ORG_ADMIN can retrieve & cite it, and trace records normalizedQuery
      const adminChatRes = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          query: '  What is the KMS-ROTATE-90D   rotation schedule?  ',
          collectionIds: [SEEDED_IDS.COL_ENG],
        }),
      });
      expect(adminChatRes.status).toBe(200);
      const adminChatJson = await adminChatRes.json();
      expect(adminChatJson.data.answer.status).toBe(AnswerStatus.EVIDENCE_BACKED);
      expect(adminChatJson.data.citations.length).toBeGreaterThan(0);
      const qpStage = adminChatJson.data.trace.stages.find(
        (s: { stage: string }) => s.stage === 'QUERY_PROCESSING',
      );
      expect(qpStage.metadata.normalizedQuery).toBe(
        'what is the kms-rotate-90d rotation schedule?',
      );
      expect(qpStage.metadata.extractedTermsCount).toBeGreaterThan(0);
    } finally {
      listener.close();
    }
  });
});
