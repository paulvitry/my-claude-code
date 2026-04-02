import { SSEStreamingApi } from "hono/streaming";
import { IterableReadableStream } from "@langchain/core/utils/stream";

interface SSEEvent {
  event: string;
  data: Record<string, any>;
}

export async function streamAgentEvents(
  stream: SSEStreamingApi,
  eventStream: IterableReadableStream<any>
) {
  try {
    for await (const event of eventStream) {
      const sseEvent = mapEvent(event);
      if (sseEvent) {
        await stream.writeSSE({
          event: sseEvent.event,
          data: JSON.stringify(sseEvent.data),
        });
      }
    }
    await stream.writeSSE({
      event: "done",
      data: JSON.stringify({}),
    });
  } catch (error: any) {
    await stream.writeSSE({
      event: "error",
      data: JSON.stringify({ message: error.message }),
    });
  }
}

function mapEvent(event: any): SSEEvent | null {
  const { event: eventType, data, name } = event;

  switch (eventType) {
    case "on_chat_model_stream": {
      const content = data?.chunk?.content;
      if (content && typeof content === "string" && content.length > 0) {
        return { event: "token", data: { content } };
      }
      // Handle array content (Anthropic format)
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === "text" && block.text) {
            return { event: "token", data: { content: block.text } };
          }
        }
      }
      return null;
    }

    case "on_tool_start": {
      return {
        event: "tool_call",
        data: {
          name: name,
          args: data?.input || {},
        },
      };
    }

    case "on_tool_end": {
      return {
        event: "tool_result",
        data: {
          name: name,
          output: data?.output?.content || data?.output || "",
        },
      };
    }

    default:
      return null;
  }
}
