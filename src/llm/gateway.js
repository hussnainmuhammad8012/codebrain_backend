/**
 * AI Gateway — Multi-provider auto-failover router.
 *
 * This is the heart of CodeBrain's "free tier survival" strategy.
 * It maintains a prioritized list of free AI API providers and
 * automatically falls through to the next one when a provider fails
 * (rate limit, quota exhaustion, network error, etc).
 *
 * Supported providers (all free-tier):
 * 1. Groq        — Free tier, fastest inference, rate-limited
 * 2. Gemini      — Always-free Flash tier, generous limits
 * 3. DeepSeek    — Free initial credits, very capable
 * 4. Cerebras    — Free tier, extremely fast
 * 5. OpenRouter  — Free models available, aggregator
 *
 * If ALL providers fail, it returns a clear error message instead of crashing.
 */

const {
  GROQ_API_KEY, GROQ_MODEL,
  GEMINI_API_KEY, GEMINI_MODEL,
  DEEPSEEK_API_KEY, DEEPSEEK_MODEL,
  CEREBRAS_API_KEY, CEREBRAS_MODEL,
  OPENROUTER_API_KEY, OPENROUTER_MODEL,
} = require('../config');

// Track provider health
const providerStats = {};

function initProviderStats(name) {
  if (!providerStats[name]) {
    providerStats[name] = {
      name,
      totalCalls: 0,
      successCount: 0,
      failCount: 0,
      lastError: null,
      lastErrorTime: null,
      lastSuccessTime: null,
      cooldownUntil: null,
      avgResponseMs: 0,
    };
  }
  return providerStats[name];
}

/**
 * Build the provider list in priority order.
 * Only includes providers that have API keys configured.
 */
