import { useState, useCallback, useRef, useEffect } from "react";
import { Message, ToolCall } from "../lib/types";
import { readSSEStream } from "../lib/sse-client";

let messageIdCounter = 0;
function nextId() {
  return `msg-${++messageIdCounter}`;
}

export function useAgentChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Abort any in-flight request when the component unmounts.
  // This makes the hook safe under React StrictMode, which intentionally
  // unmounts and remounts every component in development to surface missing cleanups.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const sendMessage = useCallback(
    async (content: string) => {
      const userMessage: Message = {
        id: nextId(),
        role: "user",
        content,
      };

      const assistantMessage: Message = {
        id: nextId(),
        role: "assistant",
        content: "",
        toolCalls: [],
      };

      setMessages((prev) => [...prev, userMessage, assistantMessage]);
      setIsStreaming(true);

      const abortController = new AbortController();
      abortRef.current = abortController;

      try {
        const allMessages = [...messages, userMessage].map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: allMessages }),
          signal: abortController.signal,
        });

        if (!response.ok) {
          throw new Error(`HTTP error: ${response.status}`);
        }

        for await (const event of readSSEStream(response)) {
          switch (event.event) {
            case "token": {
              const { content } = JSON.parse(event.data);
              setMessages((prev) => {
                const updated = [...prev];
                const last = updated[updated.length - 1];
                if (last.role === "assistant") {
                  last.content += content;
                }
                return updated;
              });
              break;
            }

            case "tool_call": {
              const { name, args } = JSON.parse(event.data);
              const toolCall: ToolCall = {
                name,
                args,
                status: "running",
              };
              setMessages((prev) => {
                const updated = [...prev];
                const last = updated[updated.length - 1];
                if (last.role === "assistant") {
                  last.toolCalls = [...(last.toolCalls || []), toolCall];
                }
                return updated;
              });
              break;
            }

            case "tool_result": {
              const { name, output } = JSON.parse(event.data);
              setMessages((prev) => {
                const updated = [...prev];
                const last = updated[updated.length - 1];
                if (last.role === "assistant" && last.toolCalls) {
                  const tc = [...last.toolCalls];
                  const idx = tc.findLastIndex(
                    (t) => t.name === name && t.status === "running"
                  );
                  if (idx !== -1) {
                    tc[idx] = {
                      ...tc[idx],
                      result:
                        typeof output === "string"
                          ? output
                          : JSON.stringify(output),
                      status: "done",
                    };
                    last.toolCalls = tc;
                  }
                }
                return updated;
              });
              break;
            }

            case "error": {
              const { message } = JSON.parse(event.data);
              setMessages((prev) => {
                const updated = [...prev];
                const last = updated[updated.length - 1];
                if (last.role === "assistant") {
                  last.content += `\n\n**Error:** ${message}`;
                }
                return updated;
              });
              break;
            }

            case "done":
              break;
          }
        }
      } catch (error: any) {
        if (error.name !== "AbortError") {
          setMessages((prev) => {
            const updated = [...prev];
            const last = updated[updated.length - 1];
            if (last.role === "assistant") {
              last.content = `Error: ${error.message}`;
            }
            return updated;
          });
        }
      } finally {
        setIsStreaming(false);
        abortRef.current = null;
      }
    },
    [messages]
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return { messages, isStreaming, sendMessage, stopStreaming };
}
