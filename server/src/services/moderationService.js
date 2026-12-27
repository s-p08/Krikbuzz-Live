// Dedicated fan chat moderation service (local safety filter + AI provider).

const ABUSIVE_PATTERNS = [
  /\b(fuck|fucking|fucker|shit|bastard|asshole|bitch|dick|cunt|whore|slut)\b/i,
  /\b(kill\s+yourself|kys|go\s+die|i\s+will\s+kill\s+you|murder\s+you)\b/i,
  /\b(retard|faggot|nigger|chink|spic|kike)\b/i,
  /\b(stupid\s+idiot|moron\s+loser)\b/i,
];

export const runFallbackModeration = (text) => {
  const flagged = ABUSIVE_PATTERNS.some((pattern) => pattern.test(text));
  return {
    allowed: !flagged,
    reason: flagged ? 'Message contains abusive or prohibited language' : null,
    source: 'fallback',
  };
};

export class ModerationService {
  constructor({ provider = null, logger = console } = {}) {
    this.provider = provider;
    this.logger = logger;
  }

  async moderate(text) {
    const cleaned = String(text ?? '').trim();
    if (!cleaned) {
      return { allowed: false, reason: 'Empty message', source: 'validation' };
    }

    // Fast local check first blocks blatant abuse even before hitting an external LLM
    const localCheck = runFallbackModeration(cleaned);
    if (!localCheck.allowed) {
      return localCheck;
    }

    if (!this.provider?.isConfigured) {
      return { allowed: true, reason: null, source: 'fallback' };
    }

    try {
      const response = await this.provider.generateText({
        systemPrompt:
          'You are a strict chat moderator for a live cricket fan chat. Reply with exactly one JSON object: {"allowed":true} or {"allowed":false,"reason":"short reason"}. Block profanity, hate speech, harassment, slurs, threats, and abusive insults. Allow enthusiastic cricket banter.',
        userPrompt: `Moderate this message: ${JSON.stringify(cleaned)}`,
        maxTokens: 80,
        temperature: 0,
      });

      const match = /\{[\s\S]*\}/.exec(response);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (typeof parsed.allowed === 'boolean') {
          return {
            allowed: parsed.allowed,
            reason: parsed.allowed
              ? null
              : (parsed.reason ?? 'Message blocked by AI moderation'),
            source: 'llm',
          };
        }
      }
      // Ambiguous LLM output: trust local filter which already passed
      return { allowed: true, reason: null, source: 'fallback' };
    } catch (err) {
      this.logger.warn(
        `[moderation] AI provider unavailable (${err.code ?? 'error'}), using fallback filter.`
      );
      return localCheck;
    }
  }
}
