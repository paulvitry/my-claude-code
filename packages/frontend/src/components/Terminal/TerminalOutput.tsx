interface Props {
  command: string;
  output: string;
}

export function TerminalOutput({ command, output }: Props) {
  return (
    <div className="my-2 rounded-lg bg-gray-950 text-gray-100 text-sm font-mono overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 bg-gray-800 text-gray-400 text-xs">
        <span className="text-green-400">$</span>
        <span>{command}</span>
      </div>
      <pre className="p-3 overflow-x-auto max-h-80 overflow-y-auto whitespace-pre-wrap">
        {output}
      </pre>
    </div>
  );
}
