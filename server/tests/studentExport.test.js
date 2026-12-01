import request from 'supertest';
import mongoose from 'mongoose';
import { GridFSBucket } from 'mongodb';
import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import User from '../src/models/User.js';
import StudentProfile from '../src/models/StudentProfile.js';
import Job from '../src/models/Job.js';
import JobApplication from '../src/models/JobApplication.js';

let mongod;
let adminToken, studentToken, alumniToken;
let student1, student2, job1, job2;

const SAMPLE_RESUME = Buffer.from('%PDF-1.4 Sample Student Resume PDF');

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

  const admin = await User.create({
    name: 'Admin User',
    email: 'admin@gradlink.test',
    password: 'Password123!',
    role: 'admin',
    isVerified: true,
    isActive: true,
  });

  const alumni = await User.create({
    name: 'Alumni User',
    email: 'alumni@acet.ac.in',
    password: 'Password123!',
    role: 'alumni',
    department: 'CSE',
    graduationYear: 2020,
    isVerified: true,
    isActive: true,
  });

  student1 = await User.create({
    name: 'Aarav Rao',
    email: '22a91a0501@acet.ac.in',
    password: 'Password123!',
    role: 'student',
    department: 'CSE',
    graduationYear: 2026,
    isVerified: true,
    isActive: true,
  });

  student2 = await User.create({
    name: 'Bhavana Nair',
    email: '22a91a0402@acet.ac.in',
    password: 'Password123!',
    role: 'student',
    department: 'ECE',
    graduationYear: 2025,
    isVerified: true,
    isActive: true,
  });

  // Upload GridFS resume for student1
  const bucket = new GridFSBucket(mongoose.connection.db, { bucketName: 'resumes' });
  const uploadStream = bucket.openUploadStream('Aarav_Resume.pdf');
  await new Promise((resolve, reject) => {
    Readable.from(SAMPLE_RESUME).pipe(uploadStream);
    uploadStream.on('finish', resolve);
    uploadStream.on('error', reject);
  });

  await StudentProfile.create([
    {
      user: student1._id,
      cgpa: 8.75,
      percentage: 86.5,
      backlogs: 0,
      skills: ['Python', 'React.js', 'MongoDB', 'Leadership'],
      preferredRoles: ['Full Stack Developer'],
      linkedinUrl: 'https://linkedin.com/in/aarav',
      githubUrl: 'https://github.com/aarav',
      portfolioUrl: 'https://aarav.dev',
      resumeFileId: uploadStream.id,
      resumeFilename: 'Aarav_Resume.pdf',
      resumeUploadedAt: new Date('2026-10-15T10:00:00.000Z'),
    },
    {
      user: student2._id,
      cgpa: 7.2,
      percentage: 74,
      backlogs: 1,
      skills: ['C', 'Communication'],
      linkedinUrl: 'https://linkedin.com/in/bhavana',
    },
  ]);

  const future = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  job1 = await Job.create({
    company: 'Infosys',
    title: 'Systems Engineer',
    description: 'Build enterprise systems.',
    jobType: 'full-time',
    category: 'placement',
    applicationMethod: 'internal',
    deadline: future,
    status: 'approved',
    postedBy: admin._id,
  });
  job2 = await Job.create({
    company: 'TCS',
    title: 'Digital Developer',
    description: 'Web and cloud.',
    jobType: 'full-time',
    category: 'placement',
    applicationMethod: 'external',
    externalUrl: 'https://tcs.example/apply',
    deadline: future,
    status: 'approved',
    postedBy: alumni._id,
  });

  await JobApplication.create([
    {
      student: student1._id,
      job: job1._id,
      status: 'shortlisted',
      submittedAt: new Date('2026-11-01T09:00:00.000Z'),
    },
    {
      student: student1._id,
      job: job2._id,
      status: 'submitted',
      submittedAt: new Date('2026-11-05T11:30:00.000Z'),
    },
  ]);

  const [aLogin, alLogin, sLogin] = await Promise.all([
    request(app).post('/api/auth/login').send({ email: 'admin@gradlink.test', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: 'alumni@acet.ac.in', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: '22a91a0501@acet.ac.in', password: 'Password123!' }),
  ]);

  adminToken = aLogin.body.token;
  alumniToken = alLogin.body.token;
  studentToken = sLogin.body.token;
}, 30000);

