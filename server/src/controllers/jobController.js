import path from 'path';
import mongoose from 'mongoose';
import { GridFSBucket } from 'mongodb';
import { Readable } from 'stream';
import Job from '../models/Job.js';
import SavedJob from '../models/SavedJob.js';
import JobApplication from '../models/JobApplication.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import StudentProfile from '../models/StudentProfile.js';

function getJDBucket() {
  if (!mongoose.connection.db) throw new Error('Database not connected.');
  return new GridFSBucket(mongoose.connection.db, { bucketName: 'jds' });
}

function parseArrayField(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return val.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

async function uploadJDToGridFS(file, jobId, userId) {
  if (!file?.buffer || file.buffer.length === 0) {
    throw Object.assign(new Error('Uploaded JD file is empty.'), { statusCode: 400 });
  }
  const bucket = getJDBucket();
  const ext = path.extname(file.originalname).toLowerCase() || '.pdf';
  const safeName = `jd_${jobId}_${Date.now()}${ext}`;
  const uploadStream = bucket.openUploadStream(safeName, {
    contentType: file.mimetype,
    metadata: { jobId, uploadedBy: userId, originalFilename: file.originalname },
  });

  await new Promise((resolve, reject) => {
    Readable.from(file.buffer).pipe(uploadStream);
    uploadStream.on('finish', resolve);
    uploadStream.on('error', reject);
  });

  return uploadStream.id;
}

async function deleteJDFromGridFS(fileId) {
  if (!fileId) return;
  try {
    await getJDBucket().delete(new mongoose.Types.ObjectId(fileId));
  } catch {
    // Missing file in GridFS — ignore so job operations remain resilient
  }
}

const checkEligibility = (job, user, studentProfile) => {
  const reasons = [];

  if (job.eligibleDepartments?.length && !job.eligibleDepartments.includes(user.department)) {
    reasons.push(`Your department (${user.department}) is not eligible. Eligible: ${job.eligibleDepartments.join(', ')}`);
  }
  if (job.eligibleGraduationYears?.length && !job.eligibleGraduationYears.includes(user.graduationYear)) {
    reasons.push(`Your graduation year (${user.graduationYear}) is not eligible.`);
  }
  if (studentProfile) {
    const score = studentProfile.cgpa ?? (studentProfile.percentage != null ? studentProfile.percentage / 10 : null);
    if (job.minCGPA && (score == null || score < job.minCGPA)) {
      reasons.push(`Minimum CGPA required: ${job.minCGPA}. Your CGPA: ${studentProfile.cgpa ?? 'not set'}`);
    }
    if (job.minPercentage && (studentProfile.percentage == null || studentProfile.percentage < job.minPercentage)) {
      reasons.push(`Minimum percentage required: ${job.minPercentage}%. Your percentage: ${studentProfile.percentage ?? 'not set'}`);
    }
    if (job.maxBacklogs != null && (studentProfile.backlogs ?? 0) > job.maxBacklogs) {
      reasons.push(`Maximum backlogs allowed: ${job.maxBacklogs}. Your backlogs: ${studentProfile.backlogs}`);
    }
  }

  return { eligible: reasons.length === 0, reasons };
};

// POST /api/jobs — admin creates, alumni submits
export const createJob = async (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const isAlumni = req.user.role === 'alumni';

    if (!isAdmin && !isAlumni) {
      return res.status(403).json({ message: 'Only admins and alumni can post jobs.' });
    }

    const {
      company, title, description, location, salary, jobType, category,
      requiredSkills, eligibleDepartments, eligibleGraduationYears,
      minCGPA, minPercentage, maxBacklogs, additionalEligibility,
      applicationMethod, externalUrl, applicationFormFields, deadline,
    } = req.body;

    // Alumni can only post alumni-posted jobs
    if (isAlumni && category !== 'alumni-posted') {
      return res.status(400).json({ message: 'Alumni can only submit alumni-posted job vacancies.' });
    }

    if (applicationMethod === 'external' && !externalUrl) {
      return res.status(400).json({ message: 'External URL is required for external application method.' });
    }

    const parsedSkills = parseArrayField(requiredSkills);
    const parsedDepts = parseArrayField(eligibleDepartments);
    const parsedYears = parseArrayField(eligibleGraduationYears).map(Number).filter((n) => !Number.isNaN(n));
    const parsedFormFields = parseArrayField(applicationFormFields);

    const job = new Job({
      company: company?.trim(),
      title: title?.trim(),
      description: description?.trim(),
      location: location?.trim(),
      salary: salary?.trim(),
      jobType,
      category,
      requiredSkills: parsedSkills,
      eligibleDepartments: parsedDepts,
      eligibleGraduationYears: parsedYears,
      minCGPA: minCGPA !== undefined && minCGPA !== '' ? parseFloat(minCGPA) : undefined,
      minPercentage: minPercentage !== undefined && minPercentage !== '' ? parseFloat(minPercentage) : undefined,
      maxBacklogs: maxBacklogs !== undefined && maxBacklogs !== '' ? parseInt(maxBacklogs, 10) : 0,
      additionalEligibility: additionalEligibility?.trim(),
      applicationMethod,
      externalUrl: externalUrl?.trim(),
      applicationFormFields: parsedFormFields,
      deadline: new Date(deadline),
      status: isAdmin ? 'approved' : 'pending',
      postedBy: req.user._id,
    });

    // Validate before touching GridFS so invalid payloads leave no orphaned files
    await job.validate();

    let uploadedFileId = null;
    if (req.file) {
      uploadedFileId = await uploadJDToGridFS(req.file, job._id, req.user._id);
      job.jdFileId = uploadedFileId;
      job.jdFilename = path.basename(req.file.originalname);
      job.jdMimeType = req.file.mimetype;
      job.jdUrl = `/api/jobs/${job._id}/jd`;
    }

    try {
      await job.save();
    } catch (saveErr) {
      await deleteJDFromGridFS(uploadedFileId);
      throw saveErr;
    }

    res.status(201).json({
      message: isAdmin
        ? 'Job posted successfully.'
        : 'Job submitted for administrator review.',
      job,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/jobs — list jobs
export const getJobs = async (req, res, next) => {
  try {
    const { category, expired, page = 1, limit = 12, search } = req.query;
    const now = new Date();
    const query = { status: 'approved' };

    if (category) query.category = category;

    if (expired === 'true') {
      query.deadline = { $lt: now };
    } else {
      query.deadline = { $gte: now };
    }

    if (search) {
      query.$or = [
        { company: { $regex: search, $options: 'i' } },
        { title: { $regex: search, $options: 'i' } },
      ];
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await Job.countDocuments(query);
    const jobs = await Job.find(query)
      .populate('postedBy', 'name currentCompany')
      .skip(skip)
      .limit(parseInt(limit))
      .sort({ createdAt: -1 });

    res.json({ jobs, total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) });
  } catch (error) {
    next(error);
  }
};

// GET /api/jobs/admin/all — admin lists all jobs across all statuses and posters
export const getAdminJobs = async (req, res, next) => {
  try {
    const { status, category, postedByRole, search, page = 1, limit = 20 } = req.query;
    const query = {};

    if (status && status !== 'all') query.status = status;
    if (category && category !== 'all') query.category = category;

    if (postedByRole && ['admin', 'alumni'].includes(postedByRole)) {
      const posterIds = await User.find({ role: postedByRole }).distinct('_id');
      query.postedBy = { $in: posterIds };
    }

    if (search && search.trim()) {
      const regex = { $regex: search.trim(), $options: 'i' };
      query.$or = [
        { title: regex },
        { company: regex },
        { location: regex },
        { salary: regex },
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [
      jobs,
      total,
      allCount,
      pendingCount,
      approvedCount,
      rejectedCount,
    ] = await Promise.all([
      Job.find(query)
        .populate('postedBy', 'name email role currentCompany')
        .skip(skip)
        .limit(limitNum)
        .sort({ createdAt: -1 }),
      Job.countDocuments(query),
      Job.countDocuments(),
      Job.countDocuments({ status: 'pending' }),
      Job.countDocuments({ status: 'approved' }),
      Job.countDocuments({ status: 'rejected' }),
    ]);

    res.json({
      jobs,
      total,
      page: pageNum,
      pages: Math.max(1, Math.ceil(total / limitNum)),
      counts: {
        total: allCount,
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
      },
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/jobs/:id
export const getJob = async (req, res, next) => {
  try {
    const job = await Job.findById(req.params.id).populate('postedBy', 'name currentCompany');
    if (!job) return res.status(404).json({ message: 'Job not found.' });

    let eligibility = null;
    if (req.user?.role === 'student') {
      const profile = await StudentProfile.findOne({ user: req.user._id });
      eligibility = checkEligibility(job, req.user, profile);
    }

    res.json({ job, eligibility });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/jobs/:id/approve — admin approves/rejects
export const reviewJob = async (req, res, next) => {
  try {
    const { status, adminNote } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Status must be approved or rejected.' });
    }

    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: 'Job not found.' });

    job.status = status;
    if (adminNote) job.adminNote = adminNote;
    if (status === 'approved') job.approvedAt = new Date();
    else job.rejectedAt = new Date();
    await job.save();

    // Notify the alumni who submitted
    const poster = await User.findById(job.postedBy);
    if (poster?.role === 'alumni') {
      await Notification.create({
        recipient: job.postedBy,
        type: status === 'approved' ? 'job_approved' : 'job_rejected',
        title: status === 'approved' ? 'Job Vacancy Approved' : 'Job Vacancy Rejected',
        message: status === 'approved'
          ? `Your job posting "${job.title}" at ${job.company} has been approved and is now visible to students.`
          : `Your job posting "${job.title}" at ${job.company} was not approved.`,
        link: '/dashboard/jobs',
      });
    }

    res.json({ message: `Job ${status}.`, job });
  } catch (error) {
    next(error);
  }
};

// GET /api/jobs/pending — admin
export const getPendingJobs = async (req, res, next) => {
  try {
    const jobs = await Job.find({ status: 'pending' })
      .populate('postedBy', 'name email currentCompany department')
      .sort({ createdAt: -1 });
    res.json({ jobs });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/jobs/:id — admin only
export const deleteJob = async (req, res, next) => {
  try {
    const job = await Job.findByIdAndDelete(req.params.id);
    if (!job) return res.status(404).json({ message: 'Job not found.' });
    await deleteJDFromGridFS(job.jdFileId);
    res.json({ message: 'Job deleted.' });
  } catch (error) {
    next(error);
  }
};

// PUT /api/jobs/:id — admin updates
export const updateJob = async (req, res, next) => {
  try {
    const existing = await Job.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Job not found.' });

    const allowedFields = [
      'title', 'company', 'description', 'location', 'salary',
      'jobType', 'category', 'requiredSkills', 'eligibleDepartments',
      'eligibleGraduationYears', 'minCGPA', 'minPercentage', 'maxBacklogs',
      'additionalEligibility', 'applicationMethod', 'externalUrl',
      'applicationFormFields', 'deadline', 'status',
    ];

    const setUpdates = {};
    const unsetUpdates = {};

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        setUpdates[field] = req.body[field];
      }
    });

    ['title', 'company', 'description', 'location', 'salary', 'additionalEligibility', 'externalUrl'].forEach((f) => {
      if (typeof setUpdates[f] === 'string') setUpdates[f] = setUpdates[f].trim();
    });

    if (setUpdates.requiredSkills !== undefined) setUpdates.requiredSkills = parseArrayField(setUpdates.requiredSkills);
    if (setUpdates.eligibleDepartments !== undefined) setUpdates.eligibleDepartments = parseArrayField(setUpdates.eligibleDepartments);
    if (setUpdates.eligibleGraduationYears !== undefined) {
      setUpdates.eligibleGraduationYears = parseArrayField(setUpdates.eligibleGraduationYears).map(Number).filter((n) => !Number.isNaN(n));
    }
    if (setUpdates.applicationFormFields !== undefined) setUpdates.applicationFormFields = parseArrayField(setUpdates.applicationFormFields);

    if (setUpdates.minCGPA !== undefined) {
      if (setUpdates.minCGPA === '' || setUpdates.minCGPA === null) {
        delete setUpdates.minCGPA;
        unsetUpdates.minCGPA = 1;
      } else {
        setUpdates.minCGPA = parseFloat(setUpdates.minCGPA);
      }
    }
    if (setUpdates.minPercentage !== undefined) {
      if (setUpdates.minPercentage === '' || setUpdates.minPercentage === null) {
        delete setUpdates.minPercentage;
        unsetUpdates.minPercentage = 1;
      } else {
        setUpdates.minPercentage = parseFloat(setUpdates.minPercentage);
      }
    }
    if (setUpdates.maxBacklogs !== undefined) {
      setUpdates.maxBacklogs = setUpdates.maxBacklogs === '' || setUpdates.maxBacklogs === null
        ? 0
        : parseInt(setUpdates.maxBacklogs, 10);
    }
    if (setUpdates.deadline !== undefined) {
      setUpdates.deadline = new Date(setUpdates.deadline);
    }

    const effectiveMethod = setUpdates.applicationMethod ?? existing.applicationMethod;
    const effectiveExternalUrl = setUpdates.externalUrl ?? existing.externalUrl;
    if (effectiveMethod === 'external' && !effectiveExternalUrl) {
      return res.status(400).json({ message: 'External URL is required for external application method.' });
    }

    if (setUpdates.status && setUpdates.status !== existing.status) {
      if (setUpdates.status === 'approved') setUpdates.approvedAt = new Date();
      else if (setUpdates.status === 'rejected') setUpdates.rejectedAt = new Date();
    }

    const removeJd = req.body.removeJd === true || req.body.removeJd === 'true';

    if (req.file) {
      const newFileId = await uploadJDToGridFS(req.file, existing._id, req.user._id);
      await deleteJDFromGridFS(existing.jdFileId);
      setUpdates.jdFileId = newFileId;
      setUpdates.jdFilename = path.basename(req.file.originalname);
      setUpdates.jdMimeType = req.file.mimetype;
      setUpdates.jdUrl = `/api/jobs/${existing._id}/jd`;
    } else if (removeJd && existing.jdFileId) {
      await deleteJDFromGridFS(existing.jdFileId);
      setUpdates.jdFileId = null;
      unsetUpdates.jdFilename = 1;
      unsetUpdates.jdMimeType = 1;
      unsetUpdates.jdUrl = 1;
    }

    const updateDoc = { $set: setUpdates };
    if (Object.keys(unsetUpdates).length > 0) {
      updateDoc.$unset = unsetUpdates;
    }

    const job = await Job.findByIdAndUpdate(req.params.id, updateDoc, { new: true, runValidators: true })
      .populate('postedBy', 'name email role currentCompany');
    res.json({ message: 'Job updated.', job });
  } catch (error) {
    next(error);
  }
};

// GET /api/jobs/:id/jd — view/download attached Job Description file
export const downloadJobJD = async (req, res, next) => {
  try {
    const job = await Job.findById(req.params.id).select('status postedBy jdFileId jdFilename jdMimeType');
    if (!job || !job.jdFileId) {
      return res.status(404).json({ message: 'No Job Description document attached to this job.' });
    }

    if (job.status !== 'approved') {
      const isAdmin = req.user.role === 'admin';
      const isPoster = job.postedBy?.equals(req.user._id);
      if (!isAdmin && !isPoster) {
        return res.status(403).json({ message: 'You do not have permission to access this Job Description.' });
      }
    }

    const bucket = getJDBucket();
    const fileId = new mongoose.Types.ObjectId(job.jdFileId);
    const files = await bucket.find({ _id: fileId }).toArray();
    if (!files.length) {
      return res.status(404).json({ message: 'Job Description file not found.' });
    }

    const safeName = path.basename(job.jdFilename || 'job-description.pdf').replace(/["\r\n]/g, '');
    const ext = path.extname(safeName).toLowerCase();
    const fallbackMime =
      ext === '.docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === '.doc'
        ? 'application/msword'
        : 'application/pdf';

    const contentType = job.jdMimeType || files[0].contentType || fallbackMime;
    const disposition = req.query.inline === 'true' ? 'inline' : 'attachment';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);

    const downloadStream = bucket.openDownloadStream(fileId);
    downloadStream.on('error', (err) => {
      if (!res.headersSent) next(err);
    });
    downloadStream.pipe(res);
  } catch (error) {
    next(error);
  }
};

// --- Saved Jobs ---
export const saveJob = async (req, res, next) => {
  try {
    const job = await Job.findOne({ _id: req.params.id, status: 'approved' });
    if (!job) return res.status(404).json({ message: 'Job not found.' });

    await SavedJob.create({ student: req.user._id, job: req.params.id });
    res.status(201).json({ message: 'Job saved.' });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Job already saved.' });
    next(error);
  }
};

export const unsaveJob = async (req, res, next) => {
  try {
    await SavedJob.findOneAndDelete({ student: req.user._id, job: req.params.id });
    res.json({ message: 'Job removed from saved jobs.' });
  } catch (error) {
    next(error);
  }
};

export const getSavedJobs = async (req, res, next) => {
  try {
    const now = new Date();
    const saved = await SavedJob.find({ student: req.user._id })
      .populate({
        path: 'job',
        match: { status: 'approved' },
        populate: { path: 'postedBy', select: 'name currentCompany' },
      })
      .sort({ createdAt: -1 });

    const validSaved = saved.filter((s) => s.job !== null);
    res.json({ savedJobs: validSaved });
  } catch (error) {
    next(error);
  }
};

// --- Applications ---
export const applyToJob = async (req, res, next) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: 'Job not found.' });
    if (job.status !== 'approved') return res.status(400).json({ message: 'This job is not available.' });
    if (job.deadline < new Date()) return res.status(400).json({ message: 'This job deadline has passed.' });
    if (job.applicationMethod !== 'internal') {
      return res.status(400).json({ message: 'This job uses an external application method.' });
    }

    const studentProfile = await StudentProfile.findOne({ user: req.user._id });
    const { eligible, reasons } = checkEligibility(job, req.user, studentProfile);
    if (!eligible) {
      return res.status(403).json({ message: 'You are not eligible for this job.', reasons });
    }

    const application = await JobApplication.create({
      student: req.user._id,
      job: req.params.id,
      formData: req.body.formData || {},
    });

    res.status(201).json({ message: 'Application submitted.', application });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'You have already applied to this job.' });
    next(error);
  }
};

// POST /api/jobs/:id/confirm-external
// Student self-confirms they completed an external application.
// Creates a JobApplication record with status 'submitted'.
// Idempotent: returns 200 if already confirmed (no duplicate created).
export const confirmExternalApplication = async (req, res, next) => {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: 'Job not found.' });
    if (job.status !== 'approved') return res.status(400).json({ message: 'This job is not available.' });
    if (job.applicationMethod !== 'external') {
      return res.status(400).json({ message: 'This endpoint is only for external application jobs.' });
    }

    // Check if already confirmed — return early instead of creating a duplicate
    const existing = await JobApplication.findOne({
      student: req.user._id,
      job: req.params.id,
    });
    if (existing) {
      return res.status(200).json({
        message: 'You have already confirmed this application.',
        application: existing,
        alreadyApplied: true,
      });
    }

    const application = await JobApplication.create({
      student: req.user._id,
      job: req.params.id,
      status: 'submitted',
      formData: {},
    });

    res.status(201).json({
      message: 'External application confirmed and recorded.',
      application,
    });
  } catch (error) {
    if (error.code === 11000) {
      // Race condition: duplicate key — fetch and return existing record
      const existing = await JobApplication.findOne({ student: req.user._id, job: req.params.id });
      return res.status(200).json({
        message: 'Application already confirmed.',
        application: existing,
        alreadyApplied: true,
      });
    }
    next(error);
  }
};

