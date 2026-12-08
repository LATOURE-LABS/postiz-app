import { BadRequestException } from '@nestjs/common';
import { pipeline, Readable, Transform } from 'stream';
import sharp from 'sharp';
import { IUploadProvider } from './upload.interface';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { fileTypeStream } = require('file-type');

// What users may put in the media library, whether by multipart upload or
// from a remote URL; narrower than what storage itself accepts, no audio
export const UPLOAD_ALLOWED_MIME = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/tiff',
  'video/mp4',
]);

export function getMaxSize(mimeType: string): number {
  if (mimeType.startsWith('image/')) {
    return 10 * 1024 * 1024; // 10 MB
  } else if (mimeType.startsWith('video/')) {
    return 1024 * 1024 * 1024; // 1 GB
  } else {
    throw new BadRequestException('Unsupported file type.');
  }
}

// Passes bytes through and fails once they exceed maxSize, so a body with a
// missing or lying Content-Length cannot be streamed into storage unbounded
export function maxSizeStream(maxSize: number) {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      total += chunk.length;
      if (total > maxSize) {
        return callback(new BadRequestException('File is too large.'));
      }
      callback(null, chunk);
    },
  });
}

// What is known of an uploaded file without reading it again
export interface UploadedMediaInfo {
  mimetype?: string;
  size?: number;
  width?: number;
  height?: number;
  duration?: number;
  // the bytes of an image (capped at 10 MB), kept to make its preview
  bytes?: Buffer;
}

// The dimensions of an image from its first bytes, when its header is there
export async function imageDimensions(head: Buffer) {
  try {
    const { width, height } = await sharp(head).metadata();
    return width && height ? { width, height } : {};
  } catch (err) {
    return {};
  }
}

// The longest side of a preview, in pixels
const PREVIEW_MAX_SIDE = 480;

// The size of the preview of a width x height image: its longest side at
// most PREVIEW_MAX_SIDE, never enlarged. An EXIF orientation of 5 to 8 turns
// the image a quarter, so its width and height swap once it is applied
export function previewSize(width: number, height: number, orientation = 1) {
  const [w, h] = orientation >= 5 ? [height, width] : [width, height];
  const scale = Math.min(1, PREVIEW_MAX_SIDE / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

// A small WebP of an image for the lists (the first frame of a GIF), its
// EXIF orientation applied; null when the bytes are not an image sharp reads
export async function imagePreview(bytes: Buffer): Promise<Buffer | null> {
  try {
    const { width, height, orientation } = await sharp(bytes).metadata();
    if (!width || !height) {
      return null;
    }
    const size = previewSize(width, height, orientation);
    return await sharp(bytes)
      .rotate()
      .resize(size.width, size.height, { fit: 'fill' })
      .webp({ quality: 75 })
      .toBuffer();
  } catch (err) {
    return null;
  }
}

// Passes bytes through, counting them and keeping those of an image (its
// size cap bounds them) for its dimensions and its preview
function measureStream(keepBytes: boolean) {
  const kept: Buffer[] = [];
  const measure = {
    size: 0,
    bytes: () => Buffer.concat(kept),
    stream: new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        measure.size += chunk.length;
        if (keepBytes) {
          kept.push(chunk);
        }
        callback(null, chunk);
      },
    }),
  };
  return measure;
}

// Sniffs the real type from the first bytes, applies the per-type size cap
// and streams the rest into storage, so only the sniffing prefix and a few
// upload parts are ever in memory. Rejections are BadRequestException with
// the same messages the old buffer validation used. `declaredSize` is the
// Content-Length when the sender gave one; it may be absent or wrong, so the
// stream cap is what really enforces the limit
export async function uploadStreamToStorage(
  storage: IUploadProvider,
  webStream: ReadableStream,
  declaredSize = 0
) {
  let sniffed: ReadableStream & { fileType?: { mime: string; ext: string } };
  try {
    sniffed = await fileTypeStream(webStream);
  } catch (err) {
    throw new BadRequestException('Failed to read file', { cause: err });
  }
  const detected = sniffed.fileType;
  if (!detected || !UPLOAD_ALLOWED_MIME.has(detected.mime)) {
    await sniffed.cancel();
    throw new BadRequestException('Unsupported file type.');
  }

  const maxSize = getMaxSize(detected.mime);
  if (declaredSize > maxSize) {
    await sniffed.cancel();
    throw new BadRequestException('File is too large.');
  }

  const image = detected.mime.startsWith('image/');
  const measure = measureStream(image);

  // pipeline (not pipe) so failing the cap also tears down the source
  const body = pipeline(
    Readable.fromWeb(sniffed as any),
    maxSizeStream(maxSize),
    measure.stream,
    () => {}
  );

  try {
    const uploaded = await storage.uploadStream(
      body,
      detected.mime,
      detected.ext
    );
    const bytes = image ? measure.bytes() : undefined;
    const info: UploadedMediaInfo = {
      mimetype: detected.mime,
      size: measure.size,
      ...(bytes ? { ...(await imageDimensions(bytes)), bytes } : {}),
    };
    return { ...uploaded, ext: detected.ext, info };
  } catch (err) {
    // The size cap rejects mid-upload with its own BadRequestException
    body.destroy();
    throw err;
  }
}
