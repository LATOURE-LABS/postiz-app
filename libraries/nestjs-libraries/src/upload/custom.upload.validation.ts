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
}

// The first bytes of an image are enough for its dimensions in most formats
const IMAGE_HEADER_BYTES = 512 * 1024;

// The dimensions of an image from its first bytes, when its header is there
export async function imageDimensions(head: Buffer) {
  try {
    const { width, height } = await sharp(head).metadata();
    return width && height ? { width, height } : {};
  } catch (err) {
    return {};
  }
}

// Passes bytes through, counting them and keeping the first ones of an image
function measureStream(keepHead: boolean) {
  const head: Buffer[] = [];
  let headLength = 0;
  const measure = {
    size: 0,
    head: () => Buffer.concat(head),
    stream: new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        measure.size += chunk.length;
        if (keepHead && headLength < IMAGE_HEADER_BYTES) {
          head.push(chunk);
          headLength += chunk.length;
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
    const info: UploadedMediaInfo = {
      mimetype: detected.mime,
      size: measure.size,
      ...(image ? await imageDimensions(measure.head()) : {}),
    };
    return { ...uploaded, ext: detected.ext, info };
  } catch (err) {
    // The size cap rejects mid-upload with its own BadRequestException
    body.destroy();
    throw err;
  }
}
