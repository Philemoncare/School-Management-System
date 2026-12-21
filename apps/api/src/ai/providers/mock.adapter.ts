import {
  AiCompletionRequest,
  AiCompletionResult,
  AiProbeResult,
  AiProviderAdapter,
  AiSecrets,
} from './types';

/**
 * Deterministic offline provider used ONLY when a Super Admin explicitly
 * creates a MOCK provider row (for local boot checks and tests). It never
 * activates on its own and its responses are labelled so nothing generated
 * here can be mistaken for real model output.
 */
export class MockAdapter implements AiProviderAdapter {
  readonly kind = 'MOCK';

  async complete(secrets: AiSecrets, request: AiCompletionRequest): Promise<AiCompletionResult> {
    const lastUser = [...request.messages].reverse().find((m) => m.role === 'user');
    const promptChars = (lastUser?.content || '').length;
    return {
      text: `[mock-provider] Echo for pipeline testing. Prompt length: ${promptChars} characters. No external AI call was made.`,
      model: request.model,
      finishReason: 'mock',
      usage: {
        inputTokens: Math.ceil(promptChars / 4),
        outputTokens: 32,
      },
    };
  }

  async probe(secrets: AiSecrets): Promise<AiProbeResult> {
    return {
      ok: true,
      message: 'Mock provider is reachable (no external service configured).',
      models: ['mock-chat-1'],
    };
  }
}
