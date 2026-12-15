/**
 * Common subjects taught in Ghanaian basic schools, based on the NaCCA
 * standards-based curriculum. Schools can still add their own subjects; this
 * list is a starting point so a new school does not have to type the catalogue.
 */
export type GhanaSubjectLevel = 'PRIMARY' | 'JHS' | 'BOTH';
export type GhanaSubjectType = 'CORE' | 'ELECTIVE' | 'PRACTICAL';

export interface GhanaSubjectTemplate {
  name: string;
  code: string;
  shortName: string;
  subjectType: GhanaSubjectType;
  level: GhanaSubjectLevel;
}

export const GHANA_SUBJECTS: GhanaSubjectTemplate[] = [
  // Core subjects shared by primary and JHS
  { name: 'English Language', code: 'ENG', shortName: 'English', subjectType: 'CORE', level: 'BOTH' },
  { name: 'Mathematics', code: 'MATH', shortName: 'Maths', subjectType: 'CORE', level: 'BOTH' },
  { name: 'Religious and Moral Education', code: 'RME', shortName: 'RME', subjectType: 'CORE', level: 'BOTH' },
  { name: 'Ghanaian Language', code: 'GHL', shortName: 'Ghanaian Lang.', subjectType: 'CORE', level: 'BOTH' },
  { name: 'Computing', code: 'COMP', shortName: 'Computing', subjectType: 'CORE', level: 'BOTH' },
  { name: 'French', code: 'FRE', shortName: 'French', subjectType: 'ELECTIVE', level: 'BOTH' },

  // Primary (Basic 1–6)
  { name: 'Science', code: 'SCI', shortName: 'Science', subjectType: 'CORE', level: 'PRIMARY' },
  { name: 'Our World Our People', code: 'OWOP', shortName: 'OWOP', subjectType: 'CORE', level: 'PRIMARY' },
  { name: 'History', code: 'HIST', shortName: 'History', subjectType: 'CORE', level: 'PRIMARY' },
  { name: 'Creative Arts', code: 'CRA', shortName: 'Creative Arts', subjectType: 'CORE', level: 'PRIMARY' },
  { name: 'Physical Education', code: 'PE', shortName: 'PE', subjectType: 'CORE', level: 'PRIMARY' },

  // Junior High School (Basic 7–9)
  { name: 'Integrated Science', code: 'INTSCI', shortName: 'Int. Science', subjectType: 'CORE', level: 'JHS' },
  { name: 'Social Studies', code: 'SOC', shortName: 'Social Studies', subjectType: 'CORE', level: 'JHS' },
  { name: 'Career Technology', code: 'CT', shortName: 'Career Tech', subjectType: 'CORE', level: 'JHS' },
  { name: 'Creative Arts and Design', code: 'CAD', shortName: 'Creative Arts', subjectType: 'CORE', level: 'JHS' },
  { name: 'Physical Education and Health', code: 'PEH', shortName: 'PE & Health', subjectType: 'CORE', level: 'JHS' },
  { name: 'Home Economics', code: 'HOME', shortName: 'Home Econ.', subjectType: 'PRACTICAL', level: 'JHS' },
  { name: 'Technical Drawing', code: 'TD', shortName: 'Tech. Drawing', subjectType: 'PRACTICAL', level: 'JHS' },
  { name: 'Pre-Technical Skills', code: 'PTS', shortName: 'Pre-Tech', subjectType: 'PRACTICAL', level: 'JHS' },
  { name: 'Agricultural Science', code: 'AGRIC', shortName: 'Agric Science', subjectType: 'ELECTIVE', level: 'JHS' },
];

export const GHANA_SUBJECT_LEVEL_LABEL: Record<GhanaSubjectLevel, string> = {
  PRIMARY: 'Primary',
  JHS: 'JHS',
  BOTH: 'Primary & JHS',
};
