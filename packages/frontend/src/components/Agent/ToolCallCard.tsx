import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, CheckCircle2 } from "lucide-react";
import { ToolCall } from "../../lib/types";

interface Props {
  toolCall: ToolCall;
}

export function ToolCallCard({ toolCall }: Props) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="my-2 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-800"
      >
        {toolCall.status === "running" ? (
          <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
        ) : (
          <CheckCircle2 className="h-4 w-4 text-green-500" />
        )}
        <span className="font-mono font-medium">{toolCall.name}</span>
        <span className="ml-auto">
          {expanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </span>
      </button>
      {expanded && (
        <div className="border-t border-gray-200 dark:border-gray-700 px-3 py-2">
          <div className="mb-2">
            <div className="text-xs font-semibold text-gray-500 uppercase mb-1">
              Arguments
            </div>
            <pre className="text-xs bg-gray-50 dark:bg-gray-800 p-2 rounded overflow-x-auto">
              {JSON.stringify(toolCall.args, null, 2)}
            </pre>
          </div>
          {toolCall.result && (
            <div>
              <div className="text-xs font-semibold text-gray-500 uppercase mb-1">
                Result
              </div>
              <pre className="text-xs bg-gray-50 dark:bg-gray-800 p-2 rounded overflow-x-auto max-h-60 overflow-y-auto">
                {toolCall.result}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
