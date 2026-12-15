import {
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import { isValidPhone, normalizePhone } from "../common/utils/phone";
import { isUniqueViolation } from "../common/utils/prisma-errors";
import { PrismaService } from "../prisma/prisma.service";
import { JwtAuthGuard } from "./guards/jwt-auth.guard";
import { CurrentUser } from "./decorators/current-user.decorator";
import { SecurityEventService } from "../security/services/security-event.service";
import { SessionService } from "../security/services/session.service";
import { SecurityPolicyService } from "../security/services/security-policy.service";
import { CommunicationChannel } from "@prisma/client";
import * as argon2 from "argon2";

@UseGuards(JwtAuthGuard)
@Controller("users")
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly securityEventService: SecurityEventService,
    private readonly sessionService: SessionService,
    private readonly securityPolicyService: SecurityPolicyService,
  ) {}

  @Get("me")
  async getMe(@CurrentUser() user: any) {
    const fullUser = await this.prisma.user.findUnique({
      where: { id: user.id },
      include: {
        memberships: { include: { school: true } },
        userRoles: { include: { role: true } },
      },
    });
    if (!fullUser) throw new UnauthorizedException();
    const { passwordHash, ...result } = fullUser;
    return { ...result, sessionId: user.sessionId };
  }

  @Patch("me")
  async updateMe(@CurrentUser() user: any, @Body() dto: any) {
    const allowedFields = ["firstName", "lastName", "phone"];
    const updateData: any = {};
    for (const key of allowedFields) {
      if (dto[key] !== undefined) updateData[key] = dto[key];
    }
    if (updateData.phone !== undefined) {
      const normalized = normalizePhone(updateData.phone);
      if (!normalized || !isValidPhone(normalized)) {
        throw new BadRequestException("Enter a valid phone number (7 to 15 digits).");
      }
      updateData.phone = normalized;
    }

    let updated;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        if (updateData.phone) {
          const teacher = await tx.teacher.findFirst({
            where: { userId: user.id },
            select: { id: true, phone: true },
          });
          if (teacher && teacher.phone !== updateData.phone) {
            const owner = await tx.teacher.findFirst({
              where: { phone: updateData.phone, NOT: { id: teacher.id } },
              select: { firstName: true, lastName: true },
            });
            if (owner) {
              throw new ConflictException(
                `This phone number is already registered to ${owner.firstName} ${owner.lastName}. Every teacher needs a unique number.`,
              );
            }
            await tx.teacher.update({
              where: { id: teacher.id },
              data: { phone: updateData.phone },
            });
          }

          const guardian = await tx.guardian.findFirst({
            where: { userId: user.id },
            select: { id: true, phone: true },
          });
          if (guardian && guardian.phone !== updateData.phone) {
            const owner = await tx.guardian.findFirst({
              where: { phone: updateData.phone, NOT: { id: guardian.id } },
              select: { firstName: true, lastName: true },
            });
            if (owner) {
              throw new ConflictException(
                `This phone number is already registered to ${owner.firstName} ${owner.lastName}. Every guardian needs a unique number.`,
              );
            }
            await tx.guardian.update({
              where: { id: guardian.id },
              data: { phone: updateData.phone },
            });
          }
        }

        return tx.user.update({
          where: { id: user.id },
          data: updateData,
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException("This phone number is already in use by another account.");
      }
      throw error;
    }

    await this.securityEventService.logEvent({
      userId: user.id,
      schoolId: user.schoolId,
      eventType: "PROFILE_UPDATED",
      metadata: {
        fields: Object.keys(updateData),
        phoneChanged: updateData.phone !== undefined,
      },
    });

    const { passwordHash, ...result } = updated;
    return result;
  }

  @Post("me/password/change")
  async changePassword(@CurrentUser() user: any, @Body() dto: any) {
    const { currentPassword, newPassword } = dto;
    if (!currentPassword || !newPassword) {
      throw new BadRequestException("Current and new passwords are required");
    }

    const dbUser = await this.prisma.user.findUnique({ where: { id: user.id } });
    if (!dbUser) throw new UnauthorizedException();

    const matches = await argon2.verify(dbUser.passwordHash, currentPassword).catch(() => false);
    if (!matches) throw new BadRequestException("Incorrect current password");

    // Enforce the effective school security policy (editable in Security & Access).
    const policy = await this.securityPolicyService.getEffectivePolicy(user.schoolId);
    const policyError = this.securityPolicyService.validatePassword(newPassword, policy);
    if (policyError) {
      throw new BadRequestException(policyError);
    }

    const newHash = await argon2.hash(newPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    });

    // Keep the current session, but sign out every other device after a password change.
    await this.sessionService.revokeAllUserSessions(user.id, user.sessionId);

    await this.securityEventService.logEvent({
      userId: user.id,
      eventType: "PASSWORD_CHANGED" as any,
    });

    return { success: true };
  }

  @Get("me/preferences")
  async getPreferences(@CurrentUser() user: any) {
    return this.prisma.userPreference.findMany({
      where: { userId: user.id },
    });
  }

  @Patch("me/preferences")
  async updatePreferences(@CurrentUser() user: any, @Body() dto: { key: string; value: any }) {
    const key = typeof dto?.key === "string" ? dto.key.trim() : "";
    if (!key) throw new BadRequestException("Key is required");
    if (key.length > 64) throw new BadRequestException("Key is too long");
    if (dto?.value === undefined || dto?.value === null) {
      throw new BadRequestException("Value is required");
    }

    const pref = await this.prisma.userPreference.upsert({
      where: { userId_key: { userId: user.id, key } },
      update: { value: dto.value },
      create: { userId: user.id, key, value: dto.value },
    });

    return pref;
  }

  @Get("me/notifications/preferences")
  async getNotificationPreferences(@CurrentUser() user: any) {
    return this.prisma.notificationPreference.findMany({
      where: { userId: user.id },
    });
  }

  @Patch("me/notifications/preferences")
  async updateNotificationPreferences(@CurrentUser() user: any, @Body() dto: any) {
    const notificationType =
      typeof dto?.notificationType === "string" ? dto.notificationType.trim() : "";
    if (!notificationType) throw new BadRequestException("notificationType is required");
    if (notificationType.length > 80) throw new BadRequestException("notificationType is too long");
    if (!Object.values(CommunicationChannel).includes(dto?.channel)) {
      throw new BadRequestException("channel is not a valid notification channel");
    }
    if (typeof dto?.isEnabled !== "boolean") {
      throw new BadRequestException("isEnabled must be true or false");
    }
    const channel = dto.channel;
    const isEnabled = dto.isEnabled;
    const pref = await this.prisma.notificationPreference.upsert({
      where: {
        userId_notificationType_channel: {
          userId: user.id,
          notificationType,
          channel,
        },
      },
      update: { isEnabled },
      create: { userId: user.id, notificationType, channel, isEnabled },
    });
    return pref;
  }

  @Get("me/security/activity")
  async getSecurityActivity(@CurrentUser() user: any) {
    return this.prisma.securityEvent.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
  }

  @Get("me/sessions")
  async getSessions(@CurrentUser() user: any) {
    return this.sessionService.getUserSessions(user.id);
  }

  @Delete("me/sessions/:id")
  async revokeSession(@CurrentUser() user: any, @Param("id") sessionId: string) {
    await this.sessionService.revokeUserSession(sessionId, user.id, "USER_REVOKED");
    await this.securityEventService.logEvent({
      userId: user.id,
      eventType: "SESSION_REVOKED" as any,
      metadata: { revokedSessionId: sessionId },
    });
    return { success: true };
  }

  @Post("me/sessions/revoke-others")
  async revokeOthers(@CurrentUser() user: any) {
    await this.sessionService.revokeAllUserSessions(user.id, user.sessionId);
    return { success: true };
  }

  @Get("me/memberships")
  async getMemberships(@CurrentUser() user: any) {
    return this.prisma.schoolMembership.findMany({
      where: { userId: user.id },
      include: { school: true },
    });
  }

  @Post("me/deactivation-request")
  async requestDeactivation(@CurrentUser() user: any, @Body("reason") reason: string) {
    await this.securityEventService.logEvent({
      userId: user.id,
      eventType: "SUSPICIOUS_ACTIVITY" as any,
      metadata: { action: "DEACTIVATION_REQUESTED", reason },
    });
    return { success: true, message: "Deactivation request received." };
  }
}
