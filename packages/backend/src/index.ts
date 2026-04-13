import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { serve } from "@hono/node-server";
import { HumanMessage, AIMessage } from "@langchain/core/messages";
import { config, getWorkspace, setWorkspace } from "./config.js";
import { createMainAgent } from "./graph/main-agent.js";
import { coreTools } from "./tools/index.js";
import { getMCPTools, getMCPServerNames } from "./mcp/client.js";
import { loadSkills, Skill } from "./skills/loader.js";
import { matchSkills } from "./skills/matcher.js";
import { streamAgentEvents } from "./stream/sse-formatter.js";
import { runHomemadeAgentLoop } from "./graph/homemade-agent.js";
import { evolveRoutes } from "./routes/evolve.js";
import { orchestrator } from "./evolve/orchestrator.js";
import { getDb } from "./evolve/db.js";
import * as runnerIpc from "./evolve/runner-ipc.js";

const app = new Hono();

app.use("/*", cors());

let allTools: any[] = [...coreTools];
let allSkills: Skill[] = [];

async function initMCPTools() {
  try {
    const mcpTools = await getMCPTools();
    if (mcpTools.length > 0) {
      allTools = [...coreTools, ...mcpTools];
      console.log(`Loaded ${mcpTools.length} MCP tools`);
    }
  } catch (err: any) {
    console.error("Failed to load MCP tools:", err.message);
  }
}

async function initSkills() {
  allSkills = await loadSkills();
  if (allSkills.length > 0) {
    console.log(`Loaded ${allSkills.length} skills: ${allSkills.map((s) => s.name).join(", ")}`);
  }
}

app.route("/api/evolve", evolveRoutes);

app.get("/api/health", (c) => c.json({ status: "ok" }));

app.get("/api/workspace", (c) => {
  return c.json({ workspace: getWorkspace() });
});

app.post("/api/workspace", async (c) => {
  const { directory } = await c.req.json<{ directory: string }>();
  try {
    setWorkspace(directory);
    return c.json({ workspace: getWorkspace() });
  } catch (err: any) {
    return c.json({ error: err.message }, 400);
  }
});

app.get("/api/mcp/servers", async (c) => {
  const servers = await getMCPServerNames();
  return c.json({ servers });
});

app.post("/api/mcp/reload", async (c) => {
  await initMCPTools();
  return c.json({ toolCount: allTools.length });
});

app.get("/api/agent-loop", (c) => {
  return c.json({ agentLoop: config.agentLoop });
});

app.post("/api/agent-loop", async (c) => {
  const { agentLoop } = await c.req.json<{ agentLoop: "langchain" | "homemade" }>();
  if (agentLoop !== "langchain" && agentLoop !== "homemade") {
    return c.json({ error: 'Must be "langchain" or "homemade"' }, 400);
  }
  (config as any).agentLoop = agentLoop;
  return c.json({ agentLoop: config.agentLoop });
});

app.get("/api/skills", (c) => {
  return c.json({
    skills: allSkills.map((s) => ({
      name: s.name,
      description: s.description,
      trigger: s.trigger,
    })),
  });
});

app.post("/api/chat", async (c) => {
  const { messages } = await c.req.json<{
    messages: { role: string; content: string }[];
  }>();

  // Match skills based on the latest user message
  const lastUserMessage = [...messages].reverse().find((m) => m.role === "user");
  let skillsPrompt: string | undefined;

  if (lastUserMessage && allSkills.length > 0) {
    const matched = matchSkills(lastUserMessage.content, allSkills);
    if (matched.length > 0) {
      skillsPrompt = matched
        .map((s) => `### ${s.name}\n${s.content}`)
        .join("\n\n");
    }
  }

  // ----- Choose agent loop based on config -----
  if (config.agentLoop === "homemade") {
    return streamSSE(c, async (stream) => {
      const systemPrompt = skillsPrompt
        ? `You are a helpful coding assistant. You can help users with their code by reading files, editing files, searching through codebases, and running terminal commands.\n\nWhen the user asks about files or code, use the available tools to read and understand the codebase before responding.\n\nBe concise and direct in your responses.\n\n## Active Skills\n${skillsPrompt}`
        : `You are a helpful coding assistant. You can help users with their code by reading files, editing files, searching through codebases, and running terminal commands.\n\nWhen the user asks about files or code, use the available tools to read and understand the codebase before responding.\n\nBe concise and direct in your responses.`;

      await runHomemadeAgentLoop({
        messages: messages.map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
        })),
        tools: allTools,
        systemPrompt,
        callbacks: {
          onToken: async (text) => {
            await stream.writeSSE({
              event: "token",
              data: JSON.stringify({ content: text }),
            });
          },
          onToolCall: async (name, args) => {
            await stream.writeSSE({
              event: "tool_call",
              data: JSON.stringify({ name, args }),
            });
          },
          onToolResult: async (name, output) => {
            await stream.writeSSE({
              event: "tool_result",
              data: JSON.stringify({ name, output }),
            });
          },
          onDone: async () => {
            await stream.writeSSE({
              event: "done",
              data: JSON.stringify({}),
            });
          },
          onError: async (message) => {
            await stream.writeSSE({
              event: "error",
              data: JSON.stringify({ message }),
            });
          },
        },
      });
    });
  }

  // ----- Default: LangChain agent loop -----
  const agent = createMainAgent(allTools, skillsPrompt);

  const langchainMessages = messages.map((m) => {
    if (m.role === "user") return new HumanMessage(m.content);
    return new AIMessage(m.content);
  });

  return streamSSE(c, async (stream) => {
    const eventStream = agent.streamEvents(
      { messages: langchainMessages },
      { version: "v2" }
    );

    await streamAgentEvents(stream, eventStream as any);
  });
});

function initEvolve() {
  // Open the SQLite db (creates + migrates if needed), wire up the
  // supervisor IPC if available, and resume the orchestrator if it was
  // running before the last restart.
  getDb();
  runnerIpc.init(process.env.EVOLVE_RUNNER_SOCKET);
  orchestrator.init();
}

// Start server
Promise.all([initMCPTools(), initSkills()]).then(() => {
  initEvolve();
  serve({ fetch: app.fetch, port: config.port }, (info) => {
    console.log(`Backend running on http://localhost:${info.port}`);
  });
});
