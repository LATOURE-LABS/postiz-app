import { describe, expect, it, vi } from 'vitest';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { MediaRepository } from '@gitroom/nestjs-libraries/database/prisma/media/media.repository';

// 'm1' is in the library with its preview, 'm2' without one
const library = [
  { id: 'm1', path: 'https://cdn/m1.jpg', preview: 'https://cdn/m1.webp' },
  { id: 'm2', path: 'https://cdn/m2.mp4', preview: null },
];

const setup = () => {
  const repository = {
    getPreviews: vi.fn(async (_org: string, ids: string[], paths: string[]) =>
      library.filter((m) => ids.includes(m.id) || paths.includes(m.path))
    ),
  };
  return {
    repository,
    service: new MediaService(
      repository as unknown as MediaRepository,
      ...([{}, {}, {}, {}] as [any, any, any, any])
    ),
  };
};

describe('MediaService.withPreviews', () => {
  it('adds the preview of each media, found by id', async () => {
    const { service, repository } = setup();
    expect(
      await service.withPreviews('org', [
        { id: 'm1', path: 'https://cdn/m1.jpg', alt: 'a cat' },
      ])
    ).toEqual([
      {
        id: 'm1',
        path: 'https://cdn/m1.jpg',
        alt: 'a cat',
        preview: 'https://cdn/m1.webp',
      },
    ]);
    expect(repository.getPreviews).toHaveBeenCalledWith(
      'org',
      ['m1'],
      ['https://cdn/m1.jpg']
    );
  });

  it('finds a media by its path when the id is not in the library', async () => {
    const { service } = setup();
    expect(
      await service.withPreviews('org', [
        { id: 'unknown', path: 'https://cdn/m1.jpg' },
      ])
    ).toEqual([
      {
        id: 'unknown',
        path: 'https://cdn/m1.jpg',
        preview: 'https://cdn/m1.webp',
      },
    ]);
  });

  it('replaces what was sent, null when the file has none or is unknown', async () => {
    const { service } = setup();
    expect(
      await service.withPreviews('org', [
        { id: 'm2', path: 'https://cdn/m2.mp4', preview: 'https://evil/x' },
        { id: 'x', path: 'https://elsewhere/x.png', preview: 'https://x' },
      ] as any[])
    ).toEqual([
      { id: 'm2', path: 'https://cdn/m2.mp4', preview: null },
      { id: 'x', path: 'https://elsewhere/x.png', preview: null },
    ]);
  });

  it('keeps the order and reads nothing without media', async () => {
    const { service, repository } = setup();
    expect(await service.withPreviews('org', [])).toEqual([]);
    expect(repository.getPreviews).not.toHaveBeenCalled();

    const list = await service.withPreviews('org', [
      { id: 'm2', path: 'https://cdn/m2.mp4' },
      { id: 'm1', path: 'https://cdn/m1.jpg' },
    ]);
    expect(list.map((m) => m.id)).toEqual(['m2', 'm1']);
  });
});
