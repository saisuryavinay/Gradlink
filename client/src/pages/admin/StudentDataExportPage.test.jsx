// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AdminStudentDataExportPage from './StudentDataExportPage';
import { adminApi } from '../../services/api';

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      getStudentExportData: vi.fn(),
      exportStudentsExcel: vi.fn(),
      downloadStudentResume: vi.fn(),
    },
  };
});

const MOCK_STUDENTS = [
  {
    studentId: 's1',
    name: 'Aarav Rao',
    rollNumber: '',
    email: '22a91a0501@acet.ac.in',
    phone: '',
    department: 'CSE',
    graduationYear: 2026,
    cgpa: 8.75,
    percentage: 86.5,
    backlogs: 0,
    skills: ['Python', 'React.js'],
    linkedinUrl: 'https://linkedin.com/in/aarav',
    githubUrl: 'https://github.com/aarav',
    portfolioUrl: '',
    hasResume: true,
    resumeFilename: 'Aarav_Resume.pdf',
    resumeUploadedAt: '2026-10-15T10:00:00.000Z',
    applications: [
      {
        applicationId: 'a1',
        jobId: 'j1',
        company: 'Infosys',
        jobTitle: 'Systems Engineer',
        appliedAt: '2026-11-01T09:00:00.000Z',
        status: 'shortlisted',
      },
    ],
  },
];

beforeEach(() => {
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
  globalThis.URL.revokeObjectURL = vi.fn();

  adminApi.getStudentExportData.mockResolvedValue({
    data: {
      students: MOCK_STUDENTS,
      total: 1,
      page: 1,
      pages: 1,
      summary: { totalStudents: 1, withResume: 1, withApplications: 1, totalApplications: 1 },
    },
  });
  adminApi.exportStudentsExcel.mockResolvedValue({ data: new Blob(['xlsx']) });
  adminApi.downloadStudentResume.mockResolvedValue({ data: new Blob(['pdf']) });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AdminStudentDataExportPage', () => {
  it('displays students, filters data, downloads individual resume, and exports Excel', async () => {
    render(<AdminStudentDataExportPage />);

    expect(await screen.findByText('Aarav Rao')).toBeTruthy();
    expect(screen.getByText('Infosys')).toBeTruthy();

    // Filter by department and verify both fetch and Excel export receive the filter
    fireEvent.change(screen.getByLabelText(/Filter by department/i), { target: { value: 'CSE' } });

    await waitFor(() => {
      expect(adminApi.getStudentExportData).toHaveBeenLastCalledWith(
        expect.objectContaining({ department: 'CSE', page: 1, limit: 20 })
      );
    });

    // Click Export to Excel (filtered)
    fireEvent.click(screen.getByRole('button', { name: /Export to Excel/i }));
    await waitFor(() => {
      expect(adminApi.exportStudentsExcel).toHaveBeenCalledWith(
        expect.objectContaining({ department: 'CSE' })
      );
    });

    // Click Export All Students (no filters)
    fireEvent.click(screen.getByRole('button', { name: /Export All Students/i }));
    await waitFor(() => {
      expect(adminApi.exportStudentsExcel).toHaveBeenLastCalledWith({});
    });

    // Click individual Resume download
    fireEvent.click(screen.getByRole('button', { name: /Resume/i }));
    await waitFor(() => {
      expect(adminApi.downloadStudentResume).toHaveBeenCalledWith('s1');
    });
  });
});
