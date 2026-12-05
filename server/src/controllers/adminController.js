import path from 'path';
import mongoose from 'mongoose';
import { GridFSBucket } from 'mongodb';
import User from '../models/User.js';
import Job from '../models/Job.js';
import JobApplication from '../models/JobApplication.js';
import StudentProfile from '../models/StudentProfile.js';
import AlumniProfile from '../models/AlumniProfile.js';
import MentorshipRequest from '../models/MentorshipRequest.js';
import ProfessionalUpdate from '../models/ProfessionalUpdate.js';
import ResumeAnalysis from '../models/ResumeAnalysis.js';
import ConnectionRequest from '../models/ConnectionRequest.js';
import Conversation from '../models/Conversation.js';
import Message from '../models/Message.js';
import { categorizeStudentSkills, buildStudentExportWorkbook } from '../utils/studentExcelExporter.js';
import { createObjectCsvStringifier } from 'csv-writer';
import PDFDocument from 'pdfkit';

// GET /api/admin/dashboard
export const getDashboardStats = async (req, res, next) => {
  try {
    const now = new Date();

    const [
      totalStudents,
      totalAlumni,
      activeUsers,
      deactivatedUsers,
      activeJobs,
      pendingJobs,
      totalApplications,
      shortlisted,
      selected,
      pendingMentorships,
      activeMentorships,
      pendingProfessionalUpdates,
      upcomingDeadlines,
    ] = await Promise.all([
      User.countDocuments({ role: 'student', isActive: true }),
      User.countDocuments({ role: 'alumni', isActive: true }),
      User.countDocuments({ isActive: true }),
      User.countDocuments({ isActive: false }),
      Job.countDocuments({ status: 'approved', deadline: { $gte: now } }),
      Job.countDocuments({ status: 'pending' }),
      JobApplication.countDocuments(),
      JobApplication.countDocuments({ status: 'shortlisted' }),
      JobApplication.countDocuments({ status: 'selected' }),
      MentorshipRequest.countDocuments({ status: 'pending' }),
      MentorshipRequest.countDocuments({ status: 'accepted' }),
      ProfessionalUpdate.countDocuments({ status: 'pending' }),
      Job.find({ status: 'approved', deadline: { $gte: now, $lte: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) } })
        .select('company title deadline')
        .sort({ deadline: 1 })
        .limit(5),
    ]);

    res.json({
      stats: {
        totalStudents,
        totalAlumni,
        activeUsers,
        deactivatedUsers,
        activeJobs,
        pendingJobs,
        pendingJobApprovals: pendingJobs,
        totalApplications,
        shortlisted,
        selected,
        totalPlacements: selected,
        pendingMentorships,
        activeMentorships,
        pendingProfessionalUpdates,
      },
      upcomingDeadlines,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/users
export const getUsers = async (req, res, next) => {
  try {
    const { role, department, graduationYear, isActive, search, page = 1, limit = 20 } = req.query;
    const query = {};

    if (role) query.role = role;
    if (department) query.department = { $regex: department, $options: 'i' };
    if (graduationYear) query.graduationYear = parseInt(graduationYear);
    if (isActive !== undefined) query.isActive = isActive === 'true';
    if (search) query.$or = [{ name: { $regex: search, $options: 'i' } }, { email: { $regex: search, $options: 'i' } }];

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await User.countDocuments(query);
    const users = await User.find(query)
      .select('-password')
      .skip(skip)
      .limit(parseInt(limit))
      .sort({ createdAt: -1 });

    res.json({ users, total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/admin/users/:id/deactivate
export const deactivateUser = async (req, res, next) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ message: 'You cannot deactivate your own account.' });
    }
    const user = await User.findByIdAndUpdate(req.params.id, { isActive: false }, { new: true });
    if (!user) return res.status(404).json({ message: 'User not found.' });
    res.json({ message: 'Account deactivated.', user });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/admin/users/:id/reactivate
export const reactivateUser = async (req, res, next) => {
  try {
    const user = await User.findByIdAndUpdate(req.params.id, { isActive: true, deactivationRequestedAt: null }, { new: true });
    if (!user) return res.status(404).json({ message: 'User not found.' });
    res.json({ message: 'Account reactivated.', user });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/admin/users/:id/mentorship-restrict
export const toggleMentorshipRestrict = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user || user.role !== 'alumni') return res.status(404).json({ message: 'Alumni not found.' });
    user.mentorshipRestricted = !user.mentorshipRestricted;
    await user.save();
    res.json({ message: `Mentorship ${user.mentorshipRestricted ? 'restricted' : 'unrestricted'}.`, user });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/admin/users/:id/reset-password
export const adminResetPassword = async (req, res, next) => {
  try {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ message: 'New password must be at least 8 characters.' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });
    user.password = newPassword;
    await user.save();
    res.json({ message: 'Password reset successfully.' });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/applications
export const getAllApplications = async (req, res, next) => {
  try {
    const { jobId, status, search, page = 1, limit = 20 } = req.query;
    const query = {};
    if (jobId) query.job = jobId;
    if (status) query.status = status;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const total = await JobApplication.countDocuments(query);
    let apps = await JobApplication.find(query)
      .populate('student', 'name email avatar department graduationYear')
      .populate('job', 'company title category deadline')
      .select('+adminNote')
      .skip(skip)
      .limit(parseInt(limit))
      .sort({ createdAt: -1 });

    if (search) {
      const s = search.toLowerCase();
      apps = apps.filter(
        (a) => a.student?.name?.toLowerCase().includes(s) || a.student?.email?.toLowerCase().includes(s)
      );
    }

    res.json({ applications: apps, total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/reports/students-csv
export const exportStudentsCSV = async (req, res, next) => {
  try {
    const students = await User.find({ role: 'student' }).select('name email department graduationYear isActive');
    const profiles = await StudentProfile.find({ user: { $in: students.map((s) => s._id) } });
    const profileMap = Object.fromEntries(profiles.map((p) => [p.user.toString(), p]));
    const applications = await JobApplication.find({ status: 'selected' }).select('student');
    const selectedStudents = new Set(applications.map((a) => a.student.toString()));
    const shortlistedStudents = new Set(
      (await JobApplication.find({ status: 'shortlisted' }).select('student')).map((a) => a.student.toString())
    );

    const records = students.map((s) => {
      const profile = profileMap[s._id.toString()];
      const isSelected = selectedStudents.has(s._id.toString());
      const isShortlisted = shortlistedStudents.has(s._id.toString());
      return {
        name: s.name,
        email: s.email,
        department: s.department || '',
        graduationYear: s.graduationYear || '',
        cgpa: profile?.cgpa ?? '',
        percentage: profile?.percentage ?? '',
        backlogs: profile?.backlogs ?? '',
        placementStatus: isSelected ? 'Placed' : isShortlisted ? 'In Progress' : 'Not Placed',
      };
    });

    const csvStringifier = createObjectCsvStringifier({
      header: [
        { id: 'name', title: 'Name' },
        { id: 'email', title: 'Email' },
        { id: 'department', title: 'Department' },
        { id: 'graduationYear', title: 'Graduation Year' },
        { id: 'cgpa', title: 'CGPA' },
        { id: 'percentage', title: 'Percentage' },
        { id: 'backlogs', title: 'Backlogs' },
        { id: 'placementStatus', title: 'Placement Status' },
      ],
    });

    const csv = csvStringifier.getHeaderString() + csvStringifier.stringifyRecords(records);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=students_placement.csv');
    res.send(csv);
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/reports/student-profile-pdf/:studentId
export const exportStudentProfilePDF = async (req, res, next) => {
  try {
    const user = await User.findOne({ _id: req.params.studentId, role: 'student' });
    if (!user) return res.status(404).json({ message: 'Student not found.' });

    const profile = await StudentProfile.findOne({ user: user._id });

    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${user.name.replace(/\s+/g, '_')}_profile.pdf`);
    doc.pipe(res);

    // Header
    doc.fontSize(20).fillColor('#1D4ED8').text('GradLink — Student Placement Profile', { align: 'center' });
    doc.moveDown(0.5);
    doc.moveTo(50, doc.y).lineTo(560, doc.y).stroke('#CBD5E1');
    doc.moveDown(0.5);

    // Student details
    const field = (label, value) => {
      if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) return;
      doc.fontSize(11).fillColor('#374151').font('Helvetica-Bold').text(`${label}: `, { continued: true });
      doc.font('Helvetica').fillColor('#111827').text(Array.isArray(value) ? value.join(', ') : String(value));
    };

    doc.fontSize(14).fillColor('#1E40AF').font('Helvetica-Bold').text('Personal Information');
    doc.moveDown(0.3);
    field('Name', user.name);
    field('Department', user.department);
    field('Graduation Year', user.graduationYear);
    field('Email', user.email);
    doc.moveDown();

    doc.fontSize(14).fillColor('#1E40AF').font('Helvetica-Bold').text('Academic Details');
    doc.moveDown(0.3);
    field('CGPA', profile?.cgpa);
    field('Percentage', profile?.percentage ? `${profile.percentage}%` : null);
    field('Backlogs', profile?.backlogs ?? 0);
    doc.moveDown();

    if (profile?.skills?.length) {
      doc.fontSize(14).fillColor('#1E40AF').font('Helvetica-Bold').text('Skills');
      doc.moveDown(0.3);
      field('Skills', profile.skills);
      doc.moveDown();
    }

    if (profile?.preferredRoles?.length) {
      doc.fontSize(14).fillColor('#1E40AF').font('Helvetica-Bold').text('Preferences');
      doc.moveDown(0.3);
      field('Preferred Roles', profile.preferredRoles);
      field('Preferred Locations', profile.preferredLocations);
      field('Job Type', profile.jobTypePreference);
      doc.moveDown();
    }

    if (profile?.projects?.length) {
      doc.fontSize(14).fillColor('#1E40AF').font('Helvetica-Bold').text('Projects');
      doc.moveDown(0.3);
      profile.projects.forEach((p) => {
        doc.fontSize(11).fillColor('#374151').font('Helvetica-Bold').text(p.title);
        if (p.description) doc.font('Helvetica').text(p.description);
        if (p.technologies?.length) doc.font('Helvetica').fillColor('#6B7280').text(`Technologies: ${p.technologies.join(', ')}`);
        doc.moveDown(0.3);
      });
    }

    if (profile?.certifications?.length) {
      doc.fontSize(14).fillColor('#1E40AF').font('Helvetica-Bold').text('Certifications');
      doc.moveDown(0.3);
      profile.certifications.forEach((c) => {
        doc.fontSize(11).font('Helvetica').fillColor('#374151').text(`${c.title} — ${c.issuer} (${c.year})`);
      });
      doc.moveDown();
    }

    doc.moveDown();
    doc.fontSize(10).fillColor('#9CA3AF').text(`Generated by GradLink on ${new Date().toLocaleDateString()}`, { align: 'center' });

    doc.end();
  } catch (error) {
    next(error);
  }
};

/**
 * Fetches and joins real Student User, StudentProfile, retained ResumeAnalysis,
 * and JobApplication records from MongoDB, applying admin export filters.
 */
async function fetchFilteredStudentExportData(queryParams = {}) {
  const {
    search,
    department,
    graduationYear,
    minCgpa,
    skill,
    hasResume,
    hasApplications,
  } = queryParams;

  const userQuery = { role: 'student' };
  if (department && department.trim()) {
    userQuery.department = { $regex: `^${department.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' };
  }
  if (graduationYear !== undefined && graduationYear !== '' && graduationYear !== 'all') {
    const parsedYear = parseInt(graduationYear, 10);
    if (!Number.isNaN(parsedYear)) userQuery.graduationYear = parsedYear;
  }
  if (search && search.trim()) {
    const regex = { $regex: search.trim(), $options: 'i' };
    userQuery.$or = [{ name: regex }, { email: regex }, { department: regex }];
  }

  const students = await User.find(userQuery)
    .select('name email department graduationYear isActive isVerified createdAt')
    .sort({ createdAt: -1 })
    .lean();

  if (!students.length) return [];

  const studentIds = students.map((s) => s._id);

  const [profiles, retainedAnalyses, applications] = await Promise.all([
    StudentProfile.find({ user: { $in: studentIds } }).lean(),
    ResumeAnalysis.find({
      student: { $in: studentIds },
      fileId: { $exists: true, $ne: null },
    })
      .select('student fileId filename createdAt')
      .sort({ createdAt: -1 })
      .lean(),
    JobApplication.find({ student: { $in: studentIds } })
      .populate('job', 'company title jobType category deadline')
      .sort({ submittedAt: -1, createdAt: -1 })
      .lean(),
  ]);

  const profileMap = new Map(profiles.map((p) => [p.user.toString(), p]));
  const resumeAnalysisMap = new Map();
  for (const ra of retainedAnalyses) {
    const key = ra.student.toString();
    if (!resumeAnalysisMap.has(key)) resumeAnalysisMap.set(key, ra);
  }

  const appsMap = new Map();
  for (const app of applications) {
    const key = app.student.toString();
    if (!appsMap.has(key)) appsMap.set(key, []);
    appsMap.get(key).push({
      applicationId: app._id.toString(),
      jobId: app.job?._id?.toString() || '',
      company: app.job?.company || 'Unavailable Job',
      jobTitle: app.job?.title || 'Unavailable Role',
      appliedAt: app.submittedAt || app.createdAt || null,
      status: app.status || 'submitted',
    });
  }

  const minCgpaNum = minCgpa !== undefined && minCgpa !== '' ? parseFloat(minCgpa) : null;
  const skillTokens = skill && skill.trim()
    ? skill.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean)
    : [];

  const mapped = students.map((u) => {
    const sid = u._id.toString();
    const profile = profileMap.get(sid);
    const fallbackResume = resumeAnalysisMap.get(sid);

    const resumeFileId = profile?.resumeFileId || fallbackResume?.fileId || null;
    const resumeFilename = profile?.resumeFilename || fallbackResume?.filename || '';
    const resumeUploadedAt = profile?.resumeUploadedAt || (resumeFileId ? fallbackResume?.createdAt : null) || null;
    const hasResumeFlag = Boolean(resumeFileId);

    const skills = Array.isArray(profile?.skills) ? profile.skills : [];
    const studentApps = appsMap.get(sid) || [];

    return {
      studentId: sid,
      name: u.name,
      rollNumber: u.rollNumber || profile?.rollNumber || '',
      email: u.email,
      phone: u.phone || profile?.phone || '',
      department: u.department || '',
      graduationYear: u.graduationYear ?? null,
      isActive: u.isActive,
      cgpa: profile?.cgpa ?? null,
      percentage: profile?.percentage ?? null,
      backlogs: profile?.backlogs ?? 0,
      skills,
      categorizedSkills: categorizeStudentSkills(skills),
      preferredRoles: Array.isArray(profile?.preferredRoles) ? profile.preferredRoles : [],
      linkedinUrl: profile?.linkedinUrl || '',
      githubUrl: profile?.githubUrl || '',
      portfolioUrl: profile?.portfolioUrl || '',
      hasResume: hasResumeFlag,
      resumeFilename,
      resumeUploadedAt,
      resumeDownloadPath: hasResumeFlag ? `/api/admin/students/${sid}/resume` : '',
      applications: studentApps,
    };
  });

  return mapped.filter((s) => {
    if (minCgpaNum !== null && !Number.isNaN(minCgpaNum)) {
      if (typeof s.cgpa !== 'number' || s.cgpa < minCgpaNum) return false;
    }
    if (skillTokens.length > 0) {
      const lowerSkills = s.skills.map((sk) => sk.toLowerCase());
      const matchesAll = skillTokens.every((token) =>
        lowerSkills.some((sk) => sk.includes(token))
      );
      if (!matchesAll) return false;
    }
    if (hasResume === 'true' && !s.hasResume) return false;
    if (hasResume === 'false' && s.hasResume) return false;
    if (hasApplications === 'true' && s.applications.length === 0) return false;
    if (hasApplications === 'false' && s.applications.length > 0) return false;
    return true;
  });
}

// GET /api/admin/students/export-data — admin views filtered student records
export const getStudentExportData = async (req, res, next) => {
  try {
    const filtered = await fetchFilteredStudentExportData(req.query);

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const total = filtered.length;
    const start = (page - 1) * limit;
    const paginated = filtered.slice(start, start + limit);

    const summary = {
      totalStudents: total,
      withResume: filtered.filter((s) => s.hasResume).length,
      withApplications: filtered.filter((s) => s.applications.length > 0).length,
      totalApplications: filtered.reduce((acc, s) => acc + s.applications.length, 0),
    };

    res.json({
      students: paginated,
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      summary,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/students/export-excel — admin downloads formatted .xlsx workbook
export const exportStudentsExcel = async (req, res, next) => {
  try {
    const filtered = await fetchFilteredStudentExportData(req.query);
    const workbook = await buildStudentExportWorkbook(filtered);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="GradLink_Student_Data_Export.xlsx"'
    );

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/students/:studentId/resume — admin downloads individual student resume
export const downloadStudentResume = async (req, res, next) => {
  try {
    const student = await User.findOne({ _id: req.params.studentId, role: 'student' }).select('_id name');
    if (!student) return res.status(404).json({ message: 'Student not found.' });

    const profile = await StudentProfile.findOne({ user: student._id }).select('resumeFileId resumeFilename');
    let fileId = profile?.resumeFileId;
    let filename = profile?.resumeFilename;

    if (!fileId) {
      const latest = await ResumeAnalysis.findOne({
        student: student._id,
        fileId: { $exists: true, $ne: null },
      })
        .select('fileId filename')
        .sort({ createdAt: -1 });
      fileId = latest?.fileId;
      filename = latest?.filename;
    }

    if (!fileId) {
      return res.status(404).json({ message: 'No uploaded resume found for this student.' });
    }

    if (!mongoose.connection.db) throw new Error('Database not connected.');
    const bucket = new GridFSBucket(mongoose.connection.db, { bucketName: 'resumes' });
    const objectFileId = new mongoose.Types.ObjectId(fileId);
    const files = await bucket.find({ _id: objectFileId }).toArray();
    if (!files.length) {
      return res.status(404).json({ message: 'Resume file could not be found in storage.' });
    }

    const safeName = path.basename(filename || `${student.name.replace(/\s+/g, '_')}_resume.pdf`).replace(/["\r\n]/g, '');
    const ext = path.extname(safeName).toLowerCase();
    const contentType =
      ext === '.docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === '.doc'
        ? 'application/msword'
        : 'application/pdf';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);

    const downloadStream = bucket.openDownloadStream(objectFileId);
    downloadStream.on('error', (err) => {
      if (!res.headersSent) next(err);
    });
    downloadStream.pipe(res);
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/connections/monitoring — aggregate connection & messaging stats ONLY (no message content)
export const getConnectionMonitoring = async (req, res, next) => {
  try {
    const now = Date.now();
    const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);

    const [
      totalRequests,
      pendingRequests,
      acceptedRequests,
      rejectedRequests,
      totalConversations,
      activeConversations,
      totalMessages,
      messagesLast24h,
      messagesLast7d,
      recentRequests,
      conversations,
    ] = await Promise.all([
      ConnectionRequest.countDocuments(),
      ConnectionRequest.countDocuments({ status: 'pending' }),
      ConnectionRequest.countDocuments({ status: 'accepted' }),
      ConnectionRequest.countDocuments({ status: 'rejected' }),
      Conversation.countDocuments(),
      Conversation.countDocuments({ firstMessageSent: true }),
      Message.countDocuments(),
      Message.countDocuments({ createdAt: { $gte: oneDayAgo } }),
      Message.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
      ConnectionRequest.find()
        .populate('studentId', 'name department graduationYear')
        .populate('alumniId', 'name currentCompany department')
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
      Conversation.find()
        .select('studentId alumniId firstMessageSent lastMessageAt createdAt updatedAt')
        .populate('studentId', 'name department graduationYear')
        .populate('alumniId', 'name currentCompany department')
        .sort({ lastMessageAt: -1, createdAt: -1 })
        .limit(30)
        .lean(),
    ]);

    const convIds = conversations.map((c) => c._id);
    const msgCounts = convIds.length
      ? await Message.aggregate([
          { $match: { conversationId: { $in: convIds } } },
          { $group: { _id: '$conversationId', messageCount: { $sum: 1 } } },
        ])
      : [];
    const msgCountMap = new Map(msgCounts.map((m) => [m._id.toString(), m.messageCount]));

    const conversationActivity = conversations.map((c) => ({
      _id: c._id,
      student: c.studentId,
      alumni: c.alumniId,
      firstMessageSent: c.firstMessageSent,
      messageCount: msgCountMap.get(c._id.toString()) || 0,
      lastMessageAt: c.lastMessageAt,
      createdAt: c.createdAt,
    }));

    res.json({
      stats: {
        totalRequests,
        pendingRequests,
        acceptedRequests,
        rejectedRequests,
        totalConversations,
        activeConversations,
        totalMessages,
        messagesLast24h,
        messagesLast7d,
      },
      recentRequests,
      conversationActivity,
    });
  } catch (error) {
    next(error);
  }
};
