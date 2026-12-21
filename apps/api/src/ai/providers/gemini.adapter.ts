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

const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export class GeminiAdapter implements AiProviderAdapter {
  readonly kind = 'GEMINI';

  private url(base: string, path: string, secrets: AiSecrets): string {
    const joiner = path.includes('?') ? '&' : '?';
    return `${base}${path}${joiner}key=${encodeURIComponent(secrets.apiKey ?? '')}`;
  }

  async complete(secrets: AiSecrets, request: AiCompletionRequest): Promise<AiCompletionResult> {
    const base = resolveBaseUrl(secrets, DEFAULT_GEMINI_BASE_URL);
    const system = request.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const body = await fetchJson(
      this.url(base, `/models/${encodeURIComponent(request.model)}:generateContent`, secrets),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: system ? { parts: [{ text: system }] } : undefined,
          contents: request.messages
            .filter((m) => m.role !== 'system')
            .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: {
            temperature: request.temperature,
            maxOutputTokens: request.maxTokens,
          },
        }),
      },
      request.timeoutMs ?? 45_000,
      secrets,
    );
    const candidate = Array.isArray(body?.candidates) ? body.candidates[0] : null;
    const text = Array.isArray(candidate?.content?.parts)
      ? candidate.content.parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('')
      : '';
    if (!text) {
      throw new AiProviderError('Gemini response contained no text parts.', 'bad-response', false);
    }
    return {
      text,
      model: String(body?.modelVersion || request.model),
      finishReason: candidate?.finishReason || undefined,
      usage: {
        inputTokens: Number(body?.usageMetadata?.promptTokenCount ?? 0) || 0,
        outputTokens: Number(body?.usageMetadata?.candidatesTokenCount ?? 0) || 0,
      },
    };
  }

  async probe(secrets: AiSecrets): Promise<AiProbeResult> {
    const base = resolveBaseUrl(secrets, DEFAULT_GEMINI_BASE_URL);
    try {
      const body = await fetchJson(
        this.url(base, '/models', secrets),
        { method: 'GET' },
        15_000,
        secrets,
      );
      const models = Array.isArray(body?.models)
        ? body.models.map((m: any) => String(m?.name || '').replace(/^models\//, '')).filter(Boolean).slice(0, 50)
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
