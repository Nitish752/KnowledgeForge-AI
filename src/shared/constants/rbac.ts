import { Role } from '../types/domain.ts';

export type PermissionAction =
  | 'org:create'
  | 'org:manage'
  | 'workspace:create'
  | 'users:manage'
  | 'access:manage'
  | 'providers:manage'
  | 'retrieval_config:write'
  | 'collections:write'
  | 'documents:upload'
  | 'documents:process'
  | 'documents:delete'
  | 'documents:read'
  | 'search:execute'
  | 'chat:execute'
  | 'feedback:submit'
  | 'feedback:triage'
  | 'evaluations:run'
  | 'traces:read_all'
  | 'audit:read';

export const ROLE_HIERARCHY: Record<Role, number> = {
  [Role.SUPER_ADMIN]: 5,
  [Role.ORG_ADMIN]: 4,
  [Role.KNOWLEDGE_MANAGER]: 3,
  [Role.MEMBER]: 2,
  [Role.READ_ONLY]: 1,
};

export const ROLE_PERMISSIONS: Record<Role, PermissionAction[]> = {
  [Role.SUPER_ADMIN]: [
    'org:create',
    'org:manage',
    'workspace:create',
    'users:manage',
    'access:manage',
    'providers:manage',
    'retrieval_config:write',
    'collections:write',
    'documents:upload',
    'documents:process',
    'documents:delete',
    'documents:read',
    'search:execute',
    'chat:execute',
    'feedback:submit',
    'feedback:triage',
    'evaluations:run',
    'traces:read_all',
    'audit:read',
  ],
  [Role.ORG_ADMIN]: [
    'org:manage',
    'workspace:create',
    'users:manage',
    'access:manage',
    'providers:manage',
    'retrieval_config:write',
    'collections:write',
    'documents:upload',
    'documents:process',
    'documents:delete',
    'documents:read',
    'search:execute',
    'chat:execute',
    'feedback:submit',
    'feedback:triage',
    'evaluations:run',
    'traces:read_all',
    'audit:read',
  ],
  [Role.KNOWLEDGE_MANAGER]: [
    'retrieval_config:write',
    'collections:write',
    'documents:upload',
    'documents:process',
    'documents:delete',
    'documents:read',
    'search:execute',
    'chat:execute',
    'feedback:submit',
    'feedback:triage',
    'evaluations:run',
    'traces:read_all',
  ],
  [Role.MEMBER]: [
    'documents:read',
    'search:execute',
    'chat:execute',
    'feedback:submit',
  ],
  [Role.READ_ONLY]: ['documents:read', 'search:execute', 'chat:execute'],
};

export function hasPermission(role: Role, action: PermissionAction): boolean {
  return ROLE_PERMISSIONS[role]?.includes(action) ?? false;
}

export interface MetricDefinition {
  key: string;
  group: 'RETRIEVAL' | 'GENERATION' | 'SYSTEM';
  label: string;
  definition: string;
  formula: string;
  dataSource: string;
  target: number;
  direction: 'HIGHER_IS_BETTER' | 'LOWER_IS_BETTER';
  tolerance: number;
  failureThreshold: number;
  unit: 'RATIO' | 'MS';
  correctiveAction: string;
}