function parseBinary(res, callback) {
  res.setEncoding('binary');
  let data = '';
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => callback(null, Buffer.from(data, 'binary')));
}

describe('Admin Student Data Export & Excel Generation', () => {
  it('restricts all export and resume download endpoints to admins only', async () => {
    const r1 = await request(app).get('/api/admin/students/export-data').set('Authorization', `Bearer ${studentToken}`);
    expect(r1.status).toBe(403);

    const r2 = await request(app).get('/api/admin/students/export-excel').set('Authorization', `Bearer ${alumniToken}`);
    expect(r2.status).toBe(403);

    const r3 = await request(app)
      .get(`/api/admin/students/${student1._id}/resume`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(r3.status).toBe(403);
  });

  it('returns real joined student data with accurate filters and no sensitive fields', async () => {
    const allRes = await request(app)
      .get('/api/admin/students/export-data')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(allRes.status).toBe(200);
    expect(allRes.body.summary).toEqual({
      totalStudents: 2,
      withResume: 1,
      withApplications: 1,
      totalApplications: 2,
    });
    expect(allRes.body.students[0].password).toBeUndefined();

    // Filter by department, minCgpa, skill, hasResume, hasApplications
    const filtered = await request(app)
      .get('/api/admin/students/export-data?department=CSE&graduationYear=2026&minCgpa=8.5&skill=Python,React&hasResume=true&hasApplications=true')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(filtered.status).toBe(200);
    expect(filtered.body.students).toHaveLength(1);
    const s = filtered.body.students[0];
    expect(s.name).toBe('Aarav Rao');
    expect(s.applications).toHaveLength(2);
    expect(s.applications.map((a) => a.company).sort()).toEqual(['Infosys', 'TCS']);
    expect(s.categorizedSkills.programmingLanguages).toContain('Python');
    expect(s.categorizedSkills.frameworks).toContain('React.js');
    expect(s.categorizedSkills.otherSkills).toContain('Leadership');
  });

  it('generates a valid 4-sheet Excel (.xlsx) workbook respecting filters', async () => {
    const res = await request(app)
      .get('/api/admin/students/export-excel')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(parseBinary);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(res.headers['content-disposition']).toContain('GradLink_Student_Data_Export.xlsx');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Student Overview',
      'Student Skills',
      'Job Applications',
      'Resume Details',
    ]);

    const overview = wb.getWorksheet('Student Overview');
    const skills = wb.getWorksheet('Student Skills');
    const apps = wb.getWorksheet('Job Applications');
    const resumes = wb.getWorksheet('Resume Details');

    // 1 header + 2 unique students
    expect(overview.rowCount).toBe(3);
    expect(skills.rowCount).toBe(3);
    expect(resumes.rowCount).toBe(3);
    // 1 header + 2 applications for student1
    expect(apps.rowCount).toBe(3);

    expect(overview.autoFilter).toBeTruthy();

    // Verify filtered Excel export only includes ECE student (no applications)
    const filteredExcel = await request(app)
      .get('/api/admin/students/export-excel?department=ECE')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(parseBinary);

    const wbFiltered = new ExcelJS.Workbook();
    await wbFiltered.xlsx.load(filteredExcel.body);
    expect(wbFiltered.getWorksheet('Student Overview').rowCount).toBe(2); // header + Bhavana
    expect(wbFiltered.getWorksheet('Job Applications').rowCount).toBe(1); // header only
  });

  it('allows admin to download an individual student resume and returns 404 when missing', async () => {
    const dlRes = await request(app)
      .get(`/api/admin/students/${student1._id}/resume`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(parseBinary);

    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-type']).toBe('application/pdf');
    expect(dlRes.headers['content-disposition']).toContain('Aarav_Resume.pdf');
    expect(dlRes.body.equals(SAMPLE_RESUME)).toBe(true);

    const missingRes = await request(app)
      .get(`/api/admin/students/${student2._id}/resume`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missingRes.status).toBe(404);
  });
});
