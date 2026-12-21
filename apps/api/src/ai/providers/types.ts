/**
 * Normalized shapes every AI provider adapter must speak. The rest of the
 * application (gateway, tools, teaching module) only sees these types, so
 * switching providers never leaks into business logic.
 */

export type AiRole = 'system' | 'user' | 'assistant';

export interface AiChatMessage {
  role: AiRole;
  content: string;
}

export interface AiCompletionRequest {
  /** Provider-native model id, e.g. "gpt-4o-mini" or "claude-sonnet-4-5". */
  model: string;
  messages: AiChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface AiTokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiCompletionResult {
  text: string;
  usage: AiTokenUsage;
  /** Model that actually served the call (providers may normalize ids). */
  model: string;
  finishReason?: string;
}

export interface AiSecrets {
  apiKey: string | null;
  baseUrl: string | null;
  defaultHeaders?: Record<string, string> | null;
  options?: Record<string, unknown> | null;
}

export interface AiProbeResult {
  ok: boolean;
  message: string;
  models?: string[];
}

export interface AiProviderAdapter {
  readonly kind: string;
  complete(secrets: AiSecrets, request: AiCompletionRequest): Promise<AiCompletionResult>;
  probe(secrets: AiSecrets): Promise<AiProbeResult>;
}

export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'rate' | 'unavailable' | 'timeout' | 'bad-response' | 'unknown',
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}

/** Never let provider errors or logs carry the key, even in stack messages. */
export function redactSecret(text: string, secrets: AiSecrets): string {
  let out = text || '';
  if (secrets.apiKey && secrets.apiKey.length >= 6) {
    out = out.split(secrets.apiKey).join('[redacted-key]');
  }
  return out.slice(0, 800);
}
