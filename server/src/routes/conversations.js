import { Router } from 'express';
import {
  getMyConversations,
  getConversationMessages,
  sendTextMessage,
  markConversationRead,
  uploadConversationAttachment,
  downloadConversationAttachment,
} from '../controllers/conversationController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { uploadChatAttachment, handleUploadError } from '../middleware/upload.js';

const router = Router();

// Strictly restricted to students and alumni — Admin cannot access private chats
router.use(authenticate, authorize('student', 'alumni'));

router.get('/', getMyConversations);
router.get('/:id/messages', getConversationMessages);
router.post('/:id/messages', sendTextMessage);
router.post('/:id/read', markConversationRead);
router.post('/:id/attachments', uploadChatAttachment, handleUploadError, uploadConversationAttachment);
router.get('/:id/attachments/:messageId/download', downloadConversationAttachment);

export default router;
