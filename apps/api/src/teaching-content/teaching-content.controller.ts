import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ActiveSchool } from '../auth/decorators/active-school.decorator';
import { TeachingContentService } from './teaching-content.service';
import {
  CreateTeachingDocumentDto,
  CreateTeachingTopicDto,
  LinkTopicsDto,
  ListTeachingDocumentsDto,
  UpdateTeachingDocumentDto,
  UpdateTeachingTopicDto,
} from './dto/teaching-content.dto';

const LIBRARY_READ_ROLES = [
  'TEACHER',
  'ACADEMIC_COORDINATOR',
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'SUPER_ADMIN',
  'PLATFORM_SUPER_ADMIN',
];
const LIBRARY_MANAGE_ROLES = [
  'TEACHER',
  'ACADEMIC_COORDINATOR',
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'SUPER_ADMIN',
  'PLATFORM_SUPER_ADMIN',
];
const LIBRARY_DELETE_ROLES = [
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'SUPER_ADMIN',
  'PLATFORM_SUPER_ADMIN',
];

@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@Controller('teaching-content')
export class TeachingContentController {
  constructor(private readonly service: TeachingContentService) {}

  private requireSchool(schoolId: string) {
    if (!schoolId) throw new BadRequestException('Select a school workspace first.');
  }

  // ---------------------------------------------------------------- topics

  @Get('topics')
  @Roles(...LIBRARY_READ_ROLES)
  listTopics(@ActiveSchool() schoolId: string, @Query('subjectId') subjectId?: string) {
    this.requireSchool(schoolId);
    return this.service.listTopics(schoolId, subjectId);
  }

  @Post('topics')
  @Roles(...LIBRARY_MANAGE_ROLES)
  createTopic(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: CreateTeachingTopicDto,
  ) {
    this.requireSchool(schoolId);
    return this.service.createTopic(schoolId, user, dto);
  }

  @Patch('topics/:id')
  @Roles(...LIBRARY_MANAGE_ROLES)
  updateTopic(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: UpdateTeachingTopicDto,
  ) {
    this.requireSchool(schoolId);
    return this.service.updateTopic(schoolId, id, dto);
  }

  @Delete('topics/:id')
  @Roles(...LIBRARY_MANAGE_ROLES)
  deleteTopic(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    this.requireSchool(schoolId);
    return this.service.deleteTopic(schoolId, id);
  }

  // ------------------------------------------------------------- documents

  @Get('documents')
  @Roles(...LIBRARY_READ_ROLES)
  listDocuments(@ActiveSchool() schoolId: string, @Query() query: ListTeachingDocumentsDto) {
    this.requireSchool(schoolId);
    return this.service.listDocuments(schoolId, query);
  }

  @Post('documents')
  @Roles(...LIBRARY_MANAGE_ROLES)
  createDocument(
    @ActiveSchool() schoolId: string,
    @CurrentUser() user: any,
    @Body() dto: CreateTeachingDocumentDto,
  ) {
    this.requireSchool(schoolId);
    return this.service.createDocument(schoolId, user, dto);
  }

  @Get('documents/:id')
  @Roles(...LIBRARY_READ_ROLES)
  getDocument(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    this.requireSchool(schoolId);
    return this.service.getDocument(schoolId, id);
  }

  @Patch('documents/:id')
  @Roles(...LIBRARY_MANAGE_ROLES)
  updateDocument(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: UpdateTeachingDocumentDto,
  ) {
    this.requireSchool(schoolId);
    return this.service.updateDocument(schoolId, id, user, dto);
  }

  @Get('documents/:id/content')
  @Roles(...LIBRARY_READ_ROLES)
  getContent(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    this.requireSchool(schoolId);
    return this.service.getDocumentContent(schoolId, id);
  }

  @Get('documents/:id/file')
  @Roles(...LIBRARY_READ_ROLES)
  getFile(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    this.requireSchool(schoolId);
    return this.service.getFileDownload(schoolId, id, user);
  }

  @Put('documents/:id/topics')
  @Roles(...LIBRARY_MANAGE_ROLES)
  setTopics(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @Body() dto: LinkTopicsDto,
  ) {
    this.requireSchool(schoolId);
    return this.service.setDocumentTopics(schoolId, id, dto.topicIds);
  }

  @Post('documents/:id/archive')
  @Roles(...LIBRARY_MANAGE_ROLES)
  archive(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    this.requireSchool(schoolId);
    return this.service.archiveDocument(schoolId, id, true);
  }

  @Post('documents/:id/restore')
  @Roles(...LIBRARY_MANAGE_ROLES)
  restore(@ActiveSchool() schoolId: string, @Param('id') id: string) {
    this.requireSchool(schoolId);
    return this.service.archiveDocument(schoolId, id, false);
  }

  @Post('documents/:id/re-extract')
  @Roles(...LIBRARY_MANAGE_ROLES)
  reExtract(
    @ActiveSchool() schoolId: string,
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Query('enrich') enrich?: string,
  ) {
    this.requireSchool(schoolId);
    return this.service.reExtract(schoolId, id, user, enrich === 'true');
  }

  @Delete('documents/:id')
  @Roles(...LIBRARY_DELETE_ROLES)
  remove(@ActiveSchool() schoolId: string, @Param('id') id: string, @CurrentUser() user: any) {
    this.requireSchool(schoolId);
    return this.service.deleteDocument(schoolId, id, user);
  }
}
