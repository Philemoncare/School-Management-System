import {
  AiCompletionRequest,
  AiCompletionResult,
  AiProbeResult,
  AiProviderAdapter,
  AiProviderError,
  AiSecrets,
  redactSecret,
} from './types';
import { fetchJson, resolveBaseUrl } from './openai-compatible.adapter';

const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com';
const ANTHROPIC_VERSION = '2023-06-01';

export class AnthropicAdapter implements AiProviderAdapter {
  readonly kind = 'ANTHROPIC';

  private headers(secrets: AiSecrets): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': secrets.apiKey ?? '',
      'anthropic-version': ANTHROPIC_VERSION,
    };
    for (const [key, value] of Object.entries(secrets.defaultHeaders || {})) {
      if (typeof value === 'string' && !['x-api-key', 'content-type', 'anthropic-version'].includes(key.toLowerCase())) {
        headers[key] = value;
      }
    }
    return headers;
  }

  async complete(secrets: AiSecrets, request: AiCompletionRequest): Promise<AiCompletionResult> {
    const base = resolveBaseUrl(secrets, DEFAULT_ANTHROPIC_BASE_URL);
    const system = request.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const body = await fetchJson(
      `${base}/v1/messages`,
      {
        method: 'POST',
        headers: this.headers(secrets),
        body: JSON.stringify({
          model: request.model,
          system: system || undefined,
          messages: request.messages
            .filter((m) => m.role !== 'system')
            .map((m) => ({ role: m.role, content: m.content })),
          max_tokens: request.maxTokens ?? 1024,
          temperature: request.temperature,
        }),
      },
      request.timeoutMs ?? 45_000,
      secrets,
    );
    if (!Array.isArray(body?.content)) {
      throw new AiProviderError('Anthropic response contained no content blocks.', 'bad-response', false);
    }
    const text = body.content
      .filter((block: any) => block?.type === 'text' && typeof block.text === 'string')
      .map((block: any) => block.text)
      .join('');
    return {
      text,
      model: String(body.model || request.model),
      finishReason: body.stop_reason || undefined,
      usage: {
        inputTokens: Number(body?.usage?.input_tokens ?? 0) || 0,
        outputTokens: Number(body?.usage?.output_tokens ?? 0) || 0,
      },
    };
  }

  async probe(secrets: AiSecrets): Promise<AiProbeResult> {
    const base = resolveBaseUrl(secrets, DEFAULT_ANTHROPIC_BASE_URL);
    try {
      const body = await fetchJson(
        `${base}/v1/models`,
        { method: 'GET', headers: this.headers(secrets) },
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
