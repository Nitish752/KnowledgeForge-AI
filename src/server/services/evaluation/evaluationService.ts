import crypto from 'node:crypto';
import { EVALUATION_METRIC_CATALOG } from '../../../shared/constants/rbac.ts';
import {
  AnswerStatus,
  ExecutionMode,
  type EvaluationAggregateMetrics,
  type EvaluationCase,
  type EvaluationResult,
  type EvaluationRun,
  type TenantContext,
} from '../../../shared/types/domain.ts';
import type { IDataRepository } from '../../repositories/interfaces.ts';
import type { RagPipelineService } from '../ragPipelineService.ts';
import type { AuthorizationService } from '../security/authorizationService.ts';

export function computeRetrievalMetrics(
  retrievedIds: string[],
  relevantIds: Set<string>,
  k: number,
): { recallAtK: number; precisionAtK: number; mrr: number; map: number; ndcgAtK: number } {
  const topK = retrievedIds.slice(0, k);
  if (relevantIds.size === 0) {
    return { recallAtK: 1, precisionAtK: 1, mrr: 1, map: 1, ndcgAtK: 1 };
  }

  let hits = 0;
  let firstRelevantRank = 0;
  let sumPrecision = 0;
  let dcg = 0;

  for (let i = 0; i < topK.length; i += 1) {
    const rank = i + 1;
    if (relevantIds.has(topK[i])) {
      hits += 1;
      if (firstRelevantRank === 0) firstRelevantRank = rank;
      sumPrecision += hits / rank;
      dcg += 1 / Math.log2(rank + 1);
    }
  }

  const idealCount = Math.min(k, relevantIds.size);
  let idcg = 0;
  for (let i = 0; i < idealCount; i += 1) {
    idcg += 1 / Math.log2(i + 2);
  }

  const recallAtK = hits / relevantIds.size;
  const precisionAtK = topK.length > 0 ? hits / topK.length : 0;
  const mrr = firstRelevantRank > 0 ? 1 / firstRelevantRank : 0;
  const map = sumPrecision / relevantIds.size;
  const ndcgAtK = idcg > 0 ? dcg / idcg : 0;

  return {
    recallAtK: Number(recallAtK.toFixed(4)),
    precisionAtK: Number(precisionAtK.toFixed(4)),
    mrr: Number(mrr.toFixed(4)),
    map: Number(map.toFixed(4)),
    ndcgAtK: Number(ndcgAtK.toFixed(4)),
  };
}

/**
 * Reproducible RAG Evaluation Engine (Module O).
 * Evaluates retrieval metrics and generation/citation metrics separately.
 * Never fabricates metrics; only records measurements from actual pipeline runs.
 */
export class EvaluationService {
  constructor(
    private readonly repo: IDataRepository,
    private readonly authz: AuthorizationService,
    private readonly ragPipeline: RagPipelineService,
  ) {}

