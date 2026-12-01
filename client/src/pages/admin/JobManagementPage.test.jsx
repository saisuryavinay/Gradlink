// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminJobManagementPage from './JobManagementPage';
import { jobsApi } from '../../services/api';

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    jobsApi: {
      ...actual.jobsApi,
      getAdminJobs: vi.fn(),
      updateJob: vi.fn(),
      deleteJob: vi.fn(),
    },
  };
});

const SAMPLE_JOBS = [
  {
    _id: 'job1',
    title: 'Software Engineer',
    company: 'Acme Corp',
    jobType: 'full-time',
    category: 'alumni-posted',
    location: 'Hyderabad',
    salary: '12 LPA',
    status: 'pending',
    applicationMethod: 'internal',
    deadline: '2027-05-01T00:00:00.000Z',
    createdAt: '2026-12-01T10:00:00.000Z',
    description: 'Build web apps.',
    requiredSkills: ['React'],
    eligibleDepartments: ['CSE'],
    eligibleGraduationYears: [2026],
    jdFilename: 'Acme_JD.pdf',
    postedBy: { _id: 'u1', name: 'Alumni One', role: 'alumni' },
  },
];

beforeEach(() => {
  jobsApi.getAdminJobs.mockResolvedValue({
    data: {
      jobs: SAMPLE_JOBS,
      total: 1,
      page: 1,
      pages: 1,
      counts: { total: 1, pending: 1, approved: 0, rejected: 0 },
    },
  });
  jobsApi.updateJob.mockResolvedValue({ data: { job: SAMPLE_JOBS[0] } });
  jobsApi.deleteJob.mockResolvedValue({ data: { message: 'Job deleted.' } });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdminJobManagementPage', () => {
  it('renders jobs, opens edit modal to update, and requires confirmation before delete', async () => {
    render(
      <MemoryRouter>
        <AdminJobManagementPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Software Engineer')).toBeTruthy();
    expect(screen.getByText('Acme Corp')).toBeTruthy();
    expect(screen.getByText('12 LPA')).toBeTruthy();
    expect(screen.getByText('Alumni One')).toBeTruthy();

    // Open Edit modal
    fireEvent.click(screen.getByRole('button', { name: /Edit Software Engineer/i }));
    expect(screen.getByText('Edit Job')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(jobsApi.updateJob).toHaveBeenCalledWith('job1', expect.objectContaining({
        title: 'Software Engineer',
        company: 'Acme Corp',
        salary: '12 LPA',
      }));
    });

    // Clicking Delete opens confirmation modal without deleting yet
    fireEvent.click(screen.getByRole('button', { name: /Delete Software Engineer/i }));
    expect(screen.getByText(/Delete Job Posting/i)).toBeTruthy();
    expect(jobsApi.deleteJob).not.toHaveBeenCalled();

    // Confirm Delete triggers deleteJob
    fireEvent.click(screen.getByRole('button', { name: /Confirm Delete/i }));
    await waitFor(() => {
      expect(jobsApi.deleteJob).toHaveBeenCalledWith('job1');
    });
  });
});
