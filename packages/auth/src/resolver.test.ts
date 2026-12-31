import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getUserMock, createClientMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  createClientMock: vi.fn(),
}));

vi.mock('./server', () => ({
  getUser: getUserMock,
  createClient: createClientMock,
}));

import {
  PermissionDeniedError,
  assertPermission,
  getEffectivePermissions,
  invalidatePermissionCache,
  loadVerifiedActor,
} from './resolver';

describe('server-only auth resolver', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidatePermissionCache();
  });

  it('returns null and fails closed when there is no verified session user', async () => {
    getUserMock.mockResolvedValue(null);
    const actor = await loadVerifiedActor();
    expect(actor).toBeNull();
    expect(getEffectivePermissions(actor).permissions).toEqual([]);
    expect(() =>
      assertPermission(actor, 'users.manage', { type: 'campus', id: 'default' }),
    ).toThrow(PermissionDeniedError);
  });

  it('fails closed for unbranded client-supplied actor objects', () => {
    const forgedActor = {
      id: 'user-1',
      isActive: true,
      hasCampusMembership: true,
      roleGrants: [{ roleKey: 'platform_admin', scope: { type: 'campus', id: 'default' } }],
    };
    expect(getEffectivePermissions(forgedActor as never).permissions).toEqual([]);
    expect(() =>
      assertPermission(forgedActor as never, 'users.manage', { type: 'campus', id: 'default' }),
    ).toThrow(PermissionDeniedError);
  });

  it('loads verified active actor from session and invalidates cache on revocation', async () => {
    getUserMock.mockResolvedValue({ id: 'admin-1' });
    createClientMock.mockResolvedValue({
      from: (table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: 'admin-1', is_active: true }, error: null }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: async () => ({
              data: [{ org_unit_id: null, roles: { key: 'platform_admin' } }],
              error: null,
            }),
          }),
        };
      },
    });

    const actor = await loadVerifiedActor();
    expect(actor).not.toBeNull();
    const first = getEffectivePermissions(actor, { type: 'campus', id: 'default' });
    expect(first.permissions).toContain('users.manage');

    const nextVersion = invalidatePermissionCache('admin-1');
    expect(nextVersion).toBeGreaterThan(first.version);

    const afterRevoke = getEffectivePermissions(actor, { type: 'campus', id: 'default' });
    expect(afterRevoke.version).toBe(nextVersion);
  });

  it('returns null when profile is suspended (is_active = false)', async () => {
    getUserMock.mockResolvedValue({ id: 'suspended-1' });
    createClientMock.mockResolvedValue({
      from: (table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: 'suspended-1', is_active: false }, error: null }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
        };
      },
    });

    expect(await loadVerifiedActor()).toBeNull();
  });
});
