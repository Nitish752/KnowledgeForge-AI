import React, { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { RAG_17_STAGE_PIPELINE, type MetricDefinition } from '../../shared/constants/rbac.ts';
import {
  EvaluationDifficulty,
  ExecutionMode,
  FeedbackWorkflowStatus,
  QueryCategory,
  type EvaluationCase,
  type EvaluationDataset,
  type EvaluationResult,
  type EvaluationRun,
  type RetrievalTrace,
  type UserFeedback,
} from '../../shared/types/domain.ts';
import { apiFetch } from '../api/client.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  ModeLabel,
  PageHeader,
  StatusText,
  TraceWaterfall,
} from '../components/Primitives.tsx';

// =========================================================================
// Screen 16: Evaluation Dashboard
// =========================================================================
export function EvaluationDashboardPage() {
  const { can, navigate } = useAuth();
  const [datasets, setDatasets] = useState<Array<EvaluationDataset & { cases: EvaluationCase[] }>>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [runs, setRuns] = useState<Array<EvaluationRun & { results: EvaluationResult[] }>>([]);
  const [catalog, setCatalog] = useState<MetricDefinition[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const [dsRes, resRes] = await Promise.all([
      apiFetch<{ datasets: Array<EvaluationDataset & { cases: EvaluationCase[] }>; metricCatalog: MetricDefinition[] }>(
        '/evaluations/datasets',
      ),
      apiFetch<{ runs: Array<EvaluationRun & { results: EvaluationResult[] }>; metricCatalog: MetricDefinition[] }>(
        '/evaluations/results',
      ),
    ]);
    setDatasets(dsRes.data.datasets);
    setCatalog(resRes.data.metricCatalog);
    setRuns(resRes.data.runs);
    if (!selectedDatasetId && dsRes.data.datasets[0]) {
      setSelectedDatasetId(dsRes.data.datasets[0].id);
    }
    if (resRes.data.runs[0]) setActiveRunId(resRes.data.runs[0].id);
  };

  useEffect(() => {
    void load().catch((err) => setError(err instanceof Error ? err.message : 'Failed to load evaluation data'));
  }, []);

  const handleRun = async () => {
    if (!selectedDatasetId) return;
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch<{ run: EvaluationRun; results: EvaluationResult[] }>(
        '/evaluations/run',
        { method: 'POST', body: { datasetId: selectedDatasetId } },
      );
      await load();
      setActiveRunId(res.data.run.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation run failed');
    } finally {
      setRunning(false);
    }
  };

  const activeRun = runs.find((r) => r.id === activeRunId) ?? runs[0] ?? null;
  const metrics = activeRun?.aggregateMetrics ?? null;

  const formatMetric = (def: MetricDefinition, val: number | null | undefined) => {
    if (val === null || val === undefined) return 'NOT EVALUATED';
    if (def.unit === 'MS') return `${Math.round(val)} ms`;
    return `${(val * 100).toFixed(1)}%`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="RAG Evaluation Dashboard"
        subtitle="Retrieval and Generation evaluated independently against versioned ground-truth datasets. Unrun metrics strictly report NOT EVALUATED."
        mode={activeRun ? ExecutionMode.DEMO_MODE : ExecutionMode.NOT_EVALUATED}
        actions={
          <div className="flex items-center gap-2">
            <select
              value={selectedDatasetId}
              onChange={(e) => setSelectedDatasetId(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            >
              {datasets.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {ds.name} ({ds.version} · {ds.caseCount} cases)
                </option>
              ))}
            </select>
            {can('evaluations:run') && (
              <button
                type="button"
                disabled={running || !selectedDatasetId}
                onClick={() => void handleRun()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                {running ? 'Running Eval...' : 'Run Evaluation'}
              </button>
            )}
          </div>
        }
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {/* Retrieval, Generation, and System Metric Tables */}
      {(['RETRIEVAL', 'GENERATION', 'SYSTEM'] as const).map((group) => {
        const defs = catalog.filter((m) => m.group === group);
        return (
          <section key={group} className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {group === 'RETRIEVAL'
                  ? 'Retrieval Metrics (Exact IR Math)'
                  : group === 'GENERATION'
                    ? 'Generation & Citation Grounding Metrics'
                    : 'System Latency Metrics (Local Demo Runtime)'}
              </h2>
              <span className="font-mono text-xs text-slate-500">
                {activeRun ? `Run ${activeRun.id} (Config v${activeRun.retrievalConfigVersion})` : 'NOT EVALUATED'}
              </span>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Metric</th>
                  <th className="py-2.5 px-4 font-medium">Formula</th>
                  <th className="py-2.5 px-4 font-medium text-right">Target</th>
                  <th className="py-2.5 px-4 font-medium text-right">Failure Threshold</th>
                  <th className="py-2.5 px-4 font-medium text-right">Measured Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {defs.map((def) => {
                  const rawVal = metrics
                    ? (metrics[def.key as keyof typeof metrics] as number | null | undefined)
                    : undefined;
                  const failed =
                    rawVal !== null &&
                    rawVal !== undefined &&
                    ((def.direction === 'HIGHER_IS_BETTER' && rawVal < def.failureThreshold) ||
                      (def.direction === 'LOWER_IS_BETTER' && rawVal > def.failureThreshold));
                  return (
                    <tr key={def.key}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{def.label}</div>
                        <div className="text-[11px] text-slate-500">{def.definition}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                        {def.formula}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {def.direction === 'HIGHER_IS_BETTER' ? '≥ ' : '≤ '}
                        {formatMetric(def, def.target)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                        {def.direction === 'HIGHER_IS_BETTER' ? '< ' : '> '}
                        {formatMetric(def, def.failureThreshold)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums ${
                          rawVal === null || rawVal === undefined
                            ? 'text-slate-400'
                            : failed
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {formatMetric(def, rawVal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}

      {/* Historical Comparison & Per-Case Table */}
      {activeRun && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Per-Case Evaluation Results ({activeRun.results.length} cases)
            </h2>
            {runs.length > 1 && (
              <select
                value={activeRun.id}
                onChange={(e) => setActiveRunId(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded"
              >
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} · Config v{r.retrievalConfigVersion} · {new Date(r.startedAt).toLocaleTimeString()}
                  </option>
                ))}
              </select>
            )}
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4 font-medium">Question & Category</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium text-right">Recall@K</th>
                <th className="py-2.5 px-3 font-medium text-right">MRR</th>
                <th className="py-2.5 px-3 font-medium text-right">Faithfulness</th>
                <th className="py-2.5 px-3 font-medium text-right">Cit. Prec</th>
                <th className="py-2.5 px-4 font-medium text-right">Trace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeRun.results.map((res) => (
                <tr key={res.id}>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900">{res.question}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {res.queryCategory} · {res.difficulty}
                      {res.expectAbstention ? ' · Expects Abstention' : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusText status={res.passed ? 'VALID' : 'FAILED'} />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {(res.retrievalMetrics.recallAtK * 100).toFixed(0)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {(res.retrievalMetrics.mrr * 100).toFixed(0)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {(res.generationMetrics.faithfulness * 100).toFixed(0)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {res.expectAbstention
                      ? res.generationMetrics.abstentionCorrect
                        ? 'Abstained OK'
                        : 'Missed'
                      : `${(res.generationMetrics.citationPrecision * 100).toFixed(0)}%`}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => navigate(`/citations/${res.traceId}`)}
                      className="font-mono text-slate-700 hover:underline"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

// =========================================================================
// Screen 17: Evaluation Dataset Manager
// =========================================================================
export function EvaluationDatasetManagerPage() {
  const [datasets, setDatasets] = useState<Array<EvaluationDataset & { cases: EvaluationCase[] }>>([]);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [version, setVersion] = useState('v1.1');
  const [description, setDescription] = useState('');
  const [question, setQuestion] = useState('');
  const [expectedAnswer, setExpectedAnswer] = useState('');
  const [keywords, setKeywords] = useState('');
  const [expectAbstention, setExpectAbstention] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    apiFetch<{ datasets: Array<EvaluationDataset & { cases: EvaluationCase[] }> }>('/evaluations/datasets')
      .then((res) => setDatasets(res.data.datasets))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load datasets'));
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/evaluations/datasets', {
        method: 'POST',
        body: {
          name,
          version,
          description,
          collectionIds: [],
          cases: [
            {
              question,
              expectedAnswer,
              expectedEvidenceKeywords: keywords
                .split(',')
                .map((k) => k.trim())
                .filter(Boolean),
              expectAbstention,
              queryCategory: expectAbstention
                ? QueryCategory.INSUFFICIENT_EVIDENCE
                : QueryCategory.FACTUAL_LOOKUP,
              difficulty: EvaluationDifficulty.MEDIUM,
            },
          ],
        },
      });
      setShowForm(false);
      setName('');
      setQuestion('');
      setExpectedAnswer('');
      setKeywords('');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create dataset failed');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Evaluation Dataset Manager"
        subtitle="Manage versioned ground-truth benchmarks containing questions, relevant sources, expected evidence, and abstention test cases."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
        actions={
          <button
            type="button"
            onClick={() => setShowForm((p) => !p)}
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
          >
            {showForm ? 'Close Form' : 'New Versioned Dataset'}
          </button>
        }
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {showForm && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              required
              placeholder="Dataset Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-md"
            />
            <input
              required
              placeholder="Version (e.g. v1.1)"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              className="px-3 py-2 font-mono border border-slate-300 rounded-md"
            />
            <input
              placeholder="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              required
              placeholder="Initial Evaluation Question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-md"
            />
            <input
              required
              placeholder="Expected Answer"
              value={expectedAnswer}
              onChange={(e) => setExpectedAnswer(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              placeholder="Expected Evidence Keywords (comma-separated)"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              className="flex-1 px-3 py-2 border border-slate-300 rounded-md"
            />
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={expectAbstention}
                onChange={(e) => setExpectAbstention(e.target.checked)}
              />
              Expect Insufficient-Evidence Abstention
            </label>
            <button
              type="submit"
              className="px-4 py-2 font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
            >
              Save Dataset
            </button>
          </div>
        </form>
      )}

      {datasets.map((ds) => (
        <div key={ds.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {ds.name} · <span className="font-mono text-slate-600">{ds.version}</span>
              </h2>
              <p className="text-xs text-slate-500">{ds.description}</p>
            </div>
            <span className="font-mono text-xs text-slate-600">{ds.cases.length} test case(s)</span>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {ds.cases.map((c) => (
              <div key={c.id} className="py-2.5 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900">{c.question}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {c.queryCategory} · {c.difficulty}
                    {c.expectAbstention ? ' · ABSTENTION' : ''}
                  </span>
                </div>
                <div className="text-slate-600">{c.expectedAnswer}</div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// =========================================================================
// Screen 18: RAG Tracing Dashboard
// =========================================================================
export function TracesDashboardPage() {
  const { navigate } = useAuth();
  const [traces, setTraces] = useState<Array<RetrievalTrace & { citationCount: number }>>([]);
  const [exporters, setExporters] = useState<Array<{ name: string; status: ExecutionMode; endpoint: string }>>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [show17Stages, setShow17Stages] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{
      traces: Array<RetrievalTrace & { citationCount: number }>;
      externalExporters: Array<{ name: string; status: ExecutionMode; endpoint: string }>;
    }>('/traces')
      .then((res) => {
        setTraces(res.data.traces);
        setExporters(res.data.externalExporters);
        if (res.data.traces[0]) setSelectedId(res.data.traces[0].id);
      })
      .finally(() => setLoading(false));
  }, []);

  const selected = traces.find((t) => t.id === selectedId) ?? traces[0] ?? null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="RAG Observability & Tracing"
        subtitle="Inspect end-to-end 8-stage execution traces (USER QUERY → QUERY PROCESSING → RETRIEVAL → RERANKING → CONTEXT ASSEMBLY → GENERATION → CITATION VALIDATION → RESPONSE)."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
      />

      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-medium text-slate-800">External Observability Exporters:</span>
            <div className="flex flex-wrap items-center gap-6">
              {exporters.map((ex) => (
                <div key={ex.name} className="flex items-center gap-2">
                  <span className="font-medium text-slate-700">{ex.name}:</span>
                  <ModeLabel mode={ex.status} />
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShow17Stages((v) => !v)}
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50"
          >
            {show17Stages ? 'Hide 17-Stage RAG Architecture' : 'View 17-Stage RAG Architecture'}
          </button>
        </div>

        {show17Stages && (
          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {RAG_17_STAGE_PIPELINE.map((st) => (
              <div key={st.stageNumber} className="p-2.5 rounded border border-slate-200 bg-slate-50/70 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {st.stageNumber}. {st.name}
                  </span>
                  <span className="font-mono text-[10px] text-slate-600">{st.mode}</span>
                </div>
                <div className="font-mono text-[10px] text-indigo-700">{st.module}</div>
                <p className="text-[11px] text-slate-600">{st.description}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <LoadingState label="Loading traces..." />
      ) : traces.length === 0 ? (
        <EmptyState
          title="No RAG execution traces yet"
          description="Execute a query in the Knowledge Assistant or run an Evaluation Dataset to populate pipeline traces."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
            {traces.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`w-full text-left p-3.5 text-xs ${
                  selected?.id === t.id ? 'bg-slate-100' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-slate-500">{t.id}</span>
                  <StatusText status={t.status} />
                </div>
                <div className="font-medium text-slate-900 mt-1 truncate">{t.query}</div>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {t.totalLatencyMs}ms · {t.citationCount} citations · {t.queryCategory}
                </div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
            {selected && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">{selected.query}</h2>
                    <div className="font-mono text-xs text-slate-500">
                      Trace {selected.id} · Config v{selected.retrievalConfigSnapshot.versionNumber} ·{' '}
                      Total Latency {selected.totalLatencyMs}ms
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/citations/${selected.id}`)}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    View Citations
                  </button>
                </div>

                <TraceWaterfall stages={selected.stages} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// Screen 19: Feedback Manager
// =========================================================================
export function FeedbackManagerPage() {
  const { navigate } = useAuth();
  const [items, setItems] = useState<UserFeedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<{ feedback: UserFeedback[] }>('/feedback')
      .then((res) => setItems(res.data.feedback))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load feedback'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const advanceWorkflow = async (item: UserFeedback, nextStatus: FeedbackWorkflowStatus) => {
    try {
      await apiFetch(`/feedback/${item.id}`, {
        method: 'PATCH',
        body: {
          workflowStatus: nextStatus,
          rootCause: item.rootCause ?? `Reviewed under ${item.category}`,
          correctiveAction: item.correctiveAction ?? 'Tracked for next versioned retrieval benchmark.',
        },
      });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update workflow');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Human Feedback & Continuous Improvement"
        subtitle="Controlled triage queue: FEEDBACK → CLASSIFIED → ROOT CAUSE → ACTION PLANNED → EVALUATED → VERIFIED. Feedback never auto-mutates production retrieval settings."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {loading ? (
        <LoadingState label="Loading feedback queue..." />
      ) : items.length === 0 ? (
        <EmptyState
          title="No feedback items submitted"
          description="Submit feedback on any answer inside the Knowledge Assistant to track it through root-cause analysis and evaluation verification."
        />
      ) : (
        <div className="space-y-3">
          {items.map((fb) => (
            <div key={fb.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-semibold text-slate-900">{fb.category}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="text-xs text-slate-600">{fb.userName}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => navigate(`/citations/${fb.traceId}`)}
                    className="font-mono text-xs text-slate-700 hover:underline"
                  >
                    Trace {fb.traceId}
                  </button>
                </div>
                <StatusText status={fb.workflowStatus} />
              </div>

              <div className="text-sm text-slate-800">&quot;{fb.queryExcerpt}&quot;</div>
              {fb.comment && <div className="text-xs text-slate-600">{fb.comment}</div>}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
                <span className="text-slate-500">Advance Stage:</span>
                {Object.values(FeedbackWorkflowStatus).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => void advanceWorkflow(fb, st)}
                    className={`px-2 py-1 rounded border text-[11px] font-mono ${
                      fb.workflowStatus === st
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