function getAvailableProviders() {
  const providers = [];

  if (GROQ_API_KEY) {
    providers.push({
      name: 'groq',
      createClient: () => {
        const OpenAI = require('openai');
        return new OpenAI({ apiKey: GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1' });
      },
      model: GROQ_MODEL,
    });
  }

  if (GEMINI_API_KEY) {
    providers.push({
      name: 'gemini',
      createClient: () => {
        const { GoogleGenerativeAI } = require('@google/generative-ai');
        return new GoogleGenerativeAI(GEMINI_API_KEY);
      },
      model: GEMINI_MODEL,
      isGemini: true,
    });
  }

  if (DEEPSEEK_API_KEY) {
    providers.push({
      name: 'deepseek',
      createClient: () => {
        const OpenAI = require('openai');
        return new OpenAI({ apiKey: DEEPSEEK_API_KEY, baseURL: 'https://api.deepseek.com/v1' });
      },
      model: DEEPSEEK_MODEL,
    });
  }

  if (CEREBRAS_API_KEY) {
    providers.push({
      name: 'cerebras',
      createClient: () => {
        const OpenAI = require('openai');
        return new OpenAI({ apiKey: CEREBRAS_API_KEY, baseURL: 'https://api.cerebras.ai/v1' });
      },
      model: CEREBRAS_MODEL,
    });
  }

  if (OPENROUTER_API_KEY) {
    providers.push({
      name: 'openrouter',
      createClient: () => {
        const OpenAI = require('openai');
        return new OpenAI({
          apiKey: OPENROUTER_API_KEY,
          baseURL: 'https://openrouter.ai/api/v1',
          defaultHeaders: {
            'HTTP-Referer': 'http://localhost:5173',
            'X-Title': 'CodeBrain',
          },
        });
      },
      model: OPENROUTER_MODEL,
    });
  }

  return providers;
}

// Cached client instances
const clientCache = {};

function getClient(provider) {
  if (!clientCache[provider.name]) {
    clientCache[provider.name] = provider.createClient();
  }
  return clientCache[provider.name];
}

/**
 * Call a Gemini provider (uses their native SDK, not OpenAI-compatible).
 */
async function callGemini(client, model, systemPrompt, messages) {
  const genModel = client.getGenerativeModel({ model });

  // Convert messages to Gemini format
  const history = [];
  let lastUserMessage = '';

  for (const msg of messages) {
    if (msg.role === 'system') continue; // Gemini handles system differently
    if (msg.role === 'user') {
      lastUserMessage = msg.content;
      history.push({ role: 'user', parts: [{ text: msg.content }] });
    } else if (msg.role === 'assistant') {
      history.push({ role: 'model', parts: [{ text: msg.content }] });
    }
  }

  // Remove last user message from history (it goes into sendMessage)
  if (history.length > 0 && history[history.length - 1].role === 'user') {
    history.pop();
  }

  const chat = genModel.startChat({
    history,
    systemInstruction: systemPrompt || 'You are CodeBrain, a helpful coding assistant.',
  });

  const result = await chat.sendMessage(lastUserMessage);
  return result.response.text();
}

/**
 * Call an OpenAI-compatible provider (Groq, DeepSeek, Cerebras, OpenRouter).
 */
async function callOpenAICompatible(client, model, systemPrompt, messages) {
  const openAIMessages = [
    { role: 'system', content: systemPrompt },
    ...messages.filter(m => m.role !== 'system'),
  ];

  const response = await client.chat.completions.create({
    model,
    messages: openAIMessages,
  });

  return response.choices[0].message.content;
}

/**
 * The main gateway function. Tries each provider in order until one succeeds.
 * Returns { response, providerUsed } on success.
 * Throws only if ALL providers fail.
 */
async function gatewayChat(systemPrompt, messages, preferredProvider = null) {
  const providers = getAvailableProviders();

  if (providers.length === 0) {
    throw new Error('No AI providers configured. Add at least one API key to your .env file. Free options: GROQ_API_KEY, GEMINI_API_KEY');
  }

  // If a preferred provider is specified, try it first
  const orderedProviders = [...providers];
  if (preferredProvider) {
    const idx = orderedProviders.findIndex(p => p.name === preferredProvider);
    if (idx > 0) {
      const [pref] = orderedProviders.splice(idx, 1);
      orderedProviders.unshift(pref);
    }
  }

  // Skip providers that are in cooldown
  const now = Date.now();
  const filteredProviders = orderedProviders.filter(p => {
    const stats = providerStats[p.name];
    if (stats && stats.cooldownUntil && stats.cooldownUntil > now) {
      console.log(`[Gateway] Skipping ${p.name} (in cooldown until ${new Date(stats.cooldownUntil).toISOString()})`);
      return false;
    }
    return true;
  });

  // If all are in cooldown, try them all anyway (cooldowns might be stale)
  const tryList = filteredProviders.length > 0 ? filteredProviders : orderedProviders;

  const errors = [];

  for (const provider of tryList) {
    const stats = initProviderStats(provider.name);
    stats.totalCalls++;

    const startTime = Date.now();

    try {
      console.log(`[Gateway] Trying ${provider.name} (${provider.model})...`);

      const client = getClient(provider);
      let responseText;

      if (provider.isGemini) {
        responseText = await callGemini(client, provider.model, systemPrompt, messages);
      } else {
        responseText = await callOpenAICompatible(client, provider.model, systemPrompt, messages);
      }

      // Success!
      const elapsed = Date.now() - startTime;
      stats.successCount++;
      stats.lastSuccessTime = now;
      stats.cooldownUntil = null;
      stats.avgResponseMs = Math.round((stats.avgResponseMs * 0.8) + (elapsed * 0.2));

      console.log(`[Gateway] ✓ ${provider.name} responded in ${elapsed}ms`);

      return {
        response: responseText,
        providerUsed: provider.name,
        modelUsed: provider.model,
        responseTimeMs: elapsed,
      };

    } catch (error) {
      const elapsed = Date.now() - startTime;
      stats.failCount++;
      stats.lastError = error.message;
      stats.lastErrorTime = now;

      // Determine cooldown based on error type
      const errorMsg = error.message || '';
      const statusCode = error.status || error.statusCode || 0;

      if (statusCode === 429 || errorMsg.includes('rate') || errorMsg.includes('quota') || errorMsg.includes('limit')) {
        // Rate limited — cooldown for 60 seconds
        stats.cooldownUntil = now + 60000;
        console.log(`[Gateway] ✗ ${provider.name} rate limited. Cooldown 60s.`);
      } else if (statusCode === 401 || statusCode === 403) {
        // Auth error — long cooldown (bad key)
        stats.cooldownUntil = now + 3600000;
        console.log(`[Gateway] ✗ ${provider.name} auth failed. Cooldown 1h.`);
      } else {
        // Other error — short cooldown
        stats.cooldownUntil = now + 15000;
        console.log(`[Gateway] ✗ ${provider.name} failed: ${errorMsg.substring(0, 100)}`);
      }

      errors.push({ provider: provider.name, error: errorMsg.substring(0, 200) });
    }
  }

  // ALL providers failed
  throw new Error(
    `All AI providers failed.\n${errors.map(e => `- ${e.provider}: ${e.error}`).join('\n')}\n\n` +
    `Tip: Check your .env file and ensure at least one free API key is valid.`
  );
}

/**
 * Get the status of all configured providers.
 */
function getGatewayStatus() {
  const providers = getAvailableProviders();
  const now = Date.now();

  return {
    totalProviders: providers.length,
    providers: providers.map(p => {
      const stats = providerStats[p.name] || initProviderStats(p.name);
      return {
        name: p.name,
        model: p.model,
        isAvailable: !stats.cooldownUntil || stats.cooldownUntil <= now,
        cooldownRemaining: stats.cooldownUntil ? Math.max(0, stats.cooldownUntil - now) : 0,
        totalCalls: stats.totalCalls,
        successCount: stats.successCount,
        failCount: stats.failCount,
        lastError: stats.lastError,
        avgResponseMs: stats.avgResponseMs,
      };
    }),
  };
}

/**
 * Manually reset cooldowns (e.g., when user adds new API keys).
 */
function resetCooldowns() {
  for (const key of Object.keys(providerStats)) {
    providerStats[key].cooldownUntil = null;
  }
  // Clear client cache to pick up new keys
  for (const key of Object.keys(clientCache)) {
    delete clientCache[key];
  }
}

module.exports = {
  gatewayChat,
  getGatewayStatus,
  resetCooldowns,
};
