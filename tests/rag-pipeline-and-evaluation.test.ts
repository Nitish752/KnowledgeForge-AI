import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { AnswerStatus, Role } from '../src/shared/types/domain.ts';
import { createServerApp } from '../src/server/app.ts';
import { computeRetrievalMetrics } from '../src/server/services/evaluation/evaluationService.ts';
import { SEEDED_IDS } from '../src/server/seed/seedDemoData.ts';

describe('RAG Pipeline, Conflict Detection, Abstention, Evaluation Math & HTTP API', () => {
  it('computes exact IR metrics (Recall@K, Precision@K, MRR, MAP, nDCG@K)', () => {
    const metrics = computeRetrievalMetrics(['c1', 'c2', 'c3', 'c4'], new Set(['c2', 'c4']), 4);
    expect(metrics.recallAtK).toBe(1);
    expect(metrics.precisionAtK).toBe(0.5);
    expect(metrics.mrr).toBe(0.5); // first relevant at rank 2
    expect(metrics.map).toBe(0.5); // ((1/2) + (2/4)) / 2 = 0.5
    expect(metrics.ndcgAtK).toBeGreaterThan(0.6);
    expect(metrics.ndcgAtK).toBeLessThan(1);
  });

  it('detects conflicting SLA figures across current v3.0 and legacy v1.2 documents and abstains on missing evidence', async () => {
    const server = createServerApp();
    await server.ready;

    const priyaCtx = {
      userId: 'usr_priya',
      userEmail: 'priya.nair@acmecloud.demo',
      userName: 'Priya Nair',
      organizationId: SEEDED_IDS.ORG_ACME,
      workspaceId: SEEDED_IDS.WS_ACME_CORE,
      role: Role.KNOWLEDGE_MANAGER,
    };

    const slaRes = await server.ragPipeline.executeQuery(priyaCtx, {
      query: 'What is the Priority-1 Enterprise Customer Support initial response time SLA?',
    });
    expect(slaRes.answer.status).toBe(AnswerStatus.EVIDENCE_BACKED);
    expect(slaRes.citations.length).toBeGreaterThan(0);
    expect(slaRes.contextSnapshot.conflictsDetected.length).toBeGreaterThan(0);
    expect(slaRes.trace.stages.length).toBe(8);

    const abstentionRes = await server.ragPipeline.executeQuery(priyaCtx, {
      query: 'What is Acme Cloud Corp lunar satellite propulsion fuel budget for 2031?',
    });
    expect(abstentionRes.answer.status).toBe(AnswerStatus.INSUFFICIENT_EVIDENCE);
    expect(abstentionRes.citations.length).toBe(0);
  });

  it('executes reproducible evaluation benchmark and verifies HTTP /api/v1 endpoints & RBAC enforcement', async () => {
    const server = createServerApp();
    await server.ready;

    const listener = server.app.listen(0);
    const { port } = listener.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}/api/v1`;

    try {
      // 1. Unauthenticated protected route returns 401
      const unauthRes = await fetch(`${baseUrl}/documents`);
      expect(unauthRes.status).toBe(401);

      // 2. Sign in as Knowledge Manager
      const loginRes = await fetch(`${baseUrl}/auth/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'priya.nair@acmecloud.demo' }),
      });
      expect(loginRes.status).toBe(200);
      const loginJson = (await loginRes.json()) as { ok: boolean; data: { token: string } };
      const kmToken = loginJson.data.token;

      // 3. Before running evaluation, results strictly report NOT_EVALUATED
      const preEvalRes = await fetch(`${baseUrl}/evaluations/results`, {
        headers: { Authorization: `Bearer ${kmToken}` },
      });
      const preEvalJson = (await preEvalRes.json()) as { data: { status: string; runs: unknown[] } };
      expect(preEvalJson.data.status).toBe('NOT_EVALUATED');
      expect(preEvalJson.data.runs.length).toBe(0);

      // 4. Execute evaluation benchmark v1.0
      const runRes = await fetch(`${baseUrl}/evaluations/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${kmToken}`,
        },
        body: JSON.stringify({ datasetId: SEEDED_IDS.DATASET_ACME_V1 }),
      });
      expect(runRes.status).toBe(200);
      const runJson = (await runRes.json()) as {
        data: {
          run: {
            aggregateMetrics: {
              recallAtK: number;
              faithfulness: number;
              correctAbstentionRate: number;
            };
          };
        };
      };
      expect(runJson.data.run.aggregateMetrics.recallAtK).toBeGreaterThanOrEqual(0.8);
      expect(runJson.data.run.aggregateMetrics.faithfulness).toBeGreaterThanOrEqual(0.9);
      expect(runJson.data.run.aggregateMetrics.correctAbstentionRate).toBe(1);

      // 5. Sign in as READ_ONLY user and verify RBAC blocks document upload (403)
      const roLogin = await fetch(`${baseUrl}/auth/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'liam.oconnor@acmecloud.demo' }),
      });
      const roToken = ((await roLogin.json()) as { data: { token: string } }).data.token;

      const blockedUpload = await fetch(`${baseUrl}/documents/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${roToken}`,
        },
        body: JSON.stringify({
          collectionId: SEEDED_IDS.COL_ENG,
          title: 'Unauthorized Upload',
          originalFilename: 'test.txt',
          mimeType: 'text/plain',
          contentText: 'Should be rejected',
        }),
      });
      expect(blockedUpload.status).toBe(403);

      // 6. Verify Zod rejects malformed chat payload with 400
      const badChat = await fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${kmToken}`,
        },
        body: JSON.stringify({ query: '' }),
      });
      expect(badChat.status).toBe(400);
    } finally {
      listener.close();
    }
  });
});
