import React, { useEffect, useState } from 'react';
import {
  AccessLevel,
  ContextOrderingStrategy,
  ExecutionMode,
  FusionStrategy,
  RetrievalMethod,
  Role,
  type AuditEvent,
  type CollectionPermission,
  type EmbeddingProvider,
  type KnowledgeCollection,
  type ModelProvider,
  type Organization,
  type RetrievalConfiguration,
  type User,
  type VectorIndex,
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
// Screen 20: Model & Provider Settings
// =========================================================================
export function ModelSettingsPage() {
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const [ocrStatus, setOcrStatus] = useState<{ adapter: string; status: ExecutionMode; note: string } | null>(null);

  useEffect(() => {
    apiFetch<{
      modelProviders: ModelProvider[];
      ocrStatus: { adapter: string; status: ExecutionMode; note: string };
    }>('/config/providers').then((res) => {
      setProviders(res.data.modelProviders);
      setOcrStatus(res.data.ocrStatus);
    });
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Model & Generation Provider Settings"
        subtitle="Provider-independent generation interface. No external runtime API keys are configured during AI Studio development."
        mode={ExecutionMode.SIMULATED_GENERATION}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {providers.map((p) => (
          <div key={p.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">{p.displayName}</h2>
                <div className="font-mono text-slate-500">{p.modelName}</div>
              </div>
              <ModeLabel mode={p.executionMode} />
            </div>
            <p className="text-slate-600">{p.limitations}</p>
            <div className="pt-2 border-t border-slate-100 text-slate-500">
              Integration Point: <span className="font-mono text-slate-700">{p.futureIntegrationPoint}</span>
            </div>
          </div>
        ))}
      </div>

      {ocrStatus && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-1 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Document OCR Integration Boundary</h2>
            <ModeLabel mode={ocrStatus.status} />
          </div>
          <p className="text-slate-600">{ocrStatus.note}</p>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// Screen 21: Embedding Settings & Dimension Compatibility Checker
// =========================================================================
export function EmbeddingSettingsPage() {
  const [providers, setProviders] = useState<EmbeddingProvider[]>([]);
  const [indexes, setIndexes] = useState<VectorIndex[]>([]);
  const [targetModel, setTargetModel] = useState('text-embedding-004');
  const [targetDim, setTargetDim] = useState(768);
  const [checkResult, setCheckResult] = useState<{
    anyRequiresReindex: boolean;
    checks: Array<{ collectionId: string; collectionName: string; compatible: boolean; reason: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ embeddingProviders: EmbeddingProvider[]; vectorIndexes: VectorIndex[] }>(
      '/config/providers',
    ).then((res) => {
      setProviders(res.data.embeddingProviders);
      setIndexes(res.data.vectorIndexes);
    });
  }, []);

  const runCompatCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<typeof checkResult>('/config/embeddings/check', {
        method: 'POST',
        body: { targetModelName: targetModel, targetDimensions: targetDim },
      });
      setCheckResult(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Compatibility check failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Embedding & Vector Index Settings"
        subtitle="Explicit model & vector dimension tracking. Dimension changes trigger mandatory re-indexing compatibility checks."
        mode={ExecutionMode.SIMULATED_EMBEDDINGS}
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {providers.map((ep) => (
          <div key={ep.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="font-semibold text-sm text-slate-900">{ep.displayName}</div>
              <ModeLabel mode={ep.executionMode} />
            </div>
            <div className="font-mono text-slate-600">
              {ep.modelName} · {ep.dimensions}d · batch {ep.batchSize}
            </div>
            <p className="text-slate-600">{ep.limitations}</p>
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => void runCompatCheck(e)}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-slate-900">
          Embedding Dimension Compatibility & Re-Index Guard
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end text-xs">
          <div>
            <label className="block text-slate-600 mb-1">Proposed Embedding Model</label>
            <input
              value={targetModel}
              onChange={(e) => setTargetModel(e.target.value)}
              className="w-full px-3 py-2 font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Proposed Vector Dimensions</label>
            <input
              type="number"
              value={targetDim}
              onChange={(e) => setTargetDim(Number(e.target.value))}
              className="w-full px-3 py-2 font-mono border border-slate-300 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
          >
            Run Compatibility Check
          </button>
        </div>

        {checkResult && (
          <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
            <div
              className={`font-semibold ${
                checkResult.anyRequiresReindex ? 'text-amber-800' : 'text-emerald-700'
              }`}
            >
              {checkResult.anyRequiresReindex
                ? 'REINDEX_REQUIRED: One or more collections have incompatible dimensions or model versions.'
                : 'All workspace collections are compatible.'}
            </div>
            {checkResult.checks.map((c) => (
              <div key={c.collectionId} className="font-mono text-slate-700">
                {c.collectionName}: {c.reason}
              </div>
            ))}
          </div>
        )}
      </form>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Active Vector Indexes ({indexes.length})
        </div>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2.5 px-4 font-medium">Collection ID</th>
              <th className="py-2.5 px-4 font-medium">Adapter</th>
              <th className="py-2.5 px-4 font-medium">Model / Dim</th>
              <th className="py-2.5 px-4 font-medium text-right">Vectors</th>
              <th className="py-2.5 px-4 font-medium">Health</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono">
            {indexes.map((v) => (
              <tr key={v.id}>
                <td className="py-2.5 px-4">{v.collectionId}</td>
                <td className="py-2.5 px-4">{v.adapterType}</td>
                <td className="py-2.5 px-4">
                  {v.embeddingModel} ({v.dimensions}d)
                </td>
                <td className="py-2.5 px-4 text-right tabular-nums">{v.vectorCount}</td>
                <td className="py-2.5 px-4">
                  <StatusText status={v.healthStatus} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// =========================================================================
// Screen 22: Retrieval Configuration (Versioned)
// =========================================================================
export function RetrievalConfigPage() {
  const { can } = useAuth();
  const [versions, setVersions] = useState<RetrievalConfiguration[]>([]);
  const [form, setForm] = useState<RetrievalConfiguration | null>(null);
  const [changeSummary, setChangeSummary] = useState('');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    apiFetch<{ active: RetrievalConfiguration; versions: RetrievalConfiguration[] }>(
      '/config/retrieval',
    ).then((res) => {
      setVersions(res.data.versions);
      setForm(res.data.active);
    });
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError(null);
    setSavedMsg(null);
    try {
      const res = await apiFetch<{ active: RetrievalConfiguration; versions: RetrievalConfiguration[] }>(
        '/config/retrieval',
        {
          method: 'POST',
          body: {
            name: form.name,
            retrievalMethod: form.retrievalMethod,
            topK: form.topK,
            similarityThreshold: form.similarityThreshold,
            keywordWeight: form.keywordWeight,
            semanticWeight: form.semanticWeight,
            fusionStrategy: form.fusionStrategy,
            rrfK: form.rrfK,
            rerankEnabled: form.rerankEnabled,
            rerankLimit: form.rerankLimit,
            contextMaxTokens: form.contextMaxTokens,
            contextMaxChunks: form.contextMaxChunks,
            sourceDiversityMaxPerDoc: form.sourceDiversityMaxPerDoc,
            duplicateThreshold: form.duplicateThreshold,
            orderingStrategy: form.orderingStrategy,
            abstentionThreshold: form.abstentionThreshold,
            changeSummary: changeSummary || 'Updated retrieval configuration parameters.',
          },
        },
      );
      setVersions(res.data.versions);
      setForm(res.data.active);
      setChangeSummary('');
      setSavedMsg(`Published immutable Retrieval Configuration v${res.data.active.versionNumber}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  };

  if (!form) return <LoadingState label="Loading retrieval configuration..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Retrieval & Context Configuration"
        subtitle="Immutable versioned retrieval parameters with full change audit history."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      {savedMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-900">
          {savedMsg}
        </div>
      )}

      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs"
      >
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-slate-600 mb-1">Retrieval Method</label>
            <select
              value={form.retrievalMethod}
              onChange={(e) => setForm({ ...form, retrievalMethod: e.target.value as RetrievalMethod })}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            >
              {Object.values(RetrievalMethod).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Fusion Strategy</label>
            <select
              value={form.fusionStrategy}
              onChange={(e) => setForm({ ...form, fusionStrategy: e.target.value as FusionStrategy })}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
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
              value={form.topK}
              onChange={(e) => setForm({ ...form, topK: Number(e.target.value) })}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Rerank Limit</label>
            <input
              type="number"
              value={form.rerankLimit}
              onChange={(e) => setForm({ ...form, rerankLimit: Number(e.target.value) })}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Keyword Weight</label>
            <input
              type="number"
              step="0.05"
              value={form.keywordWeight}
              onChange={(e) => setForm({ ...form, keywordWeight: Number(e.target.value) })}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Semantic Weight</label>
            <input
              type="number"
              step="0.05"
              value={form.semanticWeight}
              onChange={(e) => setForm({ ...form, semanticWeight: Number(e.target.value) })}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Context Max Tokens</label>
            <input
              type="number"
              value={form.contextMaxTokens}
              onChange={(e) => setForm({ ...form, contextMaxTokens: Number(e.target.value) })}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Context Ordering</label>
            <select
              value={form.orderingStrategy}
              onChange={(e) =>
                setForm({ ...form, orderingStrategy: e.target.value as ContextOrderingStrategy })
              }
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
            >
              {Object.values(ContextOrderingStrategy).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
        </div>

        {can('retrieval_config:write') && (
          <div className="flex flex-col sm:flex-row gap-3 pt-3 border-t border-slate-100">
            <input
              required
              value={changeSummary}
              onChange={(e) => setChangeSummary(e.target.value)}
              placeholder="Describe why this new configuration version is being created..."
              className="flex-1 px-3 py-2 border border-slate-300 rounded-md"
            />
            <button
              type="submit"
              className="px-4 py-2 font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap"
            >
              Publish Version v{versions[0]?.versionNumber ? versions[0].versionNumber + 1 : 2}
            </button>
          </div>
        )}
      </form>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Configuration Version History ({versions.length})
        </div>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2.5 px-4 font-medium">Version</th>
              <th className="py-2.5 px-4 font-medium">Method / Fusion</th>
              <th className="py-2.5 px-4 font-medium">TopK / Budget</th>
              <th className="py-2.5 px-4 font-medium">Change Summary</th>
              <th className="py-2.5 px-4 font-medium">State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {versions.map((v) => (
              <tr key={v.id}>
                <td className="py-2.5 px-4 font-mono font-semibold">v{v.versionNumber}</td>
                <td className="py-2.5 px-4 font-mono">
                  {v.retrievalMethod} · {v.fusionStrategy}
                </td>
                <td className="py-2.5 px-4 font-mono tabular-nums">
                  K={v.topK} · {v.contextMaxTokens} tok
                </td>
                <td className="py-2.5 px-4 text-slate-700">{v.changeSummary}</td>
                <td className="py-2.5 px-4">
                  <StatusText status={v.isActive ? 'ACTIVE_DEMO' : 'ARCHIVED'} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// =========================================================================
// Screen 23: User Management
// =========================================================================
export function UserManagementPage() {
  const [members, setMembers] = useState<
    Array<{ user: User; orgRole: Role; workspaceRole: Role; joinedAt: string }>
  >([]);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    apiFetch<{ members: typeof members }>('/users')
      .then((res) => setMembers(res.data.members))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load users'));
  };

  useEffect(() => {
    load();
  }, []);

  const updateRole = async (userId: string, role: Role) => {
    try {
      await apiFetch('/users/memberships', { method: 'POST', body: { userId, role } });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="User Management"
        subtitle="Manage organization members and role-based access control assignments within the active tenant."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-3 px-4 font-medium">User</th>
              <th className="py-3 px-4 font-medium">Title</th>
              <th className="py-3 px-4 font-medium">Auth Mode</th>
              <th className="py-3 px-4 font-medium">Organization Role</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {members.map((m) => (
              <tr key={m.user.id}>
                <td className="py-3 px-4">
                  <div className="font-medium text-slate-900">{m.user.displayName}</div>
                  <div className="font-mono text-[11px] text-slate-500">{m.user.email}</div>
                </td>
                <td className="py-3 px-4 text-slate-600">{m.user.title}</td>
                <td className="py-3 px-4 font-mono text-slate-500">{m.user.authProvider}</td>
                <td className="py-3 px-4">
                  <select
                    value={m.orgRole}
                    onChange={(e) => void updateRole(m.user.id, e.target.value as Role)}
                    className="px-2.5 py-1.5 font-mono text-xs border border-slate-300 rounded"
                  >
                    {Object.values(Role).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// =========================================================================
// Screen 24: Access Control (Collection ACL Editor)
// =========================================================================
export function AccessControlPage() {
  const [collections, setCollections] = useState<
    Array<KnowledgeCollection & { permissions: CollectionPermission[] }>
  >([]);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    apiFetch<{ collections: typeof collections }>('/collections')
      .then((res) => setCollections(res.data.collections))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load ACLs'));
  };

  useEffect(() => {
    load();
  }, []);

  const toggleRestricted = async (col: KnowledgeCollection & { permissions: CollectionPermission[] }) => {
    const nextVis = col.visibility === 'RESTRICTED' ? 'WORKSPACE' : 'RESTRICTED';
    try {
      await apiFetch(`/collections/${col.id}/permissions`, {
        method: 'PUT',
        body: {
          visibility: nextVis,
          permissions:
            nextVis === 'RESTRICTED'
              ? [
                  { principalType: 'ROLE', role: Role.KNOWLEDGE_MANAGER, accessLevel: AccessLevel.WRITE },
                  { principalType: 'ROLE', role: Role.MEMBER, accessLevel: AccessLevel.NONE },
                  { principalType: 'ROLE', role: Role.READ_ONLY, accessLevel: AccessLevel.NONE },
                ]
              : [
                  { principalType: 'ROLE', role: Role.KNOWLEDGE_MANAGER, accessLevel: AccessLevel.WRITE },
                  { principalType: 'ROLE', role: Role.MEMBER, accessLevel: AccessLevel.READ },
                  { principalType: 'ROLE', role: Role.READ_ONLY, accessLevel: AccessLevel.READ },
                ],
        },
      });
      setSavedNotice(`Updated "${col.name}" visibility to ${nextVis} (enforced server-side pre-retrieval).`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ACL update failed');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Access Control & Collection ACLs"
        subtitle="Server-side collection permission policies enforced strictly before retrieval or context assembly."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      {savedNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-900">
          {savedNotice}
        </div>
      )}

      <div className="space-y-3">
        {collections.map((col) => (
          <div
            key={col.id}
            className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900">{col.name}</div>
              <div className="font-mono text-xs text-slate-500">
                Visibility: {col.visibility} · Explicit Rules:{' '}
                {col.permissions.map((p) => `${p.role ?? p.principalId}=${p.accessLevel}`).join(' · ') ||
                  'Workspace Default'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void toggleRestricted(col)}
              className="px-3.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Switch to {col.visibility === 'RESTRICTED' ? 'WORKSPACE' : 'RESTRICTED'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// =========================================================================
// Screen 25: Audit Logs
// =========================================================================
export function AuditLogsPage() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = outcomeFilter ? `?outcome=${outcomeFilter}` : '';
    apiFetch<{ events: AuditEvent[] }>(`/audit-events${qs}`)
      .then((res) => setEvents(res.data.events))
      .finally(() => setLoading(false));
  }, [outcomeFilter]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Enterprise Audit Logs"
        subtitle="Append-only tenant security and governance audit trail covering uploads, denied access attempts, prompt-injection flags, and configuration changes."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
        actions={
          <select
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="">All Outcomes</option>
            <option value="SUCCESS">SUCCESS</option>
            <option value="DENIED">DENIED</option>
            <option value="FAILURE">FAILURE</option>
          </select>
        }
      />

      {loading ? (
        <LoadingState label="Loading audit trail..." />
      ) : events.length === 0 ? (
        <EmptyState title="No audit events match filter" description="Security and governance events appear here." />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4 font-medium">Timestamp</th>
                <th className="py-2.5 px-4 font-medium">Action</th>
                <th className="py-2.5 px-4 font-medium">Actor</th>
                <th className="py-2.5 px-4 font-medium">Resource</th>
                <th className="py-2.5 px-4 font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {events.map((ev) => (
                <tr key={ev.id}>
                  <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{ev.action}</td>
                  <td className="py-2.5 px-4 text-slate-600">
                    {ev.actorEmail} ({ev.actorRole})
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">
                    {ev.resourceType} · {ev.resourceId}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusText status={ev.outcome} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// Screen 26: Organization Settings
// =========================================================================
export function OrgSettingsPage() {
  const { organization, refreshMe } = useAuth();
  const [name, setName] = useState(organization?.name ?? '');
  const [retentionDays, setRetentionDays] = useState(organization?.retentionDays ?? 90);
  const [wsName, setWsName] = useState('');
  const [wsSlug, setWsSlug] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (organization) {
      setName(organization.name);
      setRetentionDays(organization.retentionDays);
    }
  }, [organization]);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organization) return;
    setError(null);
    setMsg(null);
    try {
      await apiFetch<{ organization: Organization }>(`/organizations/${organization.id}`, {
        method: 'PATCH',
        body: { name, retentionDays },
      });
      await refreshMe();
      setMsg('Organization governance settings updated and audit-logged.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      await apiFetch('/workspaces', {
        method: 'POST',
        body: { name: wsName, slug: wsSlug, description: 'Created via Organization Settings' },
      });
      setWsName('');
      setWsSlug('');
      await refreshMe();
      setMsg('New workspace provisioned with default Hybrid RRF retrieval configuration.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Workspace creation failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization Settings"
        subtitle="Manage tenant metadata, retention windows, workspace provisioning, and enterprise identity integration boundaries."
        mode={ExecutionMode.REAL_IMPLEMENTATION}
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      {msg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-900">
          {msg}
        </div>
      )}

      <form
        onSubmit={(e) => void handleSaveOrg(e)}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs"
      >
        <h2 className="text-sm font-semibold text-slate-900">Tenant Governance Configuration</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-slate-600 mb-1">Organization Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Trace & Audit Retention (Days)</label>
            <input
              type="number"
              min={7}
              max={3650}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
              className="w-full px-3 py-2 font-mono text-sm border border-slate-300 rounded-md"
            />
          </div>
        </div>
        <button
          type="submit"
          className="px-4 py-2 font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
        >
          Save Organization Settings
        </button>
      </form>

      <form
        onSubmit={(e) => void handleCreateWorkspace(e)}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs"
      >
        <h2 className="text-sm font-semibold text-slate-900">Provision New Workspace</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-slate-600 mb-1">Workspace Name</label>
            <input
              required
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              placeholder="e.g., Security Operations"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Slug</label>
            <input
              required
              value={wsSlug}
              onChange={(e) => setWsSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
              placeholder="security-ops"
              className="w-full px-3 py-2 font-mono text-sm border border-slate-300 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
          >
            Create Workspace
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <div className="font-semibold text-slate-900">
            Enterprise SSO (SAML 2.0 / OIDC) & SCIM Provisioning
          </div>
          <div className="text-slate-600">
            Prepared as an explicit identity provider boundary for post-export production deployment.
          </div>
        </div>
        <ModeLabel mode={ExecutionMode.INTEGRATION_REQUIRED} />
      </div>
    </div>
  );
}
