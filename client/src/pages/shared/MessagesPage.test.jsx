// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MessagesPage from './MessagesPage';
import { conversationsApi } from '../../services/api';

let mockUser = { _id: 'al1', name: 'Priya Alumni', role: 'alumni' };

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser }),
}));

const mockSocketValue = {
  socket: null,
  isUserOnline: () => false,
  refreshUnreadCount: vi.fn(),
  setActiveConversationId: vi.fn(),
};

vi.mock('../../context/SocketContext', () => ({
  useSocket: () => mockSocketValue,
}));

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    conversationsApi: {
      getAll: vi.fn(),
      getMessages: vi.fn(),
      sendMessage: vi.fn(),
      markRead: vi.fn(),
      uploadAttachment: vi.fn(),
      downloadAttachment: vi.fn(),
    },
  };
});

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  conversationsApi.markRead.mockResolvedValue({ data: { updatedCount: 0 } });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('MessagesPage', () => {
  it('blocks alumni from initiating the first message until student sends first', async () => {
    mockUser = { _id: 'al1', name: 'Priya Alumni', role: 'alumni' };
    conversationsApi.getAll.mockResolvedValue({
      data: {
        conversations: [
          {
            _id: 'conv1',
            peer: { _id: 'st1', name: 'Ananya Student', department: 'CSE' },
            firstMessageSent: false,
            unreadCount: 0,
          },
        ],
      },
    });
    conversationsApi.getMessages.mockResolvedValue({
      data: { messages: [], hasMore: false, firstMessageSent: false },
    });

    render(
      <MemoryRouter initialEntries={['/dashboard/alumni/messages?conversation=conv1']}>
        <MessagesPage />
      </MemoryRouter>
    );

    expect(
      await screen.findByText(/Waiting for the student to send the first message\./i)
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Send message/i })).toBeNull();
  });

  it('allows student to send the first message via API fallback when socket is offline', async () => {
    mockUser = { _id: 'st1', name: 'Ananya Student', role: 'student' };
    conversationsApi.getAll.mockResolvedValue({
      data: {
        conversations: [
          {
            _id: 'conv1',
            peer: { _id: 'al1', name: 'Priya Alumni', currentCompany: 'Microsoft' },
            firstMessageSent: false,
            unreadCount: 0,
          },
        ],
      },
    });
    conversationsApi.getMessages.mockResolvedValue({
      data: { messages: [], hasMore: false, firstMessageSent: false },
    });
    conversationsApi.sendMessage.mockResolvedValue({
      data: {
        message: {
          _id: 'msg1',
          senderId: 'st1',
          messageType: 'text',
          content: 'Hello Priya!',
          createdAt: '2026-12-04T12:00:00.000Z',
        },
      },
    });

    render(
      <MemoryRouter initialEntries={['/dashboard/student/messages?conversation=conv1']}>
        <MessagesPage />
      </MemoryRouter>
    );

    const input = await screen.findByPlaceholderText(/Send the first message/i);
    fireEvent.change(input, { target: { value: 'Hello Priya!' } });
    fireEvent.click(screen.getByRole('button', { name: /Send message/i }));

    await waitFor(() => {
      expect(conversationsApi.sendMessage).toHaveBeenCalledWith(
        'conv1',
        expect.objectContaining({ content: 'Hello Priya!' })
      );
    });
    const matches = await screen.findAllByText('Hello Priya!');
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });
});
