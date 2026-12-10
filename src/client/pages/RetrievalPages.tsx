import React, { useEffect, useState } from 'react';
import {
  ExecutionMode,
  FusionStrategy,
  RetrievalMethod,
  type Citation,
  type ContextSnapshot,
  type GeneratedAnswer,
  type KnowledgeCollection,
  type RetrievalTrace,
} from '../../shared/types/domain.ts';
import { apiFetch } from '../api/client.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  EmptyState,
  ErrorBanner,
  ModeLabel,
  PageHeader,
  StatusText,
} from '../components/Primitives.tsx';

interface InspectionPayload {
  query: string;
  queryCategory: string;
  authorizedCollectionIds: string[];
  deniedCollectionIds: string[];
  dimensionWarnings: string[];
  retrievalLatencyMs: number;
  rerankLatencyMs: number;
  retrievalExecutionMode: ExecutionMode;
  rerankExecutionMode: ExecutionMode;
  lexicalHits: Array<{
    rank: number;
    score: number;
    chunkId: string;
    documentId: string;
    documentTitle: string;
    sectionTitle: string | null;
    excerpt: string;
  }>;
  semanticHits: Array<{
    rank: number;
    score: number;
    chunkId: string;
    documentId: string;
    documentTitle: string;
    sectionTitle: string | null;
    excerpt: string;
  }>;
  rerankedCandidates: Array<{
    chunkId: string;
    documentId: string;
    documentTitle: string;
    sectionTitle: string | null;
    pageNumber: number | null;
    excerpt: string;
    initialRank: number;
    finalRank: number;
    rankDelta: number;
    lexicalScore: number;
    semanticScore: number;
    fusedScore: number;
    rerankScore: number;
    selectedForContext: boolean;
    dropReason: string | null;
  }>;
  contextSnapshot: ContextSnapshot;
}

