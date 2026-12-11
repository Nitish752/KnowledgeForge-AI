import crypto from 'node:crypto';
import express, { type Express } from 'express';
import { EVALUATION_METRIC_CATALOG, RAG_17_STAGE_PIPELINE, ROLE_PERMISSIONS } from '../shared/constants/rbac.ts';
import {
  ChunkingConfigSchema,
  CreateCollectionSchema,
  CreateEvaluationDatasetSchema,
  CreateFeedbackSchema,
  CreateOrganizationSchema,
  CreateWorkspaceSchema,
  DemoLoginSchema,
  EmbeddingCompatibilityCheckSchema,
  RunEvaluationSchema,
  SearchRequestSchema,
  SwitchContextSchema,
  UpdateCollectionPermissionsSchema,
  UpdateDocumentSchema,
  UpdateFeedbackWorkflowSchema,
  UpdateOrganizationSchema,
  UpdateRetrievalConfigSchema,
  UploadDocumentSchema,
  UpsertMembershipSchema,
  ChatRequestSchema,
} from '../shared/schemas/api.ts';
import {
  AccessLevel,
  ContextOrderingStrategy,
  ExecutionMode,
  FeedbackWorkflowStatus,
  FusionStrategy,
  IndexHealthStatus,
  RetrievalMethod,
  Role,
} from '../shared/types/domain.ts';
import { DemoDeterministicEmbeddingProvider } from './adapters/embeddings/embeddingProvider.ts';
import { DemoGroundedGenerator } from './adapters/generation/generationProvider.ts';
import { DemoDeterministicReranker } from './adapters/rerankers/rerankerProvider.ts';
import { DemoInMemoryVectorStore } from './adapters/vector/vectorStore.ts';
import {
  attachRequestId,
  createAuthMiddleware,
  createRateLimitMiddleware,
  errorHandler,
  InMemorySlidingWindowRateLimiter,
  requirePermission,
  sendError,
  sendSuccess,
} from './middleware/authMiddleware.ts';
import { DemoRepository } from './repositories/demoRepository.ts';
import { EvaluationService } from './services/evaluation/evaluationService.ts';
import { DEFAULT_CHUNKING_CONFIG } from './services/ingestion/chunkingEngine.ts';
import { IngestionService } from './services/ingestion/ingestionService.ts';
import { RagPipelineService } from './services/ragPipelineService.ts';
import { RetrievalService } from './services/retrieval/retrievalService.ts';
import { DemoAuthService } from './services/security/authService.ts';
import { AuthorizationService } from './services/security/authorizationService.ts';
import { DEMO_PERSONAS, seedDemoEnvironment } from './seed/seedDemoData.ts';

export interface ServerContainer {
  app: Express;
  repo: DemoRepository;
  authService: DemoAuthService;
  authz: AuthorizationService;
  embedder: DemoDeterministicEmbeddingProvider;
  vectorStore: DemoInMemoryVectorStore;
  reranker: DemoDeterministicReranker;
  generator: DemoGroundedGenerator;
  ingestion: IngestionService;
  retrieval: RetrievalService;
  ragPipeline: RagPipelineService;
  evaluation: EvaluationService;
  ready: Promise<void>;
}

