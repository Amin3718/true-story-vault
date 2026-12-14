import { StoryGenerationError } from "../story-errors.mjs";

export function getOpenAIStoryProviderStatus(env = process.env) {
  const provider = String(env.AI_PROVIDER ?? "").trim().toLowerCase();
  const model = String(env.OPENAI_MODEL ?? "").trim();
  const missing = [];
  if (!provider) missing.push("AI_PROVIDER", "OPENAI_API_KEY", "OPENAI_MODEL");
  else if (provider === "openai") {
    if (!env.OPENAI_API_KEY) missing.push("OPENAI_API_KEY");
    if (!model) missing.push("OPENAI_MODEL");
  }
  const supported = !provider || provider === "openai";
  return { configured: supported && missing.length === 0, provider: provider || null, model: model || null, missing, supported };
}

function readConfig(env) {
  const status = getOpenAIStoryProviderStatus(env);
  if (!status.supported) {
    throw new StoryGenerationError("AI_PROVIDER_UNSUPPORTED", `AI_PROVIDER "${status.provider}" is not supported. Configure AI_PROVIDER=openai.`, 503);
  }
  if (!status.configured) {
    throw new StoryGenerationError(
      "AI_NOT_CONFIGURED",
      `AI story generation is not configured. Set ${status.missing.join(", ")}. No provider request was made.`,
      503,
      { missing: status.missing },
    );
  }
  const baseUrl = String(env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new StoryGenerationError("AI_CONFIG_INVALID", "OPENAI_BASE_URL must be a valid HTTPS URL.", 500);
  }
  if (parsed.protocol !== "https:") throw new StoryGenerationError("AI_CONFIG_INVALID", "OPENAI_BASE_URL must use HTTPS.", 500);
  return { apiKey: env.OPENAI_API_KEY, model: status.model, baseUrl };
}

/** Server-only OpenAI adapter. The API key never leaves this module/server. */
export function createOpenAIStoryProvider({ env = process.env, fetchImpl = fetch } = {}) {
  const config = readConfig(env);
  return {
    name: "openai",
    model: config.model,
    async generateStructuredStory({ topic, visualStylePreference, schema, systemPrompt, onProgress = () => {} }) {
      onProgress({ stage: "generating", percent: 18, message: "درخواست داستان به سرویس هوش مصنوعی ارسال شد…" });
      let response;
      try {
        response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${config.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: config.model,
            temperature: 0.7,
            max_completion_tokens: 7000,
            response_format: {
              type: "json_schema",
              json_schema: { name: "true_stories_documentary", strict: true, schema },
            },
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: `Documentary topic: ${topic}\nChosen global visual direction (aesthetic reference only): ${visualStylePreference}\n\nCreate a true-story short. Honor this direction in the shared style profile and maintain consistent scene descriptions. Do not write or return image binaries.` },
            ],
          }),
        });
      } catch {
        throw new StoryGenerationError("AI_PROVIDER_UNAVAILABLE", "Could not connect to the configured AI provider. Check server network access and try again.", 502);
      }

      if (!response.ok) {
        throw new StoryGenerationError("AI_PROVIDER_REQUEST_FAILED", `The AI provider rejected the request (HTTP ${response.status}). Check the model configuration and provider account.`, 502);
      }
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new StoryGenerationError("AI_PROVIDER_RESPONSE_INVALID", "The AI provider returned an unreadable response.", 502);
      }
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content !== "string") throw new StoryGenerationError("AI_PROVIDER_RESPONSE_INVALID", "The AI provider returned no structured story content.", 502);
      return content;
    },
  };
}
