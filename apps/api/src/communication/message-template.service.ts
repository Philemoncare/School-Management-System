import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CommunicationChannel, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  MESSAGE_TEMPLATE_CATEGORIES,
  MessageTemplateCategory,
  SYSTEM_MESSAGE_TEMPLATES,
} from './message-templates.data';

const ALLOWED_CHANNELS: CommunicationChannel[] = [
  CommunicationChannel.SMS,
  CommunicationChannel.EMAIL,
  CommunicationChannel.IN_APP,
];

const ALLOWED_CATEGORIES = MESSAGE_TEMPLATE_CATEGORIES.map((category) => category.id);

export interface MessageTemplateInput {
  name?: string;
  category?: string;
  subject?: string;
  content?: string;
  channels?: string[];
}

@Injectable()
export class MessageTemplateService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Returns the built-in gallery plus the school's own saved templates and the
   * school name, so the composer can personalise a template without an extra
   * request.
   */
  async list(schoolId: string) {
    const [school, custom] = await Promise.all([
      this.prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } }),
      this.prisma.messageTemplate.findMany({
        where: { schoolId, isActive: true },
        orderBy: [{ updatedAt: 'desc' }],
      }),
    ]);

    return {
      schoolName: school?.name ?? 'our school',
      categories: MESSAGE_TEMPLATE_CATEGORIES,
      system: SYSTEM_MESSAGE_TEMPLATES,
      custom: custom.map((template) => ({
        id: template.id,
        name: template.name,
        category: template.category,
        subject: template.subject ?? '',
        content: template.content,
        channels: template.channels,
        system: false,
        updatedAt: template.updatedAt,
      })),
    };
  }

  async create(schoolId: string, actorId: string, input: MessageTemplateInput) {
    const data = this.normalize(input);
    const template = await this.prisma.messageTemplate.create({
      data: {
        schoolId,
        createdBy: actorId,
        ...data,
      } as Prisma.MessageTemplateUncheckedCreateInput,
    });
    return template;
  }

  async update(schoolId: string, id: string, input: MessageTemplateInput) {
    const existing = await this.prisma.messageTemplate.findFirst({
      where: { id, schoolId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Template not found.');

    const data = this.normalize(input, true);
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Nothing to update.');
    }

    return this.prisma.messageTemplate.update({ where: { id }, data });
  }

  async remove(schoolId: string, id: string) {
    const existing = await this.prisma.messageTemplate.findFirst({
      where: { id, schoolId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Template not found.');
    await this.prisma.messageTemplate.update({
      where: { id },
      data: { isActive: false },
    });
    return { id, removed: true };
  }

  private normalize(input: MessageTemplateInput, partial = false) {
    const data: {
      name?: string;
      category?: string;
      subject?: string | null;
      content?: string;
      channels?: CommunicationChannel[];
    } = {};

    if (input.name !== undefined || !partial) {
      const name = String(input.name ?? '').trim();
      if (!name) throw new BadRequestException('Give the template a name.');
      if (name.length > 120) throw new BadRequestException('Keep the template name under 120 characters.');
      data.name = name;
    }

    if (input.content !== undefined || !partial) {
      const content = String(input.content ?? '').trim();
      if (!content) throw new BadRequestException('Write the template message.');
      if (content.length > 2000) {
        throw new BadRequestException('Keep the template under 2000 characters.');
      }
      data.content = content;
    }

    if (input.subject !== undefined) {
      const subject = String(input.subject ?? '').trim();
      if (subject.length > 200) {
        throw new BadRequestException('Keep the subject under 200 characters.');
      }
      data.subject = subject || null;
    } else if (!partial) {
      data.subject = null;
    }

    if (input.category !== undefined) {
      const category = String(input.category ?? '').toUpperCase();
      if (!ALLOWED_CATEGORIES.includes(category as MessageTemplateCategory)) {
        throw new BadRequestException('Select a valid template category.');
      }
      data.category = category;
    } else if (!partial) {
      data.category = 'GENERAL';
    }

    if (input.channels !== undefined) {
      const channels = Array.isArray(input.channels)
        ? input.channels
            .map((channel) => String(channel).toUpperCase())
            .filter((channel) =>
              ALLOWED_CHANNELS.includes(channel as CommunicationChannel),
            )
        : [];
      if (channels.length === 0) {
        throw new BadRequestException('Select at least one channel for the template.');
      }
      data.channels = Array.from(new Set(channels)) as CommunicationChannel[];
    } else if (!partial) {
      data.channels = [CommunicationChannel.SMS, CommunicationChannel.EMAIL];
    }

    return data;
  }
}
