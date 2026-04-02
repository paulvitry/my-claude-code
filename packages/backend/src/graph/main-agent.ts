import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { ChatAnthropic } from "@langchain/anthropic";
import { config } from "../config.js";

const model = new ChatAnthropic({
  model: config.modelName,
  anthropicApiKey: config.anthropicApiKey,
  streaming: true,
});

const BASE_SYSTEM_PROMPT = `You are a helpful coding assistant. You can help users with their code by reading files, editing files, searching through codebases, and running terminal commands.

When the user asks about files or code, use the available tools to read and understand the codebase before responding.

For complex multi-step tasks, use the spawn_agent tool with agentType="plan" to plan and execute the task step by step.

Be concise and direct in your responses.`;

export function createMainAgent(
  tools: any[] = [],
  skillsPrompt?: string
) {
  const prompt = skillsPrompt
    ? `${BASE_SYSTEM_PROMPT}\n\n## Active Skills\n${skillsPrompt}`
    : BASE_SYSTEM_PROMPT;

  return createReactAgent({
    llm: model,
    tools,
    prompt,
  });
}
