import http from 'http';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as ioClient } from 'socket.io-client';
import app, { allowedOrigins } from '../src/app.js';
import { initSocketIO } from '../src/socket/index.js';
import User from '../src/models/User.js';
import StudentProfile from '../src/models/StudentProfile.js';
import ConnectionRequest from '../src/models/ConnectionRequest.js';
import Conversation from '../src/models/Conversation.js';

let mongod;
let httpServer;
let ioServer;
let baseUrl;

let adminToken, alumni1Token, alumni2Token, student1Token, student2Token;
let alumni1, alumni2, student1, student2;

const SAMPLE_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');

function connectClientSocket(token) {
  return new Promise((resolve, reject) => {
    const client = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    const timer = setTimeout(() => {
      client.disconnect();
      reject(new Error('Socket connection timed out'));
    }, 8000);
    client.on('connect', () => {
      clearTimeout(timer);
      resolve(client);
    });
    client.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  process.env.JWT_SECRET = 'test-secret-for-jest';

  httpServer = http.createServer(app);
  ioServer = initSocketIO(httpServer, allowedOrigins);
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const addr = httpServer.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
}, 60000);

afterAll(async () => {
  if (ioServer) ioServer.close();
  if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
  await mongoose.disconnect();
  await mongod.stop();
}, 60000);

beforeEach(async () => {
  await mongoose.connection.dropDatabase();

  const users = await User.create([
    {
      name: 'Admin Officer',
      email: 'admin@gradlink.test',
      password: 'Password123!',
      role: 'admin',
      isVerified: true,
      isActive: true,
    },
    {
      name: 'Priya Alumni',
      email: 'priya.alumni@acet.ac.in',
      password: 'Password123!',
      role: 'alumni',
      department: 'CSE',
      graduationYear: 2019,
      currentCompany: 'Microsoft',
      currentRole: 'SDE II',
      isVerified: true,
      isActive: true,
    },
    {
      name: 'Rahul Alumni',
      email: 'rahul.alumni@acet.ac.in',
      password: 'Password123!',
      role: 'alumni',
      department: 'IT',
      graduationYear: 2020,
      currentCompany: 'Amazon',
      currentRole: 'SWE',
      isVerified: true,
      isActive: true,
    },
    {
      name: 'Ananya Student',
      email: 'ananya@acet.ac.in',
      password: 'Password123!',
      role: 'student',
      department: 'CSE',
      graduationYear: 2026,
      isVerified: true,
      isActive: true,
    },
    {
      name: 'Vikram Student',
      email: 'vikram@acet.ac.in',
      password: 'Password123!',
      role: 'student',
      department: 'ECE',
      graduationYear: 2026,
      isVerified: true,
      isActive: true,
    },
  ]);

  [, alumni1, alumni2, student1, student2] = users;

  await StudentProfile.create({
    user: student1._id,
    skills: ['React', 'Node.js', 'MongoDB'],
    cgpa: 8.8,
  });

  const [aL, al1L, al2L, s1L, s2L] = await Promise.all([
    request(app).post('/api/auth/login').send({ email: 'admin@gradlink.test', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: 'priya.alumni@acet.ac.in', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: 'rahul.alumni@acet.ac.in', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: 'ananya@acet.ac.in', password: 'Password123!' }),
    request(app).post('/api/auth/login').send({ email: 'vikram@acet.ac.in', password: 'Password123!' }),
  ]);

  adminToken = aL.body.token;
  alumni1Token = al1L.body.token;
  alumni2Token = al2L.body.token;
  student1Token = s1L.body.token;
  student2Token = s2L.body.token;
}, 30000);

describe('Connections, Real-Time Private Chat, File Sharing & Admin Privacy', () => {
  it('enforces full connection lifecycle: request, duplicate prevention, reject block, accept -> conversation', async () => {
    // 1. Student sends connection request to alumni1
    const sendRes = await request(app)
      .post(`/api/connections/request/${alumni1._id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(sendRes.status).toBe(201);
    const req1Id = sendRes.body.request._id;

    // Duplicate pending request is rejected with 409
    const dupPending = await request(app)
      .post(`/api/connections/request/${alumni1._id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(dupPending.status).toBe(409);

    // Non-targeted alumni (alumni2) cannot accept alumni1's request
    const wrongAlumniAccept = await request(app)
      .patch(`/api/connections/${req1Id}/accept`)
      .set('Authorization', `Bearer ${alumni2Token}`);
    expect(wrongAlumniAccept.status).toBe(403);

    // 2. Alumni1 sees received request with student profile skills
    const receivedRes = await request(app)
      .get('/api/connections/received')
      .set('Authorization', `Bearer ${alumni1Token}`);
    expect(receivedRes.status).toBe(200);
    expect(receivedRes.body.requests).toHaveLength(1);
    expect(receivedRes.body.requests[0].student.name).toBe('Ananya Student');
    expect(receivedRes.body.requests[0].studentProfile.skills).toEqual(['React', 'Node.js', 'MongoDB']);

    // 3. Alumni1 accepts -> conversation is created
    const acceptRes = await request(app)
      .patch(`/api/connections/${req1Id}/accept`)
      .set('Authorization', `Bearer ${alumni1Token}`);
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.request.status).toBe('accepted');
    expect(acceptRes.body.conversation._id).toBeTruthy();
    expect(acceptRes.body.conversation.firstMessageSent).toBe(false);

    // Duplicate accepted request blocked
    const dupAccepted = await request(app)
      .post(`/api/connections/request/${alumni1._id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(dupAccepted.status).toBe(409);

    // Student1 sends request to alumni2 -> alumni2 rejects -> permanent block
    const req2Res = await request(app)
      .post(`/api/connections/request/${alumni2._id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(req2Res.status).toBe(201);

    const rejRes = await request(app)
      .patch(`/api/connections/${req2Res.body.request._id}/reject`)
      .set('Authorization', `Bearer ${alumni2Token}`);
    expect(rejRes.status).toBe(200);
    expect(rejRes.body.request.status).toBe('rejected');

    // No conversation created for rejected request
    const rejConv = await Conversation.findOne({ studentId: student1._id, alumniId: alumni2._id });
    expect(rejConv).toBeNull();

    // Rejected request cannot be sent again
    const retryRejected = await request(app)
      .post(`/api/connections/request/${alumni2._id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(retryRejected.status).toBe(403);

    // Student sent list shows accepted & rejected
    const sentList = await request(app)
      .get('/api/connections/sent')
      .set('Authorization', `Bearer ${student1Token}`);
    expect(sentList.status).toBe(200);
    expect(sentList.body.requests).toHaveLength(2);
  });

  it('enforces student-first-message rule, Socket.IO real-time messaging, presence, receipts, and access control', async () => {
    const reqRes = await request(app)
      .post(`/api/connections/request/${alumni1._id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    const acceptRes = await request(app)
      .patch(`/api/connections/${reqRes.body.request._id}/accept`)
      .set('Authorization', `Bearer ${alumni1Token}`);
    const convId = acceptRes.body.conversation._id;

    // Pending connection cannot be messaged even if fake conversation checked
    const pendingReq = await ConnectionRequest.create({
      studentId: student2._id,
      alumniId: alumni2._id,
      status: 'pending',
    });
    const fakeConv = await Conversation.create({
      studentId: student2._id,
      alumniId: alumni2._id,
      connectionRequestId: pendingReq._id,
    });
    const msgPending = await request(app)
      .post(`/api/conversations/${fakeConv._id}/messages`)
      .set('Authorization', `Bearer ${student2Token}`)
      .send({ content: 'Hello on pending' });
    expect(msgPending.status).toBe(403);

    // Alumni CANNOT initiate the first message (REST)
    const alumniFirstRest = await request(app)
      .post(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${alumni1Token}`)
      .send({ content: 'Hi student first' });
    expect(alumniFirstRest.status).toBe(403);

    // Unrelated user (student2) cannot access conversation
    const outsiderRes = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${student2Token}`);
    expect(outsiderRes.status).toBe(403);

    // Admin cannot connect to private Socket.IO rooms
    await expect(connectClientSocket(adminToken)).rejects.toThrow();

    // Connect student1 and alumni1 sockets
    const studentSocket = await connectClientSocket(student1Token);
    const alumniSocket = await connectClientSocket(alumni1Token);

    try {
      // Join conversation rooms
      const sJoin = await new Promise((resolve) =>
        studentSocket.emit('join_conversation', { conversationId: convId }, resolve)
      );
      const aJoin = await new Promise((resolve) =>
        alumniSocket.emit('join_conversation', { conversationId: convId }, resolve)
      );
      expect(sJoin.ok).toBe(true);
      expect(sJoin.peerOnline).toBe(true);
      expect(aJoin.ok).toBe(true);

      // Alumni CANNOT initiate first message via Socket.IO either
      const alumniFirstSock = await new Promise((resolve) =>
        alumniSocket.emit('send_message', { conversationId: convId, content: 'Hi first' }, resolve)
      );
      expect(alumniFirstSock.ok).toBe(false);
      expect(alumniFirstSock.message).toMatch(/student/i);

      // Student sends first message -> Alumni receives in real time
      const receivedByAlumni = new Promise((resolve) => {
        alumniSocket.once('receive_message', (payload) => resolve(payload));
      });

      const sSendAck = await new Promise((resolve) =>
        studentSocket.emit(
          'send_message',
          { conversationId: convId, content: 'Hello Priya, nice to connect!', clientTempId: 'temp-1' },
          resolve
        )
      );
      expect(sSendAck.ok).toBe(true);
      expect(sSendAck.message.deliveredAt).toBeTruthy();

      // Deduplication check: same clientTempId does not create a second message
      const dupAck = await new Promise((resolve) =>
        studentSocket.emit(
          'send_message',
          { conversationId: convId, content: 'Hello Priya, nice to connect!', clientTempId: 'temp-1' },
          resolve
        )
      );
      expect(dupAck.ok).toBe(true);
      expect(dupAck.message._id).toBe(sSendAck.message._id);

      const rtPayload = await receivedByAlumni;
      expect(rtPayload.conversationId).toBe(convId);
      expect(rtPayload.message.content).toBe('Hello Priya, nice to connect!');

      // Alumni marks read -> student receives read receipt
      const readNotice = new Promise((resolve) => {
        studentSocket.once('message_read', (payload) => resolve(payload));
      });
      await new Promise((resolve) =>
        alumniSocket.emit('message_read', { conversationId: convId }, resolve)
      );
      const readData = await readNotice;
      expect(readData.messageIds).toContain(sSendAck.message._id);
      expect(readData.readAt).toBeTruthy();

      // Now Alumni CAN reply freely
      const receivedByStudent = new Promise((resolve) => {
        studentSocket.once('receive_message', (payload) => resolve(payload));
      });
      const aReplyAck = await new Promise((resolve) =>
        alumniSocket.emit('send_message', { conversationId: convId, content: 'Hi Ananya! Happy to help.' }, resolve)
      );
      expect(aReplyAck.ok).toBe(true);
      const replyPayload = await receivedByStudent;
      expect(replyPayload.message.content).toBe('Hi Ananya! Happy to help.');

      // History reflects both messages in order
      const histRes = await request(app)
        .get(`/api/conversations/${convId}/messages`)
        .set('Authorization', `Bearer ${student1Token}`);
      expect(histRes.status).toBe(200);
      expect(histRes.body.messages.map((m) => m.content)).toEqual([
        'Hello Priya, nice to connect!',
        'Hi Ananya! Happy to help.',
      ]);
    } finally {
      studentSocket.disconnect();
      alumniSocket.disconnect();
    }
  });

  it('supports secure participant-only PDF attachment sharing and enforces strict admin privacy', async () => {
    const reqRes = await request(app)
      .post(`/api/connections/request/${alumni1._id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    const acceptRes = await request(app)
      .patch(`/api/connections/${reqRes.body.request._id}/accept`)
      .set('Authorization', `Bearer ${alumni1Token}`);
    const convId = acceptRes.body.conversation._id;

    // Alumni cannot attach a file as the very first message before student speaks
    const alumniFirstAttach = await request(app)
      .post(`/api/conversations/${convId}/attachments`)
      .set('Authorization', `Bearer ${alumni1Token}`)
      .attach('file', SAMPLE_PDF, { filename: 'Portfolio.pdf', contentType: 'application/pdf' });
    expect(alumniFirstAttach.status).toBe(403);

    // Student sends PDF attachment as first message
    const uploadRes = await request(app)
      .post(`/api/conversations/${convId}/attachments`)
      .set('Authorization', `Bearer ${student1Token}`)
      .field('content', 'Here is my resume PDF')
      .attach('file', SAMPLE_PDF, { filename: 'Ananya_Resume.pdf', contentType: 'application/pdf' });
    expect(uploadRes.status).toBe(201);
    const msgId = uploadRes.body.message._id;
    expect(uploadRes.body.message.messageType).toBe('file');
    expect(uploadRes.body.message.fileName).toBe('Ananya_Resume.pdf');

    // Alumni participant can download the attachment
    const alumniDl = await request(app)
      .get(`/api/conversations/${convId}/attachments/${msgId}/download`)
      .set('Authorization', `Bearer ${alumni1Token}`);
    expect(alumniDl.status).toBe(200);
    expect(alumniDl.headers['content-type']).toBe('application/pdf');
    expect(alumniDl.headers['content-disposition']).toContain('Ananya_Resume.pdf');

    // Outsider & Admin CANNOT download attachments or read private messages
    const outsiderDl = await request(app)
      .get(`/api/conversations/${convId}/attachments/${msgId}/download`)
      .set('Authorization', `Bearer ${student2Token}`);
    expect(outsiderDl.status).toBe(403);

    const adminDl = await request(app)
      .get(`/api/conversations/${convId}/attachments/${msgId}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDl.status).toBe(403);

    const adminReadMsgs = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminReadMsgs.status).toBe(403);

    const adminListConvs = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminListConvs.status).toBe(403);

    // Admin monitoring endpoint returns ONLY aggregate stats and conversation timestamps
    const monRes = await request(app)
      .get('/api/admin/connections/monitoring')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(monRes.status).toBe(200);
    expect(monRes.body.stats.totalRequests).toBe(1);
    expect(monRes.body.stats.acceptedRequests).toBe(1);
    expect(monRes.body.stats.activeConversations).toBe(1);
    expect(monRes.body.stats.totalMessages).toBe(1);
    expect(monRes.body.conversationActivity).toHaveLength(1);
    expect(monRes.body.conversationActivity[0].messageCount).toBe(1);

    // Ensure private content/previews/filenames NEVER appear in monitoring response
    const serialized = JSON.stringify(monRes.body);
    expect(serialized).not.toContain('Here is my resume PDF');
    expect(serialized).not.toContain('Ananya_Resume.pdf');
    expect(monRes.body.conversationActivity[0].lastMessagePreview).toBeUndefined();
  });
});
