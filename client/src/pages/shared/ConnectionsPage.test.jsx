// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ConnectionsPage from './ConnectionsPage';
import { connectionsApi } from '../../services/api';

let mockRole = 'alumni';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', name: 'Test User', role: mockRole },
  }),
}));

vi.mock('../../context/SocketContext', () => ({
  useSocket: () => ({
    socket: null,
    isUserOnline: () => true,
    refreshUnreadCount: vi.fn(),
  }),
}));

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    connectionsApi: {
      getAccepted: vi.fn(),
      getSent: vi.fn(),
      getReceived: vi.fn(),
      accept: vi.fn(),
      reject: vi.fn(),
    },
  };
});

beforeEach(() => {
  connectionsApi.getAccepted.mockResolvedValue({ data: { connections: [] } });
  connectionsApi.getReceived.mockResolvedValue({
    data: {
      requests: [
        {
          _id: 'req1',
          status: 'pending',
          createdAt: '2026-12-01T10:00:00.000Z',
          student: {
            _id: 's1',
            name: 'Ananya Student',
            email: 'ananya@acet.ac.in',
            department: 'CSE',
            graduationYear: 2026,
          },
          studentProfile: { skills: ['React', 'Node.js'] },
        },
      ],
    },
  });
  connectionsApi.getSent.mockResolvedValue({ data: { requests: [] } });
  connectionsApi.accept.mockResolvedValue({ data: { request: { _id: 'req1', status: 'accepted' } } });
  connectionsApi.reject.mockResolvedValue({ data: { request: { _id: 'req1', status: 'rejected' } } });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ConnectionsPage', () => {
  it('renders incoming student connection request for alumni and handles Accept', async () => {
    mockRole = 'alumni';
    render(
      <MemoryRouter>
        <ConnectionsPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Ananya Student')).toBeTruthy();
    expect(screen.getByText('ananya@acet.ac.in')).toBeTruthy();
    expect(screen.getByText('React')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Accept$/i }));
    await waitFor(() => {
      expect(connectionsApi.accept).toHaveBeenCalledWith('req1');
    });
  });
});
