// Backend AI provider abstraction using native fetch + AbortController timeouts.
// Supports Gemini, OpenAI-compatible providers (OpenAI, Groq, OpenRouter), or disabled.

const DEFAULT_MODELS = {
  gemini: 'gemini-2.0-flash',
  openai: 'gpt-4o-mini',
  groq: 'llama-3.1-8b-instant',
  openrouter: 'openai/gpt-4o-mini',
};

const DEFAULT_BASE_URLS = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

export class AiProviderError extends Error {
  constructor(message, { code = 'AI_UNAVAILABLE', cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'AiProviderError';
    this.code = code;
  }
}

const fetchWithTimeout = async (url, options, timeoutMs) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new AiProviderError(`AI request timed out after ${timeoutMs}ms`, {
        code: 'AI_TIMEOUT',
        cause: err,
      });
    }
    throw new AiProviderError(`AI request failed: ${err?.message ?? 'network error'}`, {
      code: 'AI_NETWORK_ERROR',
      cause: err,
    });
  } finally {
    clearTimeout(timer);
  }
};

export const createAiProvider = ({
  provider = 'gemini',
  apiKey = '',
  model = '',
  baseUrl = '',
  timeoutMs = 8000,
} = {}) => {
  const normalizedProvider = String(provider || 'disabled').trim().toLowerCase();
  const trimmedKey = String(apiKey || '').trim();

  if (normalizedProvider === 'disabled' || !trimmedKey) {
    return {
      name: normalizedProvider === 'disabled' ? 'disabled' : `${normalizedProvider}:unconfigured`,
      isConfigured: false,
      async generateText() {
        throw new AiProviderError('AI provider is not configured', {
          code: 'AI_UNCONFIGURED',
        });
      },
    };
  }

  const resolvedModel = model || DEFAULT_MODELS[normalizedProvider] || DEFAULT_MODELS.openai;

  if (normalizedProvider === 'gemini') {
    return {
      name: 'gemini',
      model: resolvedModel,
      isConfigured: true,
      async generateText({ systemPrompt, userPrompt, maxTokens = 200, temperature = 0.2 }) {
        const endpoint =
          baseUrl ||
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(resolvedModel)}:generateContent`;
        const url = `${endpoint}?key=${encodeURIComponent(trimmedKey)}`;

        const response = await fetchWithTimeout(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: systemPrompt
                ? { parts: [{ text: systemPrompt }] }
                : undefined,
              contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
              generationConfig: {
                temperature,
                maxOutputTokens: maxTokens,
              },
            }),
          },
          timeoutMs
        );

        if (!response.ok) {
          throw new AiProviderError(
            `Gemini API responded with status ${response.status}`,
            { code: 'AI_HTTP_ERROR' }
          );
        }

        const data = await response.json().catch(() => null);
        const text =
          data?.candidates?.[0]?.content?.parts
            ?.map((part) => part?.text ?? '')
            .join('')
            .trim() ?? '';

        if (!text) {
          throw new AiProviderError('Gemini returned empty text', {
            code: 'AI_EMPTY_RESPONSE',
          });
        }
        return text;
      },
    };
  }

  // OpenAI-compatible chat completions adapter (openai, groq, openrouter)
  const resolvedBaseUrl = (
    baseUrl || DEFAULT_BASE_URLS[normalizedProvider] || DEFAULT_BASE_URLS.openai
  ).replace(/\/+$/, '');

  return {
    name: normalizedProvider,
    model: resolvedModel,
    isConfigured: true,
    async generateText({ systemPrompt, userPrompt, maxTokens = 200, temperature = 0.2 }) {
      const messages = [];
      if (systemPrompt) {
        messages.push({ role: 'system', content: systemPrompt });
      }
      messages.push({ role: 'user', content: userPrompt });

      const response = await fetchWithTimeout(
        `${resolvedBaseUrl}/chat/completions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${trimmedKey}`,
          },
          body: JSON.stringify({
            model: resolvedModel,
            messages,
            max_tokens: maxTokens,
            temperature,
          }),
        },
        timeoutMs
      );

      if (!response.ok) {
        throw new AiProviderError(
          `${normalizedProvider} API responded with status ${response.status}`,
          { code: 'AI_HTTP_ERROR' }
        );
      }

      const data = await response.json().catch(() => null);
      const text = data?.choices?.[0]?.message?.content?.trim() ?? '';
      if (!text) {
        throw new AiProviderError(`${normalizedProvider} returned empty text`, {
          code: 'AI_EMPTY_RESPONSE',
        });
      }
      return text;
    },
  };
};