export const getMyApplications = async (req, res, next) => {
  try {
    const apps = await JobApplication.find({ student: req.user._id })
      .populate('job', 'company title jobType location deadline category status')
      .sort({ createdAt: -1 });
    res.json({ applications: apps });
  } catch (error) {
    next(error);
  }
};

export const getJobApplications = async (req, res, next) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const query = { job: req.params.id };
    if (status) query.status = status;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await JobApplication.countDocuments(query);
    const apps = await JobApplication.find(query)
      .populate('student', 'name email avatar department graduationYear')
      .skip(skip)
      .limit(parseInt(limit))
      .sort({ createdAt: -1 });

    res.json({ applications: apps, total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) });
  } catch (error) {
    next(error);
  }
};

export const updateApplicationStatus = async (req, res, next) => {
  try {
    const { status, adminNote } = req.body;
    const validStatuses = ['submitted', 'pending', 'shortlisted', 'rejected', 'selected'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ message: 'Invalid status.' });
    }

    const update = { status };
    if (adminNote !== undefined) update.adminNote = adminNote;

    const app = await JobApplication.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!app) return res.status(404).json({ message: 'Application not found.' });

    res.json({ message: 'Application status updated.', application: app });
  } catch (error) {
    next(error);
  }
};

// GET /api/jobs/alumni-submissions — alumni sees their own submissions
export const getMyJobSubmissions = async (req, res, next) => {
  try {
    const jobs = await Job.find({ postedBy: req.user._id }).sort({ createdAt: -1 });
    res.json({ jobs });
  } catch (error) {
    next(error);
  }
};
