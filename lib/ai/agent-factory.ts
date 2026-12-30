import { AgentFactory, setBeforeAskHook, setLlmLogger, type AbstractAgent } from '@hiper2d/ai-agents';
import { ENV_KEY_FALLBACKS, getModelConfig, type ApiKeyMap, type ApiKeyName } from '@/config/models';
import { createFakeAgent } from '@/lib/local/fake-agent';
import { isLocalPlay } from '@/lib/local/mode';
import { llmLogger } from '@/lib/logging/llm-logger';
import { assertTableCanPay } from '@/lib/spend-guard';

// Route the library's agent-activity logging through the app's logging pipeline.
// Module-load side effect: every agent-creation path goes through this factory, so the
// logger is always wired before the first agent logs.
setLlmLogger(llmLogger);

// The spending limits stand in front of every ask of every agent, whoever makes it.
setBeforeAskHook((agent) => assertTableCanPay(agent.gameId, agent.userId));

export interface AgentContext {
  /** The host, or whoever makes a new table. Others at the table share the cost (lib/game/bill.ts). */
  userId: string;
  /** The table the call is for: the check before it asks who shares its bill. Also in the library's logs. */
  gameId?: string;
}

/**
 * Poker's agent factory: resolves deprecated persisted model ids (an app concern) and fails
 * fast on a missing platform key, then delegates to the library factory for the vendor
 * agent itself. The vendor mechanics — request shape, structured output, thinking, lenient
 * JSON parsing, token usage and cost — all live in @hiper2d/ai-agents.
 */
export function createAgent(
  botName: string,
  systemPrompt: string,
  modelId: string,
  apiKeys: ApiKeyMap,
  context: AgentContext,
): AbstractAgent {
  const config = getModelConfig(modelId);
  if (isLocalPlay()) return createFakeAgent(botName, () => assertTableCanPay(context.gameId, context.userId));
  if (!apiKeys[config.apiKeyName]) {
    const envVar = ENV_KEY_FALLBACKS[config.apiKeyName as ApiKeyName];
    throw new Error(`Missing ${config.apiKeyName} for model ${config.id} (env ${envVar})`);
  }
  const agent = AgentFactory.createAgent(botName, systemPrompt, config.id, apiKeys);
  agent.gameId = context.gameId;
  agent.userId = context.userId;
  return agent;
}
