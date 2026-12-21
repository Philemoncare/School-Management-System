import {
  AiCompletionRequest,
  AiCompletionResult,
  AiProbeResult,
  AiProviderAdapter,
  AiProviderError,
  AiSecrets,
  redactSecret,
} from './types';

export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

export function resolveBaseUrl(secrets: AiSecrets, fallback: string): string {
  const raw = (secrets.baseUrl || fallback).trim().replace(/\/+$/, '');
  return raw;
}

function headersFor(secrets: AiSecrets): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${secrets.apiKey ?? ''}`,
  };
  for (const [key, value] of Object.entries(secrets.defaultHeaders || {})) {
    if (typeof value === 'string' && !['authorization', 'content-type'].includes(key.toLowerCase())) {
      headers[key] = value;
    }
  }
  return headers;
}

export function mapHttpStatus(status: number, body: string): AiProviderError {
  if (status === 401 || status === 403) {
    return new AiProviderError(`Provider rejected credentials (HTTP ${status}).`, 'auth', false);
  }
  if (status === 429) {
    return new AiProviderError('Provider rate limit reached; retry shortly.', 'rate', true);
  }
  if (status >= 500) {
    return new AiProviderError(`Provider is unavailable (HTTP ${status}).`, 'unavailable', true);
  }
  return new AiProviderError(
    `Provider returned HTTP ${status}: ${redactSecret(body, { apiKey: null, baseUrl: null }).slice(0, 200)}`,
    'bad-response',
    false,
  );
}

export async function fetchJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  redactWith: AiSecrets,
): Promise<any> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error: any) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new AiProviderError('Provider request timed out.', 'timeout', true);
    }
    throw new AiProviderError(
      `Provider request failed: ${redactSecret(String(error?.message || error), redactWith)}`,
      'unavailable',
      true,
    );
  }
  const text = await response.text();
  if (!response.ok) {
    throw mapHttpStatus(response.status, text);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AiProviderError('Provider returned a non-JSON body.', 'bad-response', false);
  }
}

/**
 * Works with any OpenAI-compatible chat-completions endpoint: OpenAI,
 * OpenRouter, Groq, Together, LocalAI, Ollama's /v1, Azure gateways, etc.
 */
export class OpenAiCompatibleAdapter implements AiProviderAdapter {
  readonly kind = 'OPENAI_COMPATIBLE';

  async complete(secrets: AiSecrets, request: AiCompletionRequest): Promise<AiCompletionResult> {
    const base = resolveBaseUrl(secrets, DEFAULT_OPENAI_BASE_URL);
    const body = await fetchJson(
      `${base}/chat/completions`,
      {
        method: 'POST',
        headers: headersFor(secrets),
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          temperature: request.temperature,
          max_tokens: request.maxTokens,
          stream: false,
        }),
      },
      request.timeoutMs ?? 45_000,
      secrets,
    );
    const choice = Array.isArray(body?.choices) ? body.choices[0] : null;
    const text = choice?.message?.content;
    if (typeof text !== 'string') {
      throw new AiProviderError('Provider response contained no message content.', 'bad-response', false);
    }
    return {
      text,
      model: String(body.model || request.model),
      finishReason: choice?.finish_reason || undefined,
      usage: {
        inputTokens: Number(body?.usage?.prompt_tokens ?? 0) || 0,
        outputTokens: Number(body?.usage?.completion_tokens ?? 0) || 0,
      },
    };
  }

  async probe(secrets: AiSecrets): Promise<AiProbeResult> {
    const base = resolveBaseUrl(secrets, DEFAULT_OPENAI_BASE_URL);
    try {
      const body = await fetchJson(
        `${base}/models`,
        { method: 'GET', headers: headersFor(secrets) },
        15_000,
        secrets,
      );
      const models = Array.isArray(body?.data)
        ? body.data.map((m: any) => String(m?.id || '')).filter(Boolean).slice(0, 50)
        : [];
      return { ok: true, message: `Reachable; ${models.length} models listed.`, models };
    } catch (error: any) {
      if (error instanceof AiProviderError) {
        return { ok: false, message: redactSecret(error.message, secrets) };
      }
      return { ok: false, message: redactSecret(String(error?.message || error), secrets) };
    }
  }
}
