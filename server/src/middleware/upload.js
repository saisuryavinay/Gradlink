import multer from 'multer';
import path from 'path';
import { AppError } from './errorHandler.js';

// ── Shared storage (memory — file processed in-memory, not saved to disk) ──
const storage = multer.memoryStorage();

// ── Resume upload (PDF + DOCX, 5 MB) ────────────────────────────────────────
const MAX_RESUME_SIZE = 5 * 1024 * 1024; // 5 MB

const ALLOWED_RESUME_EXTS = ['.pdf', '.docx'];
const ALLOWED_RESUME_MIMES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
];

const resumeFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_RESUME_EXTS.includes(ext) || !ALLOWED_RESUME_MIMES.includes(file.mimetype)) {
    return cb(
      new AppError('Only PDF (.pdf) and Word Document (.docx) files are accepted.', 400),
      false
    );
  }
  cb(null, true);
};

export const uploadResume = multer({
  storage,
  limits: { fileSize: MAX_RESUME_SIZE },
  fileFilter: resumeFileFilter,
}).single('resume');

// ── Avatar upload (JPG/JPEG/PNG/WEBP, 5 MB) ──────────────────────────────────
const MAX_AVATAR_SIZE = 5 * 1024 * 1024; // 5 MB

const ALLOWED_AVATAR_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const ALLOWED_AVATAR_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

const avatarFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_AVATAR_EXTS.includes(ext) || !ALLOWED_AVATAR_MIMES.includes(file.mimetype)) {
    return cb(
      new AppError('Only JPG, JPEG, PNG, and WEBP image files are accepted.', 400),
      false
    );
  }
  cb(null, true);
};

export const uploadAvatar = multer({
  storage,
  limits: { fileSize: MAX_AVATAR_SIZE },
  fileFilter: avatarFileFilter,
}).single('avatar');

// ── Job Description upload (PDF, DOC, DOCX, 5 MB) ────────────────────────────
const MAX_JD_SIZE = 5 * 1024 * 1024; // 5 MB

const ALLOWED_JD_EXTS = ['.pdf', '.doc', '.docx'];
const ALLOWED_JD_MIMES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

const jdFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_JD_EXTS.includes(ext) || !ALLOWED_JD_MIMES.includes(file.mimetype)) {
    return cb(
      new AppError('Only PDF (.pdf) and Word (.doc, .docx) documents are accepted.', 400),
      false
    );
  }
  cb(null, true);
};

export const uploadJD = multer({
  storage,
  limits: { fileSize: MAX_JD_SIZE },
  fileFilter: jdFileFilter,
}).single('jdFile');

// ── Chat attachment upload (PDF, DOC, DOCX, TXT, PNG, JPG/JPEG, 10 MB) ───────
const MAX_CHAT_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

const ALLOWED_CHAT_EXTS = ['.pdf', '.doc', '.docx', '.txt', '.png', '.jpg', '.jpeg'];
const ALLOWED_CHAT_MIMES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'image/png',
  'image/jpeg',
];

const chatAttachmentFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_CHAT_EXTS.includes(ext) || !ALLOWED_CHAT_MIMES.includes(file.mimetype)) {
    return cb(
      new AppError('Unsupported attachment format. Allowed: PDF, DOC, DOCX, TXT, PNG, JPG.', 400),
      false
    );
  }
  cb(null, true);
};

export const uploadChatAttachment = multer({
  storage,
  limits: { fileSize: MAX_CHAT_FILE_SIZE },
  fileFilter: chatAttachmentFilter,
}).single('file');

// ── Shared multer error handler ───────────────────────────────────────────────
export const handleUploadError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const limitMb = req.originalUrl?.includes('/attachments') ? 10 : 5;
      return res.status(400).json({ message: `File size exceeds the ${limitMb} MB limit.` });
    }
    return res.status(400).json({ message: `File upload error: ${err.message}` });
  }
  next(err);
};
