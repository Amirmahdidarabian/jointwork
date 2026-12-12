import { createHash, randomBytes } from 'node:crypto';

export interface ProjectInvitation {
  projectId: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createProjectInvitation(projectId: string, userId: string) {
  const token = randomBytes(32).toString('base64url');
  const invitation: ProjectInvitation = {
    projectId,
    userId,
    tokenHash: hashInvitationToken(token),
    expiresAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
  };
  return { token, invitation };
}
