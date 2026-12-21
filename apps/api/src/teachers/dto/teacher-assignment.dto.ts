import { IsNotEmpty, IsUUID, IsOptional, IsEnum, ValidateNested } from "class-validator";
import { TeacherDesignation, TeacherAssignmentStatus } from "@prisma/client";
import { Type } from "class-transformer";

export class CreateTeacherAssignmentDto {
  @IsUUID()
  @IsNotEmpty()
  teacherId: string;

  @IsUUID()
  @IsNotEmpty()
  subjectId: string;

  @IsUUID()
  @IsNotEmpty()
  sectionId: string;

  @IsUUID()
  @IsNotEmpty()
  academicYearId: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsEnum(TeacherDesignation)
  @IsOptional()
  designation?: TeacherDesignation;

  @IsEnum(TeacherAssignmentStatus)
  @IsOptional()
  status?: TeacherAssignmentStatus;
}

export class UpdateTeacherAssignmentDto {
  @IsUUID()
  @IsOptional()
  teacherId?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;

  @IsUUID()
  @IsOptional()
  sectionId?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsEnum(TeacherDesignation)
  @IsOptional()
  designation?: TeacherDesignation;

  @IsEnum(TeacherAssignmentStatus)
  @IsOptional()
  status?: TeacherAssignmentStatus;
}

export class TeacherAssignmentFilterDto {
  @IsUUID()
  @IsOptional()
  teacherId?: string;

  @IsUUID()
  @IsOptional()
  classId?: string;

  @IsUUID()
  @IsOptional()
  sectionId?: string;

  @IsUUID()
  @IsOptional()
  subjectId?: string;

  @IsUUID()
  @IsOptional()
  academicYearId?: string;

  @IsUUID()
  @IsOptional()
  termId?: string;

  @IsEnum(TeacherAssignmentStatus)
  @IsOptional()
  status?: TeacherAssignmentStatus;
}
