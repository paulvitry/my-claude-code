export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolCall[];
}

export interface ToolCall {
  name: string;
  args: Record<string, any>;
  result?: string;
  status: "running" | "done" | "error";
}

export interface SSEEvent {
  event: string;
  data: string;
}
