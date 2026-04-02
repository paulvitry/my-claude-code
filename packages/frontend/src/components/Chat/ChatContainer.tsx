import { useAgentChat } from "../../hooks/useAgentChat";
import { MessageList } from "./MessageList";
import { InputBar } from "./InputBar";

export function ChatContainer() {
  const { messages, isStreaming, sendMessage, stopStreaming } = useAgentChat();

  return (
    <div className="flex h-screen flex-col bg-white dark:bg-gray-900">
      <header className="border-b border-gray-200 dark:border-gray-700 px-4 py-3">
        <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
          Mini Claude Code
        </h1>
      </header>
      <MessageList messages={messages} />
      <InputBar
        onSend={sendMessage}
        onStop={stopStreaming}
        isStreaming={isStreaming}
      />
    </div>
  );
}
