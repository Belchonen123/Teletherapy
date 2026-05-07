"use client";

import { Bot, Loader2, MessageCircle, Send, X } from "lucide-react";
import { FormEvent, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  content: string;
};

declare global {
  interface Window {
    posthog?: {
      capture: (
        eventName: string,
        properties?: Record<string, unknown>,
      ) => void;
    };
  }
}

const starterMessages: ChatMessage[] = [
  {
    id: "welcome",
    role: "assistant",
    content:
      "Hi, I'm Ava. I can explain Teletherapy, answer questions for clinic owners or therapists, and help you decide whether a demo makes sense.",
  },
];

const suggestedQuestions = [
  "How is this different?",
  "Do you work for Medicaid clinics?",
  "Can I book a demo?",
];

export function SiteChatbot() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(starterMessages);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const apiMessages = useMemo(
    () =>
      messages
        .filter((message) => message.id !== "welcome")
        .map(({ role, content }) => ({ role, content })),
    [messages],
  );

  function openChat() {
    setIsOpen(true);
    window.posthog?.capture("site_chat_opened");
    window.setTimeout(() => inputRef.current?.focus(), 60);
  }

  async function sendMessage(messageText: string) {
    const trimmed = messageText.trim();

    if (!trimmed || isSending) {
      return;
    }

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
    };

    setInput("");
    setError(null);
    setIsSending(true);
    setMessages((current) => [...current, userMessage]);
    window.posthog?.capture("site_chat_question_sent", {
      questionLength: trimmed.length,
    });

    try {
      const response = await fetch("/api/site-chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messages: [...apiMessages, { role: "user", content: trimmed }],
        }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof result.error === "string"
            ? result.error
            : "I could not answer that right now.",
        );
      }

      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: result.reply,
        },
      ]);
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "I could not answer that right now.",
      );
    } finally {
      setIsSending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(input);
  }

  return (
    <div className="fixed bottom-20 right-4 z-50 flex max-w-[calc(100vw-2rem)] flex-col items-end sm:bottom-6 sm:right-6">
      {isOpen ? (
        <section
          className="mb-3 flex h-[min(620px,calc(100vh-7rem))] w-[min(390px,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-2xl"
          aria-label="Teletherapy site guide"
        >
          <header className="flex items-center justify-between border-b border-border bg-background px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <Bot className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">
                  Ava
                </h2>
                <p className="truncate text-xs text-muted-foreground">
                  Ask about fit, features, or demos
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close chat"
              onClick={() => setIsOpen(false)}
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {messages.map((message) => (
              <div
                key={message.id}
                className={cn(
                  "flex",
                  message.role === "user" ? "justify-end" : "justify-start",
                )}
              >
                <div
                  className={cn(
                    "max-w-[86%] rounded-lg px-3 py-2 text-sm leading-6",
                    message.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-background text-foreground",
                  )}
                >
                  {message.content}
                </div>
              </div>
            ))}

            {isSending ? (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Thinking...
                </div>
              </div>
            ) : null}
          </div>

          <div className="border-t border-border bg-background p-3">
            {messages.length === 1 ? (
              <div className="mb-3 flex flex-wrap gap-2">
                {suggestedQuestions.map((question) => (
                  <button
                    key={question}
                    type="button"
                    className="rounded-md border border-border bg-card px-2.5 py-1.5 text-left text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    onClick={() => void sendMessage(question)}
                  >
                    {question}
                  </button>
                ))}
              </div>
            ) : null}

            {error ? (
              <p className="mb-2 text-xs text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <form className="flex items-center gap-2" onSubmit={handleSubmit}>
              <label className="sr-only" htmlFor="site-chat-message">
                Ask Teletherapy guide
              </label>
              <input
                ref={inputRef}
                id="site-chat-message"
                className="h-10 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm outline-none transition placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Ask Ava about Teletherapy..."
                maxLength={1200}
                disabled={isSending}
              />
              <Button
                type="submit"
                size="icon-lg"
                aria-label="Send message"
                disabled={isSending || input.trim().length === 0}
              >
                {isSending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="size-4" aria-hidden="true" />
                )}
              </Button>
            </form>
          </div>
        </section>
      ) : null}

      <Button
        type="button"
        size="lg"
        className="h-12 rounded-full px-4 shadow-xl"
        onClick={openChat}
        aria-expanded={isOpen}
        aria-controls="site-chat-message"
      >
        <MessageCircle className="size-4" aria-hidden="true" />
        Ask about the platform
      </Button>
    </div>
  );
}
