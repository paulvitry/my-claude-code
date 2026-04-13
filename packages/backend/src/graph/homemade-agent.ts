import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config.js";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

/** Tool definition in Anthropic API format */
interface AnthropicTool {
  name: string;
  description: string;
  input_schema: Record<string, any>;
}

/** A message in the conversation */
export interface ChatMessage {
  role: "user" | "assistant";
  content: string | Anthropic.ContentBlock[];
}

/** Callback fired for every SSE-worthy event during the loop */
export interface HomemadeAgentCallbacks {
  onToken: (text: string) => Promise<void>;
  onToolCall: (name: string, args: Record<string, any>) => Promise<void>;
  onToolResult: (name: string, output: string) => Promise<void>;
  onDone: () => Promise<void>;
  onError: (message: string) => Promise<void>;
}

/* ------------------------------------------------------------------ */
/*  LangChain tool → Anthropic tool conversion                        */
/* ------------------------------------------------------------------ */

/**
 * Convert a LangChain `tool()` instance to the raw Anthropic API format.
 * LangChain tools expose a Zod schema; we use `.schema` which gives us
 * the JSON Schema representation that the Anthropic API expects.
 */
function langchainToolToAnthropic(lcTool: any): AnthropicTool {
  // LangChain DynamicStructuredTool exposes .schema (Zod) which has
  // a .jsonSchema or we can use zodToJsonSchema. But the simplest path
  // is lcTool.schema.shape → walk it. However, the cleanest is:
  // lcTool.schema gives us the Zod object. We need JSON Schema for the API.
  //
  // LangChain tools also have a `lc_kwargs` or we can access the raw schema
  // via the internal representation. The most reliable approach:
  const zodSchema = lcTool.schema;
  const jsonSchema = zodToJsonSchema(zodSchema);

  return {
    name: lcTool.name,
    description: lcTool.description,
    input_schema: jsonSchema,
  };
}

/**
 * Minimal Zod-to-JSON-Schema converter. Handles the subset we use:
 * objects with string/number/boolean fields, optional fields.
 */
function zodToJsonSchema(zodObj: any): Record<string, any> {
  // Use Zod's built-in _def to walk the schema
  if (!zodObj || !zodObj._def) {
    return { type: "object", properties: {} };
  }

  const def = zodObj._def;
  const typeName = def.typeName;

  if (typeName === "ZodObject") {
    const shape = zodObj.shape;
    const properties: Record<string, any> = {};
    const required: string[] = [];

    for (const [key, value] of Object.entries(shape)) {
      const field = value as any;
      const fieldSchema = zodToJsonSchema(field);
      properties[key] = fieldSchema;

      // Check if the field is optional (wrapped in ZodOptional)
      if (field._def?.typeName !== "ZodOptional") {
        required.push(key);
      }

      // Carry over description
      if (field._def?.description) {
        properties[key].description = field._def.description;
      } else if (field._def?.innerType?._def?.description) {
        properties[key].description = field._def.innerType._def.description;
      }
    }

    const schema: Record<string, any> = { type: "object", properties };
    if (required.length > 0) schema.required = required;
    return schema;
  }

  if (typeName === "ZodString") {
    return { type: "string" };
  }

  if (typeName === "ZodNumber") {
    return { type: "number" };
  }

  if (typeName === "ZodBoolean") {
    return { type: "boolean" };
  }

  if (typeName === "ZodOptional") {
    return zodToJsonSchema(def.innerType);
  }

  if (typeName === "ZodEnum") {
    return { type: "string", enum: def.values };
  }

  if (typeName === "ZodArray") {
    return { type: "array", items: zodToJsonSchema(def.type) };
  }

  // Fallback
  return { type: "string" };
}

/* ------------------------------------------------------------------ */
/*  Tool executor                                                      */
/* ------------------------------------------------------------------ */

/**
 * Execute a LangChain tool by name. We look it up in the tools array
 * and call its `.invoke()` method with the arguments.
 */
