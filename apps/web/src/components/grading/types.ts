export interface NamedRef {
  id: string;
  name: string;
  code?: string | null;
}

export const EDUCATION_LEVEL_OPTIONS = [
  { value: 'PRIMARY', label: 'Primary' },
  { value: 'JHS', label: 'Junior High (JHS)' },
  { value: 'BASIC', label: 'Basic (Primary & JHS)' },
  { value: 'SHS', label: 'Senior High (SHS)' },
  { value: 'TVET', label: 'TVET / Vocational' },
  { value: 'TERTIARY', label: 'Tertiary' },
];
