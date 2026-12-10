import React, { useEffect, useState } from 'react';
import { AlertTriangle, Plus, Send, Trash2 } from 'lucide-react';
import {
  AnswerStatus,
  ExecutionMode,
  FeedbackCategory,
  type Citation,
  type ContextSnapshot,
  type Conversation,
  type GeneratedAnswer,
  type KnowledgeCollection,
  type Message,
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

interface EnrichedMessage extends Message {
  answer: GeneratedAnswer | null;
  citations: Citation[];
  contextSnapshot: ContextSnapshot | null;
  trace: RetrievalTrace | null;
}

const SAMPLE_PROMPTS = [
  'What is the Enterprise API rate limit in requests per minute and burst limit?',
  'What is the Priority-1 Enterprise Customer Support initial response time SLA?',
  'What is the home office equipment stipend and monthly internet reimbursement?',
  'What is the GDPR escrow code in the confidential Legal addendum?',
  'What is Acme Cloud Corp lunar satellite propulsion fuel budget for 2031?',
];

// =========================================================================
// Screen 5: Conversational Knowledge Assistant
// =========================================================================
export function AssistantPage() {
  const { context, can, navigate } = useAuth();
  const [collections, setCollections] = useState<KnowledgeCollection[]>([]);
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<EnrichedMessage[]>([]);
  const [query, setQuery] = useState('');
  const [queryMode, setQueryMode] = useState<'CONCISE' | 'DETAILED'>('CONCISE');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  const loadBase = async () => {
    const [colRes, convRes] = await Promise.all([
      apiFetch<{ collections: KnowledgeCollection[] }>('/collections'),
      apiFetch<{ conversations: Conversation[] }>('/conversations'),
    ]);
    setCollections(colRes.data.collections);
    setConversations(convRes.data.conversations);
  };

  useEffect(() => {
    setActiveConvId(null);
    setMessages([]);
    setSelectedTraceId(null);
    void loadBase().catch((err) => setError(err instanceof Error ? err.message : 'Failed to load assistant'));
  }, [context?.workspaceId, context?.userId]);

  const openConversation = async (convId: string) => {
    setActiveConvId(convId);
    setError(null);
    try {
      const res = await apiFetch<{ conversation: Conversation; messages: EnrichedMessage[] }>(
        `/conversations/${convId}/messages`,
      );
      setMessages(res.data.messages);
      const lastAssistant = [...res.data.messages].reverse().find((m) => m.traceId);
      setSelectedTraceId(lastAssistant?.traceId ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load conversation');
    }
  };

  const handleSend = async (customQuery?: string) => {
    const q = (customQuery ?? query).trim();
    if (!q || sending) return;
    setSending(true);
    setError(null);
    setFeedbackNotice(null);
    try {
      const res = await apiFetch<{
        trace: RetrievalTrace;
        contextSnapshot: ContextSnapshot;
        answer: GeneratedAnswer;
        citations: Citation[];
        conversation?: Conversation;
        userMessage?: Message;
        assistantMessage?: Message;
      }>('/chat', {
        method: 'POST',
        body: {
          conversationId: activeConvId ?? undefined,
          query: q,
          collectionIds: selectedCollections.length > 0 ? selectedCollections : undefined,
          queryMode,
        },
      });

      setQuery('');
      const convId = res.data.conversation?.id ?? activeConvId;
      if (convId) {
        setActiveConvId(convId);
        await loadBase();
        await openConversation(convId);
      }
      setSelectedTraceId(res.data.trace.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Query execution failed');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    await apiFetch(`/conversations/${convId}`, { method: 'DELETE' });
    if (activeConvId === convId) {
      setActiveConvId(null);
      setMessages([]);
      setSelectedTraceId(null);
    }
    await loadBase();
  };

  const handleFeedback = async (traceId: string, category: FeedbackCategory) => {
    try {
      await apiFetch('/feedback', {
        method: 'POST',
        body: { traceId, category, comment: `Submitted from Knowledge Assistant (${category})` },
      });
      setFeedbackNotice(`Feedback recorded (${category}) on trace ${traceId}. Queued for human review.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit feedback');
    }
  };

  const toggleCollection = (id: string) => {
    setSelectedCollections((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const inspectedMessage =
    messages.find((m) => m.traceId === selectedTraceId) ??
    [...messages].reverse().find((m) => m.role === 'ASSISTANT') ??
    null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Enterprise Knowledge Assistant"
        subtitle="Permission-aware hybrid retrieval with verified source citations, conflict warnings, and explicit abstention."
        mode={ExecutionMode.SIMULATED_GENERATION}
        actions={
          <div className="flex items-center gap-2">
            <div className="flex items-center p-0.5 bg-slate-200/70 rounded-md text-xs">
              <button
                type="button"
                onClick={() => setQueryMode('CONCISE')}
                className={`px-2.5 py-1 rounded font-medium ${
                  queryMode === 'CONCISE' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Concise
              </button>
              <button
                type="button"
                onClick={() => setQueryMode('DETAILED')}
                className={`px-2.5 py-1 rounded font-medium ${
                  queryMode === 'DETAILED' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Detailed
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveConvId(null);
                setMessages([]);
                setSelectedTraceId(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white rounded-md hover:bg-slate-100"
            >
              <Plus className="w-3.5 h-3.5" />
              New Thread
            </button>
          </div>
        }
      />

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      {feedbackNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
          {feedbackNotice}
        </div>
      )}

      {/* Collection Scope Bar */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-slate-700 mr-1">Collection Scope:</span>
        <button
          type="button"
          onClick={() => setSelectedCollections([])}
          className={`px-2.5 py-1 rounded border text-xs ${
            selectedCollections.length === 0
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All Authorized ({collections.length})
        </button>
        {collections.map((col) => {
          const active = selectedCollections.includes(col.id);
          return (
            <button
              key={col.id}
              type="button"
              onClick={() => toggleCollection(col.id)}
              className={`px-2.5 py-1 rounded border text-xs ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {col.name} ({col.documentCount})
            </button>
          );
        })}
      </div>

      {/* 3-Column Enterprise Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Conversation History */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-3 space-y-2">
          <div className="text-xs font-semibold text-slate-700 px-2 py-1 border-b border-slate-100">
            Conversations ({conversations.length})
          </div>
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 px-2 py-4">
              No saved threads yet. Ask a question to begin an auditable session.
            </p>
          ) : (
            <ul className="space-y-1 max-h-[520px] overflow-y-auto">
              {conversations.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => void openConversation(c.id)}
                    className={`flex-1 text-left px-2.5 py-2 rounded text-xs truncate ${
                      activeConvId === c.id
                        ? 'bg-slate-100 font-medium text-slate-900'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {c.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteConversation(c.id)}
                    aria-label="Delete conversation"
                    className="p-1.5 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* Center: Conversation & Query Input */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg flex flex-col min-h-[560px]">
          <div className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[520px]">
            {messages.length === 0 ? (
              <div className="space-y-4 py-4">
                <EmptyState
                  title="Ask an enterprise question"
                  description="Try a factual lookup, policy query, conflicting SLA comparison, restricted Legal test, or unanswerable abstention query."
                />
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-500">Suggested verification prompts</div>
                  {SAMPLE_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void handleSend(prompt)}
                      className="w-full text-left p-2.5 text-xs text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-3.5 rounded-lg border text-sm ${
                    msg.role === 'USER'
                      ? 'bg-slate-50 border-slate-200 ml-6'
                      : 'bg-white border-slate-200 mr-2'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1.5">
                    <span className="font-medium text-slate-800">
                      {msg.role === 'USER' ? context?.userName : 'KnowledgeForge Assistant'}
                    </span>
                    {msg.answer && <StatusText status={msg.answer.status} />}
                  </div>

                  <p className="whitespace-pre-line text-slate-800 leading-relaxed">{msg.content}</p>

                  {msg.answer?.status === AnswerStatus.INSUFFICIENT_EVIDENCE && (
                    <div className="mt-2.5 p-2.5 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                      Abstained: {msg.answer.uncertaintyExplanation}
                    </div>
                  )}

                  {msg.answer && msg.answer.conflicts.length > 0 && (
                    <div className="mt-2.5 p-2.5 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
                      <span>{msg.answer.conflicts[0].description}</span>
                    </div>
                  )}

                  {msg.role === 'ASSISTANT' && msg.traceId && (
                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setSelectedTraceId(msg.traceId!)}
                          className="font-medium text-slate-800 hover:underline"
                        >
                          Inspect Evidence ({msg.citations.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/citations/${msg.traceId}`)}
                          className="text-slate-600 hover:text-slate-900 hover:underline"
                        >
                          Citation Viewer
                        </button>
                      </div>

                      {can('feedback:submit') && (
                        <div className="flex items-center gap-2 text-slate-500">
                          <button
                            type="button"
                            onClick={() => void handleFeedback(msg.traceId!, FeedbackCategory.HELPFUL)}
                            className="hover:text-emerald-700"
                          >
                            Helpful
                          </button>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleFeedback(msg.traceId!, FeedbackCategory.WRONG_CITATION)
                            }
                            className="hover:text-rose-700"
                          >
                            Wrong Citation
                          </button>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleFeedback(msg.traceId!, FeedbackCategory.IRRELEVANT_RETRIEVAL)
                            }
                            className="hover:text-rose-700"
                          >
                            Irrelevant
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="p-3 border-t border-slate-200 flex items-center gap-2"
          >
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask across authorized knowledge collections..."
              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
            <button
              type="submit"
              disabled={sending || !query.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? 'Running...' : 'Ask'}
            </button>
          </form>
        </section>

        {/* Right: Evidence & Citation Panel */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-semibold text-slate-900">Verified Evidence & Trace</h2>
            {inspectedMessage?.trace && (
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {inspectedMessage.trace.totalLatencyMs}ms
              </span>
            )}
          </div>

          {!inspectedMessage || !inspectedMessage.answer ? (
            <p className="text-xs text-slate-500">
              Select an assistant response to inspect verified source citations, context token
              budget, conflict alerts, and missing-information notes.
            </p>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="space-y-1">
                <div className="text-slate-500">
                  Trace ID: <span className="font-mono text-slate-800">{inspectedMessage.traceId}</span>
                </div>
                <div className="text-slate-500">
                  Category: <span className="font-mono text-slate-800">{inspectedMessage.trace?.queryCategory}</span> ·{' '}
                  Context:{' '}
                  <span className="font-mono text-slate-800 tabular-nums">
                    {inspectedMessage.contextSnapshot?.totalTokens ?? 0} /{' '}
                    {inspectedMessage.contextSnapshot?.maxTokenBudget ?? 0} tokens
                  </span>
                </div>
                {(inspectedMessage.contextSnapshot?.injectionSanitizedCount ?? 0) > 0 && (
                  <div className="text-amber-800 font-medium">
                    Prompt injection defense neutralized{' '}
                    {inspectedMessage.contextSnapshot?.injectionSanitizedCount} untrusted directive(s).
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-slate-900">
                  Verified Citations ({inspectedMessage.citations.length})
                </div>
                {inspectedMessage.citations.length === 0 ? (
                  <div className="text-slate-500">No verified citations — response withheld/abstained.</div>
                ) : (
                  inspectedMessage.citations.map((cit) => (
                    <div
                      key={cit.id}
                      className="p-2.5 border border-slate-200 rounded-md bg-slate-50/70 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => navigate(`/documents/${cit.documentId}/chunks`)}
                          className="font-medium text-slate-900 hover:underline text-left truncate"
                        >
                          [{cit.citationIndex}] {cit.documentTitle}
                        </button>
                        <StatusText status={cit.validationStatus} />
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {cit.originalFilename} · v{cit.documentVersion} · p.{cit.pageNumber ?? 1} ·{' '}
                        {cit.sectionTitle ?? 'General'}
                      </div>
                      <p className="text-slate-700 leading-relaxed">{cit.sourceExcerpt}</p>
                    </div>
                  ))
                )}
              </div>

              {inspectedMessage.answer.missingInformation.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <div className="font-semibold text-slate-900">Missing Information</div>
                  {inspectedMessage.answer.missingInformation.map((m, i) => (
                    <p key={i} className="text-slate-600">{m}</p>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                <ModeLabel mode={inspectedMessage.answer.executionMode} />
                <button
                  type="button"
                  onClick={() => navigate('/observability/traces')}
                  className="font-medium text-slate-800 hover:underline"
                >
                  Open Full 8-Stage Trace
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
