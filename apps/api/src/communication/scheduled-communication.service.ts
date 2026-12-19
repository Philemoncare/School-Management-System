import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { CommunicationStatus, JobStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CommunicationService } from './communication.service';

/**
 * Sends broadcasts that were scheduled for later.
 *
 * The existing composer already stored `scheduledFor`, but nothing ever looked
 * at it. This small sweeper closes that gap without adding a scheduler
 * dependency. It runs once a minute and claims each due communication before
 * calling the normal send pipeline, so a slow provider cannot cause the same
 * campaign to be dispatched twice.
 */
@Injectable()
export class ScheduledCommunicationService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ScheduledCommunicationService.name);
  private timer?: NodeJS.Timeout;
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly communicationService: CommunicationService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      void this.dispatchDue();
    }, 60_000);
    this.timer.unref?.();
    // Catch anything that became due while the API was restarting.
    setTimeout(() => {
      void this.dispatchDue();
    }, 5_000).unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async dispatchDue() {
    try {
      const due = await this.prisma.communication.findMany({
        where: {
          status: CommunicationStatus.SCHEDULED,
          scheduledFor: { lte: new Date() },
        },
        select: { id: true, schoolId: true },
        take: 25,
      });

      for (const item of due) {
        if (this.inFlight.has(item.id)) continue;
        this.inFlight.add(item.id);
        try {
          // Claim the scheduled row itself atomically. TriggerSend also
          // atomically claims the Communication; this second guard ensures
          // another API instance cannot overwrite a completed dispatch with
          // FAILED just because it lost the Communication claim.
          const pendingJob = await this.prisma.scheduledCommunication.findFirst({
            where: { communicationId: item.id, status: JobStatus.PENDING },
            select: { id: true },
          });
          if (!pendingJob) continue;
          const jobClaim = await this.prisma.scheduledCommunication.updateMany({
            where: { id: pendingJob.id, status: JobStatus.PENDING },
            data: { status: JobStatus.PROCESSING },
          });
          if (jobClaim.count === 0) continue;

          try {
            await this.communicationService.triggerSend(item.schoolId, item.id);
            await this.prisma.scheduledCommunication.updateMany({
              where: { id: pendingJob.id, status: JobStatus.PROCESSING },
              data: { status: JobStatus.COMPLETED },
            });
            this.logger.log(`Scheduled communication ${item.id} dispatched.`);
          } catch (error: any) {
            this.logger.error(
              `Scheduled communication ${item.id} failed: ${error?.message ?? error}`,
            );
            await this.prisma.scheduledCommunication.updateMany({
              where: { id: pendingJob.id, status: JobStatus.PROCESSING },
              data: { status: JobStatus.FAILED },
            });
          }
        } finally {
          this.inFlight.delete(item.id);
        }
      }
    } catch (error: any) {
      // A transient database/queue problem must not kill the interval.
      this.logger.warn(`Scheduled communication sweep skipped: ${error?.message ?? error}`);
    }
  }
}
