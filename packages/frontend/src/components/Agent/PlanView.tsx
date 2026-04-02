import { CheckCircle2, Circle, Loader2, XCircle } from "lucide-react";

export interface PlanStep {
  id: string;
  description: string;
  status: "pending" | "in_progress" | "done" | "failed";
  result?: string;
}

interface Props {
  steps: PlanStep[];
  summary?: string;
}

const statusIcons = {
  pending: <Circle className="h-4 w-4 text-gray-400" />,
  in_progress: <Loader2 className="h-4 w-4 animate-spin text-blue-500" />,
  done: <CheckCircle2 className="h-4 w-4 text-green-500" />,
  failed: <XCircle className="h-4 w-4 text-red-500" />,
};

export function PlanView({ steps, summary }: Props) {
  return (
    <div className="my-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-3">
      {summary && (
        <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
          {summary}
        </div>
      )}
      <ul className="space-y-1">
        {steps.map((step) => (
          <li key={step.id} className="flex items-start gap-2 text-sm">
            <span className="mt-0.5">{statusIcons[step.status]}</span>
            <span
              className={
                step.status === "done"
                  ? "text-gray-500 line-through"
                  : "text-gray-800 dark:text-gray-200"
              }
            >
              {step.description}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
