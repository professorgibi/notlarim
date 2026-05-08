import { useState, useRef, useEffect, useCallback } from "react";
import { Menu, X, Sparkles, GraduationCap, MessageSquare, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChatMessage } from "@/components/chat/ChatMessage";
import { ChatInput } from "@/components/chat/ChatInput";
import { SubjectSelector } from "@/components/chat/SubjectSelector";
import { useAuth } from "@/hooks/useAuth";
import { trpc } from "@/providers/trpc";

interface ChatMessageType {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export default function Home() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessageType[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);
  const [hasStartedChat, setHasStartedChat] = useState(false);
  const [conversationId, setConversationId] = useState<number | undefined>();
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const { data: conversations } = trpc.chat.listConversations.useQuery();

  const scrollToBottom = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading, scrollToBottom]);

  const handleSendMessage = async (content: string) => {
    if (isLoading) return;

    const userMessage: ChatMessageType = {
      id: Date.now().toString(),
      role: "user",
      content,
    };

    setMessages((prev) => [...prev, userMessage]);
    setIsLoading(true);
    setHasStartedChat(true);

    const assistantMessage: ChatMessageType = {
      id: (Date.now() + 1).toString(),
      role: "assistant",
      content: "",
    };
    setMessages((prev) => [...prev, assistantMessage]);

    try {
      abortRef.current = new AbortController();

      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: content,
          conversationId,
          history: messages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
        signal: abortRef.current.signal,
      });

      const newConvId = response.headers.get("X-Conversation-Id");
      if (newConvId) {
        setConversationId(Number(newConvId));
      }

      if (!response.body) {
        throw new Error("No response body");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullContent = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n");

        for (const line of lines) {
          if (line.startsWith("0:")) {
            try {
              const textContent = JSON.parse(line.slice(2));
              if (typeof textContent === "string") {
                fullContent += textContent;
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantMessage.id
                      ? { ...msg, content: fullContent }
                      : msg
                  )
                );
              }
            } catch {
              // skip invalid JSON
            }
          }
        }
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessage.id
              ? {
                  ...msg,
                  content:
                    "Üzgünüm, bir hata oluştu. Lütfen tekrar deneyin.",
                }
              : msg
          )
        );
      }
    } finally {
      setIsLoading(false);
      abortRef.current = null;
    }
  };

  const handleNewChat = () => {
    setMessages([]);
    setHasStartedChat(false);
    setConversationId(undefined);
    if (abortRef.current) {
      abortRef.current.abort();
    }
  };

  const handleSelectTopic = (topic: string) => {
    handleSendMessage(`${topic} konusunu anlatır mısın?`);
  };

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-slate-950">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-700 transform transition-transform duration-300 ease-in-out lg:relative lg:translate-x-0 ${
          showSidebar ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex flex-col h-full">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-6 h-6 text-amber-500" />
              <h1 className="font-bold text-slate-800 dark:text-slate-100 text-lg">
                Maarif AI
              </h1>
            </div>
            <button
              onClick={() => setShowSidebar(false)}
              className="lg:hidden p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5 text-slate-600 dark:text-slate-400" />
            </button>
          </div>

          <div className="p-3">
            <Button
              onClick={handleNewChat}
              className="w-full bg-amber-500 hover:bg-amber-600 text-white gap-2"
            >
              <Plus className="w-4 h-4" />
              Yeni Konuşma
            </Button>
          </div>

          <ScrollArea className="flex-1">
            <div className="px-3 py-2">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-2 mb-2">
                Konuşmalar
              </h3>
              {conversations && conversations.length > 0 ? (
                <div className="space-y-1">
                  {conversations.map((conv) => (
                    <button
                      key={conv.id}
                      onClick={() => {
                        // Load conversation
                      }}
                      className="w-full text-left px-3 py-2 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-2"
                    >
                      <MessageSquare className="w-4 h-4 flex-shrink-0" />
                      <span className="truncate">{conv.title}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 dark:text-slate-500 px-2">
                  Henüz konuşma yok
                </p>
              )}
            </div>
          </ScrollArea>

          {user && (
            <div className="p-4 border-t border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-900 flex items-center justify-center text-emerald-600 dark:text-emerald-400 text-sm font-medium">
                  {user.name?.[0] || "U"}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
                    {user.name || "Kullanıcı"}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {user.email || ""}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Overlay for mobile sidebar */}
      {showSidebar && (
        <div
          className="fixed inset-0 bg-black/30 z-40 lg:hidden"
          onClick={() => setShowSidebar(false)}
        />
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowSidebar(true)}
              className="lg:hidden p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5 text-slate-600 dark:text-slate-400" />
            </button>
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-500" />
              <div>
                <h2 className="font-semibold text-slate-800 dark:text-slate-100 text-sm">
                  {hasStartedChat
                    ? "Konuşma"
                    : "Merhaba, ben Maarif AI!"}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {hasStartedChat
                    ? "Sorularını yanıtlamaya hazırım"
                    : "Hangi konuda yardımcı olabilirim?"}
                </p>
              </div>
            </div>
          </div>
          {!user && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => (window.location.href = "/login")}
              className="text-xs"
            >
              Giriş Yap
            </Button>
          )}
        </header>

        {/* Chat Area */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto">
          {!hasStartedChat ? (
            <div className="flex flex-col items-center justify-center min-h-full p-4">
              <div className="text-center mb-6">
                <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-900 flex items-center justify-center mx-auto mb-4">
                  <GraduationCap className="w-8 h-8 text-amber-500" />
                </div>
                <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mb-2">
                  Maarif AI'ya Hoş Geldin!
                </h2>
                <p className="text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Türkiye Yüzyılı Maarif Modeli müfredatına uygun, lise
                  öğrencilerine özel yapay zeka destekli dijital öğretmen
                  asistanın.
                </p>
              </div>

              <div className="w-full max-w-4xl mb-6">
                <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3 px-4">
                  Bir konu seç veya soru sor
                </h3>
                <SubjectSelector onSelectTopic={handleSelectTopic} />
              </div>
            </div>
          ) : (
            <div className="max-w-4xl mx-auto">
              {messages.map((msg) => (
                <ChatMessage
                  key={msg.id}
                  role={msg.role}
                  content={msg.content}
                  isStreaming={isLoading && msg.role === "assistant" && !msg.content}
                />
              ))}
            </div>
          )}
        </div>

        {/* Input Area */}
        <ChatInput onSend={handleSendMessage} isLoading={isLoading} />
      </main>
    </div>
  );
}
