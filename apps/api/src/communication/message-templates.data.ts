/**
 * Built-in message templates every school can use without setup.
 *
 * They live in code rather than the database so a new school gets the gallery
 * immediately, there is nothing to seed, and no school pays for a duplicate
 * copy of the same text. School-authored templates are stored in
 * `message_templates` and merged with this list by the API.
 */

export type MessageTemplateChannel = 'SMS' | 'EMAIL' | 'IN_APP';

export type MessageTemplateCategory =
  | 'GENERAL'
  | 'WELCOME'
  | 'FEES'
  | 'ATTENDANCE'
  | 'EXAMS'
  | 'EVENTS'
  | 'HEALTH'
  | 'TRANSPORT'
  | 'DISCIPLINE'
  | 'HOLIDAYS'
  | 'REMINDERS'
  | 'EMERGENCY';

export interface SystemMessageTemplate {
  id: string;
  name: string;
  category: MessageTemplateCategory;
  description: string;
  subject: string;
  content: string;
  channels: MessageTemplateChannel[];
  system: true;
}

export const MESSAGE_TEMPLATE_CHANNELS = ['SMS', 'EMAIL', 'IN_APP'] as const;

export const MESSAGE_TEMPLATE_CATEGORIES: Array<{
  id: MessageTemplateCategory;
  label: string;
}> = [
  { id: 'GENERAL', label: 'General' },
  { id: 'WELCOME', label: 'Welcome' },
  { id: 'FEES', label: 'Fees' },
  { id: 'ATTENDANCE', label: 'Attendance' },
  { id: 'EXAMS', label: 'Exams' },
  { id: 'EVENTS', label: 'Events' },
  { id: 'HEALTH', label: 'Health' },
  { id: 'TRANSPORT', label: 'Transport' },
  { id: 'DISCIPLINE', label: 'Discipline' },
  { id: 'HOLIDAYS', label: 'Holidays' },
  { id: 'REMINDERS', label: 'Reminders' },
  { id: 'EMERGENCY', label: 'Emergency' },
];

