import { AiProviderAdapter } from './types';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';
import { AnthropicAdapter } from './anthropic.adapter';
import { GeminiAdapter } from './gemini.adapter';
import { MockAdapter } from './mock.adapter';

const adapters: Record<string, AiProviderAdapter> = {
  OPENAI_COMPATIBLE: new OpenAiCompatibleAdapter(),
  ANTHROPIC: new AnthropicAdapter(),
  GEMINI: new GeminiAdapter(),
  MOCK: new MockAdapter(),
};

export const PROVIDER_KINDS = Object.keys(adapters);

export function adapterFor(kind: string): AiProviderAdapter {
  const adapter = adapters[(kind || '').toUpperCase()];
  if (!adapter) {
    throw new Error(`Unknown AI provider kind "${kind}". Supported: ${PROVIDER_KINDS.join(', ')}`);
  }
  return adapter;
}
