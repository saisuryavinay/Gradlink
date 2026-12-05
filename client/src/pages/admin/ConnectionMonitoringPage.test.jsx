// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import AdminConnectionMonitoringPage from './ConnectionMonitoringPage';
import { adminApi } from '../../services/api';

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      getConnectionMonitoring: vi.fn(),
    },
  };
});

beforeEach(() => {
  adminApi.getConnectionMonitoring.mockResolvedValue({
    data: {
      stats: {
        totalRequests: 12,
        pendingRequests: 3,
        acceptedRequests: 7,
        rejectedRequests: 2,
        totalConversations: 7,
        activeConversations: 5,
        totalMessages: 42,
        messagesLast24h: 8,
        messagesLast7d: 25,
      },
      recentRequests: [],
      conversationActivity: [
        {
          _id: 'conv1',
          student: { name: 'Ananya Student' },
          alumni: { name: 'Priya Alumni' },
          messageCount: 10,
          createdAt: '2026-12-01T10:00:00.000Z',
          lastMessageAt: '2026-12-04T12:00:00.000Z',
        },
      ],
    },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdminConnectionMonitoringPage', () => {
  it('displays aggregate connection/messaging stats and privacy banner without message content', async () => {
    render(<AdminConnectionMonitoringPage />);

    expect(await screen.findByText(/Privacy Protected/i)).toBeTruthy();
    expect(screen.getByText(/42 total/i)).toBeTruthy();
    expect(screen.getByText(/Ananya Student ↔ Priya Alumni/i)).toBeTruthy();
  });
});
