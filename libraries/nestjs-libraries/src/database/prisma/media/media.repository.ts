import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { SaveMediaInformationDto } from '@gitroom/nestjs-libraries/dtos/media/save.media.information.dto';

@Injectable()
export class MediaRepository {
  constructor(private _media: PrismaRepository<'media'>) {}

  saveFile(
    org: string,
    fileName: string,
    filePath: string,
    originalName?: string,
    info?: {
      type: string;
      size?: number;
      width?: number;
      height?: number;
      duration?: number;
      preview?: string | null;
    }
  ) {
    return this._media.model.media.create({
      data: {
        organization: {
          connect: {
            id: org,
          },
        },
        name: fileName,
        path: filePath,
        originalName: originalName || null,
        ...(info
          ? {
              type: info.type,
              fileSize: info.size || 0,
              width: info.width || null,
              height: info.height || null,
              duration: info.duration || null,
              preview: info.preview || null,
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        originalName: true,
        path: true,
        thumbnail: true,
        alt: true,
        status: true,
        preview: true,
      },
    });
  }

  startProcessing(org: string, id: string) {
    return this._media.model.media.update({
      where: { id, organizationId: org },
      data: { status: 'processing', processingError: null },
      select: { id: true, status: true },
    });
  }

  finishProcessing(
    org: string,
    id: string,
    data: {
      name?: string;
      path?: string;
      fileSize?: number;
      width?: number;
      height?: number;
      duration?: number;
      error?: string;
    }
  ) {
    return this._media.model.media.update({
      where: { id, organizationId: org },
      data: {
        ...(data.name ? { name: data.name } : {}),
        ...(data.path ? { path: data.path } : {}),
        ...(data.fileSize ? { fileSize: data.fileSize } : {}),
        ...(data.width && data.height
          ? { width: data.width, height: data.height }
          : {}),
        ...(data.duration ? { duration: data.duration } : {}),
        status: data.error ? 'failed' : 'ready',
        processingError: data.error || null,
      },
      select: { id: true, status: true },
    });
  }

  getMediaStatus(org: string, id: string) {
    return this._media.model.media.findFirst({
      where: {
        id,
        organizationId: org,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        originalName: true,
        path: true,
        thumbnail: true,
        alt: true,
        status: true,
        processingError: true,
      },
    });
  }

  getMediaById(id: string) {
    return this._media.model.media.findUnique({
      where: {
        id,
      },
    });
  }

  deleteMedia(org: string, id: string) {
    return this._media.model.media.update({
      where: {
        id,
        organizationId: org,
      },
      data: {
        deletedAt: new Date(),
      },
    });
  }

  // `preview` is left as it is when undefined
  saveMediaInformation(
    org: string,
    data: SaveMediaInformationDto,
    preview?: string | null
  ) {
    return this._media.model.media.update({
      where: {
        id: data.id,
        organizationId: org,
      },
      data: {
        alt: data.alt,
        thumbnail: data.thumbnail,
        thumbnailTimestamp: data.thumbnailTimestamp,
        ...(preview !== undefined ? { preview } : {}),
      },
      select: {
        id: true,
        name: true,
        originalName: true,
        alt: true,
        thumbnail: true,
        path: true,
        thumbnailTimestamp: true,
        preview: true,
      },
    });
  }

  getMediaOfOrganization(org: string, id: string) {
    return this._media.model.media.findFirst({
      where: {
        id,
        organizationId: org,
      },
      select: {
        id: true,
        name: true,
        type: true,
        thumbnail: true,
        preview: true,
      },
    });
  }

  // the previews of the media a post names, by id or by path; a deleted
  // file keeps its preview in the posts that still carry it
  getPreviews(org: string, ids: string[], paths: string[]) {
    return this._media.model.media.findMany({
      where: {
        organizationId: org,
        OR: [
          ...(ids.length ? [{ id: { in: ids } }] : []),
          ...(paths.length ? [{ path: { in: paths } }] : []),
        ],
      },
      select: {
        id: true,
        path: true,
        preview: true,
      },
    });
  }

  // One page of the files without a preview that can have one: the images
  // and the files with a thumbnail, in id order from `afterId`
  getMissingPreviews(take: number, afterId?: string) {
    return this._media.model.media.findMany({
      where: {
        ...(afterId ? { id: { gt: afterId } } : {}),
        preview: null,
        deletedAt: null,
        status: { not: 'processing' },
        OR: [{ type: 'image' }, { thumbnail: { not: null } }],
      },
      orderBy: {
        id: 'asc',
      },
      take,
      select: {
        id: true,
        name: true,
        path: true,
        type: true,
        thumbnail: true,
        fileSize: true,
      },
    });
  }

  setPreview(id: string, preview: string) {
    return this._media.model.media.update({
      where: { id },
      data: { preview },
      select: { id: true },
    });
  }

  async getMedia(
    org: string,
    page: number,
    search?: string,
    type?: 'image' | 'video',
    videoExtensions: string[] = []
  ) {
    const pageNum = (page || 1) - 1;
    const trimmedSearch = search?.trim();
    const searchFilter = trimmedSearch
      ? {
          originalName: {
            contains: trimmedSearch,
            mode: 'insensitive' as const,
          },
        }
      : {};
    // files saved before their type was kept are all "image": a video is
    // also told by the extension of its name
    const videoNames = videoExtensions.map((extension) => ({
      name: { endsWith: extension, mode: 'insensitive' as const },
    }));
    const typeFilter =
      type === 'video'
        ? { OR: [{ type: 'video' }, ...videoNames] }
        : type === 'image'
        ? { type: 'image', NOT: videoNames }
        : {};
    const query = {
      where: {
        organization: {
          id: org,
        },
        deletedAt: null,
        status: { not: 'processing' },
        ...searchFilter,
        ...typeFilter,
      },
    };
    const pages = Math.ceil((await this._media.model.media.count(query)) / 18);
    const results = await this._media.model.media.findMany({
      where: {
        organizationId: org,
        deletedAt: null,
        // still being normalized: it shows up once the workflow releases it
        status: { not: 'processing' },
        ...searchFilter,
        ...typeFilter,
      },
      orderBy: {
        createdAt: 'desc',
      },
      select: {
        id: true,
        name: true,
        originalName: true,
        path: true,
        thumbnail: true,
        alt: true,
        thumbnailTimestamp: true,
        createdAt: true,
        type: true,
        fileSize: true,
        width: true,
        height: true,
        duration: true,
        preview: true,
      },
      skip: pageNum * 18,
      take: 18,
    });

    return {
      pages,
      results,
    };
  }
}
