interface Props {
  diff: string;
}

export function FileDiff({ diff }: Props) {
  const lines = diff.split("\n");

  return (
    <div className="my-2 rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 text-sm font-mono">
      <div className="bg-gray-100 dark:bg-gray-800 px-3 py-1 text-xs text-gray-500">
        File Changes
      </div>
      <div className="bg-white dark:bg-gray-900">
        {lines.map((line, i) => {
          let bgClass = "";
          let textClass = "text-gray-700 dark:text-gray-300";

          if (line.startsWith("+") && !line.startsWith("+++")) {
            bgClass = "bg-green-50 dark:bg-green-950";
            textClass = "text-green-700 dark:text-green-300";
          } else if (line.startsWith("-") && !line.startsWith("---")) {
            bgClass = "bg-red-50 dark:bg-red-950";
            textClass = "text-red-700 dark:text-red-300";
          } else if (line.startsWith("@@")) {
            bgClass = "bg-blue-50 dark:bg-blue-950";
            textClass = "text-blue-600 dark:text-blue-400";
          }

          return (
            <div
              key={i}
              className={`px-3 py-0.5 whitespace-pre-wrap ${bgClass} ${textClass}`}
            >
              {line}
            </div>
          );
        })}
      </div>
    </div>
  );
}