export const EVALUATION_METRIC_CATALOG: MetricDefinition[] = [
  {
    key: 'recallAtK',
    group: 'RETRIEVAL',
    label: 'Recall@K',
    definition: 'Fraction of ground-truth relevant chunks retrieved in top-K candidates.',
    formula: '|Retrieved_K ∩ Relevant| / |Relevant|',
    dataSource: 'EvaluationResult vs EvaluationCase.relevantChunkIds',
    target: 0.85,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.7,
    unit: 'RATIO',
    correctiveAction: 'Inspect chunk size/overlap, tune hybrid lexical/semantic weights, increase Top-K.',
  },
  {
    key: 'precisionAtK',
    group: 'RETRIEVAL',
    label: 'Precision@K',
    definition: 'Fraction of top-K retrieved chunks that match ground-truth relevant chunks.',
    formula: '|Retrieved_K ∩ Relevant| / K',
    dataSource: 'EvaluationResult vs EvaluationCase.relevantChunkIds',
    target: 0.5,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.35,
    unit: 'RATIO',
    correctiveAction: 'Raise similarity threshold, enable reranking, tighten metadata/collection scope.',
  },
  {
    key: 'mrr',
    group: 'RETRIEVAL',
    label: 'MRR',
    definition: 'Mean Reciprocal Rank of the first relevant chunk across evaluated queries.',
    formula: '(1/N) * Σ (1 / rank_first_relevant)',
    dataSource: 'RetrievedChunk final ranks',
    target: 0.8,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.65,
    unit: 'RATIO',
    correctiveAction: 'Tune reranker weighting and heading/section boost signals.',
  },
  {
    key: 'map',
    group: 'RETRIEVAL',
    label: 'MAP',
    definition: 'Mean Average Precision across all relevant chunk positions.',
    formula: '(1/N) * Σ ((1/|Rel|) * Σ Precision@k * rel_k)',
    dataSource: 'RetrievedChunk final ranks',
    target: 0.75,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.6,
    unit: 'RATIO',
    correctiveAction: 'Rebalance RRF constant k and lexical vs semantic fusion weights.',
  },
  {
    key: 'ndcgAtK',
    group: 'RETRIEVAL',
    label: 'nDCG@K',
    definition: 'Normalized Discounted Cumulative Gain measuring ranking quality.',
    formula: 'DCG@K / IDCG@K',
    dataSource: 'RetrievedChunk graded ranks',
    target: 0.8,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.65,
    unit: 'RATIO',
    correctiveAction: 'Audit top-rank ordering in reranker and duplicate suppression.',
  },
  {
    key: 'faithfulness',
    group: 'GENERATION',
    label: 'Faithfulness',
    definition: 'Fraction of answer statements directly grounded in selected context chunks.',
    formula: 'SupportedClaims / TotalClaims',
    dataSource: 'GeneratedAnswer claim-to-context verification (Demo heuristic)',
    target: 0.9,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.8,
    unit: 'RATIO',
    correctiveAction: 'Tighten context grounding rules and raise abstention threshold.',
  },
  {
    key: 'answerRelevance',
    group: 'GENERATION',
    label: 'Answer Relevance',
    definition: 'Coverage of expected evidence concepts in the generated answer.',
    formula: 'MatchedExpectedConcepts / TotalExpectedConcepts',
    dataSource: 'GeneratedAnswer vs EvaluationCase.expectedEvidenceKeywords',
    target: 0.8,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.65,
    unit: 'RATIO',
    correctiveAction: 'Refine context ordering strategy and query category handling.',
  },
  {
    key: 'contextRelevance',
    group: 'GENERATION',
    label: 'Context Relevance',
    definition: 'Fraction of chunks selected into the context window that are relevant.',
    formula: '|ContextChunks ∩ Relevant| / |ContextChunks|',
    dataSource: 'ContextSnapshot.selectedChunkIds',
    target: 0.6,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.45,
    unit: 'RATIO',
    correctiveAction: 'Reduce contextMaxChunks, raise relevance cutoff, improve deduplication.',
  },
  {
    key: 'citationPrecision',
    group: 'GENERATION',
    label: 'Citation Precision',
    definition: 'Fraction of verified citations referencing ground-truth relevant chunks.',
    formula: '|ValidCited ∩ Relevant| / |ValidCited|',
    dataSource: 'Validated Citation[] records',
    target: 0.85,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.7,
    unit: 'RATIO',
    correctiveAction: 'Tighten citation-to-sentence binding and post-generation validator.',
  },
  {
    key: 'citationRecall',
    group: 'GENERATION',
    label: 'Citation Recall',
    definition: 'Fraction of expected relevant sources cited in the answer.',
    formula: '|ValidCited ∩ Relevant| / |Relevant|',
    dataSource: 'Validated Citation[] records',
    target: 0.75,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.6,
    unit: 'RATIO',
    correctiveAction: 'Expand source diversity cap in Context Engineer.',
  },
  {
    key: 'unsupportedClaimRate',
    group: 'GENERATION',
    label: 'Unsupported Claim Rate',
    definition: 'Fraction of statements lacking verified chunk attribution.',
    formula: '1 - Faithfulness',
    dataSource: 'GeneratedAnswer claim audit',
    target: 0.1,
    direction: 'LOWER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.2,
    unit: 'RATIO',
    correctiveAction: 'Reject ungrounded claims and enforce abstention when evidence is sparse.',
  },
  {
    key: 'correctAbstentionRate',
    group: 'GENERATION',
    label: 'Correct Abstention Rate',
    definition: 'Accuracy abstaining on queries with insufficient corpus evidence.',
    formula: 'CorrectAbstentions / TotalAbstentionCases',
    dataSource: 'EvaluationCase (expectAbstention = true)',
    target: 0.95,
    direction: 'HIGHER_IS_BETTER',
    tolerance: 0.05,
    failureThreshold: 0.85,
    unit: 'RATIO',
    correctiveAction: 'Calibrate minimum retrieval relevance threshold for abstention trigger.',
  },
  {
    key: 'p95LatencyMs',
    group: 'SYSTEM',
    label: 'p95 Query Latency (Demo Local)',
    definition: '95th percentile end-to-end RAG pipeline execution time in local demo runtime.',
    formula: 'Percentile_95(RetrievalTrace.totalLatencyMs)',
    dataSource: 'RetrievalTrace timing records',
    target: 500,
    direction: 'LOWER_IS_BETTER',
    tolerance: 150,
    failureThreshold: 1500,
    unit: 'MS',
    correctiveAction: 'Profile lexical/vector scans and cap rerank candidate pool.',
  },
];

export const SUPPORTED_UPLOAD_EXTENSIONS = [
  '.pdf',
  '.txt',
  '.md',
  '.docx',
  '.csv',
  '.json',
  '.html',
] as const;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
