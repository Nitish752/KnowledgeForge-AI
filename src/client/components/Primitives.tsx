import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import {
  AnswerStatus,
  DocumentStatus,
  ExecutionMode,
  ProcessingStageStatus,
  type TraceStageRecord,
} from '../../shared/types/domain.ts';

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Unexpected rendering error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-8 max-w-2xl mx-auto mt-12 bg-white border border-slate-200 rounded-lg">
          <h2 className="text-lg font-semibold text-slate-900">View Encountered an Error</h2>
          <p className="mt-2 text-sm text-slate-600">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="mt-4 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
          >
            Retry View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const MODE_LABELS: Record<ExecutionMode, { text: string; tone: string }> = {
  [ExecutionMode.REAL_IMPLEMENTATION]: {
    text: 'Real Implementation',
    tone: 'text-emerald-700',
  },
  [ExecutionMode.DEMO_MODE]: {
    text: 'Demo Mode',
    tone: 'text-amber-700',
  },
  [ExecutionMode.SIMULATED_EMBEDDINGS]: {
    text: 'Simulated Embeddings (Demo Only)',
    tone: 'text-amber-700',
  },
  [ExecutionMode.SIMULATED_RETRIEVAL]: {
    text: 'Simulated Vector Retrieval',
    tone: 'text-amber-700',
  },
  [ExecutionMode.SIMULATED_RERANKING]: {
    text: 'Simulated Reranking',
    tone: 'text-amber-700',
  },
  [ExecutionMode.SIMULATED_GENERATION]: {
    text: 'Simulated Generation',
    tone: 'text-amber-700',
  },
  [ExecutionMode.INTEGRATION_REQUIRED]: {
    text: 'Integration Required',
    tone: 'text-slate-600',
  },
  [ExecutionMode.NOT_EVALUATED]: {
    text: 'Not Evaluated',
    tone: 'text-slate-500',
  },
};

/**
 * Unboxed typographic execution mode label (follows zero-pill discipline).
 */
export function ModeLabel({ mode, className = '' }: { mode: ExecutionMode; className?: string }) {
  const info = MODE_LABELS[mode] ?? { text: mode, tone: 'text-slate-600' };
  return (
    <span className={`font-mono text-xs font-medium whitespace-nowrap ${info.tone} ${className}`}>
      {info.text}
    </span>
  );
}

export function StatusText({ status }: { status: string }) {
  const upper = status.toUpperCase();
  let tone = 'text-slate-600';
  if (
    upper === DocumentStatus.READY ||
    upper === 'COMPLETED' ||
    upper === 'HEALTHY' ||
    upper === AnswerStatus.EVIDENCE_BACKED ||
    upper === 'VALID' ||
    upper === 'SUCCESS' ||
    upper === 'VERIFIED' ||
    upper === 'ACTIVE_DEMO'
  ) {
    tone = 'text-emerald-700';
  } else if (
    upper === DocumentStatus.FAILED ||
    upper === 'DENIED' ||
    upper === 'FAILURE' ||
    upper.startsWith('REJECTED')
  ) {
    tone = 'text-rose-700';
  } else if (
    upper === AnswerStatus.INSUFFICIENT_EVIDENCE ||
    upper === 'ABSTAINED' ||
    upper === 'REINDEX_REQUIRED' ||
    upper === 'DEGRADED' ||
    upper === 'RUNNING' ||
    upper === 'PROCESSING'
  ) {
    tone = 'text-amber-700';
  }

  return (
    <span className={`font-mono text-xs font-medium whitespace-nowrap ${tone}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  mode,
  actions,
}: {
  title: string;
  subtitle: string;
  mode?: ExecutionMode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between pb-5 border-b border-slate-200">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {mode && (
            <>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <ModeLabel mode={mode} />
            </>
          )}
        </div>
        <p className="mt-1 text-sm text-slate-600 max-w-3xl">{subtitle}</p>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center bg-white border border-slate-200 rounded-lg">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingState({ label = 'Loading workspace data...' }: { label?: string }) {
  return (
    <div className="py-12 px-6 bg-white border border-slate-200 rounded-lg text-sm text-slate-500">
      {label}
    </div>
  );
}

export function ErrorBanner({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-4 p-4 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-900"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-medium text-rose-700 hover:underline shrink-0"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

const LIFECYCLE_ORDER: DocumentStatus[] = [
  DocumentStatus.UPLOADED,
  DocumentStatus.VALIDATING,
  DocumentStatus.PARSING,
  DocumentStatus.NORMALIZING,
  DocumentStatus.CHUNKING,
  DocumentStatus.INDEXING,
  DocumentStatus.READY,
];

export function PipelineStageStrip({
  stages,
}: {
  stages: Array<{ stage: DocumentStatus; status: ProcessingStageStatus; durationMs: number; errorDetail?: string }>;
}) {
  const map = new Map(stages.map((s) => [s.stage, s]));
  return (
    <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
      {LIFECYCLE_ORDER.map((stage) => {
        const rec = map.get(stage);
        const st = rec?.status ?? ProcessingStageStatus.PENDING;
        const icon =
          st === ProcessingStageStatus.COMPLETED ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          ) : st === ProcessingStageStatus.FAILED ? (
            <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          ) : (
            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          );
        return (
          <div
            key={stage}
            className="p-2.5 border border-slate-200 rounded-md bg-slate-50/70"
            title={rec?.errorDetail ?? stage}
          >
            <div className="flex items-center gap-1.5">
              {icon}
              <span className="font-mono text-[11px] font-medium text-slate-700 truncate">
                {stage}
              </span>
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
              {rec ? `${rec.durationMs}ms` : '—'}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function TraceWaterfall({ stages }: { stages: TraceStageRecord[] }) {
  const total = Math.max(1, stages.reduce((acc, s) => acc + s.durationMs, 0));
  return (
    <div className="space-y-2">
      {stages.map((stage) => {
        const pct = Math.max(4, Math.round((stage.durationMs / total) * 100));
        return (
          <div
            key={stage.stage}
            className="grid grid-cols-12 items-center gap-3 py-2 border-b border-slate-100 last:border-b-0 text-xs"
          >
            <div className="col-span-3 font-mono font-medium text-slate-800 truncate">
              {stage.stage}
            </div>
            <div className="col-span-2">
              <StatusText status={stage.status} />
            </div>
            <div className="col-span-3">
              <ModeLabel mode={stage.executionMode} />
            </div>
            <div className="col-span-3 flex items-center gap-2">
              <div className="w-full h-2 bg-slate-100 rounded-sm overflow-hidden">
                <div
                  className={
                    stage.status === 'FAILED'
                      ? 'h-full bg-rose-600'
                      : stage.status === 'ABSTAINED'
                        ? 'h-full bg-amber-600'
                        : 'h-full bg-slate-800'
                  }
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
            <div className="col-span-1 text-right font-mono tabular-nums text-slate-700">
              {stage.durationMs}ms
            </div>
          </div>
        );
      })}
    </div>
  );
}
