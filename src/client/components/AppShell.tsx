import React, { useState } from 'react';
import { LogOut, Menu, X } from 'lucide-react';
import { ExecutionMode, Role } from '../../shared/types/domain.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { ModeLabel } from './Primitives.tsx';

interface NavGroup {
  label: string;
  items: Array<{ path: string; label: string; minRoles?: Role[] }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { path: '/workspace', label: 'Workspace Dashboard' },
      {
        path: '/org',
        label: 'Organization Dashboard',
        minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN],
      },
    ],
  },
  {
    label: 'Intelligence',
    items: [{ path: '/assistant', label: 'Knowledge Assistant' }],
  },
  {
    label: 'Knowledge',
    items: [
      { path: '/collections', label: 'Knowledge Collections' },
      { path: '/documents', label: 'Document Library' },
      {
        path: '/documents/upload',
        label: 'Document Upload',
        minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN, Role.KNOWLEDGE_MANAGER],
      },
      {
        path: '/documents/processing',
        label: 'Processing Monitor',
        minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN, Role.KNOWLEDGE_MANAGER],
      },
    ],
  },
  {
    label: 'Retrieval Lab',
    items: [
      { path: '/retrieval/playground', label: 'Retrieval Playground' },
      { path: '/retrieval/inspect', label: 'Retrieval Inspection' },
      { path: '/retrieval/context', label: 'Context Inspector' },
      { path: '/citations', label: 'Citation Viewer' },
    ],
  },
  {
    label: 'Evaluation',
    items: [
      { path: '/evaluation', label: 'Evaluation Dashboard' },
      {
        path: '/evaluation/datasets',
        label: 'Dataset Manager',
        minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN, Role.KNOWLEDGE_MANAGER],
      },
    ],
  },
  {
    label: 'LLMOps',
    items: [
      { path: '/observability/traces', label: 'RAG Tracing' },
      {
        path: '/observability/feedback',
        label: 'Feedback Manager',
        minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN, Role.KNOWLEDGE_MANAGER],
      },
    ],
  },
  {
    label: 'Configuration',
    items: [
      { path: '/settings/retrieval', label: 'Retrieval Config' },
      {
        path: '/settings/embeddings',
        label: 'Embedding Settings',
        minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN],
      },
      {
        path: '/settings/models',
        label: 'Model Providers',
        minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN],
      },
    ],
  },
  {
    label: 'Governance',
    items: [
      { path: '/admin/users', label: 'User Management', minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN] },
      {
        path: '/admin/access-control',
        label: 'Access Control',
        minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN],
      },
      { path: '/admin/audit-logs', label: 'Audit Logs', minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN] },
      {
        path: '/admin/org-settings',
        label: 'Organization Settings',
        minRoles: [Role.SUPER_ADMIN, Role.ORG_ADMIN],
      },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { context, organization, workspaces, route, navigate, switchWorkspace, logout } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [modeDrawerOpen, setModeDrawerOpen] = useState(false);

  if (!context) return null;

  const isRouteActive = (itemPath: string) => {
    if (route === itemPath) return true;
    if (itemPath === '/documents' && route.startsWith('/documents/') && route !== '/documents/upload' && route !== '/documents/processing') {
      return true;
    }
    if (itemPath === '/citations' && route.startsWith('/citations/')) return true;
    return false;
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate('/workspace')}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap text-left"
        >
          KnowledgeForge AI
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Primary navigation">
        {NAV_GROUPS.map((group) => {
          const allowedItems = group.items.filter(
            (item) => !item.minRoles || item.minRoles.includes(context.role),
          );
          if (allowedItems.length === 0) return null;
          return (
            <div key={group.label}>
              <div className="px-2.5 mb-1.5 text-xs font-medium text-slate-400">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {allowedItems.map((item) => {
                  const active = isRouteActive(item.path);
                  return (
                    <li key={item.path}>
                      <button
                        type="button"
                        onClick={() => {
                          navigate(item.path);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-2 text-sm rounded-md transition-colors whitespace-nowrap truncate ${
                          active
                            ? 'bg-slate-900 text-white font-medium'
                            : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {item.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 text-xs text-slate-600 space-y-2">
        <div className="font-medium text-slate-900 truncate">{context.userName}</div>
        <div className="font-mono text-[11px] text-slate-500 truncate">
          {context.role} · {organization?.name}
        </div>
        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => navigate('/auth')}
            className="text-xs font-medium text-slate-700 hover:text-slate-900 underline-offset-2 hover:underline"
          >
            Switch Persona
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-700"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white border-r border-slate-200 h-full shadow-xl">
            {renderSidebarContent()}
          </div>
          <button
            type="button"
            className="flex-1 bg-slate-900/30"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close overlay"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="font-medium text-slate-900 whitespace-nowrap">
                {organization?.name}
              </span>
              <span aria-hidden="true">/</span>
              <select
                aria-label="Active workspace"
                value={context.workspaceId}
                onChange={(e) => void switchWorkspace(e.target.value)}
                className="bg-transparent text-slate-800 font-medium focus:outline-none cursor-pointer truncate max-w-[180px]"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => setModeDrawerOpen((prev) => !prev)}
              className="text-xs font-mono font-medium text-amber-800 hover:text-amber-950 whitespace-nowrap"
            >
              Demo Mode · Non-Durable Store
            </button>
            <button
              type="button"
              onClick={() => navigate('/assistant')}
              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Ask Knowledge
            </button>
          </div>
        </header>

        {modeDrawerOpen && (
          <div className="bg-amber-50/70 border-b border-amber-200 px-6 py-4 text-xs text-slate-800">
            <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-900">
                  Runtime Transparency Disclosure (Google AI Studio Demo Environment)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-1 text-slate-700">
                  <div>
                    <ModeLabel mode={ExecutionMode.REAL_IMPLEMENTATION} /> — RBAC, tenant isolation,
                    parsers (TXT/MD/CSV/JSON/HTML/DOCX/text PDF), 7-strategy chunker, BM25, RRF,
                    context budgeter, injection guard, citation validator, IR metric math.
                  </div>
                  <div>
                    <ModeLabel mode={ExecutionMode.SIMULATED_EMBEDDINGS} /> — 128-dim deterministic
                    feature projection, in-memory vector scan, deterministic reranker, and extractive
                    grounded generator (zero external API keys required).
                  </div>
                  <div>
                    <ModeLabel mode={ExecutionMode.INTEGRATION_REQUIRED} /> — OCR for scanned PDFs,
                    PostgreSQL + pgvector, external LLM API keys, Langfuse/OpenTelemetry, SSO/SAML.
                    Runtime edits are in-memory and restore to seed on restart.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModeDrawerOpen(false)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
              >
                Close Disclosure
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
