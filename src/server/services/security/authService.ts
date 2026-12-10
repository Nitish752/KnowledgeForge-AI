import crypto from 'node:crypto';
import { Role, type TenantContext } from '../../../shared/types/domain.ts';
import type { IDataRepository } from '../../repositories/interfaces.ts';

interface ServerSessionRecord {
  sessionId: string;
  userId: string;
  organizationId: string;
  workspaceId: string;
  issuedAt: number;
  expiresAt: number;
}

/**
 * DEMO AUTHENTICATION SERVICE (UD-03):
 * Issues HMAC-SHA256 signed server-side Bearer tokens stored in memory.
 * Never trusts client-supplied roles or tenant IDs on subsequent requests;
 * resolves user membership and effective role exclusively from server repository state.
 */
export class DemoAuthService {
  private readonly signingKey: Buffer;
  private readonly sessions = new Map<string, ServerSessionRecord>();
  private readonly sessionTtlMs = 12 * 60 * 60 * 1000; // 12 hours

  constructor(private readonly repo: IDataRepository) {
    const envSecret = process.env.SESSION_SIGNING_SECRET;
    this.signingKey = envSecret ? Buffer.from(envSecret, 'utf8') : crypto.randomBytes(32);
  }

  private sign(sessionId: string): string {
    return crypto.createHmac('sha256', this.signingKey).update(sessionId).digest('base64url');
  }

  createDemoSession(params: {
    email: string;
    organizationId?: string;
    workspaceId?: string;
  }): { token: string; context: TenantContext } {
    const user = this.repo.getUserByEmail(params.email);
    if (!user || user.status !== 'ACTIVE') {
      throw new Error('AUTH_INVALID_USER');
    }

    const memberships = this.repo.listMembershipsForUser(user.id);
    if (memberships.length === 0) {
      throw new Error('AUTH_NO_TENANT_MEMBERSHIP');
    }

    const isSuperAdmin = memberships.some((m) => m.role === Role.SUPER_ADMIN);
    let targetOrgId = params.organizationId ?? memberships[0].organizationId;

    const orgMembership = this.repo.getOrgMembership(targetOrgId, user.id);
    if (!orgMembership && !isSuperAdmin) {
      throw new Error('AUTH_TENANT_ACCESS_DENIED');
    }

    const org = this.repo.getOrganization(targetOrgId);
    if (!org || org.status !== 'ACTIVE') {
      throw new Error('AUTH_TENANT_UNAVAILABLE');
    }

    const orgWorkspaces = this.repo.listWorkspaces(targetOrgId);
    if (orgWorkspaces.length === 0) {
      throw new Error('AUTH_NO_WORKSPACE');
    }

    const targetWorkspace = params.workspaceId
      ? orgWorkspaces.find((w) => w.id === params.workspaceId)
      : orgWorkspaces[0];

    if (!targetWorkspace) {
      throw new Error('AUTH_WORKSPACE_NOT_FOUND');
    }

    const wsMembership = this.repo.getWorkspaceMembership(targetOrgId, targetWorkspace.id, user.id);
    const effectiveRole = wsMembership?.role ?? orgMembership?.role ?? Role.SUPER_ADMIN;

    const sessionId = crypto.randomUUID();
    const now = Date.now();
    this.sessions.set(sessionId, {
      sessionId,
      userId: user.id,
      organizationId: targetOrgId,
      workspaceId: targetWorkspace.id,
      issuedAt: now,
      expiresAt: now + this.sessionTtlMs,
    });

    const token = `${sessionId}.${this.sign(sessionId)}`;
    return {
      token,
      context: {
        userId: user.id,
        userEmail: user.email,
        userName: user.displayName,
        organizationId: targetOrgId,
        workspaceId: targetWorkspace.id,
        role: effectiveRole,
      },
    };
  }

  verifyBearerToken(token: string): TenantContext | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [sessionId, providedSig] = parts;
    const expectedSig = this.sign(sessionId);

    const bufA = Buffer.from(providedSig, 'utf8');
    const bufB = Buffer.from(expectedSig, 'utf8');
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      return null;
    }

    const record = this.sessions.get(sessionId);
    if (!record || record.expiresAt < Date.now()) {
      this.sessions.delete(sessionId);
      return null;
    }

    // Re-resolve authoritative role from server repository (never stale / never client-trusted)
    const user = this.repo.getUserById(record.userId);
    if (!user || user.status !== 'ACTIVE') return null;

    const orgMembership = this.repo.getOrgMembership(record.organizationId, user.id);
    const isSuperAdmin = this.repo
      .listMembershipsForUser(user.id)
      .some((m) => m.role === Role.SUPER_ADMIN);
    if (!orgMembership && !isSuperAdmin) return null;

    const wsMembership = this.repo.getWorkspaceMembership(
      record.organizationId,
      record.workspaceId,
      user.id,
    );
    const effectiveRole = wsMembership?.role ?? orgMembership?.role ?? Role.SUPER_ADMIN;

    return {
      userId: user.id,
      userEmail: user.email,
      userName: user.displayName,
      organizationId: record.organizationId,
      workspaceId: record.workspaceId,
      role: effectiveRole,
    };
  }

  switchWorkspace(token: string, workspaceId: string): TenantContext | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [sessionId] = parts;
    const ctx = this.verifyBearerToken(token);
    if (!ctx) return null;

    const ws = this.repo.getWorkspace(ctx.organizationId, workspaceId);
    if (!ws) return null;

    const record = this.sessions.get(sessionId);
    if (!record) return null;
    record.workspaceId = ws.id;
    this.sessions.set(sessionId, record);

    return this.verifyBearerToken(token);
  }

  revokeToken(token: string): void {
    const sessionId = token.split('.')[0];
    if (sessionId) this.sessions.delete(sessionId);
  }
}
