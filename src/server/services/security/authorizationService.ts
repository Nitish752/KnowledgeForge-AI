import crypto from 'node:crypto';
import {
  AccessLevel,
  Role,
  type AuditEvent,
  type Document,
  type KnowledgeCollection,
  type TenantContext,
} from '../../../shared/types/domain.ts';
import type { IDataRepository } from '../../repositories/interfaces.ts';

const ACCESS_ORDER: Record<AccessLevel, number> = {
  [AccessLevel.NONE]: 0,
  [AccessLevel.READ]: 1,
  [AccessLevel.WRITE]: 2,
  [AccessLevel.ADMIN]: 3,
};

export interface AuthorizedScope {
  authorizedCollectionIds: string[];
  deniedCollectionIds: string[];
}

/**
 * Server-side Authorization & Audit Service.
 * Enforces tenant isolation, collection ACLs, and document-level access checks
 * strictly BEFORE any retrieval or generation stage executes.
 */
export class AuthorizationService {
  constructor(private readonly repo: IDataRepository) {}

  logAudit(
    ctx: TenantContext,
    params: {
      action: string;
      resourceType: string;
      resourceId: string;
      outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
      metadata?: Record<string, string | number | boolean>;
    },
  ): AuditEvent {
    const event: AuditEvent = {
      id: crypto.randomUUID(),
      organizationId: ctx.organizationId,
      workspaceId: ctx.workspaceId,
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorRole: ctx.role,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      outcome: params.outcome,
      metadata: params.metadata ?? {},
      timestamp: new Date().toISOString(),
    };
    return this.repo.addAuditEvent(event);
  }

  getCollectionAccessLevel(ctx: TenantContext, collection: KnowledgeCollection): AccessLevel {
    if (collection.organizationId !== ctx.organizationId) {
      return AccessLevel.NONE;
    }
    if (ctx.role === Role.SUPER_ADMIN || ctx.role === Role.ORG_ADMIN) {
      return AccessLevel.ADMIN;
    }

    const perms = this.repo.listCollectionPermissions(ctx.organizationId, collection.id);
    const userPerm = perms.find(
      (p) => p.principalType === 'USER' && p.principalId === ctx.userId,
    );
    if (userPerm) return userPerm.accessLevel;

    const rolePerm = perms.find((p) => p.principalType === 'ROLE' && p.role === ctx.role);
    if (rolePerm) return rolePerm.accessLevel;

    if (collection.visibility === 'WORKSPACE') {
      return ctx.role === Role.KNOWLEDGE_MANAGER ? AccessLevel.WRITE : AccessLevel.READ;
    }
    return AccessLevel.NONE;
  }

  canAccessCollection(
    ctx: TenantContext,
    collection: KnowledgeCollection,
    requiredLevel: AccessLevel = AccessLevel.READ,
  ): boolean {
    const level = this.getCollectionAccessLevel(ctx, collection);
    return ACCESS_ORDER[level] >= ACCESS_ORDER[requiredLevel];
  }

  canReadDocument(ctx: TenantContext, doc: Document): boolean {
    if (doc.organizationId !== ctx.organizationId) return false;
    const collection = this.repo.getCollection(ctx.organizationId, doc.collectionId);
    if (!collection || !this.canAccessCollection(ctx, collection, AccessLevel.READ)) {
      return false;
    }
    if (doc.accessScope === 'INHERIT_COLLECTION') return true;
    if (ctx.role === Role.SUPER_ADMIN || ctx.role === Role.ORG_ADMIN) return true;
    return doc.allowedRoles.includes(ctx.role);
  }

  /**
   * Computes the exact server-verified collection IDs permitted for retrieval.
   * Rejects any requested collection outside the tenant or without READ permission.
   */
  resolveAuthorizedScope(
    ctx: TenantContext,
    requestedCollectionIds?: string[],
  ): AuthorizedScope {
    const workspaceCollections = this.repo.listCollections(ctx.organizationId, ctx.workspaceId);
    const authorizedWorkspaceIds = new Set(
      workspaceCollections
        .filter((col) => this.canAccessCollection(ctx, col, AccessLevel.READ))
        .map((col) => col.id),
    );

    if (!requestedCollectionIds || requestedCollectionIds.length === 0) {
      return {
        authorizedCollectionIds: Array.from(authorizedWorkspaceIds),
        deniedCollectionIds: [],
      };
    }

    const authorized: string[] = [];
    const denied: string[] = [];

    for (const id of requestedCollectionIds) {
      if (authorizedWorkspaceIds.has(id)) {
        authorized.push(id);
      } else {
        denied.push(id);
      }
    }

    if (denied.length > 0) {
      this.logAudit(ctx, {
        action: 'ACCESS_DENIED_COLLECTION_SCOPE',
        resourceType: 'KnowledgeCollection',
        resourceId: denied.join(','),
        outcome: 'DENIED',
        metadata: { requestedCount: requestedCollectionIds.length, deniedCount: denied.length },
      });
    }

    return { authorizedCollectionIds: authorized, deniedCollectionIds: denied };
  }
}
