/**
 * Standard GSM-7 optimized SMS templates for core platform events.
 * Keeps messages concise and under 160 characters (1 segment) where possible
 * to maximize delivery efficiency and minimize Arkesel credit usage.
 */

export interface SmsTemplateVariables {
  code?: string;
  schoolName?: string;
  firstName?: string;
  accountState?: string;
  ipAddress?: string;
  amount?: string;
  currency?: string;
  studentName?: string;
  receiptNumber?: string;
  title?: string;
  content?: string;
  [key: string]: string | undefined;
}

export const SMS_TEMPLATES = {
  PHONE_VERIFICATION: (vars: SmsTemplateVariables) =>
    `SchooMA: Your phone verification code is ${vars.code}. Valid for 5 minutes. Do not share.`,

  REGISTRATION_OTP: (vars: SmsTemplateVariables) =>
    `SchooMA: Welcome to ${vars.schoolName || 'SchooMA'}. Your verification code is ${vars.code}. Valid for 5 minutes.`,

  LOGIN_SECURITY_OTP: (vars: SmsTemplateVariables) =>
    `SchooMA: Your sign-in code is ${vars.code}. It expires in 5 minutes. Do not share.`,

  PASSWORD_RESET_OTP: (vars: SmsTemplateVariables) =>
    `SchooMA: Your password reset code is ${vars.code}. Valid for 5 minutes. Do not share.`,

  ACCOUNT_STATE_ALERT: (vars: SmsTemplateVariables) =>
    `SchooMA Alert: Your account state is now ${vars.accountState}. Contact administrator if unexpected.`,

  NEW_LOGIN_SECURITY_ALERT: (vars: SmsTemplateVariables) =>
    `SchooMA Security Alert: New login detected on your account (IP: ${vars.ipAddress || 'unknown'}). Reset password if not you.`,

  PAYMENT_FEE_NOTIFICATION: (vars: SmsTemplateVariables) =>
    `SchooMA: Payment of ${vars.currency || 'GHS'} ${vars.amount} received for ${vars.studentName || 'student'}. Ref: ${vars.receiptNumber || 'N/A'}.`,

  SCHOOL_ANNOUNCEMENT: (vars: SmsTemplateVariables) =>
    `${(vars.schoolName || 'SchooMA').slice(0, 15)}: ${vars.title || 'Announcement'} - ${(vars.content || '').slice(0, 100)}`,

  SYSTEM_EMERGENCY: (vars: SmsTemplateVariables) =>
    `EMERGENCY ALERT: ${vars.title || 'Important Notice'} - ${(vars.content || '').slice(0, 100)}`,
};
