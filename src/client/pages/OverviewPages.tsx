import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import {
  ExecutionMode,
  type AuditEvent,
  type EvaluationRun,
  type Organization,
  type ProcessingJob,
  type RetrievalTrace,
  type Workspace,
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
} from '../components/Primitives.tsx';

// =========================================================================
// Screen 1: Landing / Product Overview
// =========================================================================
export function LandingPage() {
  const { isAuthenticated, navigate } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            KnowledgeForge AI
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#pipeline" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Pipeline
            </a>
            <a href="#security" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Security
            </a>
            <a href="#evaluation" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Evaluation
            </a>
            <a href="#demo-boundaries" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Boundaries
            </a>
          </nav>

          <button
            type="button"
            onClick={() => navigate(isAuthenticated ? '/workspace' : '/auth')}
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {isAuthenticated ? 'Open Workbench' : 'Enter Demo Workbench'}
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-16 space-y-20">
        {/* Hero */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-7 space-y-6">
            <div className="text-xs font-mono text-slate-500">
              Enterprise Knowledge Intelligence Platform · Demo Environment
            </div>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-tight max-w-2xl">
              Ask questions across enterprise knowledge. Get evidence-backed answers with traceable sources.
            </h1>
            <p className="text-base text-slate-600 max-w-2xl leading-relaxed">
              KnowledgeForge AI implements the complete enterprise Retrieval-Augmented Generation
              engineering lifecycle: 7-stage document ingestion, 7 configurable chunking strategies,
              pre-retrieval permission filtering, hybrid BM25 + vector retrieval with Reciprocal Rank
              Fusion, reranking, context engineering, verified citations, explicit abstention, and
              measurable IR evaluation.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate(isAuthenticated ? '/workspace' : '/auth')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
              >
                Launch Persona Sign-In
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#demo-boundaries"
                className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 bg-white rounded-md hover:bg-slate-100"
              >
                Inspect Demo vs Production Boundaries
              </a>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">17-Stage RAG Architecture</h2>
              <ModeLabel mode={ExecutionMode.DEMO_MODE} />
            </div>
            <ol className="space-y-2.5 text-xs text-slate-700 font-mono">
              <li className="flex justify-between">
                <span>01–04. Validate → Parse → Normalize → Chunk</span>
                <span className="text-emerald-700">Real</span>
              </li>
              <li className="flex justify-between">
                <span>05–06. Embed (128d) → Index Vectors</span>
                <span className="text-amber-700">Simulated</span>
              </li>
              <li className="flex justify-between">
                <span>07–08. Query Classify → Pre-Retrieval ACL</span>
                <span className="text-emerald-700">Real</span>
              </li>
              <li className="flex justify-between">
                <span>09–10. Hybrid BM25 + Vector RRF → Rerank</span>
                <span className="text-amber-700">Hybrid/Sim</span>
              </li>
              <li className="flex justify-between">
                <span>11. Context Budget, Conflict & Injection Guard</span>
                <span className="text-emerald-700">Real</span>
              </li>
              <li className="flex justify-between">
                <span>12. Grounded Answer & Abstention Engine</span>
                <span className="text-amber-700">Simulated</span>
              </li>
              <li className="flex justify-between">
                <span>13–17. Citation Check → Trace → Feedback → Eval</span>
                <span className="text-emerald-700">Real</span>
              </li>
            </ol>
          </div>
        </section>

        {/* Capabilities Grid */}
        <section id="pipeline" className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6 border-t border-slate-200">
          <div id="security" className="bg-white border border-slate-200 rounded-lg p-6 space-y-2">
            <h3 className="text-base font-semibold text-slate-900">Pre-Retrieval Permission Enforcement</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Tenant, workspace, collection, and document permissions are enforced on the server before
              lexical or vector search runs. Unauthorized chunks never reach the reranker, context
              window, or generator.
            </p>
          </div>
          <div id="evaluation" className="bg-white border border-slate-200 rounded-lg p-6 space-y-2">
            <h3 className="text-base font-semibold text-slate-900">Measurable Evaluation Framework</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Retrieval (Recall@K, Precision@K, MRR, MAP, nDCG@K) and Generation/Citation metrics are
              computed separately against versioned datasets. Unrun metrics strictly report Not Evaluated.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-2">
            <h3 className="text-base font-semibold text-slate-900">Prompt Injection & Citation Safety</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Untrusted documents are scanned at ingestion and sanitized in context delimiters.
              Post-generation citation validation rejects missing, out-of-context, or cross-tenant sources.
            </p>
          </div>
        </section>

        {/* Honest Boundary Matrix */}
        <section id="demo-boundaries" className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              Engineering Principle: No Unmeasured Expectations. No Unsupported Guarantees.
            </h2>
            <ModeLabel mode={ExecutionMode.DEMO_MODE} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4 font-medium">Subsystem</th>
                  <th className="py-2 pr-4 font-medium">Current AI Studio Status</th>
                  <th className="py-2 font-medium">Post-Export Production Integration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-900">RBAC, Tenant Isolation & Audit</td>
                  <td className="py-2.5 pr-4"><ModeLabel mode={ExecutionMode.REAL_IMPLEMENTATION} /></td>
                  <td className="py-2.5">PostgreSQL RLS + Enterprise SSO / SAML 2.0 / SCIM</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-900">Parsers (TXT, MD, CSV, JSON, HTML, DOCX, Text PDF)</td>
                  <td className="py-2.5 pr-4"><ModeLabel mode={ExecutionMode.REAL_IMPLEMENTATION} /></td>
                  <td className="py-2.5">Scanned PDFs/Images return OCR_INTEGRATION_REQUIRED until Cloud OCR is connected</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-900">Persistence & Vector Storage</td>
                  <td className="py-2.5 pr-4"><ModeLabel mode={ExecutionMode.DEMO_MODE} /> (In-Memory Non-Durable)</td>
                  <td className="py-2.5">PostgreSQL + pgvector / Qdrant / Weaviate / Pinecone</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-900">Embeddings, Reranking & Generation</td>
                  <td className="py-2.5 pr-4"><ModeLabel mode={ExecutionMode.SIMULATED_GENERATION} /></td>
                  <td className="py-2.5">Google Gemini, OpenAI, Anthropic, or self-hosted cross-encoder/LLM adapters</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

// =========================================================================
// Screen 2: Authentication Interface (DEMO AUTHENTICATION — UD-03)
// =========================================================================
export function AuthPage() {
  const { personas, context, loginAsPersona, navigate } = useAuth();
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSelectPersona = async (email: string, orgId: string, wsId: string) => {
    setBusyEmail(email);
    setError(null);
    try {
      await loginAsPersona(email, orgId, wsId);
      navigate('/workspace');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to authenticate demo session.');
    } finally {
      setBusyEmail(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 sm:px-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-base font-bold tracking-tight text-slate-900"
          >
            KnowledgeForge AI
          </button>
          <span className="font-mono text-xs text-amber-800">
            DEMO AUTHENTICATION · Server-Issued In-Memory Bearer Tokens
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-2">
          <h1 className="text-xl font-semibold text-slate-900">
            Select an Enterprise Demo Persona
          </h1>
          <p className="text-sm text-slate-600">
            Sign in across five RBAC roles and two isolated tenants (Acme Cloud Corp and Northstar
            BioLabs) to verify permission-aware retrieval, restricted Legal collections, and tenant
            isolation. Sessions use HMAC-signed server tokens held strictly in browser memory.
          </p>
        </div>

        {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {personas.map((p) => {
            const isActive = context?.userEmail === p.email;
            return (
              <div
                key={p.userId}
                className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-900">{p.displayName}</h2>
                    <span className="font-mono text-xs font-medium text-slate-700">{p.role}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {p.title} · {p.organizationName} · <span className="font-mono">{p.email}</span>
                  </div>
                  <p className="text-sm text-slate-600 pt-1">{p.description}</p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <span className="text-xs font-mono text-slate-500">
                    {isActive ? 'Active Session' : `Tenant: ${p.organizationId}`}
                  </span>
                  <button
                    type="button"
                    disabled={busyEmail !== null}
                    onClick={() => void handleSelectPersona(p.email, p.organizationId, p.workspaceId)}
                    className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50"
                  >
                    {busyEmail === p.email ? 'Signing in...' : isActive ? 'Continue Session' : 'Sign In as Persona'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 flex items-start gap-3 text-xs text-slate-600">
          <Lock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
          <div>
            <span className="font-semibold text-slate-900">Production Identity Boundary: </span>
            Enterprise SSO (SAML 2.0, OIDC, Okta, Entra ID) and SCIM provisioning are marked{' '}
            <ModeLabel mode={ExecutionMode.INTEGRATION_REQUIRED} /> for the post-export production stage.
            Never rely on demo persona switching in production.
          </div>
        </div>
      </div>
    </div>
  );
}

interface DashboardSummaryDto {
  organization: Organization;
  workspace: Workspace;
  workspaces: Workspace[];
  counts: {
    collections: number;
    documentsTotal: number;
    documentsReady: number;
    documentsFailed: number;
    documentsFlaggedInjection: number;
    totalChunks: number;
    tracesCount: number;
    feedbackOpenCount: number;
  };
  latestEvaluationRun: EvaluationRun | null;
  evaluationStatus: string;
  recentJobs: ProcessingJob[];
  recentTraces: RetrievalTrace[];
  recentAuditEvents: AuditEvent[];
  vectorHealth: { healthy: boolean; totalVectors: number; adapter: string; executionMode: ExecutionMode };
}

// =========================================================================
// Screen 3: Organization Dashboard
// =========================================================================
export function OrgDashboardPage() {
  const { navigate } = useAuth();
  const [data, setData] = useState<DashboardSummaryDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<DashboardSummaryDto>('/dashboard/summary')
      .then((res) => setData(res.data))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load organization overview'));
  }, []);

  if (error) return <ErrorBanner message={error} />;
  if (!data) return <LoadingState label="Loading organization dashboard..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Organization: ${data.organization.name}`}
        subtitle={`Tenant ID: ${data.organization.id} · Retention policy: ${data.organization.retentionDays} days · Multi-tenant server isolation active.`}
        mode={ExecutionMode.DEMO_MODE}
        actions={
          <button
            type="button"
            onClick={() => navigate('/admin/org-settings')}
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
          >
            Organization Settings
          </button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Workspaces', value: data.workspaces.length },
          { label: 'Indexed Documents', value: `${data.counts.documentsReady} / ${data.counts.documentsTotal}` },
          { label: 'Total Indexed Vectors', value: data.vectorHealth.totalVectors },
          { label: 'Injection-Flagged Docs', value: data.counts.documentsFlaggedInjection },
        ].map((stat) => (
          <div key={stat.label} className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">{stat.label}</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">Workspaces in Organization</h2>
            <button
              type="button"
              onClick={() => navigate('/admin/org-settings')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Manage
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {data.workspaces.map((ws) => (
              <div key={ws.id} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <div className="font-medium text-slate-900">{ws.name}</div>
                  <div className="text-xs text-slate-500">{ws.description}</div>
                </div>
                <StatusText status={ws.status} />
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">Recent Governance Audit Events</h2>
            <button
              type="button"
              onClick={() => navigate('/admin/audit-logs')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              View All
            </button>
          </div>
          {data.recentAuditEvents.length === 0 ? (
            <EmptyState
              title="No audit events visible"
              description="Audit events are visible to Organization Admins and Super Admins."
            />
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.recentAuditEvents.slice(0, 6).map((ev) => (
                <div key={ev.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-medium text-slate-800 truncate">{ev.action}</div>
                    <div className="text-slate-500 truncate">
                      {ev.actorEmail} · {ev.resourceType} ({ev.resourceId})
                    </div>
                  </div>
                  <StatusText status={ev.outcome} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// =========================================================================
// Screen 4: Workspace Dashboard
// =========================================================================
export function WorkspaceDashboardPage() {
  const { context, navigate, can } = useAuth();
  const [data, setData] = useState<DashboardSummaryDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    apiFetch<DashboardSummaryDto>('/dashboard/summary')
      .then((res) => setData(res.data))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load workspace dashboard'));
  }, [context?.workspaceId, context?.userId]);

  if (error) return <ErrorBanner message={error} />;
  if (!data) return <LoadingState label="Loading workspace telemetry..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.workspace.name}
        subtitle={`${data.workspace.description} Active role: ${context?.role}.`}
        mode={ExecutionMode.DEMO_MODE}
        actions={
          <div className="flex items-center gap-2">
            {can('documents:upload') && (
              <button
                type="button"
                onClick={() => navigate('/documents/upload')}
                className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-100"
              >
                Upload Document
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/assistant')}
              className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
            >
              Open Assistant
            </button>
          </div>
        }
      />

      {/* Core Measured Counts */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Authorized Collections</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.counts.collections}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Documents Ready</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            {data.counts.documentsReady}
            <span className="text-sm font-normal text-slate-400"> / {data.counts.documentsTotal}</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Indexed Chunks</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.counts.totalChunks}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Recorded RAG Traces</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.counts.tracesCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Evaluation Status</div>
          <div className="mt-2">
            {data.latestEvaluationRun?.aggregateMetrics ? (
              <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                Recall@K {(data.latestEvaluationRun.aggregateMetrics.recallAtK * 100).toFixed(1)}%
              </div>
            ) : (
              <ModeLabel mode={ExecutionMode.NOT_EVALUATED} />
            )}
          </div>
        </div>
      </div>

      {/* Security & Pipeline Status Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">Recent Ingestion Jobs</h2>
            <button
              type="button"
              onClick={() => navigate('/documents/processing')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Processing Monitor
            </button>
          </div>
          {data.recentJobs.length === 0 ? (
            <EmptyState
              title="No processing jobs recorded"
              description="Upload a document to trace its 7-stage ingestion lifecycle."
            />
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.recentJobs.slice(0, 6).map((job) => (
                <div key={job.id} className="py-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => navigate(`/documents/${job.documentId}`)}
                    className="text-left min-w-0 hover:underline"
                  >
                    <div className="font-medium text-slate-900 truncate">{job.documentTitle}</div>
                    <div className="font-mono text-slate-500">
                      {job.jobType} · {job.chunkingConfigSnapshot.strategy}
                    </div>
                  </button>
                  <StatusText status={job.status} />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">Recent RAG Traces</h2>
            <button
              type="button"
              onClick={() => navigate('/observability/traces')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Trace Dashboard
            </button>
          </div>
          {data.recentTraces.length === 0 ? (
            <EmptyState
              title="No queries traced yet"
              description="Ask a question in the Knowledge Assistant or run an evaluation to inspect full 8-stage traces."
              action={
                <button
                  type="button"
                  onClick={() => navigate('/assistant')}
                  className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                >
                  Open Knowledge Assistant
                </button>
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.recentTraces.slice(0, 6).map((tr) => (
                <div key={tr.id} className="py-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => navigate(`/citations/${tr.id}`)}
                    className="text-left min-w-0 hover:underline"
                  >
                    <div className="font-medium text-slate-900 truncate">{tr.query}</div>
                    <div className="font-mono text-slate-500">
                      {tr.queryCategory} · {tr.totalLatencyMs}ms
                    </div>
                  </button>
                  <StatusText status={tr.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Security Verification Summary */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            Pre-retrieval permission filtering active · Prompt injection guard enabled ·{' '}
            {data.counts.documentsFlaggedInjection} document(s) flagged with untrusted directives
          </span>
        </div>
        <div className="flex items-center gap-3">
          <CheckCircle2 className="w-4 h-4 text-slate-400 shrink-0" />
          <span className="font-mono">{data.vectorHealth.adapter}</span>
        </div>
      </div>
    </div>
  );
}
