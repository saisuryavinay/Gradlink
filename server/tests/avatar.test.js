import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import User from '../src/models/User.js';

let mongod;
let studentToken;
let studentId;

// Minimal valid 1x1 transparent PNG buffer
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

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
  const user = await User.create({
    name: 'Avatar Student',
    email: 'avatar.student@acet.ac.in',
    password: 'Password123!',
    role: 'student',
    department: 'CSE',
    graduationYear: 2026,
    isVerified: true,
    isActive: true,
  });
  studentId = user._id.toString();

  const loginRes = await request(app).post('/api/auth/login').send({
    email: 'avatar.student@acet.ac.in',
    password: 'Password123!',
  });
  studentToken = loginRes.body.token;
});

describe('Avatar — Cross-Origin & Caching Headers', () => {
  it('serves uploaded avatar with cross-origin CORP header, ETag, Cache-Control, and 304 support', async () => {
    const uploadRes = await request(app)
      .post('/api/profile/avatar')
      .set('Authorization', `Bearer ${studentToken}`)
      .attach('avatar', TINY_PNG, { filename: 'avatar.png', contentType: 'image/png' });

    expect(uploadRes.status).toBe(200);
    expect(uploadRes.body.user.avatar).toBe('photo');
    expect(uploadRes.body.avatarFileId).toBeTruthy();

    const getRes = await request(app).get(`/api/profile/avatar/${studentId}`);
    expect(getRes.status).toBe(200);
    expect(getRes.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(getRes.headers['content-type']).toBe('image/png');
    expect(getRes.headers['cache-control']).toContain('max-age=300');
    expect(getRes.headers['etag']).toBeTruthy();

    const cachedRes = await request(app)
      .get(`/api/profile/avatar/${studentId}`)
      .set('If-None-Match', getRes.headers['etag']);
    expect(cachedRes.status).toBe(304);
  });

  it('sets Cross-Origin-Resource-Policy: cross-origin even when no photo is set (404)', async () => {
    const res = await request(app).get(`/api/profile/avatar/${studentId}`);
    expect(res.status).toBe(404);
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });
});