  async runEvaluation(
    ctx: TenantContext,
    datasetId: string,
  ): Promise<{ run: EvaluationRun; results: EvaluationResult[] }> {
    const dataset = this.repo.getEvaluationDataset(ctx.organizationId, datasetId);
    if (!dataset) {
      throw new Error('EVALUATION_DATASET_NOT_FOUND');
    }

    const cases = this.repo.listEvaluationCases(ctx.organizationId, dataset.id);
    if (cases.length === 0) {
      throw new Error('EVALUATION_DATASET_EMPTY');
    }

    const activeConfig = this.repo.getActiveRetrievalConfig(ctx.organizationId, ctx.workspaceId);
    if (!activeConfig) {
      throw new Error('RETRIEVAL_CONFIG_MISSING');
    }

    const runId = `eval_${crypto.randomUUID().slice(0, 12)}`;
    const startedAt = new Date().toISOString();

    const initialRun: EvaluationRun = {
      id: runId,
      organizationId: ctx.organizationId,
      workspaceId: ctx.workspaceId,
      datasetId: dataset.id,
      datasetName: dataset.name,
      datasetVersion: dataset.version,
      status: 'RUNNING',
      retrievalConfigVersionId: activeConfig.id,
      retrievalConfigVersion: activeConfig.versionNumber,
      embeddingModel: 'demo-feature-hash-128d',
      generationModel: 'demo-grounded-extractive-v1 (SIMULATED)',
      executionMode: ExecutionMode.DEMO_MODE,
      aggregateMetrics: null,
      thresholdsPassed: null,
      failedThresholds: [],
      startedAt,
      completedAt: null,
    };
    this.repo.upsertEvaluationRun(initialRun);

    const results: EvaluationResult[] = [];
    const latencies: number[] = [];
    let failedCaseCount = 0;

    for (const evalCase of cases) {
      const result = await this.evaluateCase(ctx, runId, evalCase, dataset.collectionIds, activeConfig.topK);
      results.push(result);
      latencies.push(result.latencyMs);
      if (result.actualStatus === AnswerStatus.FAILED) {
        failedCaseCount += 1;
      }
    }

    const answerable = results.filter((r) => !r.expectAbstention);
    const abstentionCases = results.filter((r) => r.expectAbstention);

    const avg = (arr: number[]) =>
      arr.length > 0 ? Number((arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(4)) : 0;

    const sortedLat = [...latencies].sort((a, b) => a - b);
    const p95Idx = Math.min(sortedLat.length - 1, Math.floor(sortedLat.length * 0.95));

    const aggregateMetrics: EvaluationAggregateMetrics = {
      recallAtK: avg(answerable.map((r) => r.retrievalMetrics.recallAtK)),
      precisionAtK: avg(answerable.map((r) => r.retrievalMetrics.precisionAtK)),
      mrr: avg(answerable.map((r) => r.retrievalMetrics.mrr)),
      map: avg(answerable.map((r) => r.retrievalMetrics.map)),
      ndcgAtK: avg(answerable.map((r) => r.retrievalMetrics.ndcgAtK)),
      faithfulness: avg(answerable.map((r) => r.generationMetrics.faithfulness)),
      answerRelevance: avg(answerable.map((r) => r.generationMetrics.answerRelevance)),
      contextRelevance: avg(answerable.map((r) => r.generationMetrics.contextRelevance)),
      citationPrecision: avg(answerable.map((r) => r.generationMetrics.citationPrecision)),
      citationRecall: avg(answerable.map((r) => r.generationMetrics.citationRecall)),
      unsupportedClaimRate: avg(answerable.map((r) => r.generationMetrics.unsupportedClaimRate)),
      correctAbstentionRate:
        abstentionCases.length > 0
          ? Number(
              (
                abstentionCases.filter((r) => r.generationMetrics.abstentionCorrect === true).length /
                abstentionCases.length
              ).toFixed(4),
            )
          : null,
      avgLatencyMs: avg(latencies),
      p95LatencyMs: sortedLat[p95Idx] ?? 0,
      errorRate: Number((failedCaseCount / Math.max(1, results.length)).toFixed(4)),
    };

    const failedThresholds: string[] = [];
    for (const metricDef of EVALUATION_METRIC_CATALOG) {
      const val = aggregateMetrics[metricDef.key as keyof EvaluationAggregateMetrics];
      if (val === null || val === undefined) continue;
      if (metricDef.direction === 'HIGHER_IS_BETTER' && val < metricDef.failureThreshold) {
        failedThresholds.push(`${metricDef.label} (${val} < ${metricDef.failureThreshold})`);
      }
      if (metricDef.direction === 'LOWER_IS_BETTER' && val > metricDef.failureThreshold) {
        failedThresholds.push(`${metricDef.label} (${val} > ${metricDef.failureThreshold})`);
      }
    }

    const completedRun: EvaluationRun = {
      ...initialRun,
      status: 'COMPLETED',
      aggregateMetrics,
      thresholdsPassed: failedThresholds.length === 0,
      failedThresholds,
      completedAt: new Date().toISOString(),
    };

    this.repo.upsertEvaluationRun(completedRun);
    this.repo.addEvaluationResults(results);

    this.authz.logAudit(ctx, {
      action: 'EVALUATION_RUN_COMPLETED',
      resourceType: 'EvaluationRun',
      resourceId: runId,
      outcome: 'SUCCESS',
      metadata: {
        datasetId: dataset.id,
        caseCount: cases.length,
        thresholdsPassed: completedRun.thresholdsPassed ?? false,
      },
    });

    return { run: completedRun, results };
  }

  private async evaluateCase(
    ctx: TenantContext,
    runId: string,
    evalCase: EvaluationCase,
    collectionIds: string[],
    topK: number,
  ): Promise<EvaluationResult> {
    const bundle = await this.ragPipeline.executeQuery(ctx, {
      query: evalCase.question,
      collectionIds: collectionIds.length > 0 ? collectionIds : undefined,
      queryMode: 'CONCISE',
      persistConversation: false,
    });

    // Use relevantChunkIds when populated, otherwise evaluate against relevantDocumentIds
    const useChunkLevel = evalCase.relevantChunkIds.length > 0;
    const relevantSet = new Set(
      useChunkLevel ? evalCase.relevantChunkIds : evalCase.relevantDocumentIds,
    );
    const retrievedKeys = bundle.retrievedChunks.map((rc) =>
      useChunkLevel ? rc.chunkId : rc.documentId,
    );
    const uniqueRetrievedKeys = Array.from(new Set(retrievedKeys));

    const retrievalMetrics = evalCase.expectAbstention
      ? { recallAtK: 1, precisionAtK: 1, mrr: 1, map: 1, ndcgAtK: 1 }
      : computeRetrievalMetrics(uniqueRetrievedKeys, relevantSet, topK);

    // Generation & citation metrics evaluated independently
    const abstentionCorrect = evalCase.expectAbstention
      ? bundle.answer.status === AnswerStatus.INSUFFICIENT_EVIDENCE
      : null;

    const selectedKeys = Array.from(
      new Set(
        bundle.contextSnapshot.selectedChunkIds.map((cid) => {
          if (useChunkLevel) return cid;
          const match = bundle.retrievedChunks.find((rc) => rc.chunkId === cid);
          return match?.documentId ?? cid;
        }),
      ),
    );
    const contextRelevantHits = selectedKeys.filter((k) => relevantSet.has(k)).length;
    const contextRelevance =
      selectedKeys.length > 0 ? Number((contextRelevantHits / selectedKeys.length).toFixed(4)) : 0;

    const validCitedKeys = Array.from(
      new Set(bundle.citations.map((c) => (useChunkLevel ? c.chunkId : c.documentId))),
    );
    const validRelevantCitations = validCitedKeys.filter((k) => relevantSet.has(k)).length;
    const citationPrecision =
      validCitedKeys.length > 0
        ? Number((validRelevantCitations / validCitedKeys.length).toFixed(4))
        : 0;
    const citationRecall =
      relevantSet.size > 0
        ? Number((validRelevantCitations / relevantSet.size).toFixed(4))
        : 0;

    // Grounded faithfulness check: direct evidence statements backed by valid citations
    const totalStatements = Math.max(1, bundle.answer.directEvidence.length);
    const supportedStatements = bundle.answer.directEvidence.filter((d) =>
      bundle.citations.some((c) => c.chunkId === d.chunkId),
    ).length;
    const faithfulness =
      bundle.answer.status === AnswerStatus.EVIDENCE_BACKED
        ? Number((supportedStatements / totalStatements).toFixed(4))
        : evalCase.expectAbstention
          ? 1
          : 0;
    const unsupportedClaimRate = Number((1 - faithfulness).toFixed(4));

    const lowerAnswer = bundle.answer.answerText.toLowerCase();
    const keywordHits = evalCase.expectedEvidenceKeywords.filter((kw) =>
      lowerAnswer.includes(kw.toLowerCase()),
    ).length;
    const answerRelevance = evalCase.expectAbstention
      ? abstentionCorrect
        ? 1
        : 0
      : evalCase.expectedEvidenceKeywords.length > 0
        ? Number((keywordHits / evalCase.expectedEvidenceKeywords.length).toFixed(4))
        : faithfulness;

    const passed = evalCase.expectAbstention
      ? abstentionCorrect === true
      : retrievalMetrics.recallAtK >= 0.5 &&
        faithfulness >= 0.8 &&
        (evalCase.expectedEvidenceKeywords.length === 0 || answerRelevance >= 0.5) &&
        bundle.answer.status === AnswerStatus.EVIDENCE_BACKED;

    return {
      id: `eres_${crypto.randomUUID().slice(0, 10)}`,
      organizationId: ctx.organizationId,
      runId,
      caseId: evalCase.id,
      question: evalCase.question,
      queryCategory: evalCase.queryCategory,
      difficulty: evalCase.difficulty,
      traceId: bundle.trace.id,
      expectAbstention: evalCase.expectAbstention,
      actualStatus: bundle.answer.status,
      retrievalMetrics,
      generationMetrics: {
        faithfulness,
        answerRelevance,
        contextRelevance,
        citationPrecision,
        citationRecall,
        unsupportedClaimRate,
        abstentionCorrect,
      },
      latencyMs: bundle.trace.totalLatencyMs,
      passed,
    };
  }
}
