import { StateGraph, Annotation, messagesStateReducer } from "@langchain/langgraph";
import { ChatAnthropic } from "@langchain/anthropic";
import { BaseMessage, HumanMessage, AIMessage } from "@langchain/core/messages";
import { z } from "zod";
import { config } from "../config.js";
import { createReactAgent } from "@langchain/langgraph/prebuilt";

// Import tools lazily to avoid circular dependency
// (tools/index -> spawn-agent -> plan-agent -> tools/index)
import { readFileTool } from "../tools/read-file.js";
import { writeFileTool } from "../tools/write-file.js";
import { editFileTool } from "../tools/edit-file.js";
import { listDirectoryTool } from "../tools/list-directory.js";
import { searchFilesTool } from "../tools/search-files.js";
import { runCommandTool } from "../tools/run-command.js";

const planExecutorTools = [
  readFileTool,
  writeFileTool,
  editFileTool,
  listDirectoryTool,
  searchFilesTool,
  runCommandTool,
];

const model = new ChatAnthropic({
  model: config.modelName,
  anthropicApiKey: config.anthropicApiKey,
});

const PlanStepSchema = z.object({
  id: z.string(),
  description: z.string(),
  status: z.enum(["pending", "in_progress", "done", "failed"]),
  result: z.string().optional(),
});

const PlanSchema = z.object({
  steps: z.array(PlanStepSchema),
  summary: z.string(),
});

export type PlanStep = z.infer<typeof PlanStepSchema>;
export type Plan = z.infer<typeof PlanSchema>;

const PlanState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
  }),
  task: Annotation<string>(),
  plan: Annotation<Plan | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  currentStepIndex: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 0,
  }),
  result: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
});

async function plannerNode(state: typeof PlanState.State) {
  const plannerModel = model.withStructuredOutput(PlanSchema);

  const response = await plannerModel.invoke([
    new HumanMessage(
      `You are a planning agent. Break down the following task into concrete, actionable steps.
Each step should be specific enough to execute independently.
Keep the plan concise - usually 2-5 steps.

Task: ${state.task}

Respond with a plan object containing:
- steps: array of steps, each with id (step-1, step-2, etc.), description, status ("pending"), and no result yet
- summary: a one-line summary of the plan`
    ),
  ]);

  return { plan: response };
}

// Create executor as a sub-agent with tools (no spawn_agent to avoid recursion)
const executorAgent = createReactAgent({
  llm: model,
  tools: planExecutorTools,
  prompt: "You are an executor agent. Complete the given step precisely and concisely. Use tools as needed.",
});

async function executorNode(state: typeof PlanState.State) {
  const plan = state.plan!;
  const stepIndex = state.currentStepIndex;
  const step = plan.steps[stepIndex];

  if (!step || step.status === "done") {
    return {};
  }

  // Mark step as in_progress
  const updatedSteps = [...plan.steps];
  updatedSteps[stepIndex] = { ...step, status: "in_progress" };

  try {
    const result = await executorAgent.invoke({
      messages: [
        new HumanMessage(
          `Execute this step: ${step.description}\n\nContext - this is part of a larger task: ${state.task}`
        ),
      ],
    });

    // Get the last AI message as the result
    const lastMessage = result.messages[result.messages.length - 1];
    const resultText =
      typeof lastMessage.content === "string"
        ? lastMessage.content
        : JSON.stringify(lastMessage.content);

    updatedSteps[stepIndex] = {
      ...step,
      status: "done",
      result: resultText,
    };

    return {
      plan: { ...plan, steps: updatedSteps },
      currentStepIndex: stepIndex + 1,
    };
  } catch (err: any) {
    updatedSteps[stepIndex] = {
      ...step,
      status: "failed",
      result: `Error: ${err.message}`,
    };

    return {
      plan: { ...plan, steps: updatedSteps },
      currentStepIndex: stepIndex + 1,
    };
  }
}

function shouldContinueExecuting(state: typeof PlanState.State) {
  const plan = state.plan;
  if (!plan) return "reviewer";
  if (state.currentStepIndex >= plan.steps.length) return "reviewer";
  return "executor";
}

async function reviewerNode(state: typeof PlanState.State) {
  const plan = state.plan!;
  const stepSummaries = plan.steps
    .map(
      (s) =>
        `- [${s.status}] ${s.description}${s.result ? `: ${s.result.slice(0, 200)}` : ""}`
    )
    .join("\n");

  const response = await model.invoke([
    new HumanMessage(
      `You completed a multi-step task. Summarize the results concisely.

Task: ${state.task}

Steps completed:
${stepSummaries}

Provide a brief summary of what was accomplished and any issues encountered.`
    ),
  ]);

  const resultText =
    typeof response.content === "string"
      ? response.content
      : JSON.stringify(response.content);

  return {
    result: resultText,
    messages: [new AIMessage(resultText)],
  };
}

export function createPlanAgent() {
  const graph = new StateGraph(PlanState)
    .addNode("planner", plannerNode)
    .addNode("executor", executorNode)
    .addNode("reviewer", reviewerNode)
    .addEdge("__start__", "planner")
    .addEdge("planner", "executor")
    .addConditionalEdges("executor", shouldContinueExecuting)
    .addEdge("reviewer", "__end__");

  return graph.compile();
}
