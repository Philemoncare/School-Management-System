import { Module } from '@nestjs/common';
import { ElectivesService } from './electives.service';
import { ElectivesController } from './electives.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [ElectivesController],
  providers: [ElectivesService],
  exports: [ElectivesService],
})
export class ElectivesModule {}
