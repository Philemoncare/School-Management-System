import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import * as path from 'path';
import { AuditService } from '../audit/audit.service';
import { expandRoleAliases, isPlatformSuperAdmin } from '../auth/platform-roles';
import { PrismaService } from '../prisma/prisma.service';
import { CacheInvalidationService } from './cache-invalidation.service';
import { processImage, sha256Hex, verifyMimeMatchesMagic } from './image-processor';
import { StorageConfigService } from './storage.config';
import { StoragePolicyService, normalizeMimeType } from './storage-policy';
import { StorageUploadInitInput } from './storage.types';
import { StorageProvider } from './providers/storage-provider.interface';

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

type AssetWithVariants = Prisma.FileAssetGetPayload<{ include: { variants: true } }>;
type Requester = { id: string; roles?: string[] };

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: StorageConfigService,
    private readonly policyService: StoragePolicyService,
    private readonly cacheInvalidation: CacheInvalidationService,
    private readonly audit: AuditService,
    @Inject(STORAGE_PROVIDER) private readonly provider: StorageProvider,
  ) {}

  private get config() {
    return this.configService.get();
  }

  private sanitizeFileName(value: string): string {
    const base = path
      .basename(String(value || '').replace(/\\/g, '/'))
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim();
    return (base || 'file').slice(0, 200);
  }

  private async resolveRoles(user: Requester, schoolId: string): Promise<string[]> {
    if (Array.isArray(user?.roles)) return expandRoleAliases(user.roles);
    if (!user?.id) return [];
    const rows = await this.prisma.userRole.findMany({
      where: {
        userId: user.id,
        OR: [{ schoolId }, { schoolId: null }],
      },
      select: { role: { select: { name: true } } },
    });
    return expandRoleAliases(rows.map((row: any) => row.role?.name).filter(Boolean));
  }

  private async loadAsset(schoolId: string, assetId: string): Promise<AssetWithVariants | null> {
    return this.prisma.fileAsset.findFirst({
      where: { id: assetId, schoolId },
      include: { variants: true },
    });
  }

  private storageKey(schoolId: string, category: string, assetId: string, name: string): string {
    const safeCategory = category.replace(/[^a-zA-Z0-9/_-]/g, '');
    return `schools/${schoolId}/${safeCategory}/${assetId}/${name}`;
  }

  private async assertCanRead(
    schoolId: string,
    user: Requester,
    asset: AssetWithVariants,
  ): Promise<void> {
    const roles = await this.resolveRoles(user, schoolId);
    if (isPlatformSuperAdmin(roles)) return;
    if (asset.uploadedById === user.id || asset.ownerUserId === user.id) return;

    const policy = this.policyService.policyFor(asset.purpose);
    if (this.policyService.hasReadRole(policy, roles)) return;

    switch (asset.purpose) {
      case 'MESSAGE_ATTACHMENT': {
        const attachment = await this.prisma.messageAttachment.findFirst({
          where: { fileAssetId: asset.id },
          select: {
            message: {
              select: {
                conversation: {
                  select: {
                    participants: { where: { userId: user.id }, select: { id: true } },
                  },
                },
              },
            },
          },
        });
        if (attachment?.message?.conversation?.participants?.length) return;
        break;
      }
      case 'TEACHER_TASK_ATTACHMENT': {
        const task = await this.prisma.teacherTask.findFirst({
          where: { attachmentAssetId: asset.id },
          select: { assignedById: true, assignedToId: true },
        });
        if (task && (task.assignedById === user.id || task.assignedToId === user.id)) return;
        break;
      }
      case 'STUDENT_PHOTO': {
        const student = await this.prisma.student.findFirst({
          where: { schoolId, photoAssetId: asset.id },
          select: {
            id: true,
            userId: true,
            enrollments: {
              where: { status: 'ACTIVE' },
              select: { classId: true, sectionId: true },
            },
          },
        });
        if (!student) break;
        if (student.userId && student.userId === user.id) return;
        const guardian = await this.prisma.studentGuardian.findFirst({
          where: { studentId: student.id, guardian: { userId: user.id } },
          select: { studentId: true },
        });
        if (guardian) return;
        const teacher = await this.prisma.teacher.findFirst({
          where: { schoolId, userId: user.id },
          select: {
            id: true,
            assignments: {
              where: { status: 'ACTIVE' },
              select: { sectionId: true, section: { select: { classId: true } } },
            },
          },
        });
        if (teacher) {
          const sectionIds = new Set(teacher.assignments.map((a: any) => a.sectionId).filter(Boolean));
          const classIds = new Set(
            teacher.assignments.map((a: any) => a.section?.classId).filter(Boolean),
          );
          const canView = student.enrollments.some(
            (enrollment: any) =>
              (enrollment.sectionId && sectionIds.has(enrollment.sectionId)) ||
              classIds.has(enrollment.classId),
          );
          if (canView) return;
        }
        break;
      }
      case 'STAFF_DOCUMENT':
      case 'TEACHER_DOCUMENT': {
        const doc = await this.prisma.staffDocument.findFirst({
          where: { fileAssetId: asset.id },
          select: {
            staff: { select: { userId: true } },
            teacher: { select: { userId: true } },
          },
        });
        if (doc?.staff?.userId === user.id || doc?.teacher?.userId === user.id) return;
        break;
      }
      default:
        break;
    }
    throw new ForbiddenException('You do not have permission to access this file.');
  }

  private async assertCanManage(
    schoolId: string,
    user: Requester,
    asset: AssetWithVariants,
  ): Promise<void> {
    if (asset.uploadedById === user.id || asset.ownerUserId === user.id) return;
    const roles = await this.resolveRoles(user, schoolId);
    if (this.policyService.isAdmin(roles)) return;
    throw new ForbiddenException('You cannot modify this file.');
  }

  async initUpload(schoolId: string, user: Requester, input: StorageUploadInitInput) {
    const validated = this.policyService.validateUploadRequest(input);
    const roles = await this.resolveRoles(user, schoolId);
    this.policyService.assertCanUpload(validated.purpose, roles);
    const policy = validated.policy;

    let replacesAssetId: string | null = null;
    if (input.replacesAssetId) {
      const old = await this.loadAsset(schoolId, input.replacesAssetId);
      if (!old) throw new NotFoundException('File to replace was not found.');
      if (old.purpose !== validated.purpose) {
        throw new BadRequestException('Replacement file purpose must match the original file.');
      }
      if (old.status !== 'READY') {
        throw new BadRequestException('Only a completed file can be replaced.');
      }
      await this.assertCanManage(schoolId, user, old);
      replacesAssetId = old.id;
    }

    const assetId = randomUUID();
    const key = this.storageKey(
      schoolId,
      policy.category,
      assetId,
      `original.${validated.extension}`,
    );
    const expiresAt = new Date(Date.now() + this.config.pendingUploadTtlMinutes * 60_000);
    const asset = await this.prisma.fileAsset.create({
      data: {
        id: assetId,
        schoolId,
        uploadedById: user.id || null,
        ownerUserId: user.id || null,
        purpose: validated.purpose,
        category: policy.category,
        originalFileName: validated.fileName,
        provider: this.provider.name,
        bucket: this.config.bucket,
        storageKey: key,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes,
        status: 'PENDING_UPLOAD',
        visibility: policy.visibility,
        expiresAt,
        metadata: replacesAssetId ? { replacesAssetId } : undefined,
      },
    });

    const presigned = await this.provider.presignPut({
      bucket: asset.bucket,
      key: asset.storageKey,
      contentType: asset.mimeType,
      expiresInSeconds: this.config.uploadUrlTtlSeconds,
    });

    await this.audit.log({
      userId: user.id,
      schoolId,
      action: 'STORAGE_UPLOAD_INITIATED',
      module: 'STORAGE',
      resourceId: asset.id,
      metadata: {
        purpose: asset.purpose,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
        replacesAssetId,
      },
    });

    return {
      assetId: asset.id,
      uploadUrl: presigned.url,
      method: 'PUT' as const,
      headers: presigned.headers,
      expiresAt: presigned.expiresAt.toISOString(),
      asset: this.serializeMetadata(asset),
    };
  }

  async completeUpload(schoolId: string, user: Requester, assetId: string) {
    const existing = await this.loadAsset(schoolId, assetId);
    if (!existing) throw new NotFoundException('Upload not found.');
    await this.assertCanManage(schoolId, user, existing);
    if (existing.status === 'READY') return this.getAsset(schoolId, user, assetId);
    if (existing.status === 'DELETED' || existing.status === 'RETIRING') {
      throw new BadRequestException('This asset has been deleted and cannot be completed.');
    }

    const claimed = await this.prisma.fileAsset.updateMany({
      where: { id: assetId, schoolId, status: { in: ['PENDING_UPLOAD', 'FAILED'] } },
      data: { status: 'PROCESSING' },
    });
    if (claimed.count === 0) {
      const current = await this.loadAsset(schoolId, assetId);
      if (current?.status === 'READY') return this.getAsset(schoolId, user, assetId);
      throw new ConflictException('Upload is already being processed.');
    }

    const asset = (await this.loadAsset(schoolId, assetId))!;
    const policy = this.policyService.policyFor(asset.purpose);
    const uploadedObjects: Array<{ bucket: string; key: string; isPublic: boolean }> = [];
    const fail = async (message: string): Promise<never> => {
      await this.prisma.fileAsset
        .updateMany({ where: { id: asset.id, status: 'PROCESSING' }, data: { status: 'FAILED' } })
        .catch(() => undefined);
      throw new BadRequestException(message);
    };

    try {
      const head = await this.provider.headObject(asset.bucket, asset.storageKey);
      if (!head) {
        await fail('Uploaded file was not found in object storage. Upload it again and retry.');
      }
      const maxBytes = this.policyService.maxBytesFor(policy);
      if (!head || head.contentLength <= 0 || head.contentLength > maxBytes) {
        await fail('Uploaded file size is invalid or exceeds the allowed limit.');
      }
      if (head!.contentLength !== asset.sizeBytes) {
        await fail('Uploaded file size does not match the size declared when the upload started.');
      }
      if (head!.contentType) {
        const actualType = normalizeMimeType(head!.contentType);
        if (actualType !== normalizeMimeType(asset.mimeType)) {
          await fail('Uploaded file content type does not match the declared file type.');
        }
      }

      const buffer = await this.provider.getObject(asset.bucket, asset.storageKey);
      if (buffer.length !== asset.sizeBytes) {
        await fail('Uploaded file size verification failed.');
      }
      if (buffer.length > maxBytes) {
        await fail('Uploaded file exceeds the allowed size limit.');
      }

      let detectedMime: string;
      try {
        detectedMime = verifyMimeMatchesMagic(buffer, asset.mimeType);
      } catch (error: any) {
        return await fail(error?.message || 'Uploaded file content is not valid.');
      }

      const checksum = sha256Hex(buffer);
      const variants: Array<{
        variant: 'ORIGINAL' | 'DISPLAY' | 'THUMBNAIL';
        provider: string;
        bucket: string;
        storageKey: string;
        mimeType: string;
        sizeBytes: number;
        width: number | null;
        height: number | null;
        checksumSha256: string;
        cacheControl: string;
        isPublic: boolean;
      }> = [
        {
          variant: 'ORIGINAL',
          provider: this.provider.name,
          bucket: asset.bucket,
          storageKey: asset.storageKey,
          mimeType: detectedMime,
          sizeBytes: buffer.length,
          width: null,
          height: null,
          checksumSha256: checksum,
          cacheControl: 'private, no-store',
          isPublic: false,
        },
      ];

      let width: number | null = null;
      let height: number | null = null;
      let processedMeta: Record<string, unknown> = {};

      if (detectedMime.startsWith('image/')) {
        let processed;
        try {
          processed = await processImage(buffer, {
            maxDimension: this.config.maxImageDimension,
            thumbnailSize: this.config.thumbnailSize,
          });
        } catch (error: any) {
          return await fail(error?.message || 'Uploaded image is invalid.');
        }
        width = processed.originalWidth;
        height = processed.originalHeight;
        processedMeta = {
          originalWidth: processed.originalWidth,
          originalHeight: processed.originalHeight,
          processedToWebp: true,
        };

        const publishPublic =
          asset.visibility === 'PUBLIC' && this.configService.publicCdnEnabled();
        const targetBucket = publishPublic ? this.config.publicBucket! : asset.bucket;
        const targetPrefix = publishPublic
          ? `public/schools/${schoolId}/${asset.category}/${asset.id}`
          : this.storageKey(schoolId, asset.category, asset.id, '').replace(/\/$/, '');
        const cacheControl = publishPublic
          ? 'public, max-age=31536000, immutable'
          : 'private, max-age=3600';

        const derivatives: Array<{
          kind: 'DISPLAY' | 'THUMBNAIL';
          data: Buffer;
          mimeType: string;
          width: number;
          height: number;
        }> = [
          {
            kind: 'DISPLAY',
            data: processed.display.buffer,
            mimeType: processed.display.mimeType,
            width: processed.display.width,
            height: processed.display.height,
          },
          {
            kind: 'THUMBNAIL',
            data: processed.thumbnail.buffer,
            mimeType: processed.thumbnail.mimeType,
            width: processed.thumbnail.width,
            height: processed.thumbnail.height,
          },
        ];

        for (const derivative of derivatives) {
          const key = `${targetPrefix}/${derivative.kind === 'DISPLAY' ? 'display' : 'thumb'}.webp`;
          await this.provider.putObject({
            bucket: targetBucket,
            key,
            body: derivative.data,
            contentType: derivative.mimeType,
            cacheControl,
          });
          uploadedObjects.push({ bucket: targetBucket, key, isPublic: publishPublic });
          variants.push({
            variant: derivative.kind,
            provider: this.provider.name,
            bucket: targetBucket,
            storageKey: key,
            mimeType: derivative.mimeType,
            sizeBytes: derivative.data.length,
            width: derivative.width,
            height: derivative.height,
            checksumSha256: sha256Hex(derivative.data),
            cacheControl,
            isPublic: publishPublic,
          });
        }
      }

      const previousMetadata =
        asset.metadata && typeof asset.metadata === 'object'
          ? (asset.metadata as Record<string, unknown>)
          : {};
      const validated = this.policyService.validateUploadRequest({
        purpose: asset.purpose,
        fileName: asset.originalFileName,
        mimeType: detectedMime,
        sizeBytes: asset.sizeBytes,
      });
      await this.prisma.$transaction(async (tx) => {
        await tx.fileAssetVariant.deleteMany({ where: { fileAssetId: asset.id } });
        await tx.fileAssetVariant.createMany({
          data: variants.map((variant) => ({
            fileAssetId: asset.id,
            variant: variant.variant,
            provider: variant.provider,
            bucket: variant.bucket,
            storageKey: variant.storageKey,
            mimeType: variant.mimeType,
            sizeBytes: variant.sizeBytes,
            width: variant.width,
            height: variant.height,
            checksumSha256: variant.checksumSha256,
            cacheControl: variant.cacheControl,
            isPublic: variant.isPublic,
          })),
        });
        await tx.fileAsset.update({
          where: { id: asset.id },
          data: {
            mimeType: detectedMime,
            status: 'READY',
            width,
            height,
            checksumSha256: checksum,
            expiresAt: null,
            metadata: {
              ...previousMetadata,
              ...processedMeta,
              extension: validated.extension,
            } as Prisma.InputJsonValue,
          },
        });
        const replacesAssetId =
          typeof previousMetadata.replacesAssetId === 'string'
            ? previousMetadata.replacesAssetId
            : null;
        if (replacesAssetId && replacesAssetId !== asset.id) {
          await this.transferReferencesToReplacement(tx, schoolId, replacesAssetId, asset);
        }
      });

      await this.audit.log({
        userId: user.id,
        schoolId,
        action: 'STORAGE_UPLOAD_COMPLETED',
        module: 'STORAGE',
        resourceId: asset.id,
        metadata: {
          purpose: asset.purpose,
          mimeType: detectedMime,
          sizeBytes: asset.sizeBytes,
          checksumSha256: checksum,
        },
      });
      return this.getAsset(schoolId, user, asset.id);
    } catch (error) {
      await Promise.allSettled(
        uploadedObjects.map((object) => this.provider.deleteObject(object.bucket, object.key)),
      );
      await this.prisma.fileAsset
        .updateMany({ where: { id: asset.id, status: 'PROCESSING' }, data: { status: 'FAILED' } })
        .catch(() => undefined);
      if (error instanceof BadRequestException) throw error;
      this.logger.error(
        `Storage completion failed for ${asset.id}: ${(error as any)?.message || error}`,
      );
      throw new BadGatewayException('Could not verify or process the uploaded file. Please try again.');
    }
  }

  async getAsset(
    schoolId: string,
    user: Requester,
    assetId: string,
    preferredVariant?: string,
  ) {
    const asset = await this.loadAsset(schoolId, assetId);
    if (!asset) throw new NotFoundException('File not found.');
    if (asset.status === 'DELETED') throw new NotFoundException('File not found.');
    await this.assertCanRead(schoolId, user, asset);
    return this.serializeAsset(asset, preferredVariant);
  }

  async createDownloadUrl(
    schoolId: string,
    user: Requester,
    assetId: string,
    disposition: 'inline' | 'attachment' = 'attachment',
  ) {
    const asset = await this.loadAsset(schoolId, assetId);
    if (!asset) throw new NotFoundException('File not found.');
    if (asset.status === 'DELETED') throw new NotFoundException('File not found.');
    if (asset.status !== 'READY') throw new BadRequestException('File is not ready for download.');
    await this.assertCanRead(schoolId, user, asset);
    const variant = this.selectVariant(
      asset,
      asset.mimeType.startsWith('image/') && disposition === 'inline' ? 'DISPLAY' : 'ORIGINAL',
    );
    if (!variant) throw new NotFoundException('File content not found.');
    const url = await this.generateVariantUrl(
      asset,
      variant,
      disposition === 'attachment' || !asset.mimeType.startsWith('image/'),
    );
    return {
      assetId: asset.id,
      url: url.url,
      expiresAt: url.expiresAt ? url.expiresAt.toISOString() : null,
      variant: variant.variant,
      isPublic: variant.isPublic,
    };
  }

  async updateAsset(
    schoolId: string,
    user: Requester,
    assetId: string,
    input: { originalFileName?: string },
  ) {
    const asset = await this.loadAsset(schoolId, assetId);
    if (!asset) throw new NotFoundException('File not found.');
    await this.assertCanManage(schoolId, user, asset);
    const fileName =
      input.originalFileName !== undefined
        ? this.sanitizeFileName(input.originalFileName)
        : undefined;
    const updated = await this.prisma.fileAsset.update({
      where: { id: asset.id },
      data: {
        ...(fileName ? { originalFileName: fileName } : {}),
      },
      include: { variants: true },
    });
    await this.audit.log({
      userId: user.id,
      schoolId,
      action: 'STORAGE_ASSET_UPDATED',
      module: 'STORAGE',
      resourceId: asset.id,
      metadata: { originalFileName: fileName },
    });
    return this.serializeAsset(updated);
  }

  async initReplacement(
    schoolId: string,
    user: Requester,
    assetId: string,
    input: Omit<StorageUploadInitInput, 'purpose' | 'replacesAssetId'>,
  ) {
    const old = await this.loadAsset(schoolId, assetId);
    if (!old) throw new NotFoundException('File to replace was not found.');
    await this.assertCanManage(schoolId, user, old);
    return this.initUpload(schoolId, user, {
      ...input,
      purpose: old.purpose,
      replacesAssetId: old.id,
    });
  }

  async deleteAsset(schoolId: string, user: Requester, assetId: string) {
    const asset = await this.loadAsset(schoolId, assetId);
    if (!asset) throw new NotFoundException('File not found.');
    await this.assertCanManage(schoolId, user, asset);
    if (asset.status === 'DELETED') return { success: true, id: asset.id, status: 'DELETED' };
    const references = await this.findReferences(asset.id);
    if (references.length) {
      throw new ConflictException(
        `This file is still in use (${references[0].model}.${references[0].field}). Replace or clear the record before deleting it.`,
      );
    }
    await this.prisma.fileAsset.update({
      where: { id: asset.id },
      data: {
        status: 'RETIRING',
        metadata: {
          ...(asset.metadata && typeof asset.metadata === 'object'
            ? (asset.metadata as object)
            : {}),
          retireAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
    const updated = (await this.loadAsset(schoolId, assetId))!;
    await this.purgeAssetObjects(updated);
    await this.prisma.fileAsset.update({
      where: { id: updated.id },
      data: { status: 'DELETED', deletedAt: new Date() },
    });
    await this.audit.log({
      userId: user.id,
      schoolId,
      action: 'STORAGE_ASSET_DELETED',
      module: 'STORAGE',
      resourceId: asset.id,
      metadata: { purpose: asset.purpose, originalFileName: asset.originalFileName },
    });
    return { success: true, id: asset.id, status: 'DELETED' };
  }

  async retireIfUnreferenced(
    schoolId: string,
    assetId: string | null | undefined,
    graceMinutes?: number,
  ) {
    if (!assetId) return false;
    const asset = await this.prisma.fileAsset.findFirst({ where: { id: assetId, schoolId } });
    if (!asset || asset.status === 'DELETED' || asset.status === 'RETIRING') return false;
    const references = await this.findReferences(asset.id);
    if (references.length) return false;
    const grace = graceMinutes ?? this.config.retirementGraceMinutes;
    const retireAt = new Date(Date.now() + Math.max(0, grace) * 60_000);
    await this.prisma.fileAsset.update({
      where: { id: asset.id },
      data: {
        status: 'RETIRING',
        metadata: {
          ...(asset.metadata && typeof asset.metadata === 'object'
            ? (asset.metadata as object)
            : {}),
          retireAt: retireAt.toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
    if (grace <= 0) {
      const retiring = await this.loadAsset(schoolId, assetId);
      if (retiring) {
        await this.purgeAssetObjects(retiring).catch((error) => {
          this.logger.warn(`Immediate asset cleanup failed for ${assetId}: ${error?.message || error}`);
        });
        await this.prisma.fileAsset.update({
          where: { id: assetId },
          data: { status: 'DELETED', deletedAt: new Date() },
        });
      }
    }
    return true;
  }

  async bindAsset(
    schoolId: string,
    assetId: string | null | undefined,
    allowedPurposes: string | string[],
    user?: Requester,
  ) {
    if (!assetId) return null;
    const asset = await this.loadAsset(schoolId, assetId);
    if (!asset) throw new BadRequestException('Selected file upload was not found in this school.');
    if (user) await this.assertCanManage(schoolId, user, asset);
    if (asset.status !== 'READY') {
      throw new BadRequestException('Selected file upload has not completed yet.');
    }
    const allowed = Array.isArray(allowedPurposes) ? allowedPurposes : [allowedPurposes];
    if (!allowed.includes(asset.purpose)) {
      throw new BadRequestException('Selected file upload is not valid for this field.');
    }
    return asset;
  }

  /**
   * Server-side store for generated artifacts (backups, exports). Bytes never
   * passed through an upload session, so the caller is trusted for validation.
   */
  async serverStore(
    schoolId: string,
    input: { purpose: string; fileName: string; mimeType: string; buffer: Buffer; ownerUserId?: string | null },
  ) {
    const policy = this.policyService.policyFor(input.purpose);
    const assetId = randomUUID();
    const key = this.storageKey(
      schoolId,
      policy.category,
      assetId,
      this.sanitizeFileName(input.fileName),
    );
    const bucket = this.config.bucket;
    await this.provider.putObject({
      bucket,
      key,
      body: input.buffer,
      contentType: input.mimeType,
      cacheControl: 'private, no-store',
    });
    try {
      const created = await this.prisma.fileAsset.create({
        data: {
          id: assetId,
          schoolId,
          uploadedById: input.ownerUserId || null,
          ownerUserId: input.ownerUserId || null,
          purpose: input.purpose,
          category: policy.category,
          originalFileName: this.sanitizeFileName(input.fileName),
          provider: this.provider.name,
          bucket,
          storageKey: key,
          mimeType: input.mimeType,
          sizeBytes: input.buffer.length,
          checksumSha256: sha256Hex(input.buffer),
          status: 'READY',
          visibility: policy.visibility,
        },
      });
      // The ORIGINAL variant row is what readAssetBufferForServer resolves;
      // without it a server-stored asset would be unreadable.
      await this.prisma.fileAssetVariant.create({
        data: {
          fileAssetId: created.id,
          variant: 'ORIGINAL',
          provider: created.provider,
          bucket,
          storageKey: key,
          mimeType: input.mimeType,
          sizeBytes: input.buffer.length,
          checksumSha256: created.checksumSha256,
          cacheControl: 'private, no-store',
          isPublic: false,
        },
      });
      return created;
    } catch (error) {
      await this.provider.deleteObject(bucket, key).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Internal server-side read for generated PDFs/ID cards. Callers must only
   * pass asset ids that belong to records already authorized for that school.
   * Prefer the sanitized DISPLAY variant for images so EXIF/large originals are
   * not embedded in documents.
   */
  async readAssetBufferForServer(
    schoolId: string,
    assetId: string,
    preferredVariant: 'DISPLAY' | 'ORIGINAL' | 'THUMBNAIL' = 'DISPLAY',
  ): Promise<Buffer | null> {
    const asset = await this.loadAsset(schoolId, assetId);
    if (!asset || asset.status !== 'READY') return null;
    const variant =
      this.selectVariant(asset, preferredVariant) ||
      this.selectVariant(
        asset,
        asset.mimeType?.startsWith('image/') ? 'DISPLAY' : 'ORIGINAL',
      );
    if (!variant) return null;
    return this.provider.getObject(variant.bucket, variant.storageKey);
  }

  /**
   * Resolve an asset for a capability-token public endpoint (verified ID card,
   * public admissions campaign, shared report). The caller must already have
   * validated the capability and pass allowed purposes to limit scope.
   */
  async resolvePublicUrlForCapability(
    schoolId: string,
    assetId: string | null | undefined,
    allowedPurposes?: string | string[],
  ): Promise<string | null> {
    if (!assetId) return null;
    const asset = await this.loadAsset(schoolId, assetId);
    if (!asset || asset.status !== 'READY') return null;
    if (allowedPurposes) {
      const allowed = Array.isArray(allowedPurposes) ? allowedPurposes : [allowedPurposes];
      if (!allowed.includes(asset.purpose)) return null;
    }
    const variant = this.selectVariant(
      asset,
      asset.mimeType.startsWith('image/') ? 'DISPLAY' : 'ORIGINAL',
    );
    if (!variant) return null;
    try {
      return (await this.generateVariantUrl(asset, variant, false)).url;
    } catch {
      return null;
    }
  }

  async resolveManyForResponse(
    schoolId: string,
    assetIds: string[],
    user?: Requester | null,
  ): Promise<Record<string, string>> {
    const unique = Array.from(new Set(assetIds.filter(Boolean)));
    if (!unique.length) return {};
    const assets = await this.prisma.fileAsset.findMany({
      where: { schoolId, id: { in: unique }, status: 'READY' },
      include: { variants: true },
    });
    const entries = await Promise.all(
      assets.map(async (asset) => {
        try {
          const variant = this.selectVariant(
            asset,
            asset.mimeType.startsWith('image/') ? 'DISPLAY' : 'ORIGINAL',
          );
          if (!variant) return null;
          if (user) {
            await this.assertCanRead(schoolId, user, asset);
          } else if (!variant.isPublic) {
            return null;
          }
          const generated = await this.generateVariantUrl(asset, variant, false);
          return [asset.id, generated.url] as const;
        } catch {
          return null;
        }
      }),
    );
    const result: Record<string, string> = {};
    for (const entry of entries) {
      if (entry) result[entry[0]] = entry[1];
    }
    return result;
  }

  async cleanupExpired(now: Date = new Date()) {
    const pending = await this.prisma.fileAsset.findMany({
      where: {
        status: { in: ['PENDING_UPLOAD', 'FAILED'] },
        expiresAt: { lte: now },
      },
      include: { variants: true },
      take: 200,
    });
    let removedPending = 0;
    for (const asset of pending) {
      try {
        await this.provider.deleteObject(asset.bucket, asset.storageKey).catch(() => undefined);
        await this.purgeAssetObjects(asset).catch(() => undefined);
        await this.prisma.fileAsset.update({
          where: { id: asset.id },
          data: { status: 'DELETED', deletedAt: now },
        });
        removedPending += 1;
      } catch (error: any) {
        this.logger.warn(`Failed to clean expired upload ${asset.id}: ${error?.message || error}`);
      }
    }

    const retiring = await this.prisma.fileAsset.findMany({
      where: { status: 'RETIRING' },
      include: { variants: true },
      take: 200,
    });
    let removedRetiring = 0;
    for (const asset of retiring) {
      const retireAtRaw = (asset.metadata as any)?.retireAt;
      const retireAt = retireAtRaw ? new Date(retireAtRaw) : new Date(0);
      if (Number.isNaN(retireAt.getTime()) || retireAt > now) continue;
      const references = await this.findReferences(asset.id);
      if (references.length) continue;
      try {
        await this.purgeAssetObjects(asset);
        await this.prisma.fileAsset.update({
          where: { id: asset.id },
          data: { status: 'DELETED', deletedAt: now },
        });
        removedRetiring += 1;
      } catch (error: any) {
        this.logger.warn(`Failed to retire asset ${asset.id}: ${error?.message || error}`);
      }
    }

    return { removedPending, removedRetiring };
  }

  private async transferReferencesToReplacement(
    tx: Prisma.TransactionClient,
    schoolId: string,
    oldAssetId: string,
    replacement: AssetWithVariants,
  ) {
    const oldAsset = await tx.fileAsset.findFirst({
      where: { id: oldAssetId, schoolId },
    });
    if (!oldAsset) {
      throw new BadRequestException('Original file could not be found for replacement.');
    }
    if (oldAsset.purpose !== replacement.purpose) {
      throw new BadRequestException('Replacement file purpose must match the original file.');
    }
    if (oldAsset.status === 'DELETED' || oldAsset.status === 'RETIRING') {
      throw new BadRequestException('Original file has already been retired.');
    }

    const fileFields = {
      fileAssetId: replacement.id,
      fileUrl: replacement.storageKey,
      storageKey: replacement.storageKey,
    };
    await Promise.all([
      tx.school.updateMany({
        where: { id: schoolId, logoAssetId: oldAsset.id },
        data: { logoAssetId: replacement.id, logo: null },
      }),
      tx.school.updateMany({
        where: { id: schoolId, signatureAssetId: oldAsset.id },
        data: { signatureAssetId: replacement.id, signatureUrl: null },
      }),
      tx.school.updateMany({
        where: { id: schoolId, stampAssetId: oldAsset.id },
        data: { stampAssetId: replacement.id, stampUrl: null },
      }),
      tx.school.updateMany({
        where: { id: schoolId, backgroundAssetId: oldAsset.id },
        data: { backgroundAssetId: replacement.id, backgroundImage: null },
      }),
      tx.student.updateMany({
        where: { schoolId, photoAssetId: oldAsset.id },
        data: { photoAssetId: replacement.id, photoUrl: null },
      }),
      tx.teacher.updateMany({
        where: { schoolId, photoAssetId: oldAsset.id },
        data: { photoAssetId: replacement.id, photoUrl: null },
      }),
      tx.staff.updateMany({
        where: { schoolId, photoAssetId: oldAsset.id },
        data: { photoAssetId: replacement.id, photoUrl: null },
      }),
      tx.book.updateMany({
        where: { schoolId, coverAssetId: oldAsset.id },
        data: { coverAssetId: replacement.id, coverImage: null },
      }),
      tx.teacherTask.updateMany({
        where: { schoolId, attachmentAssetId: oldAsset.id },
        data: { attachmentAssetId: replacement.id, attachmentUrl: null },
      }),
      tx.messageAttachment.updateMany({
        where: {
          fileAssetId: oldAsset.id,
          message: { conversation: { schoolId } },
        },
        data: fileFields,
      }),
      tx.staffDocument.updateMany({
        where: {
          fileAssetId: oldAsset.id,
          OR: [{ staff: { schoolId } }, { teacher: { schoolId } }],
        },
        data: fileFields,
      }),
      tx.healthDocument.updateMany({
        where: { schoolId, fileAssetId: oldAsset.id },
        data: fileFields,
      }),
      tx.admissionApplicationDocument.updateMany({
        where: {
          fileAssetId: oldAsset.id,
          application: { schoolId },
        },
        data: fileFields,
      }),
      tx.vehicleDocument.updateMany({
        where: {
          fileAssetId: oldAsset.id,
          vehicle: { schoolId },
        },
        data: { fileAssetId: replacement.id, fileUrl: replacement.storageKey },
      }),
      tx.driverDocument.updateMany({
        where: {
          fileAssetId: oldAsset.id,
          driver: { schoolId },
        },
        data: { fileAssetId: replacement.id, fileUrl: replacement.storageKey },
      }),
      tx.schoolBackup.updateMany({
        where: { schoolId, fileAssetId: oldAsset.id },
        data: { fileAssetId: replacement.id },
      }),
    ]);

    const retireAt = new Date(
      Date.now() + Math.max(0, this.config.retirementGraceMinutes) * 60_000,
    );
    const oldMetadata =
      oldAsset.metadata && typeof oldAsset.metadata === 'object'
        ? (oldAsset.metadata as Record<string, unknown>)
        : {};
    await tx.fileAsset.update({
      where: { id: oldAsset.id },
      data: {
        status: 'RETIRING',
        metadata: {
          ...oldMetadata,
          retireAt: retireAt.toISOString(),
          replacedByAssetId: replacement.id,
        } as Prisma.InputJsonValue,
      },
    });
  }

  async findReferences(assetId: string) {
    const checks: Array<Promise<{ model: string; field: string; id: string } | null>> = [
      this.prisma.school
        .findFirst({ where: { logoAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'School', field: 'logoAssetId', id: row.id }),
      this.prisma.school
        .findFirst({ where: { signatureAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'School', field: 'signatureAssetId', id: row.id }),
      this.prisma.school
        .findFirst({ where: { stampAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'School', field: 'stampAssetId', id: row.id }),
      this.prisma.school
        .findFirst({ where: { backgroundAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'School', field: 'backgroundAssetId', id: row.id }),
      this.prisma.student
        .findFirst({ where: { photoAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'Student', field: 'photoAssetId', id: row.id }),
      this.prisma.teacher
        .findFirst({ where: { photoAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'Teacher', field: 'photoAssetId', id: row.id }),
      this.prisma.staff
        .findFirst({ where: { photoAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'Staff', field: 'photoAssetId', id: row.id }),
      this.prisma.messageAttachment
        .findFirst({ where: { fileAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'MessageAttachment', field: 'fileAssetId', id: row.id }),
      this.prisma.staffDocument
        .findFirst({ where: { fileAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'StaffDocument', field: 'fileAssetId', id: row.id }),
      this.prisma.healthDocument
        .findFirst({ where: { fileAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'HealthDocument', field: 'fileAssetId', id: row.id }),
      this.prisma.admissionApplicationDocument
        .findFirst({ where: { fileAssetId: assetId }, select: { id: true } })
        .then(
          (row) =>
            row && { model: 'AdmissionApplicationDocument', field: 'fileAssetId', id: row.id },
        ),
      this.prisma.vehicleDocument
        .findFirst({ where: { fileAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'VehicleDocument', field: 'fileAssetId', id: row.id }),
      this.prisma.driverDocument
        .findFirst({ where: { fileAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'DriverDocument', field: 'fileAssetId', id: row.id }),
      this.prisma.teacherTask
        .findFirst({ where: { attachmentAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'TeacherTask', field: 'attachmentAssetId', id: row.id }),
      this.prisma.book
        .findFirst({ where: { coverAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'Book', field: 'coverAssetId', id: row.id }),
      this.prisma.schoolBackup
        .findFirst({ where: { fileAssetId: assetId }, select: { id: true } })
        .then((row) => row && { model: 'SchoolBackup', field: 'fileAssetId', id: row.id }),
    ];
    const results = await Promise.all(checks);
    return results.filter(Boolean) as Array<{ model: string; field: string; id: string }>;
  }

  private selectVariant(asset: AssetWithVariants, preferred?: string) {
    if (!asset.variants?.length) return null;
    if (preferred) {
      const wanted = preferred.toUpperCase();
      const match = asset.variants.find((variant) => variant.variant === wanted);
      if (match) return match;
    }
    return (
      asset.variants.find((variant) => variant.variant === 'DISPLAY') ||
      asset.variants.find((variant) => variant.variant === 'ORIGINAL') ||
      asset.variants[0]
    );
  }

  private sanitizeDispositionFileName(name: string): string {
    return this.sanitizeFileName(name).replace(/["\\\r\n]/g, '_');
  }

  private async generateVariantUrl(
    asset: AssetWithVariants,
    variant: AssetWithVariants['variants'][number],
    attachment: boolean,
  ): Promise<{ url: string; expiresAt: Date | null }> {
    if (variant.isPublic && this.config.cdnBaseUrl) {
      return { url: `${this.config.cdnBaseUrl}/${variant.storageKey}`, expiresAt: null };
    }
    if (variant.isPublic && !this.config.cdnBaseUrl) {
      throw new BadRequestException('Public CDN URL is not configured for this asset.');
    }
    const disposition = attachment
      ? `attachment; filename="${this.sanitizeDispositionFileName(asset.originalFileName)}"`
      : `inline; filename="${this.sanitizeDispositionFileName(asset.originalFileName)}"`;
    return this.provider.presignGet({
      bucket: variant.bucket,
      key: variant.storageKey,
      expiresInSeconds: this.config.downloadUrlTtlSeconds,
      responseContentType: variant.mimeType,
      responseContentDisposition: disposition,
      responseCacheControl: 'private, max-age=300',
    });
  }

  private serializeMetadata(asset: AssetWithVariants | any) {
    return {
      id: asset.id,
      purpose: asset.purpose,
      category: asset.category,
      originalFileName: asset.originalFileName,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      width: asset.width,
      height: asset.height,
      visibility: asset.visibility,
      status: asset.status,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
      expiresAt: asset.expiresAt,
      metadata: asset.metadata,
    };
  }

  private async serializeAsset(asset: AssetWithVariants, preferredVariant?: string) {
    let url: string | null = null;
    let urlExpiresAt: string | null = null;
    let selectedVariant: string | null = null;
    if (asset.status === 'READY' && asset.variants.length) {
      const variant = this.selectVariant(
        asset,
        preferredVariant || (asset.mimeType.startsWith('image/') ? 'DISPLAY' : 'ORIGINAL'),
      );
      if (variant) {
        const generated = await this.generateVariantUrl(asset, variant, false);
        url = generated.url;
        urlExpiresAt = generated.expiresAt ? generated.expiresAt.toISOString() : null;
        selectedVariant = variant.variant;
      }
    }
    let downloadUrl: string | null = null;
    if (asset.status === 'READY' && asset.variants.length) {
      const original =
        asset.variants.find((variant) => variant.variant === 'ORIGINAL') || asset.variants[0];
      if (original) {
        try {
          const generated = await this.generateVariantUrl(asset, original, true);
          downloadUrl = generated.url;
        } catch {
          downloadUrl = null;
        }
      }
    }
    return {
      ...this.serializeMetadata(asset),
      url,
      urlExpiresAt,
      downloadUrl,
      variant: selectedVariant,
      variants: asset.variants.map((variant) => ({
        variant: variant.variant,
        mimeType: variant.mimeType,
        sizeBytes: variant.sizeBytes,
        width: variant.width,
        height: variant.height,
        isPublic: variant.isPublic,
        cacheControl: variant.cacheControl,
      })),
    };
  }

  private publicUrlsForAsset(asset: AssetWithVariants): string[] {
    if (!this.config.cdnBaseUrl) return [];
    const urls = new Set<string>();
    for (const variant of asset.variants) {
      if (variant.isPublic && variant.storageKey) {
        urls.add(`${this.config.cdnBaseUrl}/${variant.storageKey}`);
      }
    }
    return Array.from(urls);
  }

  private async purgeAssetObjects(asset: AssetWithVariants): Promise<void> {
    const targets = new Map<string, { bucket: string; key: string }>();
    const add = (bucket: string, key: string) =>
      targets.set(`${bucket}\u0000${key}`, { bucket, key });
    if (asset.bucket && asset.storageKey) add(asset.bucket, asset.storageKey);
    for (const variant of asset.variants || []) {
      if (variant.bucket && variant.storageKey) add(variant.bucket, variant.storageKey);
    }
    const results = await Promise.allSettled(
      Array.from(targets.values()).map((target) =>
        this.provider.deleteObject(target.bucket, target.key),
      ),
    );
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failures.length) {
      throw new BadGatewayException(
        `Could not delete ${failures.length} storage object(s). Cleanup will retry automatically.`,
      );
    }
    await this.cacheInvalidation.purgeUrls(this.publicUrlsForAsset(asset), `asset ${asset.id}`);
  }
}
