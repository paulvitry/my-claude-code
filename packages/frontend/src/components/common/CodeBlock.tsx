import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { CopyButton } from "./CopyButton";
import { useToast } from "../../context/ToastContext";

interface Props {
  code: string;
  language?: string;
  showLineNumbers?: boolean;
  startingLineNumber?: number;
  className?: string;
  customStyle?: React.CSSProperties;
}

export function CodeBlock({
  code,
  language = "text",
  showLineNumbers = false,
  startingLineNumber = 1,
  className = "",
  customStyle = {}
}: Props) {
  const { showToast } = useToast();

  const handleCopySuccess = () => {
    showToast("Code copied to clipboard!", "success");
  };

  const handleCopyError = () => {
    showToast("Failed to copy code to clipboard", "error");
  };

  return (
    <div className={`relative group ${className}`}>
      {code.trim() && (
        <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
          <CopyButton 
            text={code} 
            onCopySuccess={handleCopySuccess}
            onCopyError={handleCopyError}
          />
        </div>
      )}
      <SyntaxHighlighter
        language={language}
        style={oneDark}
        showLineNumbers={showLineNumbers}
        startingLineNumber={startingLineNumber}
        customStyle={customStyle}
        PreTag="div"
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}