export const SYSTEM_MESSAGE_TEMPLATES: SystemMessageTemplate[] = [
  {
    id: 'welcome-student',
    name: 'Welcome a new student',
    category: 'WELCOME',
    description: 'Friendly first message after admission.',
    subject: 'Welcome to {{school_name}}',
    content:
      'Dear parent/guardian,\n\nWelcome to {{school_name}}. Your child has been successfully admitted and placed in class. We look forward to working with you this term.\n\nPlease keep this number saved for school updates.\n\nThank you.',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'welcome-term',
    name: 'Start of term greeting',
    category: 'WELCOME',
    description: 'Sets expectations for the new term.',
    subject: 'Welcome back to a new term',
    content:
      'Dear parent/guardian,\n\nWelcome back to {{school_name}}. Lessons resume on the first day of term. Please ensure your child arrives on time with all required materials.\n\nWe wish you a productive term.',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'fees-reminder-soft',
    name: 'Friendly fee reminder',
    category: 'FEES',
    description: 'Polite reminder before the due date.',
    subject: 'Reminder: school fees due soon',
    content:
      'Dear parent/guardian,\n\nThis is a friendly reminder that school fees for this term are due on {{due_date}}. Kindly settle the outstanding balance at the school office or through the approved payment channel.\n\nThank you for your continued support.',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'fees-overdue',
    name: 'Overdue fee notice',
    category: 'FEES',
    description: 'Clear follow-up after the due date.',
    subject: 'Action needed: outstanding school fees',
    content:
      'Dear parent/guardian,\n\nOur records show an outstanding balance of {{amount}} on your child\'s account. Please settle it by {{due_date}} so learning is not interrupted.\n\nContact the accounts office if you need to discuss a payment plan.\n\nThank you.',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'fees-receipt',
    name: 'Payment received',
    category: 'FEES',
    description: 'Confirms a payment and thanks the guardian.',
    subject: 'Payment received — thank you',
    content:
      'Dear parent/guardian,\n\nWe have received your payment of {{amount}}. Thank you for keeping your account up to date. A receipt is available at the school office.\n\n{{school_name}}',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'attendance-absent',
    name: 'Student absent today',
    category: 'ATTENDANCE',
    description: 'Same-day absence alert.',
    subject: 'Absence notice',
    content:
      'Dear parent/guardian,\n\nYour child was marked absent today. If this is unexpected, please contact the school office so we can update our records.\n\nThank you.',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'attendance-late',
    name: 'Late arrival notice',
    category: 'ATTENDANCE',
    description: 'Flags a late arrival the same day.',
    subject: 'Late arrival',
    content:
      'Dear parent/guardian,\n\nYour child arrived late to school today. Please help us ensure they arrive before lessons begin so no learning time is lost.\n\nThank you.',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'attendance-pattern',
    name: 'Repeated absence concern',
    category: 'ATTENDANCE',
    description: 'Raises a pattern of absences sensitively.',
    subject: 'We would like to check in',
    content:
      'Dear parent/guardian,\n\nWe have noticed repeated absences and would like to support you. Please contact the school office so we can discuss how to help your child attend regularly.\n\nThank you.',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'exams-timetable',
    name: 'Examination timetable',
    category: 'EXAMS',
    description: 'Shares the exam schedule.',
    subject: 'Examination timetable',
    content:
      'Dear parent/guardian,\n\nExaminations begin on {{event_date}}. The full timetable has been shared with your child. Please ensure they revise and arrive early each day.\n\nThank you.',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'exams-results',
    name: 'Results available',
    category: 'EXAMS',
    description: 'Announces that results are ready.',
    subject: 'Results are ready',
    content:
      'Dear parent/guardian,\n\nYour child\'s results are now available. Please log in to the parent portal or visit the school office to review them.\n\n{{school_name}}',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'exams-reminder',
    name: 'Exam day reminder',
    category: 'EXAMS',
    description: 'Night-before reminder for an exam.',
    subject: 'Exam tomorrow',
    content:
      'Dear parent/guardian,\n\nA reminder that your child has an examination tomorrow. Please ensure they rest well, bring the required materials, and arrive on time.\n\nThank you.',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'event-invite',
    name: 'Event invitation',
    category: 'EVENTS',
    description: 'Invites guardians to a school event.',
    subject: 'You are invited: {{event_name}}',
    content:
      'Dear parent/guardian,\n\nYou are warmly invited to {{event_name}} on {{event_date}} at {{event_time}}, {{venue}}. Your presence will mean a lot to your child.\n\nWe look forward to seeing you.',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'event-reminder',
    name: 'Event reminder',
    category: 'EVENTS',
    description: 'Reminds guardians the day before.',
    subject: 'Reminder: {{event_name}}',
    content:
      'Dear parent/guardian,\n\nA reminder that {{event_name}} takes place tomorrow at {{event_time}}, {{venue}}. We hope to see you there.\n\n{{school_name}}',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'event-ptm',
    name: 'Parent–teacher meeting',
    category: 'EVENTS',
    description: 'Schedules a parent–teacher meeting.',
    subject: 'Parent–teacher meeting',
    content:
      'Dear parent/guardian,\n\nWe invite you to a parent–teacher meeting on {{event_date}} at {{event_time}}. This is a valuable chance to discuss your child\'s progress.\n\nPlease confirm your attendance with the school office.',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'health-outbreak',
    name: 'Health advisory',
    category: 'HEALTH',
    description: 'Shares a calm health advisory.',
    subject: 'Health advisory',
    content:
      'Dear parent/guardian,\n\nWe are monitoring a health concern in the school community. Please keep your child at home if they are unwell and inform the school. We will share updates as needed.\n\nThank you for your cooperation.',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'health-clinic',
    name: 'Clinic visit notice',
    category: 'HEALTH',
    description: 'Informs guardians about a clinic visit.',
    subject: 'Clinic visit',
    content:
      'Dear parent/guardian,\n\nYour child visited the school clinic today. They have been attended to and are resting comfortably. Please contact the school if you have any concerns.\n\nThank you.',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'transport-delay',
    name: 'Transport delay',
    category: 'TRANSPORT',
    description: 'Alerts guardians to a bus delay.',
    subject: 'School transport delay',
    content:
      'Dear parent/guardian,\n\nPlease note that the school bus is running late today. We expect it to arrive about 20 minutes later than usual. Thank you for your patience.',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'transport-change',
    name: 'Route or pickup change',
    category: 'TRANSPORT',
    description: 'Announces a transport change.',
    subject: 'Important transport update',
    content:
      'Dear parent/guardian,\n\nPlease note the following change to school transport: {{details}}. Kindly plan accordingly and contact the school office with any questions.\n\nThank you.',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'discipline-behaviour',
    name: 'Behaviour concern',
    category: 'DISCIPLINE',
    description: 'Opens a constructive conversation.',
    subject: 'Let us work together',
    content:
      'Dear parent/guardian,\n\nWe would like to discuss a behaviour concern with you so we can support your child together. Please contact the school office to arrange a convenient time.\n\nThank you.',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'discipline-commendation',
    name: 'Commendation',
    category: 'DISCIPLINE',
    description: 'Shares good news about a student.',
    subject: 'Good news about your child',
    content:
      'Dear parent/guardian,\n\nWe are pleased to share that your child has shown excellent effort and conduct this week. Thank you for your support at home.\n\n{{school_name}}',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'holiday-closure',
    name: 'School closure / holiday',
    category: 'HOLIDAYS',
    description: 'Announces a closure date.',
    subject: 'School closure notice',
    content:
      'Dear parent/guardian,\n\nPlease note that school will be closed on {{event_date}}. Lessons resume on the next school day. We wish you a restful break.\n\n{{school_name}}',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
  {
    id: 'reminder-document',
    name: 'Document reminder',
    category: 'REMINDERS',
    description: 'Requests missing documents.',
    subject: 'Documents needed',
    content:
      'Dear parent/guardian,\n\nPlease provide the following documents for your child: {{details}}. Kindly submit them at the school office by {{due_date}}.\n\nThank you.',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'reminder-uniform',
    name: 'Uniform / materials reminder',
    category: 'REMINDERS',
    description: 'Reminds about uniform or supplies.',
    subject: 'A quick reminder',
    content:
      'Dear parent/guardian,\n\nPlease ensure your child comes to school in full uniform with all required materials. Your support helps us keep learning running smoothly.\n\nThank you.',
    channels: ['SMS', 'EMAIL'],
    system: true,
  },
  {
    id: 'emergency-urgent',
    name: 'Urgent alert',
    category: 'EMERGENCY',
    description: 'Short, direct urgent notice.',
    subject: 'Urgent school notice',
    content:
      'URGENT: {{details}}. Please check the parent portal or call the school office for more information. {{school_name}}',
    channels: ['SMS', 'EMAIL', 'IN_APP'],
    system: true,
  },
];
