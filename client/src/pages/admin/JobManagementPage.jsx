import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import {
  Briefcase, Search, Eye, Edit2, Trash2, Plus, ChevronLeft, ChevronRight,
  Clock, CheckCircle, XCircle, FileText, X, Save, AlertTriangle,
} from 'lucide-react';
import { jobsApi, getErrorMessage } from '../../services/api';
import { StatCard, EmptyState, LoadingSpinner, StatusBadge } from '../../components/ui';
import JDFileUpload, { buildJobPayload } from '../../components/JDFileUpload';
import { formatDate, DEPARTMENTS, GRADUATION_YEARS } from '../../utils/helpers';

function toDateInputValue(dateVal) {
  if (!dateVal) return '';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
}

function EditJobModal({ job, onClose, onSaved }) {
  const [form, setForm] = useState({
    title: job.title || '',
    company: job.company || '',
    location: job.location || '',
    salary: job.salary || '',
    jobType: job.jobType || 'full-time',
    category: job.category || 'placement',
    status: job.status || 'pending',
    applicationMethod: job.applicationMethod || 'external',
    externalUrl: job.externalUrl || '',
    deadline: toDateInputValue(job.deadline),
    description: job.description || '',
    requiredSkills: job.requiredSkills || [],
    eligibleDepartments: job.eligibleDepartments || [],
    eligibleGraduationYears: job.eligibleGraduationYears || [],
    minCGPA: job.minCGPA ?? '',
    minPercentage: job.minPercentage ?? '',
    maxBacklogs: job.maxBacklogs ?? 0,
    additionalEligibility: job.additionalEligibility || '',
  });
  const [skillInput, setSkillInput] = useState('');
  const [jdFile, setJdFile] = useState(null);
  const [removeJd, setRemoveJd] = useState(false);
  const [saving, setSaving] = useState(false);

  const setField = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const addSkill = () => {
    const s = skillInput.trim();
    if (s && !form.requiredSkills.includes(s)) {
      setForm((prev) => ({ ...prev, requiredSkills: [...prev.requiredSkills, s] }));
      setSkillInput('');
    }
  };

  const toggleDept = (d) =>
    setForm((prev) => ({
      ...prev,
      eligibleDepartments: prev.eligibleDepartments.includes(d)
        ? prev.eligibleDepartments.filter((x) => x !== d)
        : [...prev.eligibleDepartments, d],
    }));

  const toggleYear = (y) =>
    setForm((prev) => ({
      ...prev,
      eligibleGraduationYears: prev.eligibleGraduationYears.includes(y)
        ? prev.eligibleGraduationYears.filter((x) => x !== y)
        : [...prev.eligibleGraduationYears, y],
    }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.company.trim() || !form.description.trim() || !form.deadline) {
      toast.error('Title, company, description, and deadline are required.');
      return;
    }
    if (form.applicationMethod === 'external' && !form.externalUrl.trim()) {
      toast.error('External URL is required for external application method.');
      return;
    }

    setSaving(true);
    try {
      const payload = buildJobPayload(
        {
          ...form,
          minCGPA: form.minCGPA !== '' ? parseFloat(form.minCGPA) : '',
          minPercentage: form.minPercentage !== '' ? parseFloat(form.minPercentage) : '',
          maxBacklogs: form.maxBacklogs !== '' ? parseInt(form.maxBacklogs, 10) : 0,
        },
        jdFile,
        removeJd
      );
      await jobsApi.updateJob(job._id, payload);
      toast.success('Job updated successfully.');
      onSaved();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="card w-full max-w-3xl max-h-[90vh] overflow-y-auto scrollbar-thin p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 mb-5 border-b border-slate-200 dark:border-slate-700">
          <div>
            <h2 className="section-title">Edit Job</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Update job details, status, eligibility, or replace the attached JD document.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost p-1.5" aria-label="Close modal">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Job Title <span className="text-red-500">*</span></label>
              <input value={form.title} onChange={setField('title')} className="input" />
            </div>
            <div>
              <label className="label">Company <span className="text-red-500">*</span></label>
              <input value={form.company} onChange={setField('company')} className="input" />
            </div>
            <div>
              <label className="label">Location</label>
              <input value={form.location} onChange={setField('location')} className="input" placeholder="e.g. Hyderabad / Remote" />
            </div>
            <div>
              <label className="label">Salary / CTC</label>
              <input value={form.salary} onChange={setField('salary')} className="input" placeholder="e.g. 8–12 LPA" />
            </div>
            <div>
              <label className="label">Job Role / Type</label>
              <select value={form.jobType} onChange={setField('jobType')} className="input">
                {['full-time', 'part-time', 'internship', 'contract', 'remote'].map((t) => (
                  <option key={t} value={t} className="capitalize">{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Category</label>
              <select value={form.category} onChange={setField('category')} className="input">
                <option value="placement">Placement Drive</option>
                <option value="off-campus">Off-Campus</option>
                <option value="alumni-posted">Alumni Posted</option>
              </select>
            </div>
            <div>
              <label className="label">Job Status</label>
              <select value={form.status} onChange={setField('status')} className="input">
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label className="label">Application Deadline <span className="text-red-500">*</span></label>
              <input type="date" value={form.deadline} onChange={setField('deadline')} className="input" />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Application Method</label>
              <select value={form.applicationMethod} onChange={setField('applicationMethod')} className="input">
                <option value="external">External (redirect to URL)</option>
                <option value="internal">Internal (apply via GradLink)</option>
              </select>
            </div>
            {form.applicationMethod === 'external' && (
              <div>
                <label className="label">External URL <span className="text-red-500">*</span></label>
                <input type="url" value={form.externalUrl} onChange={setField('externalUrl')} className="input" placeholder="https://..." />
              </div>
            )}
          </div>

          <div>
            <label className="label">Job Description <span className="text-red-500">*</span></label>
            <textarea rows={4} value={form.description} onChange={setField('description')} className="input resize-none" />
          </div>

          <JDFileUpload
            file={jdFile}
            existingFilename={!removeJd ? job.jdFilename : null}
            onSelectFile={(f) => { setJdFile(f); setRemoveJd(false); }}
            onRemoveFile={() => {
              setJdFile(null);
              if (job.jdFilename) setRemoveJd(true);
            }}
          />

          <div>
            <label className="label">Required Skills</label>
            <div className="flex gap-2 mb-2">
              <input
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }}
                className="input flex-1"
                placeholder="Type skill and press Enter…"
              />
              <button type="button" onClick={addSkill} className="btn-secondary">Add</button>
            </div>
            <div className="flex flex-wrap gap-2">
              {form.requiredSkills.map((s) => (
                <span key={s} className="badge-blue flex items-center gap-1">
                  {s}{' '}
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, requiredSkills: prev.requiredSkills.filter((x) => x !== s) }))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="label">Min CGPA</label>
              <input type="number" step="0.1" min="0" max="10" value={form.minCGPA} onChange={setField('minCGPA')} className="input" placeholder="e.g. 7.0" />
            </div>
            <div>
              <label className="label">Min Percentage</label>
              <input type="number" step="1" min="0" max="100" value={form.minPercentage} onChange={setField('minPercentage')} className="input" placeholder="e.g. 60" />
            </div>
            <div>
              <label className="label">Max Backlogs</label>
              <input type="number" min="0" value={form.maxBacklogs} onChange={setField('maxBacklogs')} className="input" />
            </div>
          </div>

          <div>
            <label className="label">Eligible Departments <span className="text-xs text-slate-400">(leave empty = all)</span></label>
            <div className="flex flex-wrap gap-2">
              {DEPARTMENTS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDept(d)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    form.eligibleDepartments.includes(d)
                      ? 'bg-brand-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label">Eligible Graduation Years <span className="text-xs text-slate-400">(leave empty = all)</span></label>
            <div className="flex flex-wrap gap-2">
              {GRADUATION_YEARS.map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => toggleYear(y)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    form.eligibleGraduationYears.includes(y)
                      ? 'bg-brand-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label">Additional Eligibility Notes</label>
            <textarea rows={2} value={form.additionalEligibility} onChange={setField('additionalEligibility')} className="input resize-none" />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-700">
            <button type="button" onClick={onClose} disabled={saving} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? <LoadingSpinner size="sm" /> : <><Save className="h-4 w-4" /> Save Changes</>}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

export default function AdminJobManagementPage() {
  const [jobs, setJobs] = useState([]);
  const [counts, setCounts] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [postedByFilter, setPostedByFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [editingJob, setEditingJob] = useState(null);
  const [deletingJob, setDeletingJob] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 20 };
      if (search.trim()) params.search = search.trim();
      if (statusFilter !== 'all') params.status = statusFilter;
      if (categoryFilter !== 'all') params.category = categoryFilter;
      if (postedByFilter !== 'all') params.postedByRole = postedByFilter;

      const res = await jobsApi.getAdminJobs(params);
      setJobs(res.data.jobs || []);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.pages || 1);
      if (res.data.counts) setCounts(res.data.counts);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, categoryFilter, postedByFilter, page]);

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  const confirmDelete = async () => {
    if (!deletingJob) return;
    setDeleting(true);
    try {
      await jobsApi.deleteJob(deletingJob._id);
      toast.success('Job deleted successfully.');
      setDeletingJob(null);
      fetchJobs();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Job Management</h1>
          <p className="page-subtitle">View, edit, approve, and manage all jobs posted by alumni and administrators.</p>
        </div>
        <Link to="../jobs/post" className="btn-primary self-start sm:self-auto">
          <Plus className="h-4 w-4" /> Post a Job
        </Link>
      </div>

      {/* Status-wise counts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Jobs" value={counts.total} icon={Briefcase} color="blue" />
        <StatCard title="Pending" value={counts.pending} icon={Clock} color="yellow" />
        <StatCard title="Approved" value={counts.approved} icon={CheckCircle} color="green" />
        <StatCard title="Rejected" value={counts.rejected} icon={XCircle} color="red" />
      </div>

      {/* Search & Filters */}
      <div className="card p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="input pl-9 text-sm"
            placeholder="Search title, company, location…"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="input text-sm"
          aria-label="Filter by status"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
          className="input text-sm"
          aria-label="Filter by category"
        >
          <option value="all">All Categories</option>
          <option value="placement">Placement Drive</option>
          <option value="off-campus">Off-Campus</option>
          <option value="alumni-posted">Alumni Posted</option>
        </select>
        <select
          value={postedByFilter}
          onChange={(e) => { setPostedByFilter(e.target.value); setPage(1); }}
          className="input text-sm"
          aria-label="Filter by poster"
        >
          <option value="all">All Posters</option>
          <option value="alumni">Alumni</option>
          <option value="admin">Admin</option>
        </select>
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex justify-center py-12"><LoadingSpinner size="lg" /></div>
      ) : jobs.length === 0 ? (
        <EmptyState icon={Briefcase} title="No jobs found" description="No jobs match the current search or filters." />
      ) : (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Showing {jobs.length} of {total} jobs</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[900px]">
              <thead className="bg-slate-50 dark:bg-slate-700/50">
                <tr>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Job Title / Company</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Role / Type</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Location &amp; CTC</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Posted By</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Posted Date</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Status</th>
                  <th className="text-left py-3 px-4 font-medium text-slate-500 dark:text-slate-400">Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job._id} className="border-t border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors">
                    <td className="py-3 px-4">
                      <Link to={`../jobs/${job._id}`} className="font-medium text-slate-800 dark:text-slate-200 hover:text-brand-600 transition-colors">
                        {job.title}
                      </Link>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{job.company}</p>
                      {job.jdFilename && (
                        <span className="inline-flex items-center gap-1 text-xs text-brand-600 dark:text-brand-400 mt-0.5">
                          <FileText className="h-3 w-3" /> {job.jdFilename}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span className="badge-blue capitalize">{job.jobType}</span>
                      <p className="text-xs text-slate-400 capitalize mt-1">{job.category}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      <p>{job.location || '—'}</p>
                      <p className="text-slate-400 mt-0.5">{job.salary || 'Salary not specified'}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-sm text-slate-700 dark:text-slate-300">{job.postedBy?.name || 'Unknown'}</p>
                      <span className="badge-gray capitalize mt-0.5">{job.postedBy?.role || '—'}</span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                      <p>{formatDate(job.createdAt)}</p>
                      <p className="text-slate-400 mt-0.5">Due: {formatDate(job.deadline)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={job.status} />
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1">
                        <Link
                          to={`../jobs/${job._id}`}
                          className="btn-ghost p-1.5"
                          title="View job details"
                          aria-label={`View ${job.title}`}
                        >
                          <Eye className="h-4 w-4" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setEditingJob(job)}
                          className="btn-ghost p-1.5 text-brand-600 dark:text-brand-400"
                          title="Edit job"
                          aria-label={`Edit ${job.title}`}
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingJob(job)}
                          className="btn-ghost p-1.5 text-red-500 hover:text-red-600 dark:text-red-400"
                          title="Delete job"
                          aria-label={`Delete ${job.title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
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

      {/* Edit Modal */}
      {editingJob && (
        <EditJobModal
          job={editingJob}
          onClose={() => setEditingJob(null)}
          onSaved={() => {
            setEditingJob(null);
            fetchJobs();
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deletingJob && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => !deleting && setDeletingJob(null)}>
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="card p-6 max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 mb-4">
              <div className="h-10 w-10 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <h3 className="section-title">Delete Job Posting</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Are you sure you want to delete <span className="font-semibold text-slate-800 dark:text-slate-200">{deletingJob.title}</span> at <span className="font-semibold text-slate-800 dark:text-slate-200">{deletingJob.company}</span>? This action cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setDeletingJob(null)} disabled={deleting} className="btn-secondary">
                Cancel
              </button>
              <button type="button" onClick={confirmDelete} disabled={deleting} className="btn-danger">
                {deleting ? <LoadingSpinner size="sm" /> : <><Trash2 className="h-4 w-4" /> Confirm Delete</>}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
