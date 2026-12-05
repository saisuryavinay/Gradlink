import { v2 as cloudinary } from 'cloudinary';
import mongoose from 'mongoose';
import path from 'path';
import { GridFSBucket } from 'mongodb';
import { Readable } from 'stream';

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

function getCloudinaryClient() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  return cloudinary;
}

function getChatGridFSBucket() {
  if (!mongoose.connection.db) throw new Error('Database not connected.');
  return new GridFSBucket(mongoose.connection.db, { bucketName: 'chat_attachments' });
}

/**
 * Uploads a chat attachment privately so no unrestricted public URL is exposed.
 * Prefers Cloudinary (`type: 'authenticated'`) when configured; falls back to
 * an authenticated private GridFS bucket when Cloudinary credentials are absent.
 */
export async function uploadChatFile(file, conversationId, senderId) {
  if (!file?.buffer || file.buffer.length === 0) {
    throw Object.assign(new Error('Uploaded attachment is empty.'), { statusCode: 400 });
  }

  const ext = path.extname(file.originalname).toLowerCase() || '';
  const safeBase = path
    .basename(file.originalname, ext)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 60);

  if (isCloudinaryConfigured()) {
    const client = getCloudinaryClient();
    const publicId = `gradlink/chat/${conversationId}/${Date.now()}_${safeBase}${ext}`;
    const result = await new Promise((resolve, reject) => {
      const stream = client.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: 'raw',
          type: 'authenticated',
          use_filename: false,
          overwrite: false,
        },
        (error, res) => {
          if (error) reject(error);
          else resolve(res);
        }
      );
      Readable.from(file.buffer).pipe(stream);
    });

    return {
      storageProvider: 'cloudinary',
      storageKey: result.public_id,
    };
  }

  // Private GridFS fallback (when Cloudinary env vars are not set, e.g. local/test)
  const bucket = getChatGridFSBucket();
  const uploadStream = bucket.openUploadStream(`${Date.now()}_${safeBase}${ext}`, {
    contentType: file.mimetype,
    metadata: { conversationId, senderId, originalFilename: file.originalname },
  });

  await new Promise((resolve, reject) => {
    Readable.from(file.buffer).pipe(uploadStream);
    uploadStream.on('finish', resolve);
    uploadStream.on('error', reject);
  });

  return {
    storageProvider: 'gridfs',
    storageKey: uploadStream.id.toString(),
  };
}

/**
 * Streams a previously uploaded chat attachment to an authorized Express `res`.
 */
export async function streamChatFile(message, res, next) {
  const safeName = path.basename(message.fileName || 'attachment').replace(/["\r\n]/g, '');
  const contentType = message.fileMimeType || 'application/octet-stream';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  res.setHeader('Cache-Control', 'private, no-store');

  if (message.storageProvider === 'cloudinary' && isCloudinaryConfigured()) {
    const client = getCloudinaryClient();
    const signedUrl = client.utils.private_download_url(message.storageKey, '', {
      resource_type: 'raw',
      type: 'authenticated',
      expires_at: Math.floor(Date.now() / 1000) + 60,
    });

    const upstream = await fetch(signedUrl);
    if (!upstream.ok || !upstream.body) {
      return res.status(404).json({ message: 'Attachment could not be retrieved.' });
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    return res.send(buffer);
  }

  if (message.storageProvider === 'gridfs') {
    const bucket = getChatGridFSBucket();
    const fileId = new mongoose.Types.ObjectId(message.storageKey);
    const files = await bucket.find({ _id: fileId }).toArray();
    if (!files.length) {
      return res.status(404).json({ message: 'Attachment file not found.' });
    }
    const stream = bucket.openDownloadStream(fileId);
    stream.on('error', (err) => {
      if (!res.headersSent) next(err);
    });
    return stream.pipe(res);
  }

  return res.status(404).json({ message: 'Attachment storage reference not found.' });
}
