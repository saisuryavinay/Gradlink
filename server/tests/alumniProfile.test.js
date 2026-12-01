import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import User from '../src/models/User.js';
import AlumniProfile from '../src/models/AlumniProfile.js';

let mongod;
let alumniToken;
let alumniUser;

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

  alumniUser = await User.create({
    name: 'Karthik Reddy',
    email: 'karthik.alumni@acet.ac.in',
    password: 'Password123!',
    role: 'alumni',
    department: 'CSE',
    graduationYear: 2019,
    currentCompany: 'Google',
    currentRole: 'Senior SWE',
    skills: ['Go', 'Kubernetes'],
    isVerified: true,
    isActive: true,
  });

  await AlumniProfile.create({
    user: alumniUser._id,
    currentCompany: 'Google',
    currentRole: 'Senior SWE',
    skills: ['Go', 'Kubernetes'],
    careerJourney: 'Started as intern, now Senior SWE.',
    mentorshipInterests: 'System design and backend engineering',
    linkedinUrl: 'https://linkedin.com/in/karthik',
  });

  const loginRes = await request(app).post('/api/auth/login').send({
    email: 'karthik.alumni@acet.ac.in',
    password: 'Password123!',
  });
  alumniToken = loginRes.body.token;
}, 30000);

describe('Alumni Profile — About (bio) persistence', () => {
  it('saves, persists across refresh, updates again, clears empty values, and preserves other fields', async () => {
    // 1. Save About bio along with full MyProfilePage form payload
    const saveRes = await request(app)
      .put('/api/profile/me')
      .set('Authorization', `Bearer ${alumniToken}`)
      .send({
        name: 'Karthik Reddy',
        department: 'CSE',
        graduationYear: 2019,
        skills: ['Go', 'Kubernetes'],
        currentCompany: 'Google',
        currentRole: 'Senior SWE',
        linkedinUrl: 'https://linkedin.com/in/karthik',
        githubUrl: '',
        portfolioUrl: '',
        bio: 'Alumni mentor passionate about distributed systems.',
        cgpa: '',
        percentage: '',
        backlogs: '',
        mentorshipInterests: 'System design and backend engineering',
      });

    expect(saveRes.status).toBe(200);
    expect(saveRes.body.profile.bio).toBe('Alumni mentor passionate about distributed systems.');
    expect(saveRes.body.profile.careerJourney).toBe('Started as intern, now Senior SWE.');
    expect(saveRes.body.profile.mentorshipInterests).toBe('System design and backend engineering');

    // 2. Refresh simulation: GET /api/profile/me returns persisted bio
    const meRes = await request(app)
      .get('/api/profile/me')
      .set('Authorization', `Bearer ${alumniToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.profile.bio).toBe('Alumni mentor passionate about distributed systems.');
    expect(meRes.body.profile.careerJourney).toBe('Started as intern, now Senior SWE.');

    // 3. Edit About again
    const editRes = await request(app)
      .put('/api/profile/me')
      .set('Authorization', `Bearer ${alumniToken}`)
      .send({ bio: 'Updated alumni bio text.' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.profile.bio).toBe('Updated alumni bio text.');
    expect(editRes.body.profile.linkedinUrl).toBe('https://linkedin.com/in/karthik');

    // 4. Empty value clears bio properly
    const clearRes = await request(app)
      .put('/api/profile/me')
      .set('Authorization', `Bearer ${alumniToken}`)
      .send({ bio: '' });
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.profile.bio).toBe('');
  });

  it('rejects bio longer than 1000 characters with 400 validation error', async () => {
    const res = await request(app)
      .put('/api/profile/me')
      .set('Authorization', `Bearer ${alumniToken}`)
      .send({ bio: 'a'.repeat(1001) });
    expect(res.status).toBe(400);
  });
});
