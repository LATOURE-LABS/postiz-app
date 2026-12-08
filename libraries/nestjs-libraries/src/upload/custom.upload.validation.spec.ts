import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  imagePreview,
  previewSize,
} from '@gitroom/nestjs-libraries/upload/custom.upload.validation';

describe('previewSize', () => {
  it('brings the longest side down to 480', () => {
    expect(previewSize(1920, 1080)).toEqual({ width: 480, height: 270 });
    expect(previewSize(1080, 1350)).toEqual({ width: 384, height: 480 });
  });

  it('never enlarges a small image', () => {
    expect(previewSize(300, 200)).toEqual({ width: 300, height: 200 });
    expect(previewSize(480, 480)).toEqual({ width: 480, height: 480 });
  });

  it('swaps the sides of an image turned a quarter by its orientation', () => {
    expect(previewSize(4000, 3000, 6)).toEqual({ width: 360, height: 480 });
    expect(previewSize(4000, 3000, 8)).toEqual({ width: 360, height: 480 });
    expect(previewSize(4000, 3000, 3)).toEqual({ width: 480, height: 360 });
  });

  it('keeps at least one pixel on each side', () => {
    expect(previewSize(10000, 2)).toEqual({ width: 480, height: 1 });
  });
});

describe('imagePreview', () => {
  const image = (width: number, height: number) =>
    sharp({
      create: { width, height, channels: 3, background: '#336699' },
    });

  it('is a WebP of the reduced image', async () => {
    const preview = await imagePreview(
      await image(1200, 800).jpeg().toBuffer()
    );
    const meta = await sharp(preview!).metadata();
    expect(meta.format).toBe('webp');
    expect([meta.width, meta.height]).toEqual([480, 320]);
  });

  it('applies the EXIF orientation', async () => {
    const preview = await imagePreview(
      await image(1200, 800).jpeg().withMetadata({ orientation: 6 }).toBuffer()
    );
    const meta = await sharp(preview!).metadata();
    expect([meta.width, meta.height]).toEqual([320, 480]);
  });

  it('keeps the size of a small image', async () => {
    const preview = await imagePreview(await image(200, 100).png().toBuffer());
    const meta = await sharp(preview!).metadata();
    expect([meta.width, meta.height]).toEqual([200, 100]);
  });

  it('is null for bytes that are not an image', async () => {
    expect(await imagePreview(Buffer.from('not an image'))).toBeNull();
  });
});
