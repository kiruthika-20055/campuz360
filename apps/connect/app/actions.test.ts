import { beforeEach, describe, expect, it, vi } from 'vitest';

const { revalidatePathMock, getUserMock, createClientMock } = vi.hoisted(() => ({
  revalidatePathMock: vi.fn(),
  getUserMock: vi.fn(),
  createClientMock: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock('@campuz360/auth/server', () => ({
  getUser: getUserMock,
  createClient: createClientMock,
}));

import { markAllReadAction } from './actions';

const USER_ID = '11111111-1111-4111-8111-111111111111';

function makeSupabaseMock(unreadRows: Array<{ id: string }>) {
  const selectEqIsRead = vi.fn().mockResolvedValue({ data: unreadRows, error: null });
  const selectEqUserId = vi.fn().mockReturnValue({ eq: selectEqIsRead });
  const select = vi.fn().mockReturnValue({ eq: selectEqUserId });

  const updateEqIsRead = vi.fn().mockResolvedValue({ error: null });
  const updateEqUserId = vi.fn().mockReturnValue({ eq: updateEqIsRead });
  const update = vi.fn().mockReturnValue({ eq: updateEqUserId });

  const from = vi.fn((table: string) => {
    if (table === 'connect_notifications') {
      return { select, update };
    }
    throw new Error(`Unexpected table access: ${table}`);
  });

  return {
    client: { from },
    spies: {
      from,
      select,
      selectEqUserId,
      selectEqIsRead,
      update,
      updateEqUserId,
      updateEqIsRead,
    },
  };
}

describe('markAllReadAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates only the signed-in user unread notifications', async () => {
    const unreadRows = [{ id: 'notif-1' }, { id: 'notif-2' }];
    const { client, spies } = makeSupabaseMock(unreadRows);
    getUserMock.mockResolvedValue({ id: USER_ID });
    createClientMock.mockResolvedValue(client);

    const result = await markAllReadAction();

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.undoIds).toEqual(['notif-1', 'notif-2']);
    }
    expect(spies.from).toHaveBeenCalledWith('connect_notifications');
    expect(spies.select).toHaveBeenCalledWith('id');
    expect(spies.selectEqUserId).toHaveBeenCalledWith('user_id', USER_ID);
    expect(spies.selectEqIsRead).toHaveBeenCalledWith('is_read', false);
    expect(spies.update).toHaveBeenCalledWith({ is_read: true });
    expect(spies.updateEqUserId).toHaveBeenCalledWith('user_id', USER_ID);
    expect(spies.updateEqIsRead).toHaveBeenCalledWith('is_read', false);
    expect(revalidatePathMock).toHaveBeenCalledWith('/connect/notifications');
  });

  it('rejects signed-out users without updating any database rows', async () => {
    getUserMock.mockResolvedValue(null);

    const result = await markAllReadAction();

    expect(result).toEqual({
      ok: false,
      title: 'Sign in required',
      description: undefined,
    });
    expect(createClientMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
