import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Job from '../src/models/Job.js';

let mongod;
let adminToken, alumniToken, studentToken;

const SAMPLE_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
const SAMPLE_DOC = Buffer.from('Mock MS Word DOC binary content for JD testing');
const SAMPLE_DOCX = Buffer.from('PK\x03\x04Mock DOCX archive content for JD testing');

const FUTURE_DEADLINE = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  process.env.JWT_SECRET = 'test-secret-for-jest';
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
}, 60000);

beforeEach(async () => {
  await mongoose.connection.dropDatabase();

  await User.create([
    {
      name: 'Admin User',
      email: 'admin@gradlink.test',
      password: 'Password123!',
      role: 'admin',
      isVerified: true,
      isActive: true,
    },
    {
      name: 'Alumni User',
      email: 'alumni@acet.ac.in',
      password: 'Password123!',
      role: 'alumni',
      department: 'CSE',
      graduationYear: 2020,
      isVerified: true,
      isActive: true,
    },
    {
      name: 'Student User',
      email: 'student@acet.ac.in',
      password: 'Password123!',
      role: 'student',
      department: 'CSE',
      graduationYear: 2026,
      isVerified: true,
      isActive: true,
    },
  ]);

  const [adminLogin, alumniLogin, studentLogin] = await Promise.all([
    request(app).post('/api/auth/login').send({ email: 'admin@gradlink.test', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: 'alumni@acet.ac.in', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: 'student@acet.ac.in', password: 'Password123!' }),
  ]);

  adminToken = adminLogin.body.token;
  alumniToken = alumniLogin.body.token;
  studentToken = studentLogin.body.token;
}, 30000);

