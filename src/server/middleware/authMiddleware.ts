import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { hasPermission, type PermissionAction } from '../../shared/constants/rbac.ts';
import { ExecutionMode, type TenantContext } from '../../shared/types/domain.ts';
import type { DemoAuthService } from '../services/security/authService.ts';
import type { AuthorizationService } from '../services/security/authorizationService.ts';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      authToken?: string;
      tenantContext?: TenantContext;
    }
  }
}

export interface IRateLimiter {
  check(key: string, maxRequests: number, windowMs: number): { allowed: boolean; remaining: number };
}

export class InMemorySlidingWindowRateLimiter implements IRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(key: string, maxRequests: number, windowMs: number): { allowed: boolean; remaining: number } {
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      this.buckets.set(key, recent);
      return { allowed: false, remaining: 0 };
    }
    recent.push(now);
    this.buckets.set(key, recent);
    return { allowed: true, remaining: Math.max(0, maxRequests - recent.length) };
  }
}

export function attachRequestId(req: Request, _res: Response, next: NextFunction): void {
  req.requestId = crypto.randomUUID();
  next();
}

export function sendSuccess<T>(
  req: Request,
  res: Response,
  data: T,
  executionMode: ExecutionMode = ExecutionMode.REAL_IMPLEMENTATION,
  statusCode = 200,
): void {
  res.status(statusCode).json({
    ok: true,
    data,
    meta: {
      requestId: req.requestId,
      tenantId: req.tenantContext?.organizationId,
      executionMode,
      persistenceMode: 'DEMO_IN_MEMORY_NON_DURABLE',
      timestamp: new Date().toISOString(),
    },
  });
}

export function sendError(
  req: Request,
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: Array<{ path: string; message: string }>,
): void {
  res.status(statusCode).json({
    ok: false,
    error: { code, message, ...(details ? { details } : {}) },
    meta: {
      requestId: req.requestId,
      timestamp: new Date().toISOString(),
    },
  });
}

export function createAuthMiddleware(authService: DemoAuthService) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.header('authorization');
    if (!header || !header.startsWith('Bearer ')) {
      sendError(req, res, 401, 'UNAUTHORIZED', 'Missing or invalid Bearer authentication token.');
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    const context = authService.verifyBearerToken(token);
    if (!context) {
      sendError(req, res, 401, 'SESSION_INVALID', 'Session token is expired or invalid.');
      return;
    }

    req.authToken = token;
    req.tenantContext = context;
    next();
  };
}

export function requirePermission(
  action: PermissionAction,
  authz: AuthorizationService,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ctx = req.tenantContext;
    if (!ctx) {
      sendError(req, res, 401, 'UNAUTHORIZED', 'Authentication context is required.');
      return;
    }
    if (!hasPermission(ctx.role, action)) {
      authz.logAudit(ctx, {
        action: 'RBAC_DENIED',
        resourceType: 'Permission',
        resourceId: action,
        outcome: 'DENIED',
        metadata: { path: req.path, method: req.method },
      });
      sendError(
        req,
        res,
        403,
        'FORBIDDEN_ROLE',
        `Role ${ctx.role} is not permitted to perform ${action}.`,
      );
      return;
    }
    next();
  };
}

export function createRateLimitMiddleware(
  limiter: IRateLimiter,
  maxRequests: number,
  windowMs: number,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.tenantContext?.userId ?? req.ip ?? 'anon'}:${req.baseUrl}${req.path}`;
    const result = limiter.check(key, maxRequests, windowMs);
    if (!result.allowed) {
      sendError(req, res, 429, 'RATE_LIMIT_EXCEEDED', 'Rate limit exceeded. Retry shortly.');
      return;
    }
    next();
  };
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    sendError(req, res, 400, 'VALIDATION_ERROR', 'Request payload failed validation.', details);
    return;
  }

  const message =
    err instanceof Error && err.message.startsWith('AUTH_')
      ? err.message
      : 'An internal processing error occurred.';
  const status = err instanceof Error && err.message.startsWith('AUTH_') ? 401 : 500;
  sendError(req, res, status, status === 401 ? message : 'INTERNAL_ERROR', message);
}
