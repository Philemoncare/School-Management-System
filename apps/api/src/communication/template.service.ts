import { Injectable } from '@nestjs/common';
import {
  autoRegionalSettings,
  messageDateTimeVariables,
} from '../common/utils/localization';

@Injectable()
export class TemplateService {
  /**
   * Renders a template string by replacing variables in {{var_name}} format.
   * Current date/time variables are always injected from the send-time clock
   * unless the caller supplies explicit values (e.g. an event timestamp).
   */
  render(template: string, variables: Record<string, any>): string {
    const dynamicValues = messageDateTimeVariables(autoRegionalSettings('UTC'));
    const merged: Record<string, any> = { ...dynamicValues, ...(variables || {}) };
    return String(template || '').replace(/\{\{(.+?)\}\}/g, (match, key) => {
      const trimmedKey = String(key).trim();
      return merged[trimmedKey] !== undefined ? String(merged[trimmedKey]) : match;
    });
  }
}
