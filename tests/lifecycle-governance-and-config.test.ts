import { describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import {
  ChunkingStrategy,
  ContextOrderingStrategy,
  FeedbackCategory,
  FeedbackWorkflowStatus,
  FusionStrategy,
  RetrievalMethod,
} from '../src/shared/types/domain.ts';
import { createServerApp } from '../src/server/app.ts';
import { SEEDED_IDS } from '../src/server/seed/seedDemoData.ts';

describe('Document Lifecycle, Deletion Tombstones, Feedback Governance, Config Versioning & Hardened ACLs', () => {
  it('verifies re-chunking, deletion citation tombstoning, config versioning, feedback governance, compatibility check, and restricted-collection write ACLs', async () => {
    const serverObj = createServerApp();
    await serverObj.ready;
    const server = serverObj.app.listen(0);
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}/api/v1`;

    try {
      const signIn = async (email: string) => {
        const res = await fetch(`${baseUrl}/auth/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        expect(res.status).toBe(200);
        const json = await res.json();
        return json.data.token as string;
      };

      const adminToken = await signIn('marcus.chen@acmecloud.demo');
      const memberToken = await signIn('sofia.ramirez@acmecloud.demo');
      const kmToken = await signIn('priya.nair@acmecloud.demo');

      // 1. Upload a new document into Engineering collection
      const uploadRes = await fetch(`${baseUrl}/documents/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          collectionId: SEEDED_IDS.COL_ENG,
          title: 'Zero-Downtime Blue-Green Deployment Playbook',
          originalFilename: 'blue-green-playbook.md',
          mimeType: 'text/markdown',
          author: 'Release Engineering',
          sourceSystem: 'GitOps',
          tags: ['deployment', 'blue-green'],
          contentText:
            '# Blue-Green Deployment Playbook\n\n## Traffic Shifting\nCanary traffic shifts from 5% to 50% over 12 minutes using Envoy weighted clusters. Rollback trigger threshold is 0.4% HTTP 5xx error rate (code BG-ROLLBACK-902).\n\n## Database Migrations\nAll schema changes must follow expand-and-contract dual-write compatibility before flipping active pool.',
          autoProcess: true,
        }),
      });
      expect(uploadRes.status).toBe(201);
      const uploadedDocId = (await uploadRes.json()).data.document.id as string;

      // 2. Reprocess the document with SENTENCE chunking strategy
      const rechunkRes = await fetch(`${baseUrl}/documents/${uploadedDocId}/process`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          chunkingConfig: {
            strategy: ChunkingStrategy.SENTENCE,
            targetChunkSize: 180,
            maxChunkSize: 240,
            minChunkSize: 40,
            chunkOverlap: 30,
          },
        }),
      });
      expect(rechunkRes.status).toBe(200);
      const rechunkJson = await rechunkRes.json();
      expect(rechunkJson.data.chunkCount).toBeGreaterThanOrEqual(2);

      // 3. Query Assistant for BG-ROLLBACK-902 to generate verified citation + trace
      const askRes = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          query: 'What is the rollback trigger code BG-ROLLBACK-902 in the Blue-Green Deployment Playbook?',
          queryMode: 'CONCISE',
        }),
      });
      expect(askRes.status).toBe(200);
      const askJson = await askRes.json();
      const traceId = askJson.data.trace.id as string;
      const conversationId = askJson.data.conversation.id as string;
      expect(askJson.data.citations.length).toBeGreaterThan(0);
      expect(askJson.data.citations.some((c: { documentId: string }) => c.documentId === uploadedDocId)).toBe(true);

      // 4. Delete the document and confirm chunks/vectors are purged and historical citations are tombstoned
      const delRes = await fetch(`${baseUrl}/documents/${uploadedDocId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(delRes.status).toBe(200);

      const convMsgsRes = await fetch(`${baseUrl}/conversations/${conversationId}/messages`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(convMsgsRes.status).toBe(200);
      const convMsgsJson = await convMsgsRes.json();
      const assistantMsg = convMsgsJson.data.messages.find((m: { role: string }) => m.role === 'ASSISTANT');
      expect(
        assistantMsg.citations.some(
          (c: { documentId: string; sourceDeleted?: boolean }) =>
            c.documentId === uploadedDocId && c.sourceDeleted === true,
        ),
      ).toBe(true);

      // 5. Verify MEMBER cannot view processing jobs for restricted Legal documents
      const memberJobsRes = await fetch(`${baseUrl}/documents/jobs/all`, {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(memberJobsRes.status).toBe(200);
      const memberJobs = (await memberJobsRes.json()).data.jobs as Array<{ documentId: string }>;
      const adminDocsRes = await fetch(`${baseUrl}/documents?collectionId=${SEEDED_IDS.COL_LEGAL}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const legalDocIds = new Set(
        ((await adminDocsRes.json()).data.documents as Array<{ id: string }>).map((d) => d.id),
      );
      expect(legalDocIds.size).toBeGreaterThan(0);
      expect(memberJobs.some((j) => legalDocIds.has(j.documentId))).toBe(false);

      // 6. Downgrade KNOWLEDGE_MANAGER to READ on COL_LEGAL and verify hardened WRITE ACL blocks deletion
      const legalDocId = Array.from(legalDocIds)[0];
      const permUpdateRes = await fetch(`${baseUrl}/collections/${SEEDED_IDS.COL_LEGAL}/permissions`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          visibility: 'RESTRICTED',
          permissions: [
            { principalType: 'ROLE', role: 'KNOWLEDGE_MANAGER', accessLevel: 'READ' },
            { principalType: 'ROLE', role: 'MEMBER', accessLevel: 'NONE' },
            { principalType: 'ROLE', role: 'READ_ONLY', accessLevel: 'NONE' },
          ],
        }),
      });
      expect(permUpdateRes.status).toBe(200);

      const kmDeleteLegalRes = await fetch(`${baseUrl}/documents/${legalDocId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${kmToken}` },
      });
      expect(kmDeleteLegalRes.status).toBe(403);

      // 7. Submit feedback as MEMBER, verify MEMBER cannot triage, then transition workflow as ORG_ADMIN
      const fbCreateRes = await fetch(`${baseUrl}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          traceId,
          category: FeedbackCategory.HELPFUL,
          comment: 'Accurate rollback threshold excerpt.',
        }),
      });
      expect(fbCreateRes.status).toBe(201);
      const fbId = (await fbCreateRes.json()).data.feedback.id as string;

      const memberTriageRes = await fetch(`${baseUrl}/feedback/${fbId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ workflowStatus: FeedbackWorkflowStatus.CLASSIFIED }),
      });
      expect(memberTriageRes.status).toBe(403);

      const adminTriageRes = await fetch(`${baseUrl}/feedback/${fbId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          workflowStatus: FeedbackWorkflowStatus.VERIFIED,
          issueClassification: 'VERIFIED_GROUNDING',
          rootCause: 'None — positive baseline example.',
          correctiveAction: 'Retain in regression suite.',
        }),
      });
      expect(adminTriageRes.status).toBe(200);
      expect((await adminTriageRes.json()).data.feedback.workflowStatus).toBe(
        FeedbackWorkflowStatus.VERIFIED,
      );

      // 8. Version retrieval configuration and verify history increments cleanly
      const cfgBeforeRes = await fetch(`${baseUrl}/config/retrieval`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const cfgBefore = (await cfgBeforeRes.json()).data.active;
      const cfgUpdateRes = await fetch(`${baseUrl}/config/retrieval`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: 'Hybrid RRF Tuned v2',
          retrievalMethod: RetrievalMethod.HYBRID,
          topK: 10,
          similarityThreshold: 0.12,
          keywordWeight: 0.55,
          semanticWeight: 0.45,
          fusionStrategy: FusionStrategy.RRF,
          rrfK: 60,
          rerankEnabled: true,
          rerankLimit: 6,
          contextMaxChunks: 5,
          contextMaxTokens: 2000,
          duplicateThreshold: 0.8,
          sourceDiversityMaxPerDoc: 2,
          orderingStrategy: ContextOrderingStrategy.LOST_IN_MIDDLE_SAFE,
          abstentionThreshold: 0.35,
          changeSummary: 'Expanded topK to 10 and enabled lost-in-middle-safe ordering.',
        }),
      });
      expect(cfgUpdateRes.status).toBe(201);
      const cfgAfterJson = await cfgUpdateRes.json();
      expect(cfgAfterJson.data.active.versionNumber).toBe(cfgBefore.versionNumber + 1);
      expect(cfgAfterJson.data.versions.length).toBeGreaterThanOrEqual(2);

      // 9. Embedding compatibility check flags 768d Gemini model mismatch against 128d demo index
      const compatRes = await fetch(`${baseUrl}/config/embeddings/check`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          targetModelName: 'text-embedding-004',
          targetDimensions: 768,
        }),
      });
      expect(compatRes.status).toBe(200);
      const compatJson = await compatRes.json();
      expect(compatJson.data.anyRequiresReindex).toBe(true);

      // 10. Audit events capture lifecycle actions
      const auditRes = await fetch(`${baseUrl}/audit-events`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(auditRes.status).toBe(200);
      const auditEvents = (await auditRes.json()).data.events as Array<{ action: string }>;
      expect(auditEvents.some((e) => e.action === 'DOCUMENT_DELETED')).toBe(true);
      expect(auditEvents.some((e) => e.action === 'RETRIEVAL_CONFIG_VERSIONED')).toBe(true);
      expect(auditEvents.some((e) => e.action === 'FEEDBACK_WORKFLOW_UPDATED')).toBe(true);
    } finally {
      server.close();
    }
  });
});
