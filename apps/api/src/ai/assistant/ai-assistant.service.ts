import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AiGatewayService } from '../gateway/ai-gateway.service';
import { AiPromptsService } from '../prompts/prompts.service';
import { PromptRenderError, sanitizeVariable } from '../prompts/prompt-render';
import { AiChatMessage } from '../providers/types';

export interface AssistantActor {
  id: string;
  roles: string[];
}

export interface AssistantChatInput {
  message: string;
  conversationId?: string;
  taskKey?: string;
  promptKey?: string;
}

const HISTORY_WINDOW = 20;
const HISTORY_CHAR_BUDGET = 12_000;
const PER_MESSAGE_HISTORY_CAP = 1_500;

/**
 * Teaching-assistant conversation runtime on top of the central gateway.
 * Conversations and messages persist in ai_conversations/ai_messages and are
 * strictly scoped: every read/write filters by the caller's ACTIVE school AND
 * user id, so one school's — or one colleague's — prompts and answers are
 * unreachable from another tenant, matching §"Never allow users to access
 * another school's AI requests".
 */
@Injectable()
export class AiAssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: AiGatewayService,
    private readonly prompts: AiPromptsService,
  ) {}

  async chat(schoolId: string, actor: AssistantActor, input: AssistantChatInput) {
    const message = String(input.message || '').trim();
    if (!message) throw new BadRequestException('Message is required.');
    if (message.length > 8_000) throw new BadRequestException('Message is too long (8000 characters max).');
    const taskKey = String(input.taskKey || 'assistant').toLowerCase();

    const conversation = await this.ensureConversation(schoolId, actor.id, input.conversationId, taskKey, message);
    const historyRows = conversation.messageCount
      ? await this.prisma.aiMessage.findMany({
          where: { conversationId: conversation.id },
          orderBy: { createdAt: 'desc' },
          take: HISTORY_WINDOW,
        })
      : [];
    const historyText = this.buildHistoryText(historyRows);

    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { name: true },
    });

    const promptKey = String(input.promptKey || 'assistant.chat').toLowerCase();
    let rendered;
    try {
      rendered = await this.prompts.render(promptKey, {
        schoolName: school?.name || 'your school',
        requesterRole: (actor.roles || []).join(', ') || 'staff',
        today: new Date().toISOString().slice(0, 10),
        history: historyText,
        message,
      });
    } catch (error) {
      if (error instanceof PromptRenderError) throw new BadRequestException(error.message);
      throw error;
    }

    const result = await this.gateway.invoke({
      schoolId,
      userId: actor.id,
      roles: actor.roles,
      taskKey,
      conversationId: conversation.id,
      messages: [
        { role: 'system', content: rendered.system },
        { role: 'user', content: rendered.user || message },
      ],
      runKind: 'assistant-chat',
      meta: { promptKey, promptVersion: rendered.version, promptSource: rendered.source },
    });

    await this.prisma.$transaction([
      this.prisma.aiMessage.create({
        data: {
          conversationId: conversation.id,
          role: 'user',
          content: message,
          meta: { runId: result.runId } as any,
        },
      }),
      this.prisma.aiMessage.create({
        data: {
          conversationId: conversation.id,
          role: 'assistant',
          content: result.text,
          tokenCount: result.usage.outputTokens || null,
          meta: { runId: result.runId, model: result.model, isMock: result.isMock } as any,
        },
      }),
      this.prisma.aiConversation.update({
        where: { id: conversation.id },
        data: {
          messageCount: { increment: 2 },
          lastMessageAt: new Date(),
          modelId: result.model,
        },
      }),
    ]);

    return {
      conversationId: conversation.id,
      reply: result.text,
      runId: result.runId,
      model: result.model,
      provider: result.providerLabel,
      isMock: result.isMock,
      usage: result.usage,
    };
  }

  private buildHistoryText(rows: Array<{ role: string; content: string }>): string {
    if (!rows.length) return '(no earlier messages)';
    const chronological = [...rows].reverse();
    const lines: string[] = [];
    let budget = HISTORY_CHAR_BUDGET;
    for (const row of chronological) {
      const who = row.role === 'assistant' ? 'Assistant' : 'School member';
      const body = sanitizeVariable(row.content, PER_MESSAGE_HISTORY_CAP);
      const line = `${who}: ${body}`;
      if (line.length > budget) break;
      budget -= line.length;
      lines.push(line);
    }
    return lines.join('\n');
  }

  private async ensureConversation(
    schoolId: string,
    userId: string,
    conversationId: string | undefined,
    taskKey: string,
    firstMessage: string,
  ) {
    if (conversationId) {
      const found = await this.prisma.aiConversation.findFirst({
        where: { id: conversationId, schoolId, userId, deletedAt: null },
      });
      if (!found) throw new NotFoundException('Conversation not found in this workspace.');
      return found;
    }
    return this.prisma.aiConversation.create({
      data: {
        schoolId,
        userId,
        taskKey,
        title: firstMessage.slice(0, 80),
      },
    });
  }

  async listConversations(schoolId: string, userId: string) {
    return this.prisma.aiConversation.findMany({
      where: { schoolId, userId, deletedAt: null },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      take: 50,
      select: {
        id: true,
        title: true,
        taskKey: true,
        messageCount: true,
        modelId: true,
        lastMessageAt: true,
        createdAt: true,
      },
    });
  }

  async getConversation(schoolId: string, userId: string, conversationId: string) {
    const conversation = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, schoolId, userId, deletedAt: null },
    });
    if (!conversation) throw new NotFoundException('Conversation not found in this workspace.');
    const messages = await this.prisma.aiMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, role: true, content: true, tokenCount: true, createdAt: true },
    });
    return { ...conversation, messages };
  }

  async deleteConversation(schoolId: string, userId: string, conversationId: string) {
    const conversation = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, schoolId, userId, deletedAt: null },
      select: { id: true },
    });
    if (!conversation) throw new NotFoundException('Conversation not found in this workspace.');
    await this.prisma.aiConversation.update({ where: { id: conversation.id }, data: { deletedAt: new Date() } });
    return { success: true };
  }
}
