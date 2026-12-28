const config = require('../config');
const logger = require('../logger');

class AiProviderError extends Error {
  constructor(message, statusCode, providerRequestId) {
    super(message);
    this.name = 'AiProviderError';
    this.statusCode = statusCode;
    this.providerRequestId = providerRequestId;
  }
}

function extractJsonValue(text) {
  const source = String(text || '').replace(/^﻿/, '').trim();
  for (let start = 0; start < source.length; start += 1) {
    if (source[start] !== '{' && source[start] !== '[') continue;
    const stack = [];
    let inString = false;
    let escaped = false;
    for (let index = start; index < source.length; index += 1) {
      const character = source[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') {
        inString = true;
        continue;
      }
      if (character === '{' || character === '[') stack.push(character);
      else if (character === '}' || character === ']') {
        const expected = character === '}' ? '{' : '[';
        if (stack.pop() !== expected) break;
        if (stack.length === 0) {
          const candidate = source.slice(start, index + 1);
          try { return JSON.parse(candidate); } catch { break; }
        }
      }
    }
  }
  throw new SyntaxError('No complete JSON object or array found in AI response');
}

// The model often writes a short preamble before the JSON when it has searched, so only the last text block is parsed
// first, then all text together.
function parseJsonFromContent(content) {
  const texts = (Array.isArray(content) ? content : []).filter((block) => block.type === 'text').map((block) => block.text || '');
  const candidates = [texts[texts.length - 1], texts.join('')].filter(Boolean);
  for (const candidate of candidates) {
    try { return extractJsonValue(candidate); } catch { /* try the next candidate */ }
  }
  throw new SyntaxError('No complete JSON object or array found in AI response');
}

async function postMessages(body, timeoutMs) {
  try {
    return await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.anthropicApiKey,
        'anthropic-version': '2023-06-01'
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify(body)
    });
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      logger.error('ai.generate.timeout', { model: config.anthropicModel, timeoutMs });
      throw new AiProviderError(`AI provider timed out after ${timeoutMs}ms.`, 504);
    }
    throw error;
  }
}

// One JSON-returning request to Claude. With webSearch, Claude may search the web (up to maxUses times) before answering.
// A long search can pause the turn; the paused content is sent back so Claude carries on where it stopped.
async function requestJson(prompt, { maxTokens = 1500, webSearch = null } = {}) {
  if (config.isPlaceholder(config.anthropicApiKey)) {
    throw new AiProviderError('AI service is not configured. Set ANTHROPIC_API_KEY in server/.env.', 503);
  }
  const startedAt = Date.now();
  const timeoutMs = webSearch ? config.researchTimeoutMs : config.aiTimeoutMs;
  const tools = webSearch ? [{ type: config.webSearchTool, name: 'web_search', max_uses: webSearch.maxUses || 3 }] : undefined;
  logger.info('ai.generate.start', { model: config.anthropicModel, maxTokens, timeoutMs, webSearch: Boolean(webSearch) });
  const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }] }];
  for (let turn = 1; ; turn += 1) {
    const response = await postMessages({ model: config.anthropicModel, max_tokens: maxTokens, messages, ...(tools ? { tools } : {}) }, timeoutMs);
    const data = await response.json();
    if (!response.ok) {
      const providerRequestId = response.headers.get('request-id') || response.headers.get('x-request-id') || undefined;
      logger.error('ai.generate.failure', { statusCode: response.status, providerRequestId, errorType: data?.error?.type, durationMs: Date.now() - startedAt });
      const message = response.status === 401 ? 'AI provider authentication failed. Check ANTHROPIC_API_KEY.' : 'AI provider request failed.';
      throw new AiProviderError(message, 502, providerRequestId);
    }
    if (data.stop_reason === 'pause_turn' && turn < 4) {
      messages.push({ role: 'assistant', content: data.content });
      continue;
    }
    // A response cut off at max_tokens is incomplete JSON; parsing it would only recover a nested fragment (e.g. one post instead of {"posts": [...]}).
    if (data.stop_reason === 'max_tokens') {
      logger.error('ai.generate.truncated', { model: config.anthropicModel, maxTokens, outputTokens: data.usage?.output_tokens, durationMs: Date.now() - startedAt });
      throw new AiProviderError('AI response was cut off before it finished.', 502);
    }
    if (data.stop_reason === 'refusal') {
      logger.error('ai.generate.refusal', { model: config.anthropicModel, durationMs: Date.now() - startedAt });
      throw new AiProviderError('AI provider declined this request.', 502);
    }
    try {
      const result = parseJsonFromContent(data.content);
      logger.info('ai.generate.success', { model: config.anthropicModel, webSearches: data.usage?.server_tool_use?.web_search_requests || 0, durationMs: Date.now() - startedAt });
      return result;
    } catch (error) {
      logger.error('ai.generate.invalid_json', { durationMs: Date.now() - startedAt, err: error });
      throw new AiProviderError('AI provider returned invalid JSON.', 502);
    }
  }
}

const generateJson = (prompt, maxTokens = 1500) => requestJson(prompt, { maxTokens });
const searchJson = (prompt, { maxTokens = 3000, maxUses = 3 } = {}) => requestJson(prompt, { maxTokens, webSearch: { maxUses } });

module.exports = { generateJson, searchJson, AiProviderError, extractJsonValue, parseJsonFromContent };
