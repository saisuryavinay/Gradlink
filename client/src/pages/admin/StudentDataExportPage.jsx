import { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import {
  Download, FileSpreadsheet, Users, FileText, Briefcase, Search,
  Linkedin, Github, Globe, ChevronLeft, ChevronRight, X, CheckCircle,
} from 'lucide-react';
import { adminApi, getErrorMessage } from '../../services/api';
import { StatCard, EmptyState, LoadingSpinner, StatusBadge } from '../../components/ui';
import { DEPARTMENTS, GRADUATION_YEARS, formatDate, downloadBlob } from '../../utils/helpers';

const EMPTY_FILTERS = {
  search: '',
  department: '',
  graduationYear: '',
  minCgpa: '',
  skill: '',
  hasResume: 'all',
  hasApplications: 'all',
};

function buildQueryParams(filters) {
  const params = {};
  if (filters.search.trim()) params.search = filters.search.trim();
  if (filters.department) params.department = filters.department;
  if (filters.graduationYear) params.graduationYear = filters.graduationYear;
  if (filters.minCgpa !== '') params.minCgpa = filters.minCgpa;
  if (filters.skill.trim()) params.skill = filters.skill.trim();
  if (filters.hasResume !== 'all') params.hasResume = filters.hasResume;
  if (filters.hasApplications !== 'all') params.hasApplications = filters.hasApplications;
  return params;
}

export default function AdminStudentDataExportPage() {
  const [students, setStudents] = useState([]);
  const [summary, setSummary] = useState({
    totalStudents: 0,
    withResume: 0,
    withApplications: 0,
    totalApplications: 0,
  });
  const [loading, setLoading] = useState(true);
  const [exportingFiltered, setExportingFiltered] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [downloadingResumeId, setDownloadingResumeId] = useState(null);
  const [expandedAppsId, setExpandedAppsId] = useState(null);

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const fetchStudents = useCallback(async () => {
    setLoading(true);
    try {
      const params = { ...buildQueryParams(filters), page, limit: 20 };
      const res = await adminApi.getStudentExportData(params);
      setStudents(res.data.students || []);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.pages || 1);
      if (res.data.summary) setSummary(res.data.summary);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => {
    fetchStudents();
  }, [fetchStudents]);

  const updateFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const hasActiveFilters = Object.entries(filters).some(([k, v]) =>
    k === 'hasResume' || k === 'hasApplications' ? v !== 'all' : v !== ''
  );

  const handleExportExcel = async (exportAll = false) => {
    const setBusy = exportAll ? setExportingAll : setExportingFiltered;
    setBusy(true);
    try {
      const params = exportAll ? {} : buildQueryParams(filters);
      const res = await adminApi.exportStudentsExcel(params);
      downloadBlob(res.data, 'GradLink_Student_Data_Export.xlsx');
      toast.success(
        exportAll
          ? 'Exported all students to GradLink_Student_Data_Export.xlsx.'
          : 'Exported filtered student data to GradLink_Student_Data_Export.xlsx.'
      );
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadResume = async (student) => {
    setDownloadingResumeId(student.studentId);
    try {
      const res = await adminApi.downloadStudentResume(student.studentId);
      const fallbackName = `${student.name.replace(/\s+/g, '_')}_resume.pdf`;
      downloadBlob(res.data, student.resumeFilename || fallbackName);
      toast.success('Resume downloaded.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDownloadingResumeId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Student Data Export</h1>
          <p className="page-subtitle">
            View student academic profiles, skills, resumes, and job applications, or export formatted Excel workbooks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => handleExportExcel(true)}
              disabled={exportingAll || exportingFiltered}
              className="btn-secondary"
            >
              {exportingAll
                ? <LoadingSpinner size="sm" />
                : <><Download className="h-4 w-4" /> Export All Students</>
              }
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExportExcel(false)}
            disabled={exportingFiltered || exportingAll}
            className="btn-primary"
          >
            {exportingFiltered
              ? <LoadingSpinner size="sm" />
              : <><FileSpreadsheet className="h-4 w-4" /> Export to Excel</>
            }
          </button>
        </div>
      </div>

      {/* Export Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Matching Students" value={summary.totalStudents} icon={Users} color="blue" />
        <StatCard title="Resumes Uploaded" value={summary.withResume} icon={FileText} color="green" />
        <StatCard title="Students Applied" value={summary.withApplications} icon={CheckCircle} color="purple" />
        <StatCard title="Total Applications" value={summary.totalApplications} icon={Briefcase} color="yellow" />
      </div>

      {/* Filters */}
      <div className="card p-4 space-y-3">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              value={filters.search}
              onChange={(e) => updateFilter('search', e.target.value)}
              className="input pl-9 text-sm"
              placeholder="Search name or email…"
            />
          </div>

          <select
            value={filters.department}
            onChange={(e) => updateFilter('department', e.target.value)}
            className="input text-sm"
            aria-label="Filter by department"
          >
            <option value="">All Departments</option>
            {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>

          <select
            value={filters.graduationYear}
            onChange={(e) => updateFilter('graduationYear', e.target.value)}
            className="input text-sm"
            aria-label="Filter by passout year"
          >
            <option value="">All Passout Years</option>
            {[...GRADUATION_YEARS].reverse().map((y) => <option key={y} value={y}>{y}</option>)}
          </select>

          <input
            type="number"
            step="0.1"
            min="0"
            max="10"
            value={filters.minCgpa}
            onChange={(e) => updateFilter('minCgpa', e.target.value)}
            className="input text-sm"
            placeholder="Minimum CGPA (e.g. 7.5)"
            aria-label="Filter by minimum CGPA"
          />

          <input
            value={filters.skill}
            onChange={(e) => updateFilter('skill', e.target.value)}
            className="input text-sm"
            placeholder="Filter by skills (e.g. React, Python)"
            aria-label="Filter by skills"
          />

          <select
            value={filters.hasResume}
            onChange={(e) => updateFilter('hasResume', e.target.value)}
            className="input text-sm"
            aria-label="Filter by resume status"
          >
            <option value="all">All Resume Statuses</option>
            <option value="true">Resume Uploaded</option>
            <option value="false">No Resume</option>
          </select>

          <select
            value={filters.hasApplications}
            onChange={(e) => updateFilter('hasApplications', e.target.value)}
            className="input text-sm"
            aria-label="Filter by job applications"
          >
            <option value="all">All Application Statuses</option>
            <option value="true">Applied for Jobs</option>
            <option value="false">No Applications</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => { setFilters(EMPTY_FILTERS); setPage(1); }}
              className="btn-secondary text-sm justify-center"
            >
              <X className="h-4 w-4" /> Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex justify-center py-12"><LoadingSpinner size="lg" /></div>
      ) : students.length === 0 ? (
        <EmptyState icon={Users} title="No students found" description="Try adjusting your filters or search criteria." />
      ) : (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Showing {students.length} of {total} students</span>
            <span>Workbook sheets: Overview, Skills, Job Applications, Resume Details</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[960px]">
              <thead className="bg-slate-50 dark:bg-slate-700/50">
                <tr>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Student</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Academics</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Skills &amp; Links</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Resume</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Applications</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const companies = [...new Set(s.applications.map((a) => a.company).filter(Boolean))];
                  const isExpanded = expandedAppsId === s.studentId;
                  return (
                    <tr key={s.studentId} className="border-t border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/30 align-top">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{s.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{s.email}</p>
                        {s.rollNumber && <p className="text-xs text-slate-400 mt-0.5">Roll: {s.rollNumber}</p>}
                        {s.phone && <p className="text-xs text-slate-400">Phone: {s.phone}</p>}
                      </td>

                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                        <p>{s.department || '—'} · {s.graduationYear || '—'}</p>
                        <p>CGPA: <span className="font-medium">{s.cgpa ?? '—'}</span></p>
                        <p className="text-slate-400">
                          {s.percentage != null ? `${s.percentage}% · ` : ''}Backlogs: {s.backlogs ?? 0}
                        </p>
                      </td>

                      <td className="py-3 px-4 max-w-[260px]">
                        {s.skills?.length > 0 ? (
                          <div className="flex flex-wrap gap-1 mb-2">
                            {s.skills.slice(0, 4).map((sk) => (
                              <span key={sk} className="badge-blue">{sk}</span>
                            ))}
                            {s.skills.length > 4 && (
                              <span className="badge-gray">+{s.skills.length - 4}</span>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 mb-2">No skills listed</p>
                        )}
                        <div className="flex items-center gap-2.5 text-slate-500 dark:text-slate-400">
                          {s.linkedinUrl && (
                            <a href={s.linkedinUrl} target="_blank" rel="noopener noreferrer" className="hover:text-brand-600" title="LinkedIn">
                              <Linkedin className="h-3.5 w-3.5" />
                            </a>
                          )}
                          {s.githubUrl && (
                            <a href={s.githubUrl} target="_blank" rel="noopener noreferrer" className="hover:text-slate-800 dark:hover:text-white" title="GitHub">
                              <Github className="h-3.5 w-3.5" />
                            </a>
                          )}
                          {s.portfolioUrl && (
                            <a href={s.portfolioUrl} target="_blank" rel="noopener noreferrer" className="hover:text-brand-600" title="Portfolio">
                              <Globe className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {s.hasResume ? (
                          <div className="space-y-1.5">
                            <span className="badge-green">Available</span>
                            {s.resumeFilename && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[160px]" title={s.resumeFilename}>
                                {s.resumeFilename}
                              </p>
                            )}
                            {s.resumeUploadedAt && (
                              <p className="text-xs text-slate-400">{formatDate(s.resumeUploadedAt)}</p>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDownloadResume(s)}
                              disabled={downloadingResumeId === s.studentId}
                              className="btn-secondary text-xs py-1 px-2.5"
                            >
                              {downloadingResumeId === s.studentId
                                ? <LoadingSpinner size="xs" />
                                : <><Download className="h-3.5 w-3.5" /> Resume</>
                              }
                            </button>
                          </div>
                        ) : (
                          <span className="badge-gray">Not uploaded</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {s.applications.length === 0 ? (
                          <span className="text-xs text-slate-400">None</span>
                        ) : (
                          <div className="space-y-1.5">
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              {s.applications.length} application{s.applications.length === 1 ? '' : 's'}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[220px] truncate" title={companies.join(', ')}>
                              {companies.join(', ')}
                            </p>
                            <button
                              type="button"
                              onClick={() => setExpandedAppsId(isExpanded ? null : s.studentId)}
                              className="text-xs text-brand-600 dark:text-brand-400 hover:underline"
                            >
                              {isExpanded ? 'Hide details' : 'View details'}
                            </button>
                            {isExpanded && (
                              <div className="mt-2 space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                                {s.applications.map((app) => (
                                  <div key={app.applicationId} className="text-xs flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="font-medium text-slate-700 dark:text-slate-300 truncate">{app.company}</p>
                                      <p className="text-slate-400 truncate">{app.jobTitle} · {formatDate(app.appliedAt)}</p>
                                    </div>
                                    <StatusBadge status={app.status} />
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="btn-secondary p-2">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm text-slate-600 dark:text-slate-400">Page {page} of {totalPages}</span>
          <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="btn-secondary p-2">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
