// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import MyProfilePage from './MyProfilePage';
import { profileApi } from '../../services/api';

const mockUpdateUser = vi.fn();

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      _id: 'al1',
      name: 'Karthik Reddy',
      email: 'karthik.alumni@acet.ac.in',
      role: 'alumni',
      department: 'CSE',
      graduationYear: 2019,
      currentCompany: 'Google',
      currentRole: 'Senior SWE',
      skills: ['Go'],
    },
    updateUser: mockUpdateUser,
  }),
}));

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    profileApi: {
      ...actual.profileApi,
      getMyProfile: vi.fn(),
      updateMyProfile: vi.fn(),
    },
  };
});

beforeEach(() => {
  profileApi.getMyProfile.mockResolvedValue({
    data: {
      user: {
        _id: 'al1',
        name: 'Karthik Reddy',
        email: 'karthik.alumni@acet.ac.in',
        role: 'alumni',
        department: 'CSE',
        graduationYear: 2019,
        currentCompany: 'Google',
        currentRole: 'Senior SWE',
        skills: ['Go'],
      },
      profile: {
        bio: '',
        mentorshipInterests: 'Cloud architecture',
      },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('MyProfilePage (Alumni About section)', () => {
  it('loads, edits, saves, and displays updated About bio for alumni', async () => {
    profileApi.updateMyProfile.mockResolvedValue({
      data: {
        user: {
          _id: 'al1',
          name: 'Karthik Reddy',
          email: 'karthik.alumni@acet.ac.in',
          role: 'alumni',
          department: 'CSE',
          graduationYear: 2019,
          currentCompany: 'Google',
          currentRole: 'Senior SWE',
          skills: ['Go'],
        },
        profile: {
          bio: 'Mentoring students on backend systems.',
          mentorshipInterests: 'Cloud architecture',
        },
      },
    });

    render(<MyProfilePage />);

    expect(await screen.findByText('No bio added yet.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Edit/i }));
    const textarea = screen.getByPlaceholderText(/Tell us about yourself/i);
    fireEvent.change(textarea, { target: { value: 'Mentoring students on backend systems.' } });

    fireEvent.click(screen.getByRole('button', { name: /Save/i }));

    await waitFor(() => {
      expect(profileApi.updateMyProfile).toHaveBeenCalledWith(
        expect.objectContaining({ bio: 'Mentoring students on backend systems.' })
      );
    });

    expect(await screen.findByText('Mentoring students on backend systems.')).toBeTruthy();
  });
});
