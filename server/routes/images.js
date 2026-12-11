import { Router } from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import archiver from 'archiver';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { getBucket } from '../db.js';
import { Image } from '../models/Image.js';
import { requireToken } from '../middleware/auth.js';
import { sanitizeFilename } from '../utils/files.js';

const router = Router();

const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;

function parsePagination(query) {
  const requestedPage = Number.parseInt(query.page, 10);
  const requestedLimit = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const limit =
    Number.isFinite(requestedLimit) && requestedLimit > 0
      ? Math.min(MAX_PAGE_SIZE, requestedLimit)
      : DEFAULT_PAGE_SIZE;

  return { page, limit };
}

async function getPagedImages(page, limit) {
  const total = await Image.countDocuments();
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const images =
    total === 0
      ? []
      : await Image.find()
          .sort({ createdAt: -1 })
          .skip((safePage - 1) * limit)
          .limit(limit)
          .lean();

  return { images, page: safePage, pageSize: limit, total, totalPages };
}

async function sendImagesZip(res, next, images, filename) {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
  );

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.on('warning', (err) => {
    if (err.code !== 'ENOENT') next(err);
  });
  archive.on('error', (err) => res.destroy(err));
  archive.pipe(res);

  const bucket = getBucket();
  const usedNames = new Map();

  for (const image of images) {
    let name = image.filename;
    const seen = usedNames.get(name) || 0;
    usedNames.set(name, seen + 1);
    if (seen > 0) name = `${seen}-${image.filename}`;

    archive.append(bucket.openDownloadStream(image.fileId), { name });
  }

  await archive.finalize();
}

const uploadTmpDir = path.join(os.tmpdir(), 'image-vault-uploads');
fs.mkdirSync(uploadTmpDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadTmpDir),
    filename: (req, file, cb) => {
      const extension = path.extname(file.originalname).replace(/[^\w.]/g, '').slice(0, 12);
      cb(null, `${randomUUID()}${extension}`);
    },
  }),
  limits: { fileSize: config.maxFileBytes, files: config.maxFiles },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      const error = new Error(`"${file.originalname}" is not an image file.`);
      error.status = 400;
      return cb(error);
    }
    return cb(null, true);
  },
});

function toClient(image) {
  return {
    id: String(image._id),
    filename: image.filename,
    contentType: image.contentType,
    size: image.size,
    uploadedAt: image.createdAt,
  };
}

function storeInGridFS(file) {
  const bucket = getBucket();
  const filename = sanitizeFilename(file.originalname);

  return new Promise((resolve, reject) => {
    const readStream = fs.createReadStream(file.path);
    const uploadStream = bucket.openUploadStream(filename, {
      contentType: file.mimetype,
    });

    readStream.once('error', (error) => {
      uploadStream.destroy(error);
      reject(error);
    });
    uploadStream.once('error', (error) => {
      readStream.destroy();
      reject(error);
    });
    uploadStream.once('finish', () => resolve({ fileId: uploadStream.id, filename }));

    readStream.pipe(uploadStream);
  });
}

async function findImage(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ error: 'Invalid image id.' });
    return null;
  }
  const image = await Image.findById(req.params.id);
  if (!image) {
    res.status(404).json({ error: 'Image not found.' });
    return null;
  }
  return image;
}

async function deleteStoredImage(image) {
  try {
    await getBucket().delete(image.fileId);
  } catch (error) {
    // The metadata may still exist even if the GridFS file is already gone.
    if (!String(error.message).includes('File not found for id')) {
      throw error;
    }
  }
  await image.deleteOne();
}

