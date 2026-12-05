import mongoose from 'mongoose';
import ConnectionRequest from '../models/ConnectionRequest.js';
import Conversation from '../models/Conversation.js';
import Message from '../models/Message.js';
import User from '../models/User.js';
import StudentProfile from '../models/StudentProfile.js';
import Notification from '../models/Notification.js';
import { getIO } from '../socket/index.js';

// POST /api/connections/request/:alumniId — student sends a connection request
export const sendConnectionRequest = async (req, res, next) => {
  try {
    const { alumniId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(alumniId)) {
      return res.status(400).json({ message: 'Invalid alumni ID.' });
    }

    const alumni = await User.findOne({
      _id: alumniId,
      role: 'alumni',
      isActive: true,
      isVerified: true,
    });
    if (!alumni) {
      return res.status(404).json({ message: 'Alumni not found.' });
    }

    const existing = await ConnectionRequest.findOne({
      studentId: req.user._id,
      alumniId,
    });

    if (existing) {
      if (existing.status === 'pending') {
        return res.status(409).json({ message: 'Connection request is already pending.' });
      }
      if (existing.status === 'accepted') {
        return res.status(409).json({ message: 'You are already connected with this alumni.' });
      }
      if (existing.status === 'rejected') {
        return res.status(403).json({
          message: 'Your previous connection request was declined and cannot be sent again.',
        });
      }
    }

    const request = await ConnectionRequest.create({
      studentId: req.user._id,
      alumniId,
      status: 'pending',
    });

    await Notification.create({
      recipient: alumniId,
      type: 'connection_request_received',
      title: 'New Connection Request',
      message: `${req.user.name} wants to connect with you.`,
      link: '/dashboard/alumni/connections',
      data: { connectionRequestId: request._id, studentId: req.user._id },
    });

    res.status(201).json({
      message: 'Connection request sent successfully.',
      request,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'A connection request already exists for this alumni.' });
    }
    next(error);
  }
};

// GET /api/connections/sent — student views all sent requests and statuses
export const getSentConnections = async (req, res, next) => {
  try {
    const { status } = req.query;
    const query = { studentId: req.user._id };
    if (status && ['pending', 'accepted', 'rejected'].includes(status)) {
      query.status = status;
    }

    const requests = await ConnectionRequest.find(query)
      .populate('alumniId', 'name avatar currentCompany currentRole department graduationYear skills')
      .sort({ createdAt: -1 })
      .lean();

    const acceptedIds = requests.filter((r) => r.status === 'accepted').map((r) => r._id);
    const convs = acceptedIds.length
      ? await Conversation.find({ connectionRequestId: { $in: acceptedIds } }).lean()
      : [];
    const convByReqId = new Map(convs.map((c) => [c.connectionRequestId.toString(), c]));

    const enriched = requests.map((r) => {
      const conv = convByReqId.get(r._id.toString());
      return {
        ...r,
        alumni: r.alumniId,
        conversationId: conv?._id?.toString() || null,
        firstMessageSent: conv?.firstMessageSent || false,
        lastMessageAt: conv?.lastMessageAt || null,
      };
    });

    res.json({ requests: enriched });
  } catch (error) {
    next(error);
  }
};

// GET /api/connections/received — alumni views incoming requests with student details
export const getReceivedConnections = async (req, res, next) => {
  try {
    const { status } = req.query;
    const query = { alumniId: req.user._id };
    if (status && ['pending', 'accepted', 'rejected'].includes(status)) {
      query.status = status;
    }

    const requests = await ConnectionRequest.find(query)
      .populate('studentId', 'name email avatar department graduationYear')
      .sort({ createdAt: -1 })
      .lean();

    const studentIds = requests.map((r) => r.studentId?._id).filter(Boolean);
    const profiles = studentIds.length
      ? await StudentProfile.find({ user: { $in: studentIds } })
          .select('user skills cgpa percentage backlogs')
          .lean()
      : [];
    const profileMap = new Map(profiles.map((p) => [p.user.toString(), p]));

    const acceptedIds = requests.filter((r) => r.status === 'accepted').map((r) => r._id);
    const convs = acceptedIds.length
      ? await Conversation.find({ connectionRequestId: { $in: acceptedIds } }).lean()
      : [];
    const convByReqId = new Map(convs.map((c) => [c.connectionRequestId.toString(), c]));

    const enriched = requests.map((r) => {
      const sid = r.studentId?._id?.toString();
      const sp = sid ? profileMap.get(sid) : null;
      const conv = convByReqId.get(r._id.toString());
      return {
        ...r,
        student: r.studentId,
        studentProfile: sp || null,
        conversationId: conv?._id?.toString() || null,
        firstMessageSent: conv?.firstMessageSent || false,
      };
    });

    res.json({ requests: enriched });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/connections/:id/accept — targeted alumni accepts request & creates conversation
export const acceptConnectionRequest = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid connection request ID.' });
    }

    const request = await ConnectionRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ message: 'Connection request not found.' });
    }

    if (!request.alumniId.equals(req.user._id)) {
      return res.status(403).json({ message: 'You are not authorized to respond to this connection request.' });
    }

    if (request.status !== 'pending') {
      return res.status(409).json({ message: `Connection request has already been ${request.status}.` });
    }

    request.status = 'accepted';
    await request.save();

    const conversation = await Conversation.findOneAndUpdate(
      { studentId: request.studentId, alumniId: request.alumniId },
      {
        $setOnInsert: {
          studentId: request.studentId,
          alumniId: request.alumniId,
          connectionRequestId: request._id,
          firstMessageSent: false,
          lastMessageAt: null,
          lastMessagePreview: '',
        },
      },
      { new: true, upsert: true }
    );

    await Notification.create({
      recipient: request.studentId,
      type: 'connection_request_accepted',
      title: 'Connection Request Accepted',
      message: `${req.user.name} accepted your connection request. You can now start chatting!`,
      link: `/dashboard/student/messages?conversation=${conversation._id}`,
      data: { connectionRequestId: request._id, conversationId: conversation._id },
    });

    getIO()?.to(`user:${request.studentId.toString()}`).emit('connection_accepted', {
      connectionRequestId: request._id.toString(),
      conversationId: conversation._id.toString(),
    });

    res.json({
      message: 'Connection request accepted.',
      request,
      conversation,
    });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/connections/:id/reject — targeted alumni rejects request (permanent)
