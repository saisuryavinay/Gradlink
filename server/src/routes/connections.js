import { Router } from 'express';
import {
  sendConnectionRequest,
  getSentConnections,
  getReceivedConnections,
  acceptConnectionRequest,
  rejectConnectionRequest,
  getAcceptedConnections,
} from '../controllers/connectionController.js';
import { authenticate, authorize } from '../middleware/auth.js';

const router = Router();

router.use(authenticate);

router.post('/request/:alumniId', authorize('student'), sendConnectionRequest);
router.get('/sent', authorize('student'), getSentConnections);
router.get('/received', authorize('alumni'), getReceivedConnections);
router.patch('/:id/accept', authorize('alumni'), acceptConnectionRequest);
router.patch('/:id/reject', authorize('alumni'), rejectConnectionRequest);
router.get('/accepted', authorize('student', 'alumni'), getAcceptedConnections);

export default router;