async function executeTool(
  tools: any[],
  name: string,
  args: Record<string, any>
): Promise<string> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) {
    return `Error: unknown tool "${name}"`;
  }
  try {
    const result = await tool.invoke(args);
    return typeof result === "string" ? result : JSON.stringify(result);
  } catch (err: any) {
    return `Error executing tool ${name}: ${err.message}`;
  }
}

/* ------------------------------------------------------------------ */
/*  The agent loop                                                     */
/* ------------------------------------------------------------------ */

const MAX_ITERATIONS = 50;

/**
 * Run a homemade ReAct-style agent loop using the raw Anthropic SDK.
 *
 * The loop:
 *  1. Send messages + tools to Claude
 *  2. Stream the response tokens
 *  3. If the response contains tool_use blocks, execute them
 *  4. Append tool results and loop back to step 1
 *  5. Stop when Claude responds without tool calls, or we hit MAX_ITERATIONS
 */
export async function runHomemadeAgentLoop(opts: {
  messages: ChatMessage[];
  tools: any[]; // LangChain tool instances
  systemPrompt: string;
  callbacks: HomemadeAgentCallbacks;
}) {
  const { messages, tools, systemPrompt, callbacks } = opts;

  const client = new Anthropic({
    apiKey: config.anthropicApiKey,
  });

  // Convert LangChain tools to Anthropic format
  const anthropicTools = tools.map(langchainToolToAnthropic);

  // Build the running message history (Anthropic format)
  const conversationMessages: Anthropic.MessageParam[] = messages.map((m) => ({
    role: m.role,
    content: m.content as string,
  }));

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    // ---------- Call the API with streaming ----------
    let assistantContent: Anthropic.ContentBlock[] = [];
    let currentText = "";
    let toolUseBlocks: Array<{
      id: string;
      name: string;
      input: Record<string, any>;
    }> = [];

    try {
      const stream = client.messages.stream({
        model: config.modelName,
        max_tokens: 8192,
        system: systemPrompt,
        messages: conversationMessages,
        tools: anthropicTools as any,
      });

      // Collect events from the stream
      for await (const event of stream) {
        if (event.type === "content_block_delta") {
          const delta = event.delta as any;
          if (delta.type === "text_delta") {
            currentText += delta.text;
            await callbacks.onToken(delta.text);
          }
          // input_json_delta is accumulated by the SDK
        }
      }

      // Get the final message
      const finalMessage = await stream.finalMessage();
      assistantContent = finalMessage.content;

      // Extract tool use blocks
      for (const block of assistantContent) {
        if (block.type === "tool_use") {
          toolUseBlocks.push({
            id: block.id,
            name: block.name,
            input: block.input as Record<string, any>,
          });
        }
      }

      // Append the assistant message to conversation
      conversationMessages.push({
        role: "assistant",
        content: assistantContent,
      });
    } catch (err: any) {
      await callbacks.onError(err.message);
      return;
    }

    // ---------- If no tool calls, we're done ----------
    if (toolUseBlocks.length === 0) {
      await callbacks.onDone();
      return;
    }

    // ---------- Execute tool calls ----------
    const toolResults: Anthropic.ToolResultBlockParam[] = [];

    for (const toolCall of toolUseBlocks) {
      await callbacks.onToolCall(toolCall.name, toolCall.input);

      const output = await executeTool(tools, toolCall.name, toolCall.input);

      await callbacks.onToolResult(toolCall.name, output);

      toolResults.push({
        type: "tool_result",
        tool_use_id: toolCall.id,
        content: output,
      });
    }

    // Append tool results as a user message (Anthropic format)
    conversationMessages.push({
      role: "user",
      content: toolResults,
    });
  }

  // If we exhausted iterations
  await callbacks.onToken(
    "\n\n[Agent loop reached maximum iterations. Stopping.]"
  );
  await callbacks.onDone();
}
