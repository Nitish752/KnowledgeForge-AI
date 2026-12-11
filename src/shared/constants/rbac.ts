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

export interface PipelineStageCatalogEntry {
  stageNumber: number;
  phase: 'WRITE_INGESTION' | 'READ_RAG_QUERY' | 'OBSERVABILITY_IMPROVEMENT';
  name: string;
  module: string;
  mode: 'REAL_IMPLEMENTATION' | 'SIMULATED' | 'HYBRID' | 'INTEGRATION_REQUIRED';
  description: string;
}

export const RAG_17_STAGE_PIPELINE: PipelineStageCatalogEntry[] = [
  { stageNumber: 1, phase: 'WRITE_INGESTION', name: 'Document Ingestion', module: 'IngestionService', mode: 'REAL_IMPLEMENTATION', description: 'MIME/extension/size validation, filename sanitization, SHA-256 checksum & duplicate detection.' },
  { stageNumber: 2, phase: 'WRITE_INGESTION', name: 'Parsing & Extraction', module: 'DocumentParserRegistry / UnconfiguredOcrAdapter', mode: 'HYBRID', description: 'Real parsers for TXT/MD/CSV/JSON/HTML/DOCX/text-PDF; scanned PDFs fail explicitly with OCR_INTEGRATION_REQUIRED.' },
  { stageNumber: 3, phase: 'WRITE_INGESTION', name: 'Normalization', module: 'IngestionService + PromptInjectionGuard', mode: 'REAL_IMPLEMENTATION', description: 'Unicode NFC, whitespace cleanup, heading extraction, and indirect prompt-injection risk flagging.' },
  { stageNumber: 4, phase: 'WRITE_INGESTION', name: 'Chunking', module: 'ChunkingEngine', mode: 'REAL_IMPLEMENTATION', description: '7 configurable strategies with table preservation, min-size merging, offsets, and SHA-256 chunk dedup.' },
  { stageNumber: 5, phase: 'WRITE_INGESTION', name: 'Embedding', module: 'IEmbeddingProvider (DemoDeterministicEmbeddingProvider)', mode: 'SIMULATED', description: '128-dim deterministic lexical/subword feature projection with dimension compatibility guard.' },
  { stageNumber: 6, phase: 'WRITE_INGESTION', name: 'Indexing', module: 'IVectorStore (DemoInMemoryVectorStore) + Repo', mode: 'HYBRID', description: 'Upserts vectors and lexical chunks with mandatory tenant/workspace/collection/ACL metadata.' },
  { stageNumber: 7, phase: 'READ_RAG_QUERY', name: 'Query Understanding & Normalization', module: 'RagPipelineService + RetrievalService', mode: 'REAL_IMPLEMENTATION', description: 'Zod validation, Unicode NFC normalization, tokenization, and query category classification.' },
  { stageNumber: 8, phase: 'READ_RAG_QUERY', name: 'Permission Checking (Pre-Retrieval)', module: 'AuthorizationService', mode: 'REAL_IMPLEMENTATION', description: 'Server-side TenantContext + Workspace + Collection ACL + Document ACL scope resolution before search.' },
  { stageNumber: 9, phase: 'READ_RAG_QUERY', name: 'Hybrid Retrieval', module: 'RetrievalService (BM25 + Vector + RRF/Weighted)', mode: 'HYBRID', description: 'Authorized-only BM25 (real) + 128d cosine vector search (simulated) fused via RRF or weighted blend.' },
  { stageNumber: 10, phase: 'READ_RAG_QUERY', name: 'Reranking', module: 'IRerankerProvider (DemoDeterministicReranker)', mode: 'SIMULATED', description: 'Multi-signal cross-encoder simulator emitting initialRank, finalRank, rankDelta, and latency.' },
  { stageNumber: 11, phase: 'READ_RAG_QUERY', name: 'Context Engineering', module: 'ContextEngineer', mode: 'REAL_IMPLEMENTATION', description: 'Relevance floor, Jaccard dedup, source diversity cap, token budget, injection sanitization, conflict detection, ordering.' },
  { stageNumber: 12, phase: 'READ_RAG_QUERY', name: 'Grounded Generation', module: 'IGenerationProvider (DemoGroundedGenerator)', mode: 'SIMULATED', description: 'Extractive grounded synthesis separating direct evidence, inferences, conflicts, or strict INSUFFICIENT_EVIDENCE abstention.' },
  { stageNumber: 13, phase: 'READ_RAG_QUERY', name: 'Citation Validation', module: 'CitationValidator', mode: 'REAL_IMPLEMENTATION', description: 'Post-generation server check verifying doc/chunk existence, tenant match, caller read ACL, and context membership.' },
  { stageNumber: 14, phase: 'READ_RAG_QUERY', name: 'User Response & Trace Persistence', module: 'RagPipelineService', mode: 'REAL_IMPLEMENTATION', description: 'Persists Message, RetrievalTrace, ContextSnapshot, GeneratedAnswer, and Validated Citations.' },
  { stageNumber: 15, phase: 'OBSERVABILITY_IMPROVEMENT', name: 'User Feedback', module: 'POST /api/v1/feedback', mode: 'REAL_IMPLEMENTATION', description: 'Trace-linked feedback submission with caller trace-read authorization guard.' },
  { stageNumber: 16, phase: 'OBSERVABILITY_IMPROVEMENT', name: 'Evaluation', module: 'EvaluationService', mode: 'REAL_IMPLEMENTATION', description: 'Versioned benchmark execution measuring Recall@K, Precision@K, MRR, MAP, nDCG@K, faithfulness, citations, and abstention.' },
  { stageNumber: 17, phase: 'OBSERVABILITY_IMPROVEMENT', name: 'Continuous Improvement', module: 'Feedback Governance + RetrievalConfig Versioning', mode: 'REAL_IMPLEMENTATION', description: '6-stage feedback triage workflow (NEW → VERIFIED), versioned retrieval configs, and re-evaluation.' },
];
