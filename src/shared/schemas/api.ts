import { z } from 'zod';
import {
  AccessLevel,
  ChunkingStrategy,
  ContextOrderingStrategy,
  EvaluationDifficulty,
  FeedbackCategory,
  FeedbackWorkflowStatus,
  FusionStrategy,
  QueryCategory,
  RetrievalMethod,
  Role,
} from '../types/domain.ts';

export const DemoLoginSchema = z.object({
  email: z.string().email(),
  organizationId: z.string().min(1).optional(),
  workspaceId: z.string().min(1).optional(),
});

export const SwitchContextSchema = z.object({
  workspaceId: z.string().min(1),
});

export const CreateOrganizationSchema = z.object({
  name: z.string().min(2).max(120),
  slug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, or hyphens'),
  retentionDays: z.number().int().min(7).max(3650).default(90),
});

export const UpdateOrganizationSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  retentionDays: z.number().int().min(7).max(3650).optional(),
  enforcePromptInjectionDefense: z.boolean().optional(),
  requireVerifiedCitations: z.boolean().optional(),
});

export const CreateWorkspaceSchema = z.object({
  name: z.string().min(2).max(120),
  slug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/),
  description: z.string().max(400).default(''),
});

export const UpsertMembershipSchema = z.object({
  userId: z.string().min(1),
  role: z.nativeEnum(Role),
  workspaceId: z.string().min(1).optional(),
});

export const CreateCollectionSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(500).default(''),
  visibility: z.enum(['WORKSPACE', 'RESTRICTED']).default('WORKSPACE'),
  allowedRoles: z.array(z.nativeEnum(Role)).optional(),
});

export const UpdateCollectionPermissionsSchema = z.object({
  visibility: z.enum(['WORKSPACE', 'RESTRICTED']),
  permissions: z.array(
    z.object({
      principalType: z.enum(['ROLE', 'USER']),
      role: z.nativeEnum(Role).optional(),
      principalId: z.string().optional(),
      accessLevel: z.nativeEnum(AccessLevel),
    }),
  ),
});

export const ChunkingConfigSchema = z.object({
  strategy: z.nativeEnum(ChunkingStrategy).default(ChunkingStrategy.STRUCTURE_AWARE),
  targetChunkSize: z.number().int().min(150).max(4000).default(650),
  maxChunkSize: z.number().int().min(200).max(6000).default(900),
  minChunkSize: z.number().int().min(40).max(500).default(80),
  chunkOverlap: z.number().int().min(0).max(500).default(100),
  tokenEstimation: z.enum(['CHARS_DIV_4', 'WHITESPACE_WORDS']).default('CHARS_DIV_4'),
  separators: z.array(z.string()).default(['\n## ', '\n### ', '\n\n', '\n', '. ', ' ']),
});

export const UploadDocumentSchema = z.object({
  collectionId: z.string().min(1),
  title: z.string().min(1).max(200),
  originalFilename: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(150),
  contentBase64: z.string().optional(),
  contentText: z.string().optional(),
  author: z.string().max(120).default('Enterprise Author'),
  sourceSystem: z.string().max(120).default('Manual Upload'),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  accessScope: z.enum(['INHERIT_COLLECTION', 'RESTRICTED']).default('INHERIT_COLLECTION'),
  allowedRoles: z.array(z.nativeEnum(Role)).default([]),
  autoProcess: z.boolean().default(true),
  chunkingConfig: ChunkingConfigSchema.optional(),
});

export const UpdateDocumentSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  author: z.string().min(1).max(120).optional(),
  sourceSystem: z.string().min(1).max(120).optional(),
  tags: z.array(z.string().min(1).max(40)).max(20).optional(),
  effectiveDate: z.string().max(40).nullable().optional(),
  accessScope: z.enum(['INHERIT_COLLECTION', 'RESTRICTED']).optional(),
  allowedRoles: z.array(z.nativeEnum(Role)).optional(),
});

export const SearchRequestSchema = z.object({
  query: z.string().min(1).max(2000),
  collectionIds: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  retrievalMethod: z.nativeEnum(RetrievalMethod).optional(),
  topK: z.number().int().min(1).max(30).optional(),
  similarityThreshold: z.number().min(0).max(1).optional(),
  keywordWeight: z.number().min(0).max(1).optional(),
  semanticWeight: z.number().min(0).max(1).optional(),
  fusionStrategy: z.nativeEnum(FusionStrategy).optional(),
  rerankEnabled: z.boolean().optional(),
  rerankLimit: z.number().int().min(1).max(20).optional(),
});

export const ChatRequestSchema = z.object({
  conversationId: z.string().optional(),
  query: z.string().min(1).max(2000),
  collectionIds: z.array(z.string()).optional(),
  queryMode: z.enum(['CONCISE', 'DETAILED']).default('CONCISE'),
  tags: z.array(z.string()).optional(),
});

export const CreateFeedbackSchema = z.object({
  traceId: z.string().min(1),
  category: z.nativeEnum(FeedbackCategory),
  comment: z.string().max(1000).default(''),
});

export const UpdateFeedbackWorkflowSchema = z.object({
  workflowStatus: z.nativeEnum(FeedbackWorkflowStatus),
  issueClassification: z.string().max(200).optional(),
  rootCause: z.string().max(600).optional(),
  correctiveAction: z.string().max(600).optional(),
  linkedEvalRunId: z.string().optional(),
});

export const CreateEvaluationDatasetSchema = z.object({
  name: z.string().min(2).max(140),
  version: z.string().min(1).max(30),
  description: z.string().max(500).default(''),
  collectionIds: z.array(z.string()).default([]),
  cases: z
    .array(
      z.object({
        question: z.string().min(3).max(1000),
        expectedAnswer: z.string().min(1).max(2000),
        relevantDocumentIds: z.array(z.string()).default([]),
        relevantChunkIds: z.array(z.string()).default([]),
        expectedEvidenceKeywords: z.array(z.string()).default([]),
        expectAbstention: z.boolean().default(false),
        queryCategory: z.nativeEnum(QueryCategory).default(QueryCategory.FACTUAL_LOOKUP),
        difficulty: z.nativeEnum(EvaluationDifficulty).default(EvaluationDifficulty.MEDIUM),
      }),
    )
    .min(1),
});

export const RunEvaluationSchema = z.object({
  datasetId: z.string().min(1),
});

export const UpdateRetrievalConfigSchema = z.object({
  name: z.string().min(2).max(120),
  retrievalMethod: z.nativeEnum(RetrievalMethod),
  topK: z.number().int().min(1).max(30),
  similarityThreshold: z.number().min(0).max(1),
  keywordWeight: z.number().min(0).max(1),
  semanticWeight: z.number().min(0).max(1),
  fusionStrategy: z.nativeEnum(FusionStrategy),
  rrfK: z.number().int().min(1).max(200),
  rerankEnabled: z.boolean(),
  rerankLimit: z.number().int().min(1).max(20),
  contextMaxTokens: z.number().int().min(200).max(8000),
  contextMaxChunks: z.number().int().min(1).max(15),
  sourceDiversityMaxPerDoc: z.number().int().min(1).max(10),
  duplicateThreshold: z.number().min(0.3).max(0.99),
  orderingStrategy: z.nativeEnum(ContextOrderingStrategy),
  abstentionThreshold: z.number().min(0).max(1),
  changeSummary: z.string().min(3).max(300),
});

export const EmbeddingCompatibilityCheckSchema = z.object({
  targetModelName: z.string().min(2).max(120),
  targetDimensions: z.number().int().min(32).max(4096),
});
