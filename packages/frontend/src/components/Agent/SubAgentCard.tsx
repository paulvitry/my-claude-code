import { Bot, Loader2, CheckCircle2 } from "lucide-react";

interface Props {
  agentType: string;
  task: string;
  status: "running" | "done";
}

export function SubAgentCard({ agentType, task, status }: Props) {
  return (
    <div className="my-2 flex items-center gap-2 rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950 px-3 py-2 text-sm">
      <Bot className="h-4 w-4 text-blue-500" />
      <span className="font-medium capitalize">{agentType} Agent</span>
      <span className="text-gray-500 truncate flex-1">{task}</span>
      {status === "running" ? (
        <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
      ) : (
        <CheckCircle2 className="h-4 w-4 text-green-500" />
      )}
    </div>
  );
}
