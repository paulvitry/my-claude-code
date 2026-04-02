import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { HumanMessage } from "@langchain/core/messages";
import { createPlanAgent } from "../graph/plan-agent.js";

export const spawnAgentTool = tool(
  async ({ task, agentType }) => {
    try {
      if (agentType === "plan") {
        const planAgent = createPlanAgent();
        const result = await planAgent.invoke({
          task,
          messages: [new HumanMessage(task)],
        });

        const plan = result.plan;
        const stepsSummary = plan?.steps
          .map(
            (s: any) =>
              `[${s.status}] ${s.description}${s.result ? `\n    Result: ${s.result.slice(0, 300)}` : ""}`
          )
          .join("\n");

        return `Plan Agent completed.\n\nPlan: ${plan?.summary}\n\nSteps:\n${stepsSummary}\n\nFinal Result:\n${result.result}`;
      }

      return `Unknown agent type: ${agentType}`;
    } catch (err: any) {
      return `Error running sub-agent: ${err.message}`;
    }
  },
  {
    name: "spawn_agent",
    description:
      'Spawn a sub-agent to handle a complex task. Use agentType "plan" for multi-step tasks that need planning and execution.',
    schema: z.object({
      task: z.string().describe("Description of the task for the sub-agent"),
      agentType: z
        .enum(["plan"])
        .describe('Type of agent to spawn. Currently only "plan" is supported.'),
    }),
  }
);
