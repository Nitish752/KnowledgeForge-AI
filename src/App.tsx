import React from 'react';
import { AppShell } from './client/components/AppShell.tsx';
import { ErrorBoundary, LoadingState } from './client/components/Primitives.tsx';
import { AuthProvider, useAuth } from './client/context/AuthContext.tsx';
import { AssistantPage } from './client/pages/AssistantPage.tsx';
import {
  EvaluationDashboardPage,
  EvaluationDatasetManagerPage,
  FeedbackManagerPage,
  TracesDashboardPage,
} from './client/pages/EvaluationAndOpsPages.tsx';
import {
  ChunkExplorerPage,
  CollectionsPage,
  DocumentDetailPage,
  DocumentLibraryPage,
  DocumentUploadPage,
  ProcessingMonitorPage,
} from './client/pages/KnowledgePages.tsx';
import {
  AuthPage,
  LandingPage,
  OrgDashboardPage,
  WorkspaceDashboardPage,
} from './client/pages/OverviewPages.tsx';
import {
  CitationViewerPage,
  ContextInspectorPage,
  RetrievalInspectionPage,
  RetrievalPlaygroundPage,
} from './client/pages/RetrievalPages.tsx';
import {
  AccessControlPage,
  AuditLogsPage,
  EmbeddingSettingsPage,
  ModelSettingsPage,
  OrgSettingsPage,
  RetrievalConfigPage,
  UserManagementPage,
} from './client/pages/SettingsAndGovernancePages.tsx';

function RouterView() {
  const { isAuthenticated, isLoading, route } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <LoadingState label="Initializing KnowledgeForge AI..." />
      </div>
    );
  }

  // Public routes
  if (route === '/' || route === '') return <LandingPage />;
  if (route === '/auth') return <AuthPage />;

  // Protected enterprise workbench routes require verified server session
  if (!isAuthenticated) {
    return <AuthPage />;
  }

  let screen: React.ReactNode = <WorkspaceDashboardPage />;

  if (route === '/org') {
    screen = <OrgDashboardPage />;
  } else if (route === '/workspace') {
    screen = <WorkspaceDashboardPage />;
  } else if (route === '/assistant') {
    screen = <AssistantPage />;
  } else if (route === '/collections') {
    screen = <CollectionsPage />;
  } else if (route === '/documents') {
    screen = <DocumentLibraryPage />;
  } else if (route === '/documents/upload') {
    screen = <DocumentUploadPage />;
  } else if (route === '/documents/processing') {
    screen = <ProcessingMonitorPage />;
  } else if (/^\/documents\/[^/]+\/chunks$/.test(route)) {
    const docId = route.split('/')[2];
    screen = <ChunkExplorerPage documentId={docId} />;
  } else if (/^\/documents\/[^/]+$/.test(route)) {
    const docId = route.split('/')[2];
    screen = <DocumentDetailPage documentId={docId} />;
  } else if (route === '/retrieval/playground') {
    screen = <RetrievalPlaygroundPage />;
  } else if (route === '/retrieval/inspect') {
    screen = <RetrievalInspectionPage />;
  } else if (route === '/retrieval/context') {
    screen = <ContextInspectorPage />;
  } else if (route === '/citations') {
    screen = <CitationViewerPage />;
  } else if (/^\/citations\/[^/]+$/.test(route)) {
    const traceId = route.split('/')[2];
    screen = <CitationViewerPage traceId={traceId} />;
  } else if (route === '/evaluation') {
    screen = <EvaluationDashboardPage />;
  } else if (route === '/evaluation/datasets') {
    screen = <EvaluationDatasetManagerPage />;
  } else if (route === '/observability/traces') {
    screen = <TracesDashboardPage />;
  } else if (route === '/observability/feedback') {
    screen = <FeedbackManagerPage />;
  } else if (route === '/settings/models') {
    screen = <ModelSettingsPage />;
  } else if (route === '/settings/embeddings') {
    screen = <EmbeddingSettingsPage />;
  } else if (route === '/settings/retrieval') {
    screen = <RetrievalConfigPage />;
  } else if (route === '/admin/users') {
    screen = <UserManagementPage />;
  } else if (route === '/admin/access-control') {
    screen = <AccessControlPage />;
  } else if (route === '/admin/audit-logs') {
    screen = <AuditLogsPage />;
  } else if (route === '/admin/org-settings') {
    screen = <OrgSettingsPage />;
  }

  return (
    <AppShell>
      <ErrorBoundary>{screen}</ErrorBoundary>
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <RouterView />
      </AuthProvider>
    </ErrorBoundary>
  );
}