export const rejectConnectionRequest = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid connection request ID.' });
    }

    const request = await ConnectionRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ message: 'Connection request not found.' });
    }

    if (!request.alumniId.equals(req.user._id)) {
      return res.status(403).json({ message: 'You are not authorized to respond to this connection request.' });
    }

    if (request.status !== 'pending') {
      return res.status(409).json({ message: `Connection request has already been ${request.status}.` });
    }

    request.status = 'rejected';
    await request.save();

    await Notification.create({
      recipient: request.studentId,
      type: 'connection_request_rejected',
      title: 'Connection Request Declined',
      message: `${req.user.name} declined your connection request.`,
      link: '/dashboard/student/connections',
      data: { connectionRequestId: request._id },
    });

    res.json({
      message: 'Connection request rejected.',
      request,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/connections/accepted — student or alumni lists accepted connections
export const getAcceptedConnections = async (req, res, next) => {
  try {
    const isStudent = req.user.role === 'student';
    const filter = isStudent
      ? { studentId: req.user._id, status: 'accepted' }
      : { alumniId: req.user._id, status: 'accepted' };

    const requests = await ConnectionRequest.find(filter)
      .populate('studentId', 'name email avatar department graduationYear')
      .populate('alumniId', 'name avatar currentCompany currentRole department graduationYear')
      .sort({ updatedAt: -1 })
      .lean();

    const reqIds = requests.map((r) => r._id);
    const convs = reqIds.length
      ? await Conversation.find({ connectionRequestId: { $in: reqIds } }).lean()
      : [];
    const convMap = new Map(convs.map((c) => [c.connectionRequestId.toString(), c]));

    const convIds = convs.map((c) => c._id);
    const unreadAgg = convIds.length
      ? await Message.aggregate([
          {
            $match: {
              conversationId: { $in: convIds },
              senderId: { $ne: req.user._id },
              readAt: null,
            },
          },
          { $group: { _id: '$conversationId', count: { $sum: 1 } } },
        ])
      : [];
    const unreadMap = new Map(unreadAgg.map((u) => [u._id.toString(), u.count]));

    // For alumni, include student skills too
    let profileMap = new Map();
    if (!isStudent && requests.length) {
      const sIds = requests.map((r) => r.studentId?._id).filter(Boolean);
      const profiles = await StudentProfile.find({ user: { $in: sIds } }).select('user skills').lean();
      profileMap = new Map(profiles.map((p) => [p.user.toString(), p]));
    }

    const connections = requests.map((r) => {
      const conv = convMap.get(r._id.toString());
      const peer = isStudent ? r.alumniId : r.studentId;
      const sp = !isStudent && peer?._id ? profileMap.get(peer._id.toString()) : null;
      return {
        _id: r._id,
        connectedAt: r.updatedAt,
        peer,
        peerSkills: sp?.skills || peer?.skills || [],
        conversationId: conv?._id?.toString() || null,
        firstMessageSent: conv?.firstMessageSent || false,
        lastMessageAt: conv?.lastMessageAt || null,
        lastMessagePreview: conv?.lastMessagePreview || '',
        unreadCount: conv ? (unreadMap.get(conv._id.toString()) || 0) : 0,
      };
    });

    res.json({ connections });
  } catch (error) {
    next(error);
  }
};
