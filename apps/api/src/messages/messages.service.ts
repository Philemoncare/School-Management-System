import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CommunicationService } from '../communication/communication.service';

@Injectable()
export class MessagesService {
  constructor(
    private prisma: PrismaService,
    private comms: CommunicationService,
  ) {}

  async createConversation(
    schoolId: string,
    creatorId: string,
    participantIds: string[],
    title?: string,
  ) {
    const ids = Array.from(new Set([creatorId, ...(participantIds || [])].filter(Boolean)));
    if (ids.length < 2) {
      throw new ForbiddenException('A conversation requires at least two participants');
    }

    // Verify school memberships
    const memberships = await this.prisma.schoolMembership.findMany({
      where: {
        schoolId,
        userId: { in: ids },
        status: 'ACTIVE',
      },
      select: { userId: true },
    });
    const memberUserIds = new Set(memberships.map((m) => m.userId));

    // Also check guardian users linked to students in this school
    const guardians = await this.prisma.guardian.findMany({
      where: {
        userId: { in: ids.filter((id) => !memberUserIds.has(id)) },
        students: {
          some: {
            student: { schoolId },
          },
        },
      },
      select: { userId: true },
    });
    const guardianUserIds = new Set(guardians.map((g) => g.userId!).filter(Boolean));

    const validIds = new Set([...memberUserIds, ...guardianUserIds]);
    if (validIds.size !== ids.length) {
      throw new ForbiddenException('All participants must belong to or be linked to this school');
    }

    // Reuse existing 1-on-1 conversation if present between the two participants
    if (ids.length === 2) {
      const existing = await this.prisma.conversation.findFirst({
        where: {
          schoolId,
          isGroup: false,
          AND: [
            { participants: { some: { userId: ids[0] } } },
            { participants: { some: { userId: ids[1] } } },
          ],
        },
        include: { participants: { include: { user: { select: { id: true, firstName: true, lastName: true } } } } },
      });

      if (existing) {
        return existing;
      }
    }

    return this.prisma.conversation.create({
      data: {
        schoolId,
        title,
        isGroup: ids.length > 2,
        participants: {
          create: ids.map((userId) => ({ userId })),
        },
      },
      include: {
        participants: {
          include: { user: { select: { id: true, firstName: true, lastName: true } } },
        },
      },
    });
  }

  async sendMessage(userId: string, conversationId: string, content: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { participants: true },
    });

    if (!conversation) throw new NotFoundException('Conversation not found');

    const isParticipant = conversation.participants.some(p => p.userId === userId);
    if (!isParticipant) throw new ForbiddenException('Not a participant in this conversation');

    return this.prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          conversationId,
          senderId: userId,
          content,
        },
        include: { sender: true },
      });

      // Update conversation last message timestamp
      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: new Date() },
      });

      // Create read status for all other participants
      const otherParticipants = conversation.participants.filter(p => p.userId !== userId);
      await tx.messageReadStatus.createMany({
        data: otherParticipants.map(p => ({
          messageId: message.id,
          userId: p.userId,
        })),
      });

      // Trigger notifications for participants
      for (const participant of otherParticipants) {
        await this.comms.sendNotification({
          schoolId: conversation.schoolId,
          userId: participant.userId,
          type: 'NEW_MESSAGE',
          data: {
            sender_name: `${message.sender.firstName} ${message.sender.lastName}`,
            content: content.substring(0, 50) + (content.length > 50 ? '...' : ''),
          },
        });
      }

      return message;
    });
  }

  async findRecipients(schoolId: string, userId: string) {
    const memberships = await this.prisma.schoolMembership.findMany({
      where: {
        schoolId,
        status: 'ACTIVE',
        NOT: { userId },
      },
      include: {
        user: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
      },
    });

    const schoolUsers = memberships
      .map((membership) => (membership.user ? { ...membership.user, roleName: membership.role } : null))
      .filter((member): member is NonNullable<typeof member> => Boolean(member?.id));

    // Also fetch Guardians with a user account linked to students in this school
    const guardians = await this.prisma.guardian.findMany({
      where: {
        userId: { not: null },
        students: {
          some: {
            student: { schoolId },
          },
        },
      },
      include: {
        user: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
      },
    });

    const guardianUsers = guardians
      .map((g) => (g.user && g.user.id !== userId ? { ...g.user, roleName: 'GUARDIAN' } : null))
      .filter((member): member is NonNullable<typeof member> => Boolean(member?.id));

    // Fallback: If active schoolMemberships are sparse, also search all active system users so messaging is always functional
    let fallbackUsers: any[] = [];
    if (schoolUsers.length < 2) {
      const allUsers = await this.prisma.user.findMany({
        where: {
          NOT: { id: userId },
        },
        select: { id: true, firstName: true, lastName: true, email: true, role: true },
        take: 50,
      });
      fallbackUsers = allUsers.map((u) => ({ ...u, roleName: u.role || 'STAFF' }));
    }

    const map = new Map<string, any>();
    for (const u of [...schoolUsers, ...guardianUsers, ...fallbackUsers]) {
      if (u && u.id && u.id !== userId) {
        map.set(u.id, u);
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`),
    );
  }

  async findUserConversations(userId: string) {    return this.prisma.conversation.findMany({
      where: {
        participants: { some: { userId } },
      },
      include: {
        participants: {
          include: {
            user: {
              select: { id: true, firstName: true, lastName: true },
            },
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { lastMessageAt: 'desc' },
    });
  }

  async findMessages(conversationId: string, userId: string) {
    // Verify participation
    const participation = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
    });

    if (!participation) throw new ForbiddenException('Access denied');

    return this.prisma.message.findMany({
      where: { conversationId },
      include: {
        sender: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }
}