// =========================================================================
// Screen 12: Retrieval Playground
// =========================================================================
export function RetrievalPlaygroundPage() {
  const { navigate } = useAuth();
  const [collections, setCollections] = useState<KnowledgeCollection[]>([]);
  const [query, setQuery] = useState('Enterprise API rate limit requests per minute');
  const [method, setMethod] = useState<RetrievalMethod>(RetrievalMethod.HYBRID);
  const [fusion, setFusion] = useState<FusionStrategy>(FusionStrategy.RRF);
  const [topK, setTopK] = useState(8);
  const [keywordWeight, setKeywordWeight] = useState(0.55);
  const [semanticWeight, setSemanticWeight] = useState(0.45);
  const [rerankEnabled, setRerankEnabled] = useState(true);
  const [selectedCols, setSelectedCols] = useState<string[]>([]);
  const [data, setData] = useState<InspectionPayload | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ collections: KnowledgeCollection[] }>('/collections').then((res) =>
      setCollections(res.data.collections),
    );
  }, []);

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch<InspectionPayload>('/retrieval/inspect', {
        method: 'POST',
        body: {
          query,
          collectionIds: selectedCols.length > 0 ? selectedCols : undefined,
          retrievalMethod: method,
          fusionStrategy: fusion,
          topK,
          keywordWeight,
          semanticWeight,
          rerankEnabled,
        },
      });
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    void runSearch();
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Retrieval Playground"
        subtitle="Compare Keyword (BM25), Lexical, Simulated Semantic, and Hybrid RRF retrieval over server-authorized collections. Scores are relative ranking signals, not calibrated probabilities."
        mode={ExecutionMode.SIMULATED_RETRIEVAL}
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      <form
        onSubmit={(e) => void runSearch(e)}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Enter search query to test hybrid retrieval..."
            className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <button
            type="submit"
            disabled={running}
            className="px-5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap"
          >
            {running ? 'Searching...' : 'Execute Retrieval'}
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-slate-600 mb-1">Method</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as RetrievalMethod)}
              className="w-full px-2 py-1.5 border border-slate-300 rounded"
            >
              {Object.values(RetrievalMethod).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Fusion</label>
            <select
              value={fusion}
              onChange={(e) => setFusion(e.target.value as FusionStrategy)}
              className="w-full px-2 py-1.5 border border-slate-300 rounded"
            >
              {Object.values(FusionStrategy).map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Top K</label>
            <input
              type="number"
              min={1}
              max={25}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              className="w-full px-2 py-1.5 font-mono border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Keyword Wt ({keywordWeight})</label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={keywordWeight}
              onChange={(e) => {
                const v = Number(e.target.value);
                setKeywordWeight(v);
                setSemanticWeight(Number((1 - v).toFixed(2)));
              }}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Semantic Wt ({semanticWeight})</label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={semanticWeight}
              onChange={(e) => {
                const v = Number(e.target.value);
                setSemanticWeight(v);
                setKeywordWeight(Number((1 - v).toFixed(2)));
              }}
              className="w-full"
            />
          </div>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={rerankEnabled}
                onChange={(e) => setRerankEnabled(e.target.checked)}
              />
              Enable Reranker
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs pt-2 border-t border-slate-100">
          <span className="text-slate-500">Filter Collections:</span>
          {collections.map((c) => {
            const active = selectedCols.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() =>
                  setSelectedCols((prev) =>
                    prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                  )
                }
                className={`px-2 py-1 rounded border ${
                  active ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-700'
                }`}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      </form>

      {data && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-600 border-b border-slate-100 pb-3">
            <span>
              Category: {data.queryCategory} · Authorized Collections: {data.authorizedCollectionIds.length} ·
              Retrieval: {data.retrievalLatencyMs}ms · Rerank: {data.rerankLatencyMs}ms
            </span>
            <ModeLabel mode={data.rerankExecutionMode} />
          </div>

          {data.rerankedCandidates.length === 0 ? (
            <EmptyState
              title="No matching chunks retrieved"
              description="Try broadening your query or checking collection permissions."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {data.rerankedCandidates.map((cand) => (
                <div key={cand.chunkId} className="py-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/documents/${cand.documentId}/chunks`)}
                      className="text-sm font-semibold text-slate-900 hover:underline text-left"
                    >
                      #{cand.finalRank} · {cand.documentTitle} ({cand.sectionTitle ?? 'General'})
                    </button>
                    <div className="flex items-center gap-3 font-mono text-xs tabular-nums text-slate-600">
                      <span>Lex: {cand.lexicalScore.toFixed(3)}</span>
                      <span>Sem: {cand.semanticScore.toFixed(3)}</span>
                      <span>RRF: {cand.fusedScore.toFixed(3)}</span>
                      <span className="font-semibold text-slate-900">
                        Rerank: {cand.rerankScore.toFixed(3)}
                      </span>
                      <span
                        className={
                          cand.rankDelta > 0
                            ? 'text-emerald-700'
                            : cand.rankDelta < 0
                              ? 'text-rose-700'
                              : 'text-slate-400'
                        }
                      >
                        Δ{cand.rankDelta >= 0 ? `+${cand.rankDelta}` : cand.rankDelta}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{cand.excerpt}</p>
                  <div className="text-[11px] font-mono text-slate-500">
                    Chunk {cand.chunkId} ·{' '}
                    {cand.selectedForContext ? (
                      <span className="text-emerald-700 font-medium">Selected for Context</span>
                    ) : (
                      <span className="text-amber-700">Dropped: {cand.dropReason}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// Screen 13: Retrieval Inspection (Stage-by-Stage Comparison)
// =========================================================================
export function RetrievalInspectionPage() {
  const [query, setQuery] = useState('Priority-1 Enterprise Customer Support initial response time SLA');
  const [data, setData] = useState<InspectionPayload | null>(null);
  const [loading, setLoading] = useState(false);

  const inspect = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<InspectionPayload>('/retrieval/inspect', {
        method: 'POST',
        body: { query },
      });
      setData(res.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void inspect();
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Retrieval Stage Inspection"
        subtitle="Inspect side-by-side Lexical (BM25), Semantic (Simulated Vector), Fusion, and Reranker before/after rank deltas."
        mode={ExecutionMode.SIMULATED_RERANKING}
      />

      <form onSubmit={(e) => void inspect(e)} className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
        >
          {loading ? 'Inspecting...' : 'Inspect Stages'}
        </button>
      </form>

      {data && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Stage A: BM25 Lexical Hits ({data.lexicalHits.length})
                </h2>
                <ModeLabel mode={ExecutionMode.REAL_IMPLEMENTATION} />
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {data.lexicalHits.slice(0, 6).map((h) => (
                  <div key={h.chunkId} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">
                        #{h.rank} {h.documentTitle}
                      </div>
                      <div className="text-slate-500 truncate">{h.sectionTitle ?? h.chunkId}</div>
                    </div>
                    <span className="font-mono tabular-nums text-slate-800">{h.score.toFixed(4)}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Stage B: Vector Similarity Hits ({data.semanticHits.length})
                </h2>
                <ModeLabel mode={ExecutionMode.SIMULATED_EMBEDDINGS} />
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {data.semanticHits.slice(0, 6).map((h) => (
                  <div key={h.chunkId} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">
                        #{h.rank} {h.documentTitle}
                      </div>
                      <div className="text-slate-500 truncate">{h.sectionTitle ?? h.chunkId}</div>
                    </div>
                    <span className="font-mono tabular-nums text-slate-800">{h.score.toFixed(4)}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Stage C & D: RRF Fusion → Reranking Before/After Comparison
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                Rerank Latency: {data.rerankLatencyMs}ms
              </span>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Source Document & Section</th>
                  <th className="py-2.5 px-3 font-medium text-right">Initial Rank</th>
                  <th className="py-2.5 px-3 font-medium text-right">Final Rank</th>
                  <th className="py-2.5 px-3 font-medium text-right">Delta</th>
                  <th className="py-2.5 px-3 font-medium text-right">Lexical</th>
                  <th className="py-2.5 px-3 font-medium text-right">Semantic</th>
                  <th className="py-2.5 px-3 font-medium text-right">Fused</th>
                  <th className="py-2.5 px-4 font-medium text-right">Rerank</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {data.rerankedCandidates.map((c) => (
                  <tr key={c.chunkId}>
                    <td className="py-2.5 px-4 font-sans">
                      <div className="font-medium text-slate-900">{c.documentTitle}</div>
                      <div className="text-slate-500 text-[11px]">{c.sectionTitle ?? c.chunkId}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right">#{c.initialRank}</td>
                    <td className="py-2.5 px-3 text-right font-semibold">#{c.finalRank}</td>
                    <td
                      className={`py-2.5 px-3 text-right ${
                        c.rankDelta > 0
                          ? 'text-emerald-700'
                          : c.rankDelta < 0
                            ? 'text-rose-700'
                            : 'text-slate-400'
                      }`}
                    >
                      {c.rankDelta > 0 ? `+${c.rankDelta}` : c.rankDelta}
                    </td>
                    <td className="py-2.5 px-3 text-right">{c.lexicalScore.toFixed(3)}</td>
                    <td className="py-2.5 px-3 text-right">{c.semanticScore.toFixed(3)}</td>
                    <td className="py-2.5 px-3 text-right">{c.fusedScore.toFixed(3)}</td>
                    <td className="py-2.5 px-4 text-right font-semibold">{c.rerankScore.toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// Screen 14: Context Inspector
// =========================================================================
export function ContextInspectorPage() {
  const [query, setQuery] = useState('Priority-1 Enterprise Customer Support initial response time SLA');
  const [data, setData] = useState<InspectionPayload | null>(null);
  const [loading, setLoading] = useState(false);

  const runInspect = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<InspectionPayload>('/retrieval/inspect', {
        method: 'POST',
        body: { query },
      });
      setData(res.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runInspect();
  }, []);

  const snap = data?.contextSnapshot;
  const pct = snap ? Math.min(100, Math.round((snap.totalTokens / Math.max(1, snap.maxTokenBudget)) * 100)) : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Context Assembly Inspector"
        subtitle="Inspect pre-generation context token budget, chunk selection vs drop reasons, conflict detection, and indirect prompt-injection sanitization."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
      />

      <form onSubmit={(e) => void runInspect(e)} className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
        >
          {loading ? 'Assembling...' : 'Assemble Context'}
        </button>
      </form>

      {snap && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Token Budget Usage</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {snap.totalTokens} / {snap.maxTokenBudget} ({pct}%)
              </div>
              <div className="mt-2 h-1.5 bg-slate-100 rounded overflow-hidden">
                <div className="h-full bg-slate-900" style={{ width: `${pct}%` }} />
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Selected / Dropped Chunks</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {snap.selectedChunkIds.length} / {snap.droppedChunkIds.length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Source Document Diversity</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {snap.sourceDiversityCount} doc(s)
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Conflicts / Directives Sanitized</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {snap.conflictsDetected.length} / {snap.injectionSanitizedCount}
              </div>
            </div>
          </div>

          {snap.conflictsDetected.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-2 text-xs">
              <div className="font-semibold text-amber-950">Conflicting Evidence Detected</div>
              {snap.conflictsDetected.map((c, idx) => (
                <p key={idx} className="text-amber-900">
                  {c.description}
                </p>
              ))}
            </div>
          )}

          {Object.keys(snap.dropReasons).length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">Dropped Candidate Chunks</h2>
              {Object.entries(snap.dropReasons).map(([cid, reason]) => (
                <div key={cid} className="font-mono text-slate-600">
                  {cid}: <span className="text-amber-800">{reason}</span>
                </div>
              ))}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Structured Context Sent to Generation Stage (Untrusted Data Delimited)
            </h2>
            <pre className="text-xs font-mono text-slate-700 whitespace-pre-wrap leading-relaxed bg-slate-50 p-4 rounded border border-slate-200 max-h-[420px] overflow-y-auto">
              {snap.assembledContextText || 'Empty context window.'}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// Screen 15: Citation Viewer
// =========================================================================
export function CitationViewerPage({ traceId }: { traceId?: string }) {
  const { navigate } = useAuth();
  const [traces, setTraces] = useState<Array<RetrievalTrace & { citationCount: number }>>([]);
  const [activeId, setActiveId] = useState<string | null>(traceId ?? null);
  const [detail, setDetail] = useState<{
    trace: RetrievalTrace;
    answer: GeneratedAnswer | null;
    citations: Citation[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ traces: Array<RetrievalTrace & { citationCount: number }> }>('/traces').then((res) => {
      setTraces(res.data.traces);
      if (!activeId && res.data.traces[0]) setActiveId(res.data.traces[0].id);
    });
  }, []);

  useEffect(() => {
    if (traceId) setActiveId(traceId);
  }, [traceId]);

  useEffect(() => {
    if (!activeId) return;
    setError(null);
    apiFetch<{ trace: RetrievalTrace; answer: GeneratedAnswer | null; citations: Citation[] }>(
      `/traces/${activeId}`,
    )
      .then((res) => setDetail(res.data))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load citation trace'));
  }, [activeId]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Citation Traceability Viewer"
        subtitle="Audit every verified and rejected citation back to exact document ID, filename, version, page, section, and chunk excerpt."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
      />

      {error && <ErrorBanner message={error} />}

      {traces.length === 0 ? (
        <EmptyState
          title="No traced answers yet"
          description="Ask a question in the Knowledge Assistant to generate auditable source citations."
          action={
            <button
              type="button"
              onClick={() => navigate('/assistant')}
              className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md"
            >
              Go to Assistant
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
            {traces.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveId(t.id)}
                className={`w-full text-left p-3.5 text-xs ${
                  activeId === t.id ? 'bg-slate-100' : 'hover:bg-slate-50'
                }`}
              >
                <div className="font-medium text-slate-900 truncate">{t.query}</div>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                  {t.id} · {t.citationCount} valid citation(s)
                </div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
            {detail && (
              <>
                <div className="space-y-1 border-b border-slate-100 pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">{detail.trace.query}</h2>
                    {detail.answer && <StatusText status={detail.answer.status} />}
                  </div>
                  <p className="text-sm text-slate-700 pt-1 whitespace-pre-line">
                    {detail.answer?.answerText}
                  </p>
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-slate-700">
                    Citation Validation Records ({detail.citations.length})
                  </h3>
                  {detail.citations.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No citations issued for this trace (insufficient evidence abstention).
                    </p>
                  ) : (
                    detail.citations.map((cit) => (
                      <div
                        key={cit.id}
                        className="p-4 border border-slate-200 rounded-md bg-slate-50/70 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            [{cit.citationIndex}] {cit.documentTitle}
                          </span>
                          <StatusText status={cit.validationStatus} />
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          Doc ID: {cit.documentId} · File: {cit.originalFilename} · Version: v
                          {cit.documentVersion} · Page: {cit.pageNumber ?? 1} · Section:{' '}
                          {cit.sectionTitle ?? 'General'} · Chunk: {cit.chunkId}
                        </div>
                        <p className="text-slate-700 leading-relaxed">{cit.sourceExcerpt}</p>
                        {!cit.sourceDeleted && (
                          <div className="flex items-center gap-4 pt-1">
                            <button
                              type="button"
                              onClick={() => navigate(`/documents/${cit.documentId}`)}
                              className="font-medium text-slate-900 hover:underline"
                            >
                              Open Source Document
                            </button>
                            <button
                              type="button"
                              onClick={() => navigate(`/documents/${cit.documentId}/chunks`)}
                              className="font-medium text-slate-700 hover:underline"
                            >
                              Inspect Chunk in Explorer
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