describe('Job Description (JD) File Attachments', () => {
  it('allows alumni to post a job with a PDF JD, admin approves it, and student can view/download it', async () => {
    const createRes = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${alumniToken}`)
      .field('title', 'Backend Engineer')
      .field('company', 'TechCorp')
      .field('location', 'Hyderabad')
      .field('jobType', 'full-time')
      .field('category', 'alumni-posted')
      .field('applicationMethod', 'external')
      .field('externalUrl', 'https://techcorp.example/apply')
      .field('deadline', FUTURE_DEADLINE)
      .field('description', 'Build scalable APIs.')
      .field('requiredSkills', JSON.stringify(['Node.js', 'MongoDB']))
      .field('eligibleDepartments', JSON.stringify(['CSE']))
      .attach('jdFile', SAMPLE_PDF, { filename: 'Backend_JD.pdf', contentType: 'application/pdf' });

    expect(createRes.status).toBe(201);
    const createdJob = createRes.body.job;
    expect(createdJob.status).toBe('pending');
    expect(createdJob.jdFilename).toBe('Backend_JD.pdf');
    expect(createdJob.jdFileId).toBeTruthy();
    expect(createdJob.jdUrl).toBe(`/api/jobs/${createdJob._id}/jd`);
    expect(createdJob.requiredSkills).toEqual(['Node.js', 'MongoDB']);

    // Unapproved job JD cannot be downloaded by students yet
    const blockedRes = await request(app)
      .get(`/api/jobs/${createdJob._id}/jd`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(blockedRes.status).toBe(403);

    // Pending jobs list & admin approval workflow still work
    const pendingRes = await request(app)
      .get('/api/jobs/pending')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.jobs.some((j) => j._id === createdJob._id)).toBe(true);

    const approveRes = await request(app)
      .patch(`/api/jobs/${createdJob._id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.job.status).toBe('approved');

    // Listing shows the approved job
    const listRes = await request(app)
      .get('/api/jobs?category=alumni-posted')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.jobs.some((j) => j._id === createdJob._id)).toBe(true);

    // Student views inline & downloads the attached JD
    const viewRes = await request(app)
      .get(`/api/jobs/${createdJob._id}/jd?inline=true`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(viewRes.status).toBe(200);
    expect(viewRes.headers['content-type']).toContain('application/pdf');
    expect(viewRes.headers['content-disposition']).toContain('inline');
    expect(viewRes.headers['content-disposition']).toContain('Backend_JD.pdf');

    const dlRes = await request(app)
      .get(`/api/jobs/${createdJob._id}/jd`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-disposition']).toContain('attachment');
    expect(dlRes.headers['content-disposition']).toContain('Backend_JD.pdf');
  });

  it('allows alumni to post jobs with DOC and DOCX JD attachments', async () => {
    const docRes = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${alumniToken}`)
      .field('title', 'QA Analyst')
      .field('company', 'QualitySoft')
      .field('jobType', 'internship')
      .field('category', 'alumni-posted')
      .field('applicationMethod', 'internal')
      .field('deadline', FUTURE_DEADLINE)
      .field('description', 'Test automation.')
      .attach('jdFile', SAMPLE_DOC, { filename: 'QA_Role.doc', contentType: 'application/msword' });

    expect(docRes.status).toBe(201);
    expect(docRes.body.job.jdFilename).toBe('QA_Role.doc');

    const docxRes = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${alumniToken}`)
      .field('title', 'Frontend Developer')
      .field('company', 'UIWorks')
      .field('jobType', 'full-time')
      .field('category', 'alumni-posted')
      .field('applicationMethod', 'internal')
      .field('deadline', FUTURE_DEADLINE)
      .field('description', 'React engineering.')
      .attach('jdFile', SAMPLE_DOCX, {
        filename: 'Frontend_JD.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

    expect(docxRes.status).toBe(201);
    expect(docxRes.body.job.jdFilename).toBe('Frontend_JD.docx');

    // Approve DOCX job and verify student download content-type
    await Job.findByIdAndUpdate(docxRes.body.job._id, { status: 'approved' });
    const dlRes = await request(app)
      .get(`/api/jobs/${docxRes.body.job._id}/jd`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  });

  it('allows admin to post a job with a JD attachment (published immediately)', async () => {
    const res = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Campus Placement SDE')
      .field('company', 'MegaCorp')
      .field('jobType', 'full-time')
      .field('category', 'placement')
      .field('applicationMethod', 'internal')
      .field('deadline', FUTURE_DEADLINE)
      .field('description', 'Campus drive for 2026 batch.')
      .field('eligibleGraduationYears', JSON.stringify([2026]))
      .attach('jdFile', SAMPLE_PDF, { filename: 'MegaCorp_JD.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(201);
    expect(res.body.job.status).toBe('approved');
    expect(res.body.job.jdFilename).toBe('MegaCorp_JD.pdf');
    expect(res.body.job.eligibleGraduationYears).toEqual([2026]);

    const dlRes = await request(app)
      .get(`/api/jobs/${res.body.job._id}/jd`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(dlRes.status).toBe(200);
  });

  it('keeps jobs without JD attachments working and returns 404 for missing JD', async () => {
    const res = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Cloud Intern',
        company: 'CloudBase',
        jobType: 'internship',
        category: 'off-campus',
        applicationMethod: 'external',
        externalUrl: 'https://cloudbase.example/jobs/1',
        deadline: FUTURE_DEADLINE,
        description: 'Work on Kubernetes.',
      });

    expect(res.status).toBe(201);
    expect(res.body.job.jdFileId).toBeNull();
    expect(res.body.job.jdUrl).toBeUndefined();

    const jdRes = await request(app)
      .get(`/api/jobs/${res.body.job._id}/jd`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(jdRes.status).toBe(404);
  });

  it('rejects unsupported file types for JD attachments', async () => {
    const res = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Invalid Attachment Job')
      .field('company', 'TestCo')
      .field('jobType', 'full-time')
      .field('category', 'placement')
      .field('applicationMethod', 'internal')
      .field('deadline', FUTURE_DEADLINE)
      .field('description', 'Should fail.')
      .attach('jdFile', Buffer.from('plain text'), { filename: 'notes.txt', contentType: 'text/plain' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/PDF|Word/i);
  });
});
