import { IsString, IsOptional, IsArray, IsInt, Min } from 'class-validator';

export class SubmitElectiveChoiceDto {
  @IsString()
  studentId: string;

  @IsString()
  academicYearId: string;

  @IsArray()
  @IsString({ each: true })
  @Min(1)
  choices: string[];
}

export class ReviewElectiveChoiceDto {
  @IsString()
  status: 'APPROVED' | 'REJECTED';

  @IsString()
  @IsOptional()
  reviewNotes?: string;
}
