import type { PermissionCode } from "@aic/contracts";

export interface AuthUser {
  id: string;
  brandId: string;
  name: string;
  email: string;
  permissions: PermissionCode[];
}

declare global {
  namespace Express {
    interface Request {
      traceId?: string;
      user?: AuthUser;
    }
  }
}
