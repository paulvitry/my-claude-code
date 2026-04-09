import { CodeBlock } from "../common/CodeBlock";

interface Props {
  filePath: string;
  content: string;
  startLine?: number;
}

function getLanguage(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  const fileName = filePath.split("/").pop()?.toLowerCase() || "";
  
  // Handle specific file names
  const fileNameMap: Record<string, string> = {
    ".gitignore": "gitignore",
    ".env": "bash", // Environment files use shell-like syntax
    ".env.local": "bash",
    ".env.development": "bash",
    ".env.production": "bash",
    ".env.test": "bash",
    "dockerfile": "dockerfile",
    "makefile": "makefile",
    ".bashrc": "bash",
    ".zshrc": "bash",
    ".profile": "bash",
  };
  
  // Check file name first
  if (fileNameMap[fileName]) {
    return fileNameMap[fileName];
  }
  
  // Then check extension
  const extensionMap: Record<string, string> = {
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
    zsh: "bash",
    fish: "bash",
    env: "bash", // .env files
    toml: "toml",
    ini: "ini",
    conf: "apache", // Generic config files
    config: "apache",
    cfg: "ini",
    properties: "properties",
    xml: "xml",
    sql: "sql",
    dockerfile: "dockerfile",
  };
  
  return extensionMap[ext] || "text";
}

export function FileViewer({ filePath, content, startLine = 1 }: Props) {
  return (
    <div className="my-2 rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700">
      <div className="bg-gray-100 dark:bg-gray-800 px-3 py-1 text-xs text-gray-500 font-mono">
        {filePath}
      </div>
      <CodeBlock
        code={content}
        language={getLanguage(filePath)}
        showLineNumbers
        startingLineNumber={startLine}
        customStyle={{ margin: 0, fontSize: "0.8rem" }}
      />
    </div>
  );
}