function pipeGridFile(image, res, next, disposition) {
  res.setHeader('Content-Type', image.contentType);
  res.setHeader('Content-Length', image.size);
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename*=UTF-8''${encodeURIComponent(image.filename)}`
  );
  if (disposition === 'inline') {
    res.setHeader('Cache-Control', 'private, max-age=3600');
  }

  const stream = getBucket().openDownloadStream(image.fileId);
  stream.once('error', (err) => {
    if (!res.headersSent) next(err);
    else res.destroy(err);
  });
  stream.pipe(res);
}

// Upload: open to anyone
router.post('/', upload.array('images', config.maxFiles), async (req, res, next) => {
  const files = req.files || [];
  try {
    if (files.length === 0) {
      return res.status(400).json({ error: 'Please select at least one image.' });
    }

    const saved = [];
    for (const file of files) {
      const { fileId, filename } = await storeInGridFS(file);
      const doc = await Image.create({
        filename,
        contentType: file.mimetype,
        size: file.size,
        fileId,
      });
      saved.push(toClient(doc));
    }

    return res.status(201).json({ uploaded: saved.length, images: saved });
  } catch (error) {
    return next(error);
  } finally {
    await Promise.all(files.map((file) => fs.promises.unlink(file.path).catch(() => {})));
  }
});

// Everything below requires a valid password session token
router.get('/', requireToken, async (req, res, next) => {
  try {
    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;

    if (!hasPagination) {
      const images = await Image.find().sort({ createdAt: -1 }).lean();
      return res.json({
        images: images.map(toClient),
        page: 1,
        pageSize: images.length || DEFAULT_PAGE_SIZE,
        total: images.length,
        totalPages: 1,
      });
    }

    const { page, limit } = parsePagination(req.query);
    const result = await getPagedImages(page, limit);

    return res.json({
      images: result.images.map(toClient),
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/download-all', requireToken, async (req, res, next) => {
  try {
    const images = await Image.find().sort({ createdAt: 1 }).lean();
    if (images.length === 0) {
      return res.status(404).json({ error: 'No images have been uploaded yet.' });
    }

    await sendImagesZip(res, next, images, `image-vault-${Date.now()}.zip`);
    return undefined;
  } catch (error) {
    return next(error);
  }
});

router.get('/download-page', requireToken, async (req, res, next) => {
  try {
    const { page, limit } = parsePagination(req.query);
    const result = await getPagedImages(page, limit);

    if (result.images.length === 0) {
      return res.status(404).json({ error: 'No images have been uploaded yet.' });
    }

    await sendImagesZip(
      res,
      next,
      result.images,
      `image-vault-page-${result.page}-${Date.now()}.zip`
    );
    return undefined;
  } catch (error) {
    return next(error);
  }
});

router.get('/:id/file', requireToken, async (req, res, next) => {
  try {
    const image = await findImage(req, res);
    if (!image) return undefined;
    pipeGridFile(image, res, next, 'inline');
    return undefined;
  } catch (error) {
    return next(error);
  }
});

router.get('/:id/download', requireToken, async (req, res, next) => {
  try {
    const image = await findImage(req, res);
    if (!image) return undefined;
    pipeGridFile(image, res, next, 'attachment');
    return undefined;
  } catch (error) {
    return next(error);
  }
});

router.delete('/:id', requireToken, async (req, res, next) => {
  try {
    const image = await findImage(req, res);
    if (!image) return undefined;
    await deleteStoredImage(image);
    return res.json({ deleted: 1, deletedIds: [String(image._id)] });
  } catch (error) {
    return next(error);
  }
});

router.post('/delete', requireToken, async (req, res, next) => {
  try {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : null;
    if (!rawIds || rawIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one image to delete.' });
    }
    if (rawIds.length > 500) {
      return res.status(400).json({ error: 'You can delete at most 500 images at once.' });
    }

    const ids = rawIds
      .filter((id) => typeof id === 'string' && mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    if (ids.length === 0) {
      return res.status(400).json({ error: 'No valid image ids were provided.' });
    }

    const images = await Image.find({ _id: { $in: ids } });
    const deletedIds = [];
    const failedIds = [];

    for (const image of images) {
      try {
        await deleteStoredImage(image);
        deletedIds.push(String(image._id));
      } catch (error) {
        console.error('[delete] failed for image', String(image._id), error);
        failedIds.push(String(image._id));
      }
    }

    return res.json({
      deleted: deletedIds.length,
      deletedIds,
      failedIds,
      notFound: ids.length - images.length,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
