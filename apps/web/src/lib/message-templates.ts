/**
 * Shared helpers for the school message-template gallery. Templates use
 * `{{token}}` placeholders; we replace the ones we know with real values and
 * leave the rest as clearly editable square-bracket prompts so raw braces never
 * end up in a sent message.
 */

export interface SchoolMessageTemplate {
  id: string;
  name: string;
  category?: string;
  subject?: string;
  description?: string;
  content: string;
  channels?: string[];
  system?: boolean;
  updatedAt?: string;
}

export interface RenderedSchoolTemplate extends SchoolMessageTemplate {
  renderedSubject: string;
  renderedContent: string;
}

export const MESSAGE_TEMPLATE_CATEGORY_LABELS: Record<string, string> = {
  GENERAL: 'General',
  WELCOME: 'Welcome',
  FEES: 'Fees',
  ATTENDANCE: 'Attendance',
  EXAMS: 'Exams',
  EVENTS: 'Events',
  HEALTH: 'Health',
  TRANSPORT: 'Transport',
  DISCIPLINE: 'Discipline',
  HOLIDAYS: 'Holidays',
  REMINDERS: 'Reminders',
  EMERGENCY: 'Emergency',
};

const EDITABLE_PLACEHOLDERS: Record<string, string> = {
  amount: '[amount]',
  details: '[details]',
  due_date: '[due date]',
  event_date: '[event date]',
  event_name: '[event name]',
  event_time: '[event time]',
  venue: '[venue]',
};

export function renderTemplateText(
  text: string | null | undefined,
  options: { schoolName?: string; date?: Date } = {},
) {
  const schoolName = options.schoolName?.trim() || 'our school';
  const date = options.date ?? new Date();

  let rendered = String(text ?? '')
    .replace(/\{\{\s*school_name\s*\}\}/gi, schoolName)
    .replace(/\{\{\s*date\s*\}\}/gi, date.toLocaleDateString());

  for (const [token, replacement] of Object.entries(EDITABLE_PLACEHOLDERS)) {
    rendered = rendered.replace(new RegExp(`\\{\\{\\s*${token}\\s*\\}\\}`, 'gi'), replacement);
  }

  // Anything a future template invents still reaches the composer as a clear
  // editing prompt instead of unreadable braces.
  return rendered.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, token) => `[${String(token).replace(/_/g, ' ')}]`);
}

export function renderSchoolTemplate(
  template: SchoolMessageTemplate,
  options: { schoolName?: string; date?: Date } = {},
): RenderedSchoolTemplate {
  return {
    ...template,
    renderedSubject: renderTemplateText(template.subject, options),
    renderedContent: renderTemplateText(template.content, options),
  };
}
