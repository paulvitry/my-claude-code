import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";

interface Props {
  filePath: string;
  content: string;
  startLine?: number;
}

function getLanguage(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "jsx",
    py: "python",
    rs: "rust",
    go: "go",
    json: "json",
    md: "markdown",
    css: "css",
    html: "html",
    yaml: "yaml",
    yml: "yaml",
    sh: "bash",
    bash: "bash",
  };
  return map[ext] || "text";
}

export function FileViewer({ filePath, content, startLine = 1 }: Props) {
  return (
    <div className="my-2 rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700">
      <div className="bg-gray-100 dark:bg-gray-800 px-3 py-1 text-xs text-gray-500 font-mono">
        {filePath}
      </div>
      <SyntaxHighlighter
        language={getLanguage(filePath)}
        style={oneDark}
        showLineNumbers
        startingLineNumber={startLine}
        customStyle={{ margin: 0, fontSize: "0.8rem" }}
      >
        {content}
      </SyntaxHighlighter>
    </div>
  );
}
