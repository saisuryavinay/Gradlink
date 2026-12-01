import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import User from '../src/models/User.js';

let mongod;
let adminToken, alumniToken, studentToken;

const PDF_V1 = Buffer.from('%PDF-1.4 JD Version 1');
const DOCX_V2 = Buffer.from('PK\x03\x04JD Version 2 DOCX');
const FUTURE_DEADLINE = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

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
      name: 'Admin Manager',
      email: 'admin@gradlink.test',
      password: 'Password123!',
      role: 'admin',
      isVerified: true,
      isActive: true,
    },
    {
      name: 'Alumni Poster',
      email: 'alumni@acet.ac.in',
      password: 'Password123!',
      role: 'alumni',
      department: 'CSE',
      graduationYear: 2020,
      isVerified: true,
      isActive: true,
    },
    {
      name: 'Student Viewer',
      email: 'student@acet.ac.in',
      password: 'Password123!',
      role: 'student',
      department: 'CSE',
      graduationYear: 2026,
      isVerified: true,
      isActive: true,
    },
  ]);

  const [aRes, alRes, sRes] = await Promise.all([
    request(app).post('/api/auth/login').send({ email: 'admin@gradlink.test', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: 'alumni@acet.ac.in', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: 'student@acet.ac.in', password: 'Password123!' }),
  ]);

  adminToken = aRes.body.token;
  alumniToken = alRes.body.token;
  studentToken = sRes.body.token;
}, 30000);

describe('Admin Job Management', () => {
  it('lists all alumni & admin jobs with status counts, filters, and enforces admin-only auth', async () => {
    // Alumni posts a pending job
    const alumniJob = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${alumniToken}`)
      .field('title', 'Systems Engineer')
      .field('company', 'AlphaSystems')
      .field('location', 'Pune')
      .field('salary', '10 LPA')
      .field('jobType', 'full-time')
      .field('category', 'alumni-posted')
      .field('applicationMethod', 'internal')
      .field('deadline', FUTURE_DEADLINE)
      .field('description', 'Systems role.')
      .attach('jdFile', PDF_V1, { filename: 'Alpha_JD.pdf', contentType: 'application/pdf' });
    expect(alumniJob.status).toBe(201);

    // Admin posts an approved job
    const adminJob = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Graduate Trainee',
        company: 'BetaCorp',
        location: 'Hyderabad',
        salary: '6 LPA',
        jobType: 'full-time',
        category: 'placement',
        applicationMethod: 'external',
        externalUrl: 'https://betacorp.example/apply',
        deadline: FUTURE_DEADLINE,
        description: 'Campus drive.',
      });
    expect(adminJob.status).toBe(201);

    // Rejected job created & rejected by admin
    const rejJob = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${alumniToken}`)
      .send({
        title: 'Duplicate Post',
        company: 'GammaInc',
        jobType: 'internship',
        category: 'alumni-posted',
        applicationMethod: 'internal',
        deadline: FUTURE_DEADLINE,
        description: 'Will be rejected.',
      });
    await request(app)
      .patch(`/api/jobs/${rejJob.body.job._id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'rejected' });

    // Non-admins blocked from admin management endpoints
    const stuForbidden = await request(app)
      .get('/api/jobs/admin/all')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(stuForbidden.status).toBe(403);

    const aluForbiddenDel = await request(app)
      .delete(`/api/jobs/${alumniJob.body.job._id}`)
      .set('Authorization', `Bearer ${alumniToken}`);
    expect(aluForbiddenDel.status).toBe(403);

    // Admin retrieves all jobs + counts
    const allRes = await request(app)
      .get('/api/jobs/admin/all')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.counts).toEqual({ total: 3, pending: 1, approved: 1, rejected: 1 });
    expect(allRes.body.jobs).toHaveLength(3);

    // Filtering by status & search & postedByRole
    const pendingFiltered = await request(app)
      .get('/api/jobs/admin/all?status=pending&postedByRole=alumni&search=Alpha')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pendingFiltered.status).toBe(200);
    expect(pendingFiltered.body.jobs).toHaveLength(1);
    expect(pendingFiltered.body.jobs[0].company).toBe('AlphaSystems');
    expect(pendingFiltered.body.jobs[0].salary).toBe('10 LPA');
  });

  it('allows admin to edit job fields, replace JD file, update status, reflect in student/alumni views, and delete', async () => {
    const createRes = await request(app)
      .post('/api/jobs')
      .set('Authorization', `Bearer ${alumniToken}`)
      .field('title', 'Junior Dev')
      .field('company', 'OldName Co')
      .field('location', 'Chennai')
      .field('salary', '5 LPA')
      .field('jobType', 'full-time')
      .field('category', 'alumni-posted')
      .field('applicationMethod', 'internal')
      .field('deadline', FUTURE_DEADLINE)
      .field('description', 'Original description')
      .attach('jdFile', PDF_V1, { filename: 'Old_JD.pdf', contentType: 'application/pdf' });
    const jobId = createRes.body.job._id;

    // Admin edits all key fields, approves status, and replaces JD with DOCX
    const editRes = await request(app)
      .put(`/api/jobs/${jobId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .field('title', 'Senior Full Stack Dev')
      .field('company', 'NewName Tech')
      .field('location', 'Bengaluru')
      .field('salary', '14 LPA')
      .field('status', 'approved')
      .field('description', 'Updated full stack description')
      .field('requiredSkills', JSON.stringify(['React', 'Node.js']))
      .field('eligibleDepartments', JSON.stringify(['CSE', 'IT']))
      .field('minCGPA', '7.5')
      .field('maxBacklogs', '0')
      .attach('jdFile', DOCX_V2, {
        filename: 'Updated_JD.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

    expect(editRes.status).toBe(200);
    expect(editRes.body.job.title).toBe('Senior Full Stack Dev');
    expect(editRes.body.job.company).toBe('NewName Tech');
    expect(editRes.body.job.salary).toBe('14 LPA');
    expect(editRes.body.job.status).toBe('approved');
    expect(editRes.body.job.jdFilename).toBe('Updated_JD.docx');
    expect(editRes.body.job.requiredSkills).toEqual(['React', 'Node.js']);

    // Reflects in Student listing & JD download
    const studentList = await request(app)
      .get('/api/jobs')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentList.body.jobs.some((j) => j._id === jobId && j.title === 'Senior Full Stack Dev')).toBe(true);

    const jdDownload = await request(app)
      .get(`/api/jobs/${jobId}/jd`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(jdDownload.status).toBe(200);
    expect(jdDownload.headers['content-disposition']).toContain('Updated_JD.docx');

    // Reflects in Alumni submissions
    const alumniSubs = await request(app)
      .get('/api/jobs/my-submissions')
      .set('Authorization', `Bearer ${alumniToken}`);
    expect(alumniSubs.body.jobs[0].status).toBe('approved');
    expect(alumniSubs.body.jobs[0].salary).toBe('14 LPA');

    // Admin deletes the job
    const delRes = await request(app)
      .delete(`/api/jobs/${jobId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);

    const afterDelGet = await request(app)
      .get(`/api/jobs/${jobId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterDelGet.status).toBe(404);
  });
});