export function createServerApp(): ServerContainer {
  const repo = new DemoRepository();
  const authService = new DemoAuthService(repo);
  const authz = new AuthorizationService(repo);
  const embedder = new DemoDeterministicEmbeddingProvider();
  const vectorStore = new DemoInMemoryVectorStore();
  const reranker = new DemoDeterministicReranker();
  const generator = new DemoGroundedGenerator();
  const ingestion = new IngestionService(repo, authz, embedder, vectorStore);
  const retrieval = new RetrievalService(repo, authz, embedder, vectorStore, reranker);
  const ragPipeline = new RagPipelineService(repo, authz, retrieval, generator);
  const evaluation = new EvaluationService(repo, authz, ragPipeline);
  const rateLimiter = new InMemorySlidingWindowRateLimiter();

  const ready = seedDemoEnvironment(repo, authz, ingestion);

  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.use(attachRequestId);

  // Wait for deterministic seed before serving API requests
  app.use('/api', async (_req, _res, next) => {
    await ready;
    next();
  });

  const api = express.Router();
  const authenticate = createAuthMiddleware(authService);

  // Security helper (SEC-03, SEC-04): verifies caller is authorized to inspect a trace
  // and currently holds READ permissions for all non-deleted documents/collections referenced by it.
  const canReadTrace = (ctx: import('../shared/types/domain.ts').TenantContext, trace: import('../shared/types/domain.ts').RetrievalTrace): boolean => {
    if (trace.organizationId !== ctx.organizationId) return false;
    if (ctx.role === Role.SUPER_ADMIN || ctx.role === Role.ORG_ADMIN) return true;

    const isOwner = trace.userId === ctx.userId;
    if (!isOwner && ctx.role !== Role.KNOWLEDGE_MANAGER) {
      return false;
    }

    // Verify caller still has READ access to every referenced document in retrievedChunks and citations
    const referencedDocIds = new Set<string>();
    for (const rc of repo.listRetrievedChunks(ctx.organizationId, trace.id)) {
      referencedDocIds.add(rc.documentId);
    }
    for (const cit of repo.listCitations(ctx.organizationId, trace.id)) {
      referencedDocIds.add(cit.documentId);
    }
    for (const docId of referencedDocIds) {
      const doc = repo.getDocument(ctx.organizationId, docId);
      if (doc && !authz.canReadDocument(ctx, doc)) {
        return false;
      }
    }
    // Also verify caller currently has READ access to collections authorized in the trace
    for (const colId of trace.authorizedCollectionIds) {
      const col = repo.getCollection(ctx.organizationId, colId);
      if (col && col.visibility === 'RESTRICTED' && !authz.canAccessCollection(ctx, col, AccessLevel.READ)) {
        return false;
      }
    }
    return true;
  };

  // =========================================================================
  // PUBLIC DEMO HEALTH & AUTH ROUTES (UD-03)
  // =========================================================================
  api.get('/health', (req, res) => {
    sendSuccess(req, res, {
      status: 'HEALTHY',
      product: 'KnowledgeForge AI',
      environment: 'GOOGLE_AI_STUDIO_DEMO',
      persistenceMode: repo.persistenceMode,
      vectorStore: vectorStore.getHealth(),
      embeddingProvider: embedder.getMetadata(),
      pipelineStagesCount: RAG_17_STAGE_PIPELINE.length,
      pipeline17Stages: RAG_17_STAGE_PIPELINE,
      externalIntegrations: {
        ocr: ExecutionMode.INTEGRATION_REQUIRED,
        productionDatabase: ExecutionMode.INTEGRATION_REQUIRED,
        langfuseTracing: ExecutionMode.INTEGRATION_REQUIRED,
        openTelemetry: ExecutionMode.INTEGRATION_REQUIRED,
        ssoSamlScim: ExecutionMode.INTEGRATION_REQUIRED,
      },
    }, ExecutionMode.DEMO_MODE);
  });

  api.get('/auth/personas', (req, res) => {
    sendSuccess(
      req,
      res,
      {
        authMode: 'DEMO_AUTHENTICATION',
        disclaimer:
          'Demo authentication uses server-issued HMAC-signed in-memory Bearer tokens for role & tenant verification. Not a production identity provider.',
        personas: DEMO_PERSONAS,
      },
      ExecutionMode.DEMO_MODE,
    );
  });

  api.post('/auth/session', (req, res, next) => {
    try {
      const body = DemoLoginSchema.parse(req.body);
      const { token, context } = authService.createDemoSession(body);
      const org = repo.getOrganization(context.organizationId);
      const workspaces = repo.listWorkspaces(context.organizationId);
      authz.logAudit(context, {
        action: 'DEMO_SESSION_CREATED',
        resourceType: 'Session',
        resourceId: context.userId,
        outcome: 'SUCCESS',
        metadata: { role: context.role, authMode: 'DEMO_AUTHENTICATION' },
      });
      sendSuccess(
        req,
        res,
        {
          token,
          authMode: 'DEMO_AUTHENTICATION',
          context,
          permissions: ROLE_PERMISSIONS[context.role],
          organization: org,
          workspaces,
        },
        ExecutionMode.DEMO_MODE,
      );
    } catch (err) {
      next(err);
    }
  });

  api.post('/auth/logout', authenticate, (req, res) => {
    if (req.authToken) authService.revokeToken(req.authToken);
    sendSuccess(req, res, { loggedOut: true });
  });

  api.get('/auth/me', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const org = repo.getOrganization(ctx.organizationId);
    const workspaces = repo.listWorkspaces(ctx.organizationId);
    const organizations = repo.listOrganizationsForUser(ctx.userId, ctx.role === Role.SUPER_ADMIN);
    sendSuccess(req, res, {
      authMode: 'DEMO_AUTHENTICATION',
      context: ctx,
      permissions: ROLE_PERMISSIONS[ctx.role],
      organization: org,
      organizations,
      workspaces,
    });
  });

  api.post('/auth/switch-workspace', authenticate, (req, res, next) => {
    try {
      const { workspaceId } = SwitchContextSchema.parse(req.body);
      const updated = authService.switchWorkspace(req.authToken!, workspaceId);
      if (!updated) {
        sendError(req, res, 404, 'WORKSPACE_NOT_FOUND', 'Workspace not found in active organization.');
        return;
      }
      sendSuccess(req, res, {
        context: updated,
        permissions: ROLE_PERMISSIONS[updated.role],
      });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // ORGANIZATIONS & WORKSPACES (Module A)
  // =========================================================================
  api.get('/organizations', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const orgs = repo.listOrganizationsForUser(ctx.userId, ctx.role === Role.SUPER_ADMIN);
    sendSuccess(req, res, { organizations: orgs });
  });

  api.post(
    '/organizations',
    authenticate,
    requirePermission('org:create', authz),
    (req, res, next) => {
      try {
        const body = CreateOrganizationSchema.parse(req.body);
        const now = new Date().toISOString();
        const orgId = `org_${crypto.randomUUID().slice(0, 10)}`;
        const wsId = `ws_${crypto.randomUUID().slice(0, 10)}`;

        const org = repo.createOrganization({
          id: orgId,
          name: body.name,
          slug: body.slug,
          plan: 'ENTERPRISE_DEMO',
          status: 'ACTIVE',
          retentionDays: body.retentionDays,
          settings: {
            enforcePromptInjectionDefense: true,
            requireVerifiedCitations: true,
            allowDemoPersonaSwitch: true,
            ssoStatus: ExecutionMode.INTEGRATION_REQUIRED,
          },
          createdAt: now,
          updatedAt: now,
        });

        repo.createWorkspace({
          id: wsId,
          organizationId: orgId,
          name: 'Default Workspace',
          slug: 'default',
          description: `Primary workspace for ${body.name}`,
          defaultRetrievalConfigId: null,
          status: 'ACTIVE',
          createdAt: now,
          updatedAt: now,
        });

        repo.addRetrievalConfig({
          id: `rcfg_${crypto.randomUUID().slice(0, 8)}`,
          organizationId: orgId,
          workspaceId: wsId,
          versionNumber: 1,
          name: 'Default Hybrid RRF',
          retrievalMethod: RetrievalMethod.HYBRID,
          topK: 8,
          similarityThreshold: 0.18,
          keywordWeight: 0.55,
          semanticWeight: 0.45,
          fusionStrategy: FusionStrategy.RRF,
          rrfK: 60,
          rerankEnabled: true,
          rerankLimit: 6,
          contextMaxTokens: 1600,
          contextMaxChunks: 5,
          sourceDiversityMaxPerDoc: 3,
          duplicateThreshold: 0.82,
          orderingStrategy: ContextOrderingStrategy.RELEVANCE_DESC,
          abstentionThreshold: 0.24,
          changeSummary: 'Auto-created default workspace retrieval config.',
          createdByUserId: req.tenantContext!.userId,
          isActive: true,
          createdAt: now,
        });

        authz.logAudit(req.tenantContext!, {
          action: 'ORGANIZATION_CREATED',
          resourceType: 'Organization',
          resourceId: orgId,
          outcome: 'SUCCESS',
          metadata: { slug: body.slug },
        });

        sendSuccess(req, res, { organization: org }, ExecutionMode.REAL_IMPLEMENTATION, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  api.patch(
    '/organizations/:id',
    authenticate,
    requirePermission('org:manage', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        if (req.params.id !== ctx.organizationId && ctx.role !== Role.SUPER_ADMIN) {
          sendError(req, res, 403, 'FORBIDDEN_TENANT_SCOPE', 'Cannot modify another organization.');
          return;
        }
        const body = UpdateOrganizationSchema.parse(req.body);
        const updated = repo.updateOrganization(req.params.id, (o) => ({
          ...o,
          name: body.name ?? o.name,
          retentionDays: body.retentionDays ?? o.retentionDays,
          settings: {
            ...o.settings,
            enforcePromptInjectionDefense:
              body.enforcePromptInjectionDefense ?? o.settings.enforcePromptInjectionDefense,
            requireVerifiedCitations:
              body.requireVerifiedCitations ?? o.settings.requireVerifiedCitations,
          },
          updatedAt: new Date().toISOString(),
        }));
        if (!updated) {
          sendError(req, res, 404, 'ORG_NOT_FOUND', 'Organization not found.');
          return;
        }
        authz.logAudit(ctx, {
          action: 'ORGANIZATION_UPDATED',
          resourceType: 'Organization',
          resourceId: updated.id,
          outcome: 'SUCCESS',
          metadata: { retentionDays: updated.retentionDays },
        });
        sendSuccess(req, res, { organization: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  api.get('/workspaces', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const workspaces = repo.listWorkspaces(ctx.organizationId);
    sendSuccess(req, res, { workspaces });
  });

  api.post(
    '/workspaces',
    authenticate,
    requirePermission('workspace:create', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = CreateWorkspaceSchema.parse(req.body);
        const now = new Date().toISOString();
        const wsId = `ws_${crypto.randomUUID().slice(0, 10)}`;
        const rcfgId = `rcfg_${crypto.randomUUID().slice(0, 8)}`;

        const ws = repo.createWorkspace({
          id: wsId,
          organizationId: ctx.organizationId,
          name: body.name,
          slug: body.slug,
          description: body.description,
          defaultRetrievalConfigId: rcfgId,
          status: 'ACTIVE',
          createdAt: now,
          updatedAt: now,
        });

        repo.addRetrievalConfig({
          id: rcfgId,
          organizationId: ctx.organizationId,
          workspaceId: wsId,
          versionNumber: 1,
          name: 'Workspace Hybrid RRF Default',
          retrievalMethod: RetrievalMethod.HYBRID,
          topK: 8,
          similarityThreshold: 0.18,
          keywordWeight: 0.55,
          semanticWeight: 0.45,
          fusionStrategy: FusionStrategy.RRF,
          rrfK: 60,
          rerankEnabled: true,
          rerankLimit: 6,
          contextMaxTokens: 1600,
          contextMaxChunks: 5,
          sourceDiversityMaxPerDoc: 3,
          duplicateThreshold: 0.82,
          orderingStrategy: ContextOrderingStrategy.RELEVANCE_DESC,
          abstentionThreshold: 0.24,
          changeSummary: 'Workspace initial configuration.',
          createdByUserId: ctx.userId,
          isActive: true,
          createdAt: now,
        });

        authz.logAudit(ctx, {
          action: 'WORKSPACE_CREATED',
          resourceType: 'Workspace',
          resourceId: wsId,
          outcome: 'SUCCESS',
          metadata: { name: body.name },
        });
        sendSuccess(req, res, { workspace: ws }, ExecutionMode.REAL_IMPLEMENTATION, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  // Dashboard Summary (Real computed counts only — never fabricated)
  api.get('/dashboard/summary', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const collections = repo
      .listCollections(ctx.organizationId, ctx.workspaceId)
      .filter((c) => authz.canAccessCollection(ctx, c, AccessLevel.READ));
    const authorizedColIds = new Set(collections.map((c) => c.id));
    const documents = repo
      .listDocuments(ctx.organizationId, ctx.workspaceId)
      .filter((d) => authorizedColIds.has(d.collectionId) && authz.canReadDocument(ctx, d));
    // SEC-01: Filter processing jobs by workspace and document read ACL
    const jobs = repo
      .listProcessingJobs(ctx.organizationId)
      .filter((job) => {
        if (job.workspaceId !== ctx.workspaceId) return false;
        const doc = repo.getDocument(ctx.organizationId, job.documentId);
        return Boolean(doc && authz.canReadDocument(ctx, doc));
      })
      .slice(0, 10);
    // SEC-04: Filter traces via canReadTrace so restricted sources never leak
    const traces = repo
      .listTraces(ctx.organizationId, ctx.workspaceId)
      .filter((t) => canReadTrace(ctx, t));
    const evalRuns = repo
      .listEvaluationRuns(ctx.organizationId)
      .filter((r) => r.workspaceId === ctx.workspaceId);
    const latestRun = evalRuns[0] ?? null;
    // SEC-06: Scope feedback counts to caller unless caller has feedback:triage
    const canTriageFeedback = ROLE_PERMISSIONS[ctx.role].includes('feedback:triage');
    const feedback = repo
      .listFeedback(ctx.organizationId, ctx.workspaceId)
      .filter((f) => canTriageFeedback || f.userId === ctx.userId);
    const auditEvents =
      ctx.role === Role.SUPER_ADMIN || ctx.role === Role.ORG_ADMIN
        ? repo.listAuditEvents(ctx.organizationId).slice(0, 10)
        : [];

    sendSuccess(req, res, {
      organization: repo.getOrganization(ctx.organizationId),
      workspace: repo.getWorkspace(ctx.organizationId, ctx.workspaceId),
      workspaces: repo.listWorkspaces(ctx.organizationId),
      counts: {
        collections: collections.length,
        documentsTotal: documents.length,
        documentsReady: documents.filter((d) => d.status === 'READY').length,
        documentsFailed: documents.filter((d) => d.status === 'FAILED').length,
        documentsFlaggedInjection: documents.filter((d) => d.promptInjectionFlags.length > 0).length,
        totalChunks: collections.reduce((acc, c) => acc + c.chunkCount, 0),
        tracesCount: traces.length,
        feedbackOpenCount: feedback.filter((f) => f.workflowStatus !== FeedbackWorkflowStatus.VERIFIED).length,
      },
      latestEvaluationRun: latestRun,
      evaluationStatus: latestRun ? latestRun.status : ExecutionMode.NOT_EVALUATED,
      recentJobs: jobs,
      recentTraces: traces.slice(0, 8),
      recentAuditEvents: auditEvents,
      vectorHealth: vectorStore.getHealth(),
    });
  });

  // =========================================================================
  // USERS & RBAC (Module A + N)
  // =========================================================================
  api.get('/users', authenticate, requirePermission('users:manage', authz), (req, res) => {
    const ctx = req.tenantContext!;
    const memberships = repo.listOrgMemberships(ctx.organizationId);
    const members = memberships
      .map((m) => {
        const user = repo.getUserById(m.userId);
        const wsMem = repo.getWorkspaceMembership(ctx.organizationId, ctx.workspaceId, m.userId);
        return user
          ? {
              user,
              orgRole: m.role,
              workspaceRole: wsMem?.role ?? m.role,
              joinedAt: m.joinedAt,
            }
          : null;
      })
      .filter(Boolean);
    sendSuccess(req, res, { members, rolePermissions: ROLE_PERMISSIONS });
  });

  api.post(
    '/users/memberships',
    authenticate,
    requirePermission('users:manage', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = UpsertMembershipSchema.parse(req.body);
        const targetUser = repo.getUserById(body.userId);
        if (!targetUser) {
          sendError(req, res, 404, 'USER_NOT_FOUND', 'Target user not found.');
          return;
        }
        // SEC-02: Prevent role escalation to SUPER_ADMIN by non-SUPER_ADMIN callers
        if (body.role === Role.SUPER_ADMIN && ctx.role !== Role.SUPER_ADMIN) {
          authz.logAudit(ctx, {
            action: 'ROLE_ESCALATION_BLOCKED',
            resourceType: 'OrganizationMembership',
            resourceId: body.userId,
            outcome: 'DENIED',
            metadata: { attemptedRole: body.role },
          });
          sendError(
            req,
            res,
            403,
            'FORBIDDEN_ROLE_ESCALATION',
            'Only a Super Admin can assign the SUPER_ADMIN role.',
          );
          return;
        }
        // SEC-02: Non-SUPER_ADMIN cannot modify users outside their organization or alter an existing SUPER_ADMIN
        const existingOrgMem = repo.getOrgMembership(ctx.organizationId, body.userId);
        if (ctx.role !== Role.SUPER_ADMIN) {
          if (!existingOrgMem) {
            sendError(req, res, 404, 'USER_NOT_FOUND', 'Target user does not belong to active organization.');
            return;
          }
          if (existingOrgMem.role === Role.SUPER_ADMIN) {
            sendError(
              req,
              res,
              403,
              'FORBIDDEN_ROLE_ESCALATION',
              'Cannot modify membership of a Super Admin.',
            );
            return;
          }
        }
        if (body.workspaceId) {
          const ws = repo.getWorkspace(ctx.organizationId, body.workspaceId);
          if (!ws) {
            sendError(req, res, 404, 'WORKSPACE_NOT_FOUND', 'Workspace not found in active organization.');
            return;
          }
        }
        const now = new Date().toISOString();
        const orgMem = repo.upsertOrgMembership({
          id: `mem_${ctx.organizationId}_${body.userId}`,
          organizationId: ctx.organizationId,
          userId: body.userId,
          role: body.role,
          joinedAt: now,
        });
        if (body.workspaceId) {
          repo.upsertWorkspaceMembership({
            id: `wmem_${body.workspaceId}_${body.userId}`,
            organizationId: ctx.organizationId,
            workspaceId: body.workspaceId,
            userId: body.userId,
            role: body.role,
            joinedAt: now,
          });
        }
        authz.logAudit(ctx, {
          action: 'ROLE_MEMBERSHIP_UPDATED',
          resourceType: 'OrganizationMembership',
          resourceId: body.userId,
          outcome: 'SUCCESS',
          metadata: { newRole: body.role },
        });
        sendSuccess(req, res, { membership: orgMem });
      } catch (err) {
        next(err);
      }
    },
  );

  // =========================================================================
  // KNOWLEDGE COLLECTIONS & ACLs (Module M + N)
  // =========================================================================
  api.get('/collections', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const allInWs = repo.listCollections(ctx.organizationId, ctx.workspaceId);
    const includeRestrictedMeta =
      ctx.role === Role.SUPER_ADMIN || ctx.role === Role.ORG_ADMIN;

    const visible = allInWs
      .filter((col) => includeRestrictedMeta || authz.canAccessCollection(ctx, col, AccessLevel.READ))
      .map((col) => ({
        ...col,
        accessLevel: authz.getCollectionAccessLevel(ctx, col),
        permissions: repo.listCollectionPermissions(ctx.organizationId, col.id),
        vectorIndex: repo.getVectorIndex(ctx.organizationId, col.id) ?? null,
      }));
    sendSuccess(req, res, { collections: visible });
  });

  api.post(
    '/collections',
    authenticate,
    requirePermission('collections:write', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = CreateCollectionSchema.parse(req.body);
        const now = new Date().toISOString();
        const colId = `col_${crypto.randomUUID().slice(0, 10)}`;
        const embMeta = embedder.getMetadata();

        const col = repo.upsertCollection({
          id: colId,
          organizationId: ctx.organizationId,
          workspaceId: ctx.workspaceId,
          name: body.name,
          description: body.description,
          visibility: body.visibility,
          embeddingModelId: embMeta.modelName,
          vectorDimensions: embMeta.dimensions,
          indexStatus: 'EMPTY',
          documentCount: 0,
          chunkCount: 0,
          createdAt: now,
          updatedAt: now,
        });

        repo.upsertVectorIndex({
          id: `vidx_${colId}`,
          organizationId: ctx.organizationId,
          collectionId: colId,
          adapterType: 'DEMO_MEMORY',
          executionMode: ExecutionMode.SIMULATED_RETRIEVAL,
          embeddingModel: embMeta.modelName,
          dimensions: embMeta.dimensions,
          vectorCount: 0,
          healthStatus: IndexHealthStatus.HEALTHY,
          lastIndexedAt: null,
        });

        if (body.visibility === 'RESTRICTED' && body.allowedRoles) {
          repo.replaceCollectionPermissions(
            ctx.organizationId,
            colId,
            body.allowedRoles.map((role) => ({
              id: `perm_${crypto.randomUUID().slice(0, 8)}`,
              organizationId: ctx.organizationId,
              collectionId: colId,
              principalType: 'ROLE',
              role,
              accessLevel: role === Role.KNOWLEDGE_MANAGER ? AccessLevel.WRITE : AccessLevel.READ,
              createdAt: now,
            })),
          );
        }

        authz.logAudit(ctx, {
          action: 'COLLECTION_CREATED',
          resourceType: 'KnowledgeCollection',
          resourceId: colId,
          outcome: 'SUCCESS',
          metadata: { name: body.name, visibility: body.visibility },
        });
        sendSuccess(req, res, { collection: col }, ExecutionMode.REAL_IMPLEMENTATION, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  api.put(
    '/collections/:id/permissions',
    authenticate,
    requirePermission('access:manage', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const col = repo.getCollection(ctx.organizationId, req.params.id);
        if (!col) {
          sendError(req, res, 404, 'COLLECTION_NOT_FOUND', 'Collection not found in active tenant.');
          return;
        }
        const body = UpdateCollectionPermissionsSchema.parse(req.body);
        const now = new Date().toISOString();
        repo.upsertCollection({ ...col, visibility: body.visibility, updatedAt: now });
        repo.replaceCollectionPermissions(
          ctx.organizationId,
          col.id,
          body.permissions.map((p) => ({
            id: `perm_${crypto.randomUUID().slice(0, 8)}`,
            organizationId: ctx.organizationId,
            collectionId: col.id,
            principalType: p.principalType,
            role: p.role,
            principalId: p.principalId,
            accessLevel: p.accessLevel,
            createdAt: now,
          })),
        );
        authz.logAudit(ctx, {
          action: 'COLLECTION_PERMISSIONS_UPDATED',
          resourceType: 'KnowledgeCollection',
          resourceId: col.id,
          outcome: 'SUCCESS',
          metadata: { visibility: body.visibility, ruleCount: body.permissions.length },
        });
        sendSuccess(req, res, {
          collection: repo.getCollection(ctx.organizationId, col.id),
          permissions: repo.listCollectionPermissions(ctx.organizationId, col.id),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // =========================================================================
  // ENTERPRISE DOCUMENT MANAGEMENT & PROCESSING (Modules B, C, D)
  // =========================================================================
  api.get('/documents', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const collectionId = typeof req.query.collectionId === 'string' ? req.query.collectionId : undefined;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;
    const tagFilter = typeof req.query.tag === 'string' ? req.query.tag.toLowerCase() : undefined;

    const docs = repo
      .listDocuments(ctx.organizationId, ctx.workspaceId, collectionId)
      .filter((d) => authz.canReadDocument(ctx, d))
      .filter((d) => !statusFilter || d.status === statusFilter)
      .map((d) => {
        const meta = repo.getDocumentMetadata(ctx.organizationId, d.id);
        const col = repo.getCollection(ctx.organizationId, d.collectionId);
        // Strip base64 rawContent in list view for payload efficiency
        const { rawContent: _raw, normalizedContent: _norm, ...summary } = d;
        return {
          ...summary,
          collectionName: col?.name ?? 'Unknown Collection',
          metadata: meta ?? null,
        };
      })
      .filter((d) =>
        !tagFilter
          ? true
          : (d.metadata?.tags ?? []).some((t) => t.toLowerCase().includes(tagFilter)),
      );

    sendSuccess(req, res, { documents: docs });
  });

  api.post(
    '/documents/upload',
    authenticate,
    requirePermission('documents:upload', authz),
    createRateLimitMiddleware(rateLimiter, 40, 60_000),
    async (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = UploadDocumentSchema.parse(req.body);
        const col = repo.getCollection(ctx.organizationId, body.collectionId);
        if (
          !col ||
          col.workspaceId !== ctx.workspaceId ||
          !authz.canAccessCollection(ctx, col, AccessLevel.WRITE)
        ) {
          sendError(
            req,
            res,
            403,
            'FORBIDDEN_COLLECTION_WRITE',
            'You do not have write permission to upload documents into this collection.',
          );
          return;
        }

        const buffer = body.contentBase64
          ? Buffer.from(body.contentBase64, 'base64')
          : Buffer.from(body.contentText ?? '', 'utf8');

        const result = await ingestion.uploadDocument(ctx, {
          collectionId: body.collectionId,
          title: body.title,
          originalFilename: body.originalFilename,
          mimeType: body.mimeType,
          buffer,
          author: body.author,
          sourceSystem: body.sourceSystem,
          tags: body.tags,
          accessScope: body.accessScope,
          allowedRoles: body.allowedRoles,
          autoProcess: body.autoProcess,
          chunkingConfig: body.chunkingConfig,
        });

        const { rawContent: _raw, ...safeDoc } = result.document;
        sendSuccess(
          req,
          res,
          { document: safeDoc, job: result.job ?? null, stages: result.stages ?? [] },
          ExecutionMode.REAL_IMPLEMENTATION,
          201,
        );
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('DUPLICATE_DOCUMENT:')) {
          const [, dupId, dupTitle] = err.message.split(':');
          sendError(
            req,
            res,
            409,
            'DUPLICATE_DOCUMENT',
            `Duplicate file detected (identical SHA-256 checksum to "${dupTitle}", id: ${dupId}).`,
          );
          return;
        }
        next(err);
      }
    },
  );

  api.get('/documents/jobs/all', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const jobs = repo
      .listProcessingJobs(ctx.organizationId)
      .filter((job) => {
        const doc = repo.getDocument(ctx.organizationId, job.documentId);
        return Boolean(doc && authz.canReadDocument(ctx, doc));
      })
      .map((job) => ({
        ...job,
        stages: repo.listProcessingStages(ctx.organizationId, job.id),
      }));
    sendSuccess(req, res, { jobs });
  });

  api.patch('/documents/:id', authenticate, requirePermission('documents:process', authz), (req, res, next) => {
    try {
      const ctx = req.tenantContext!;
      const doc = repo.getDocument(ctx.organizationId, req.params.id);
      if (!doc || !authz.canReadDocument(ctx, doc)) {
        sendError(req, res, 404, 'DOCUMENT_NOT_FOUND', 'Document not found in active tenant.');
        return;
      }
      const col = repo.getCollection(ctx.organizationId, doc.collectionId);
      if (!col || !authz.canAccessCollection(ctx, col, AccessLevel.WRITE)) {
        sendError(
          req,
          res,
          403,
          'FORBIDDEN_COLLECTION_WRITE',
          'You do not have write permission to modify documents in this collection.',
        );
        return;
      }

      const body = UpdateDocumentSchema.parse(req.body);
      const now = new Date().toISOString();

      const updatedDoc = {
        ...doc,
        ...(body.title !== undefined ? { title: body.title.trim() } : {}),
        ...(body.accessScope !== undefined ? { accessScope: body.accessScope } : {}),
        ...(body.allowedRoles !== undefined ? { allowedRoles: body.allowedRoles } : {}),
        updatedAt: now,
      };
      repo.upsertDocument(updatedDoc);

      const existingMeta = repo.getDocumentMetadata(ctx.organizationId, doc.id);
      if (existingMeta) {
        repo.upsertDocumentMetadata({
          ...existingMeta,
          ...(body.author !== undefined ? { author: body.author.trim() } : {}),
          ...(body.sourceSystem !== undefined ? { sourceSystem: body.sourceSystem.trim() } : {}),
          ...(body.tags !== undefined ? { tags: body.tags } : {}),
          ...(body.effectiveDate !== undefined ? { effectiveDate: body.effectiveDate } : {}),
          updatedAt: now,
        });
      }

      if (body.title !== undefined || body.tags !== undefined) {
        const existingChunks = repo.listChunksByDocument(ctx.organizationId, doc.id);
        if (existingChunks.length > 0) {
          repo.replaceDocumentChunks(
            ctx.organizationId,
            doc.id,
            existingChunks.map((c) => ({
              ...c,
              documentTitle: updatedDoc.title,
              metadata: {
                ...c.metadata,
                ...(body.tags !== undefined ? { tags: body.tags } : {}),
              },
            })),
          );
        }
      }

      authz.logAudit(ctx, {
        action:
          body.accessScope !== undefined || body.allowedRoles !== undefined
            ? 'DOCUMENT_ACL_AND_METADATA_UPDATED'
            : 'DOCUMENT_METADATA_UPDATED',
        resourceType: 'Document',
        resourceId: doc.id,
        outcome: 'SUCCESS',
        metadata: {
          accessScope: updatedDoc.accessScope,
          allowedRolesCount: updatedDoc.allowedRoles.length,
        },
      });

      const { rawContent: _raw, ...safeDoc } = updatedDoc;
      sendSuccess(req, res, {
        document: safeDoc,
        metadata: repo.getDocumentMetadata(ctx.organizationId, doc.id) ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  api.get('/documents/:id', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const doc = repo.getDocument(ctx.organizationId, req.params.id);
    if (!doc) {
      sendError(req, res, 404, 'DOCUMENT_NOT_FOUND', 'Document not found in active tenant.');
      return;
    }
    if (!authz.canReadDocument(ctx, doc)) {
      authz.logAudit(ctx, {
        action: 'DOCUMENT_ACCESS_DENIED',
        resourceType: 'Document',
        resourceId: doc.id,
        outcome: 'DENIED',
      });
      sendError(req, res, 403, 'FORBIDDEN_DOCUMENT', 'You do not have permission to view this document.');
      return;
    }

    const { rawContent: _raw, ...safeDoc } = doc;
    const jobs = repo.listProcessingJobs(ctx.organizationId, doc.id);
    const latestJob = jobs[0] ?? null;
    sendSuccess(req, res, {
      document: safeDoc,
      collection: repo.getCollection(ctx.organizationId, doc.collectionId) ?? null,
      metadata: repo.getDocumentMetadata(ctx.organizationId, doc.id) ?? null,
      versions: repo.listDocumentVersions(ctx.organizationId, doc.id),
      latestJob,
      stages: latestJob ? repo.listProcessingStages(ctx.organizationId, latestJob.id) : [],
    });
  });

  api.post(
    '/documents/:id/process',
    authenticate,
    requirePermission('documents:process', authz),
    async (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const doc = repo.getDocument(ctx.organizationId, req.params.id);
        if (!doc || !authz.canReadDocument(ctx, doc)) {
          sendError(req, res, 404, 'DOCUMENT_NOT_FOUND', 'Document not found in active tenant.');
          return;
        }
        const col = repo.getCollection(ctx.organizationId, doc.collectionId);
        if (!col || !authz.canAccessCollection(ctx, col, AccessLevel.WRITE)) {
          sendError(
            req,
            res,
            403,
            'FORBIDDEN_COLLECTION_WRITE',
            'You do not have write permission to reprocess documents in this collection.',
          );
          return;
        }
        const chunkingConfig = req.body?.chunkingConfig
          ? ChunkingConfigSchema.parse(req.body.chunkingConfig)
          : DEFAULT_CHUNKING_CONFIG;

        const result = await ingestion.processDocument(ctx, doc.id, chunkingConfig, 'REPROCESS');
        const { rawContent: _raw, ...safeDoc } = result.document;
        sendSuccess(req, res, {
          document: safeDoc,
          job: result.job,
          stages: result.stages,
          chunkCount: result.chunks.length,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  api.get('/documents/:id/status', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const doc = repo.getDocument(ctx.organizationId, req.params.id);
    if (!doc || !authz.canReadDocument(ctx, doc)) {
      sendError(req, res, 404, 'DOCUMENT_NOT_FOUND', 'Document not found or inaccessible.');
      return;
    }
    const jobs = repo.listProcessingJobs(ctx.organizationId, doc.id);
    const latestJob = jobs[0] ?? null;
    sendSuccess(req, res, {
      documentId: doc.id,
      status: doc.status,
      failedStage: doc.failedStage ?? null,
      errorCode: doc.errorCode ?? null,
      errorMessage: doc.errorMessage ?? null,
      latestJob,
      stages: latestJob ? repo.listProcessingStages(ctx.organizationId, latestJob.id) : [],
    });
  });

  api.get('/documents/:id/chunks', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const doc = repo.getDocument(ctx.organizationId, req.params.id);
    if (!doc) {
      sendError(req, res, 404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
      return;
    }
    if (!authz.canReadDocument(ctx, doc)) {
      sendError(req, res, 403, 'FORBIDDEN_DOCUMENT', 'Not authorized to inspect chunks for this document.');
      return;
    }
    const chunks = repo.listChunksByDocument(ctx.organizationId, doc.id);
    sendSuccess(req, res, {
      documentId: doc.id,
      documentTitle: doc.title,
      documentVersion: doc.currentVersion,
      chunks,
    });
  });

  api.delete(
    '/documents/:id',
    authenticate,
    requirePermission('documents:delete', authz),
    async (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const doc = repo.getDocument(ctx.organizationId, req.params.id);
        if (!doc || !authz.canReadDocument(ctx, doc)) {
          sendError(req, res, 404, 'DOCUMENT_NOT_FOUND', 'Document not found in active tenant.');
          return;
        }
        const col = repo.getCollection(ctx.organizationId, doc.collectionId);
        if (!col || !authz.canAccessCollection(ctx, col, AccessLevel.WRITE)) {
          sendError(
            req,
            res,
            403,
            'FORBIDDEN_COLLECTION_WRITE',
            'You do not have write permission to delete documents in this collection.',
          );
          return;
        }
        const deleted = await ingestion.deleteDocument(ctx, req.params.id);
        if (!deleted) {
          sendError(req, res, 404, 'DOCUMENT_NOT_FOUND', 'Document not found in active tenant.');
          return;
        }
        sendSuccess(req, res, { deleted: true, documentId: req.params.id });
      } catch (err) {
        next(err);
      }
    },
  );

  // =========================================================================
  // ADVANCED RETRIEVAL & INSPECTION (Modules G, H, I)
  // =========================================================================
  api.post(
    '/search',
    authenticate,
    requirePermission('search:execute', authz),
    createRateLimitMiddleware(rateLimiter, 100, 60_000),
    async (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = SearchRequestSchema.parse(req.body);
        const result = await retrieval.retrieve(ctx, {
          query: body.query,
          collectionIds: body.collectionIds,
          tags: body.tags,
          overrides: {
            ...(body.retrievalMethod ? { retrievalMethod: body.retrievalMethod } : {}),
            ...(body.topK ? { topK: body.topK } : {}),
            ...(body.similarityThreshold !== undefined ? { similarityThreshold: body.similarityThreshold } : {}),
            ...(body.keywordWeight !== undefined ? { keywordWeight: body.keywordWeight } : {}),
            ...(body.semanticWeight !== undefined ? { semanticWeight: body.semanticWeight } : {}),
            ...(body.fusionStrategy ? { fusionStrategy: body.fusionStrategy } : {}),
            ...(body.rerankEnabled !== undefined ? { rerankEnabled: body.rerankEnabled } : {}),
            ...(body.rerankLimit ? { rerankLimit: body.rerankLimit } : {}),
          },
        });
        sendSuccess(req, res, {
          query: body.query,
          queryCategory: result.queryCategory,
          authorizedCollectionIds: result.authorizedCollectionIds,
          deniedCollectionIds: result.deniedCollectionIds,
          dimensionWarnings: result.dimensionWarnings,
          retrievalLatencyMs: result.retrievalLatencyMs,
          rerankLatencyMs: result.rerankLatencyMs,
          scoreDisclaimer:
            'Retrieval and rerank scores are relative ranking signals, not calibrated probabilities of correctness.',
          results: result.rerankedItems.map((item) => ({
            chunkId: item.chunk.id,
            documentId: item.chunk.documentId,
            documentTitle: item.chunk.documentTitle,
            originalFilename: item.chunk.originalFilename,
            sectionTitle: item.chunk.sectionTitle,
            pageNumber: item.chunk.pageNumber,
            textContent: item.chunk.textContent,
            tokenEstimate: item.chunk.tokenEstimate,
            hasInjectionSignal: item.chunk.hasInjectionSignal,
            lexicalScore: item.lexicalScore,
            semanticScore: item.semanticScore,
            fusedScore: item.fusedScore,
            rerankScore: item.rerankScore,
            initialRank: item.initialRank,
            finalRank: item.finalRank,
            rankDelta: item.rankDelta,
          })),
        }, result.retrievalExecutionMode);
      } catch (err) {
        next(err);
      }
    },
  );

  api.post(
    '/retrieval/inspect',
    authenticate,
    requirePermission('search:execute', authz),
    async (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = SearchRequestSchema.parse(req.body);
        const result = await retrieval.retrieve(ctx, {
          query: body.query,
          collectionIds: body.collectionIds,
          tags: body.tags,
          overrides: {
            ...(body.retrievalMethod ? { retrievalMethod: body.retrievalMethod } : {}),
            ...(body.topK ? { topK: body.topK } : {}),
            ...(body.similarityThreshold !== undefined ? { similarityThreshold: body.similarityThreshold } : {}),
            ...(body.keywordWeight !== undefined ? { keywordWeight: body.keywordWeight } : {}),
            ...(body.semanticWeight !== undefined ? { semanticWeight: body.semanticWeight } : {}),
            ...(body.fusionStrategy ? { fusionStrategy: body.fusionStrategy } : {}),
            ...(body.rerankEnabled !== undefined ? { rerankEnabled: body.rerankEnabled } : {}),
            ...(body.rerankLimit ? { rerankLimit: body.rerankLimit } : {}),
          },
        });

        const { ContextEngineer } = await import('./services/context/contextEngineer.ts');
        const engineer = new ContextEngineer();
        const { snapshot } = engineer.assembleContext(
          ctx.organizationId,
          `inspect_${crypto.randomUUID().slice(0, 8)}`,
          result.rerankedItems,
          result.effectiveConfig,
        );

        sendSuccess(
          req,
          res,
          {
            query: body.query,
            queryCategory: result.queryCategory,
            effectiveConfig: result.effectiveConfig,
            authorizedCollectionIds: result.authorizedCollectionIds,
            deniedCollectionIds: result.deniedCollectionIds,
            dimensionWarnings: result.dimensionWarnings,
            retrievalLatencyMs: result.retrievalLatencyMs,
            rerankLatencyMs: result.rerankLatencyMs,
            retrievalExecutionMode: result.retrievalExecutionMode,
            rerankExecutionMode: result.rerankExecutionMode,
            lexicalHits: result.lexicalHits.map((h) => ({
              rank: h.rank,
              score: h.score,
              chunkId: h.chunk.id,
              documentId: h.chunk.documentId,
              documentTitle: h.chunk.documentTitle,
              sectionTitle: h.chunk.sectionTitle,
              excerpt: h.chunk.textContent.slice(0, 200),
            })),
            semanticHits: result.semanticHits.map((h) => ({
              rank: h.rank,
              score: h.score,
              chunkId: h.chunk.id,
              documentId: h.chunk.documentId,
              documentTitle: h.chunk.documentTitle,
              sectionTitle: h.chunk.sectionTitle,
              excerpt: h.chunk.textContent.slice(0, 200),
            })),
            rerankedCandidates: result.rerankedItems.map((item) => ({
              chunkId: item.chunk.id,
              documentId: item.chunk.documentId,
              documentTitle: item.chunk.documentTitle,
              sectionTitle: item.chunk.sectionTitle,
              pageNumber: item.chunk.pageNumber,
              excerpt: item.chunk.textContent.slice(0, 220),
              initialRank: item.initialRank,
              finalRank: item.finalRank,
              rankDelta: item.rankDelta,
              lexicalScore: item.lexicalScore,
              semanticScore: item.semanticScore,
              fusedScore: item.fusedScore,
              rerankScore: item.rerankScore,
              selectedForContext: snapshot.selectedChunkIds.includes(item.chunk.id),
              dropReason: snapshot.dropReasons[item.chunk.id] ?? null,
            })),
            contextSnapshot: snapshot,
          },
          result.retrievalExecutionMode,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  // =========================================================================
  // CONVERSATIONAL KNOWLEDGE ASSISTANT (Modules J, K, L)
  // =========================================================================
  api.post(
    '/chat',
    authenticate,
    requirePermission('chat:execute', authz),
    createRateLimitMiddleware(rateLimiter, 60, 60_000),
    async (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = ChatRequestSchema.parse(req.body);
        const bundle = await ragPipeline.executeQuery(ctx, {
          query: body.query,
          collectionIds: body.collectionIds,
          tags: body.tags,
          queryMode: body.queryMode,
          conversationId: body.conversationId,
          persistConversation: true,
        });
        sendSuccess(req, res, bundle, bundle.answer.executionMode);
      } catch (err) {
        next(err);
      }
    },
  );

  api.get('/conversations', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const conversations = repo.listConversations(ctx.organizationId, ctx.workspaceId, ctx.userId);
    sendSuccess(req, res, { conversations });
  });

  api.get('/conversations/:id/messages', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const conv = repo.getConversation(ctx.organizationId, req.params.id);
    if (!conv || (conv.userId !== ctx.userId && ctx.role !== Role.ORG_ADMIN && ctx.role !== Role.SUPER_ADMIN)) {
      sendError(req, res, 404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
      return;
    }
    const messages = repo.listMessages(ctx.organizationId, conv.id).map((m) => ({
      ...m,
      answer: m.traceId ? repo.getGeneratedAnswer(ctx.organizationId, m.traceId) ?? null : null,
      citations: m.traceId
        ? repo
            .listCitations(ctx.organizationId, m.traceId)
            .filter((c) => c.validationStatus === 'VALID')
        : [],
      contextSnapshot: m.traceId ? repo.getContextSnapshot(ctx.organizationId, m.traceId) ?? null : null,
      trace: m.traceId ? repo.getTrace(ctx.organizationId, m.traceId) ?? null : null,
    }));
    sendSuccess(req, res, { conversation: conv, messages });
  });

  api.delete('/conversations/:id', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const conv = repo.getConversation(ctx.organizationId, req.params.id);
    if (!conv || (conv.userId !== ctx.userId && ctx.role !== Role.ORG_ADMIN && ctx.role !== Role.SUPER_ADMIN)) {
      sendError(req, res, 404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
      return;
    }
    repo.deleteConversation(ctx.organizationId, conv.id);
    sendSuccess(req, res, { deleted: true, conversationId: conv.id });
  });

  // =========================================================================
  // FEEDBACK & CONTINUOUS IMPROVEMENT (Module Q)
  // =========================================================================
  api.post(
    '/feedback',
    authenticate,
    requirePermission('feedback:submit', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = CreateFeedbackSchema.parse(req.body);
        const trace = repo.getTrace(ctx.organizationId, body.traceId);
        // SEC-03: Prevent trace IDOR — caller must be authorized to read the referenced trace
        if (!trace || !canReadTrace(ctx, trace)) {
          sendError(req, res, 404, 'TRACE_NOT_FOUND', 'Trace ID not found in active tenant.');
          return;
        }
        const now = new Date().toISOString();
        const fb = repo.upsertFeedback({
          id: `fb_${crypto.randomUUID().slice(0, 10)}`,
          organizationId: ctx.organizationId,
          workspaceId: ctx.workspaceId,
          traceId: trace.id,
          userId: ctx.userId,
          userName: ctx.userName,
          queryExcerpt: trace.query.slice(0, 120),
          category: body.category,
          comment: body.comment,
          workflowStatus: FeedbackWorkflowStatus.NEW,
          createdAt: now,
          updatedAt: now,
        });
        authz.logAudit(ctx, {
          action: 'FEEDBACK_SUBMITTED',
          resourceType: 'UserFeedback',
          resourceId: fb.id,
          outcome: 'SUCCESS',
          metadata: { traceId: trace.id, category: body.category },
        });
        sendSuccess(req, res, { feedback: fb }, ExecutionMode.REAL_IMPLEMENTATION, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  api.get('/feedback', authenticate, requirePermission('feedback:triage', authz), (req, res) => {
    const ctx = req.tenantContext!;
    const status = typeof req.query.workflowStatus === 'string' ? req.query.workflowStatus : undefined;
    const list = repo
      .listFeedback(ctx.organizationId, ctx.workspaceId)
      .filter((f) => !status || f.workflowStatus === status);
    sendSuccess(req, res, { feedback: list });
  });

  api.patch(
    '/feedback/:id',
    authenticate,
    requirePermission('feedback:triage', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const existing = repo.getFeedback(ctx.organizationId, req.params.id);
        if (!existing) {
          sendError(req, res, 404, 'FEEDBACK_NOT_FOUND', 'Feedback record not found.');
          return;
        }
        const body = UpdateFeedbackWorkflowSchema.parse(req.body);
        const updated = repo.upsertFeedback({
          ...existing,
          workflowStatus: body.workflowStatus,
          issueClassification: body.issueClassification ?? existing.issueClassification,
          rootCause: body.rootCause ?? existing.rootCause,
          correctiveAction: body.correctiveAction ?? existing.correctiveAction,
          linkedEvalRunId: body.linkedEvalRunId ?? existing.linkedEvalRunId,
          updatedAt: new Date().toISOString(),
        });
        authz.logAudit(ctx, {
          action: 'FEEDBACK_WORKFLOW_UPDATED',
          resourceType: 'UserFeedback',
          resourceId: updated.id,
          outcome: 'SUCCESS',
          metadata: { workflowStatus: updated.workflowStatus },
        });
        sendSuccess(req, res, { feedback: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  // =========================================================================
  // RAG EVALUATION FRAMEWORK (Module O)
  // =========================================================================
  api.get('/evaluations/datasets', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const datasets = repo
      .listEvaluationDatasets(ctx.organizationId, ctx.workspaceId)
      .map((ds) => ({
        ...ds,
        cases: repo.listEvaluationCases(ctx.organizationId, ds.id),
      }));
    sendSuccess(req, res, { datasets, metricCatalog: EVALUATION_METRIC_CATALOG });
  });

  api.post(
    '/evaluations/datasets',
    authenticate,
    requirePermission('evaluations:run', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = CreateEvaluationDatasetSchema.parse(req.body);
        const now = new Date().toISOString();
        const dsId = `ds_${crypto.randomUUID().slice(0, 10)}`;
        const dataset = repo.upsertEvaluationDataset({
          id: dsId,
          organizationId: ctx.organizationId,
          workspaceId: ctx.workspaceId,
          name: body.name,
          version: body.version,
          description: body.description,
          collectionIds: body.collectionIds,
          caseCount: body.cases.length,
          createdByUserId: ctx.userId,
          createdAt: now,
          updatedAt: now,
        });
        const cases = body.cases.map((c, idx) => ({
          id: `ec_${dsId}_${idx + 1}`,
          organizationId: ctx.organizationId,
          datasetId: dsId,
          question: c.question,
          expectedAnswer: c.expectedAnswer,
          relevantDocumentIds: c.relevantDocumentIds,
          relevantChunkIds: c.relevantChunkIds,
          expectedEvidenceKeywords: c.expectedEvidenceKeywords,
          expectAbstention: c.expectAbstention,
          queryCategory: c.queryCategory,
          difficulty: c.difficulty,
        }));
        repo.replaceEvaluationCases(ctx.organizationId, dsId, cases);
        authz.logAudit(ctx, {
          action: 'EVALUATION_DATASET_CREATED',
          resourceType: 'EvaluationDataset',
          resourceId: dsId,
          outcome: 'SUCCESS',
          metadata: { version: body.version, caseCount: cases.length },
        });
        sendSuccess(req, res, { dataset, cases }, ExecutionMode.REAL_IMPLEMENTATION, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  api.post(
    '/evaluations/run',
    authenticate,
    requirePermission('evaluations:run', authz),
    async (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const { datasetId } = RunEvaluationSchema.parse(req.body);
        const out = await evaluation.runEvaluation(ctx, datasetId);
        sendSuccess(req, res, out, ExecutionMode.DEMO_MODE);
      } catch (err) {
        next(err);
      }
    },
  );

  api.get('/evaluations/results', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const datasetId = typeof req.query.datasetId === 'string' ? req.query.datasetId : undefined;
    // SEC-05: Scope evaluation runs strictly to active workspace
    const runs = repo
      .listEvaluationRuns(ctx.organizationId, datasetId)
      .filter((run) => run.workspaceId === ctx.workspaceId)
      .map((run) => ({
        ...run,
        results: repo.listEvaluationResults(ctx.organizationId, run.id),
      }));
    sendSuccess(req, res, {
      status: runs.length > 0 ? 'EVALUATED' : ExecutionMode.NOT_EVALUATED,
      runs,
      metricCatalog: EVALUATION_METRIC_CATALOG,
    });
  });

  // =========================================================================
  // OBSERVABILITY TRACES & AUDIT LOGS (Modules P & R)
  // =========================================================================
  api.get('/traces', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    // SEC-04: Enforce per-trace ownership + current source read permissions
    const traces = repo
      .listTraces(ctx.organizationId, ctx.workspaceId)
      .filter((t) => canReadTrace(ctx, t))
      .map((t) => ({
        ...t,
        answerStatus: repo.getGeneratedAnswer(ctx.organizationId, t.id)?.status ?? null,
        citationCount: repo
          .listCitations(ctx.organizationId, t.id)
          .filter((c) => c.validationStatus === 'VALID').length,
      }));
    sendSuccess(req, res, {
      traces,
      externalExporters: [
        { name: 'Langfuse', status: ExecutionMode.INTEGRATION_REQUIRED, endpoint: 'Not configured' },
        { name: 'OpenTelemetry (OTLP)', status: ExecutionMode.INTEGRATION_REQUIRED, endpoint: 'Not configured' },
      ],
    });
  });

  api.get('/traces/:id', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const trace = repo.getTrace(ctx.organizationId, req.params.id);
    if (!trace) {
      sendError(req, res, 404, 'TRACE_NOT_FOUND', 'Trace not found in active tenant.');
      return;
    }
    // SEC-04: Block trace inspection if caller lacks ownership or current read permission on referenced sources
    if (!canReadTrace(ctx, trace)) {
      authz.logAudit(ctx, {
        action: 'TRACE_ACCESS_DENIED',
        resourceType: 'RetrievalTrace',
        resourceId: trace.id,
        outcome: 'DENIED',
      });
      sendError(
        req,
        res,
        403,
        'FORBIDDEN_TRACE',
        'Not authorized to inspect this trace or its restricted source evidence.',
      );
      return;
    }
    sendSuccess(req, res, {
      trace,
      retrievedChunks: repo.listRetrievedChunks(ctx.organizationId, trace.id),
      contextSnapshot: repo.getContextSnapshot(ctx.organizationId, trace.id) ?? null,
      answer: repo.getGeneratedAnswer(ctx.organizationId, trace.id) ?? null,
      citations: repo.listCitations(ctx.organizationId, trace.id),
    });
  });

  api.get('/audit-events', authenticate, requirePermission('audit:read', authz), (req, res) => {
    const ctx = req.tenantContext!;
    const action = typeof req.query.action === 'string' ? req.query.action : undefined;
    const outcome = typeof req.query.outcome === 'string' ? req.query.outcome : undefined;
    const events = repo
      .listAuditEvents(ctx.organizationId)
      .filter((e) => !action || e.action.includes(action))
      .filter((e) => !outcome || e.outcome === outcome);
    sendSuccess(req, res, { events });
  });

  // =========================================================================
  // PROVIDER, EMBEDDING & RETRIEVAL CONFIGURATION (Modules E, F, G, R)
  // =========================================================================
  api.get('/config/providers', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    sendSuccess(req, res, {
      modelProviders: repo.listModelProviders(ctx.organizationId),
      embeddingProviders: repo.listEmbeddingProviders(ctx.organizationId),
      vectorIndexes: repo.listVectorIndexes(ctx.organizationId),
      vectorStoreHealth: vectorStore.getHealth(),
      ocrStatus: {
        adapter: 'UnconfiguredOcrAdapter',
        status: ExecutionMode.INTEGRATION_REQUIRED,
        note: 'Scanned PDFs and images explicitly fail with OCR_INTEGRATION_REQUIRED until an external OCR provider is configured post-export.',
      },
    });
  });

  api.post(
    '/config/embeddings/check',
    authenticate,
    requirePermission('providers:manage', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = EmbeddingCompatibilityCheckSchema.parse(req.body);
        const collections = repo.listCollections(ctx.organizationId, ctx.workspaceId);
        const checks = collections.map((col) => {
          const result = embedder.checkCompatibility(
            col.embeddingModelId,
            col.vectorDimensions,
            body.targetModelName,
            body.targetDimensions,
          );
          return {
            collectionId: col.id,
            collectionName: col.name,
            ...result,
          };
        });
        const anyRequiresReindex = checks.some((c) => c.requiresReindex);
        sendSuccess(req, res, {
          targetModelName: body.targetModelName,
          targetDimensions: body.targetDimensions,
          anyRequiresReindex,
          checks,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  api.get('/config/retrieval', authenticate, (req, res) => {
    const ctx = req.tenantContext!;
    const versions = repo.listRetrievalConfigs(ctx.organizationId, ctx.workspaceId);
    const active = versions.find((v) => v.isActive) ?? versions[0] ?? null;
    sendSuccess(req, res, { active, versions });
  });

  api.post(
    '/config/retrieval',
    authenticate,
    requirePermission('retrieval_config:write', authz),
    (req, res, next) => {
      try {
        const ctx = req.tenantContext!;
        const body = UpdateRetrievalConfigSchema.parse(req.body);
        const existing = repo.listRetrievalConfigs(ctx.organizationId, ctx.workspaceId);
        const nextVersion = (existing[0]?.versionNumber ?? 0) + 1;
        const created = repo.addRetrievalConfig({
          id: `rcfg_${crypto.randomUUID().slice(0, 10)}`,
          organizationId: ctx.organizationId,
          workspaceId: ctx.workspaceId,
          versionNumber: nextVersion,
          ...body,
          createdByUserId: ctx.userId,
          isActive: true,
          createdAt: new Date().toISOString(),
        });
        authz.logAudit(ctx, {
          action: 'RETRIEVAL_CONFIG_VERSIONED',
          resourceType: 'RetrievalConfiguration',
          resourceId: created.id,
          outcome: 'SUCCESS',
          metadata: {
            versionNumber: nextVersion,
            method: created.retrievalMethod,
            topK: created.topK,
          },
        });
        sendSuccess(
          req,
          res,
          { active: created, versions: repo.listRetrievalConfigs(ctx.organizationId, ctx.workspaceId) },
          ExecutionMode.REAL_IMPLEMENTATION,
          201,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  app.use('/api/v1', api);
  app.use(errorHandler);

  return {
    app,
    repo,
    authService,
    authz,
    embedder,
    vectorStore,
    reranker,
    generator,
    ingestion,
    retrieval,
    ragPipeline,
    evaluation,
    ready,
  };
}
