/**
 * Common subjects taught in Ghanaian basic schools, based on the NaCCA
 * standards-based curriculum. Schools can still add their own subjects; this
 * list is a starting point so a new school does not have to type the catalogue.
 */
export type GhanaSubjectLevel = 'PRIMARY' | 'JHS' | 'SHS' | 'TVET' | 'TERTIARY' | 'BOTH';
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

  // Primary (Basic 1-6)
  { name: 'Science', code: 'SCI', shortName: 'Science', subjectType: 'CORE', level: 'PRIMARY' },
  { name: 'Our World Our People', code: 'OWOP', shortName: 'OWOP', subjectType: 'CORE', level: 'PRIMARY' },
  { name: 'History', code: 'HIST', shortName: 'History', subjectType: 'CORE', level: 'PRIMARY' },
  { name: 'Creative Arts', code: 'CRA', shortName: 'Creative Arts', subjectType: 'CORE', level: 'PRIMARY' },
  { name: 'Physical Education', code: 'PE', shortName: 'PE', subjectType: 'CORE', level: 'PRIMARY' },

  // Junior High School (Basic 7-9)
  { name: 'Integrated Science', code: 'INTSCI', shortName: 'Int. Science', subjectType: 'CORE', level: 'JHS' },
  { name: 'Social Studies', code: 'SOC', shortName: 'Social Studies', subjectType: 'CORE', level: 'JHS' },
  { name: 'Career Technology', code: 'CT', shortName: 'Career Tech', subjectType: 'CORE', level: 'JHS' },
  { name: 'Creative Arts and Design', code: 'CAD', shortName: 'Creative Arts', subjectType: 'CORE', level: 'JHS' },
  { name: 'Physical Education and Health', code: 'PEH', shortName: 'PE & Health', subjectType: 'CORE', level: 'JHS' },
  { name: 'Home Economics', code: 'HOME', shortName: 'Home Econ.', subjectType: 'PRACTICAL', level: 'JHS' },
  { name: 'Technical Drawing', code: 'TD', shortName: 'Tech. Drawing', subjectType: 'PRACTICAL', level: 'JHS' },
  { name: 'Pre-Technical Skills', code: 'PTS', shortName: 'Pre-Tech', subjectType: 'PRACTICAL', level: 'JHS' },
  { name: 'Agricultural Science', code: 'AGRIC', shortName: 'Agric Science', subjectType: 'ELECTIVE', level: 'JHS' },

  // Senior High School (SHS) - Core
  { name: 'English Language (SHS)', code: 'ENG-SHS', shortName: 'English', subjectType: 'CORE', level: 'SHS' },
  { name: 'Mathematics (SHS)', code: 'MATH-SHS', shortName: 'Maths', subjectType: 'CORE', level: 'SHS' },
  { name: 'Integrated Science (SHS)', code: 'INTSCI-SHS', shortName: 'Int. Science', subjectType: 'CORE', level: 'SHS' },
  { name: 'Social Studies (SHS)', code: 'SOC-SHS', shortName: 'Social Studies', subjectType: 'CORE', level: 'SHS' },
  { name: 'Core French (SHS)', code: 'FRE-SHS', shortName: 'French', subjectType: 'CORE', level: 'SHS' },
  { name: 'Information Technology (SHS)', code: 'IT-SHS', shortName: 'IT', subjectType: 'CORE', level: 'SHS' },
  { name: 'Career Technology (SHS)', code: 'CT-SHS', shortName: 'Career Tech', subjectType: 'CORE', level: 'SHS' },
  { name: 'Religious and Moral Education (SHS)', code: 'RME-SHS', shortName: 'RME', subjectType: 'CORE', level: 'SHS' },
  { name: 'Creative Arts (SHS)', code: 'CAD-SHS', shortName: 'Creative Arts', subjectType: 'CORE', level: 'SHS' },
  { name: 'Ghanaian Language (SHS)', code: 'GHL-SHS', shortName: 'Ghanaian Lang.', subjectType: 'CORE', level: 'SHS' },

  // SHS - Electives
  { name: 'Elective Mathematics', code: 'EMATH', shortName: 'Elec. Maths', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Elective Physics', code: 'EPHY', shortName: 'Physics', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Elective Chemistry', code: 'ECHEM', shortName: 'Chemistry', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Elective Biology', code: 'EBIO', shortName: 'Biology', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Elective Economics', code: 'EECON', shortName: 'Economics', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Elective Geography', code: 'EGEO', shortName: 'Geography', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Elective History', code: 'EHIST', shortName: 'History', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Elective Government', code: 'EGOVT', shortName: 'Government', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Elective Literature in English', code: 'ELIT', shortName: 'Literature', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Financial Accounting', code: 'FACC', shortName: 'Accounting', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Business Management', code: 'BMGT', shortName: 'Bus. Mgmt', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Elective French', code: 'EFRE', shortName: 'Elec. French', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Christian Religious Studies', code: 'CRS', shortName: 'CRS', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Islamic Religious Studies', code: 'IRS', shortName: 'IRS', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Visual Arts', code: 'VART', shortName: 'Visual Arts', subjectType: 'ELECTIVE', level: 'SHS' },
  { name: 'Music', code: 'MUS', shortName: 'Music', subjectType: 'ELECTIVE', level: 'SHS' },

  // SHS - Practical
  { name: 'Home Economics (SHS)', code: 'HOME-SHS', shortName: 'Home Econ.', subjectType: 'PRACTICAL', level: 'SHS' },
  { name: 'Agricultural Science (SHS)', code: 'AGRIC-SHS', shortName: 'Agric Science', subjectType: 'PRACTICAL', level: 'SHS' },
  { name: 'Technical Drawing (SHS)', code: 'TD-SHS', shortName: 'Tech. Drawing', subjectType: 'PRACTICAL', level: 'SHS' },
  { name: 'Woodwork', code: 'WOOD', shortName: 'Woodwork', subjectType: 'PRACTICAL', level: 'SHS' },
  { name: 'Metalwork', code: 'METAL', shortName: 'Metalwork', subjectType: 'PRACTICAL', level: 'SHS' },
  { name: 'Building Construction', code: 'BUILD', shortName: 'Building', subjectType: 'PRACTICAL', level: 'SHS' },
  { name: 'Catering', code: 'CAT', shortName: 'Catering', subjectType: 'PRACTICAL', level: 'SHS' },
  { name: 'Textiles', code: 'TEXT', shortName: 'Textiles', subjectType: 'PRACTICAL', level: 'SHS' },

  // TVET / NVTI
  { name: 'Electrical Engineering', code: 'ELEC-ENG', shortName: 'Electrical Eng.', subjectType: 'PRACTICAL', level: 'TVET' },
  { name: 'Mechanical Engineering', code: 'MECH-ENG', shortName: 'Mechanical Eng.', subjectType: 'PRACTICAL', level: 'TVET' },
  { name: 'Civil Engineering', code: 'CIVIL-ENG', shortName: 'Civil Eng.', subjectType: 'PRACTICAL', level: 'TVET' },
  { name: 'Auto Mechanics', code: 'AUTO', shortName: 'Auto Mechanics', subjectType: 'PRACTICAL', level: 'TVET' },
  { name: 'Welding and Fabrication', code: 'WELD', shortName: 'Welding', subjectType: 'PRACTICAL', level: 'TVET' },
  { name: 'Plumbing', code: 'PLUMB', shortName: 'Plumbing', subjectType: 'PRACTICAL', level: 'TVET' },
  { name: 'Fashion and Sewing', code: 'FASH', shortName: 'Fashion', subjectType: 'PRACTICAL', level: 'TVET' },
  { name: 'Hairdressing and Beauty', code: 'HAIR', shortName: 'Hairdressing', subjectType: 'PRACTICAL', level: 'TVET' },
  { name: 'ICT (TVET)', code: 'ICT-TVET', shortName: 'ICT', subjectType: 'CORE', level: 'TVET' },
  { name: 'Entrepreneurship (TVET)', code: 'ENT-TVET', shortName: 'Entrepreneurship', subjectType: 'CORE', level: 'TVET' },
  { name: 'Communications (TVET)', code: 'COMM-TVET', shortName: 'Communications', subjectType: 'CORE', level: 'TVET' },
  { name: 'Mathematics (TVET)', code: 'MATH-TVET', shortName: 'Maths', subjectType: 'CORE', level: 'TVET' },
  { name: 'English (TVET)', code: 'ENG-TVET', shortName: 'English', subjectType: 'CORE', level: 'TVET' },
  { name: 'Integrated Science (TVET)', code: 'SCI-TVET', shortName: 'Int. Science', subjectType: 'CORE', level: 'TVET' },
  { name: 'Social Studies (TVET)', code: 'SOC-TVET', shortName: 'Social Studies', subjectType: 'CORE', level: 'TVET' },

  // Tertiary
  { name: 'Academic Writing', code: 'ACAD-WRIT', shortName: 'Academic Writing', subjectType: 'CORE', level: 'TERTIARY' },
  { name: 'Critical Thinking', code: 'CRIT-THINK', shortName: 'Critical Thinking', subjectType: 'CORE', level: 'TERTIARY' },
  { name: 'Research Methods', code: 'RES-METH', shortName: 'Research Methods', subjectType: 'CORE', level: 'TERTIARY' },
  { name: 'Entrepreneurship', code: 'ENT', shortName: 'Entrepreneurship', subjectType: 'CORE', level: 'TERTIARY' },
  { name: 'Communication Skills', code: 'COMM-SK', shortName: 'Comm. Skills', subjectType: 'CORE', level: 'TERTIARY' },
  { name: 'Statistics', code: 'STAT', shortName: 'Statistics', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Calculus', code: 'CALC', shortName: 'Calculus', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Linear Algebra', code: 'LINALG', shortName: 'Linear Algebra', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'General Physics', code: 'GEN-PHY', shortName: 'Gen. Physics', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'General Chemistry', code: 'GEN-CHEM', shortName: 'Gen. Chemistry', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Introduction to Programming', code: 'PROG-101', shortName: 'Programming', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Data Structures and Algorithms', code: 'DSA', shortName: 'DSA', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Database Systems', code: 'DB-SYS', shortName: 'Database Systems', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Computer Networks', code: 'NET', shortName: 'Networks', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Principles of Economics', code: 'ECON-101', shortName: 'Economics', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Principles of Accounting', code: 'ACC-101', shortName: 'Accounting', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Marketing Principles', code: 'MKT-101', shortName: 'Marketing', subjectType: 'ELECTIVE', level: 'TERTIARY' },
  { name: 'Organisational Behaviour', code: 'ORG-BEH', shortName: 'Org. Behaviour', subjectType: 'ELECTIVE', level: 'TERTIARY' },
];

export const GHANA_SUBJECT_LEVEL_LABEL: Record<GhanaSubjectLevel, string> = {
  PRIMARY: 'Primary',
  JHS: 'JHS',
  SHS: 'SHS',
  TVET: 'TVET',
  TERTIARY: 'Tertiary',
  BOTH: 'Primary & JHS',
};
