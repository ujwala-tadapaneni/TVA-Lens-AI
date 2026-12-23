"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bot,
  RotateCcw,
  Send,
  Sparkles,
  User,
  X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { terraApi } from "@/lib/api";
import { SUGGESTED_AI_PROMPTS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useTerraStore } from "@/store/useTerraStore";

export function AiAssistant() {
  const chatOpen = useTerraStore((s) => s.chatOpen);
  const setChatOpen = useTerraStore((s) => s.setChatOpen);
  const chatMessages = useTerraStore((s) => s.chatMessages);
  const addChatMessage = useTerraStore((s) => s.addChatMessage);
  const resetChat = useTerraStore((s) => s.resetChat);
  const results = useTerraStore((s) => s.results);

  const [inputValue, setInputValue] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const msgCounterRef = useRef(0);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [chatMessages, isTyping, chatOpen]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isTyping) return;

    msgCounterRef.current += 1;
    const userSeq = msgCounterRef.current;

    addChatMessage({
      id: `user-${userSeq}`,
      role: "user",
      content: trimmed,
      timestamp: new Date().toISOString(),
    });
    setInputValue("");
    setIsTyping(true);

    try {
      const response = await terraApi.chat(trimmed, results);
      msgCounterRef.current += 1;
      addChatMessage({
        id: `assistant-${msgCounterRef.current}`,
        role: "assistant",
        content: response.reply,
        timestamp: new Date().toISOString(),
        suggestedFollowUps: response.followUps,
      });
    } catch (err) {
      msgCounterRef.current += 1;
      const detail = err instanceof Error ? err.message : "Please retry in a moment.";
      addChatMessage({
        id: `assistant-err-${msgCounterRef.current}`,
        role: "assistant",
        content: `Unable to reach the geospatial reasoning endpoint: ${detail}`,
        timestamp: new Date().toISOString(),
      });
    } finally {
      setIsTyping(false);
    }
  };

  const latestAssistant = [...chatMessages]
    .reverse()
    .find((m) => m.role === "assistant");
  const activePrompts =
    latestAssistant?.suggestedFollowUps ?? SUGGESTED_AI_PROMPTS;

  return (
    <div className="no-print fixed right-4 bottom-4 z-50 sm:right-6 sm:bottom-6">
      <AnimatePresence>
        {chatOpen && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="glass-panel mb-3 flex h-[520px] w-[calc(100vw-2rem)] max-w-[400px] flex-col overflow-hidden rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#203047] bg-[#0B1220]/95 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg border border-[#00E5A0]/40 bg-[#00E5A0]/15 text-[#00E5A0]">
                  <Sparkles className="size-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    TVA Lens AI Copilot
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {results.location.name} • {results.startYear}–{results.endYear}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={resetChat}
                  title="Reset conversation"
                  className="text-slate-400 hover:bg-[#111C2E] hover:text-white"
                >
                  <RotateCcw className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setChatOpen(false)}
                  title="Close assistant"
                  className="text-slate-400 hover:bg-[#111C2E] hover:text-white"
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>

            {/* Messages */}
            <div
              ref={scrollRef}
              className="flex-1 space-y-3 overflow-y-auto px-4 py-3"
            >
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={cn(
                    "flex gap-2.5",
                    msg.role === "user" ? "flex-row-reverse" : "flex-row"
                  )}
                >
                  <div
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-lg border",
                      msg.role === "user"
                        ? "border-[#00C8FF]/40 bg-[#00C8FF]/15 text-[#00C8FF]"
                        : "border-[#00E5A0]/35 bg-[#00E5A0]/12 text-[#00E5A0]"
                    )}
                  >
                    {msg.role === "user" ? (
                      <User className="size-3.5" />
                    ) : (
                      <Bot className="size-3.5" />
                    )}
                  </div>
                  <div
                    className={cn(
                      "max-w-[82%] rounded-xl px-3 py-2 text-xs leading-relaxed",
                      msg.role === "user"
                        ? "border border-[#00C8FF]/30 bg-[#00C8FF]/12 text-slate-100"
                        : "border border-[#203047] bg-[#111C2E]/90 text-slate-200"
                    )}
                  >
                    <div className="prose prose-invert prose-xs max-w-none [&_code]:rounded [&_code]:bg-[#060B14] [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[#00C8FF] [&_h3]:mb-1.5 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:text-[#00E5A0] [&_li]:my-0.5 [&_p]:my-1 [&_strong]:text-white [&_ul]:my-1 [&_ul]:pl-4">
                      <ReactMarkdown>{msg.content}</ReactMarkdown>
                    </div>
                  </div>
                </div>
              ))}

              {isTyping && (
                <div className="flex items-center gap-2.5">
                  <div className="flex size-7 items-center justify-center rounded-lg border border-[#00E5A0]/35 bg-[#00E5A0]/12 text-[#00E5A0]">
                    <Bot className="size-3.5" />
                  </div>
                  <div className="flex items-center gap-1.5 rounded-xl border border-[#203047] bg-[#111C2E] px-3 py-2.5">
                    <span className="size-1.5 rounded-full bg-[#00E5A0] animate-bounce [animation-delay:-0.3s]" />
                    <span className="size-1.5 rounded-full bg-[#00E5A0] animate-bounce [animation-delay:-0.15s]" />
                    <span className="size-1.5 rounded-full bg-[#00E5A0] animate-bounce" />
                  </div>
                </div>
              )}
            </div>

            {/* Suggested Prompts */}
            <div className="flex flex-wrap gap-1.5 border-t border-[#203047]/80 bg-[#060B14]/70 px-3 py-2">
              {activePrompts.slice(0, 2).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="truncate max-w-full rounded-full border border-[#203047] bg-[#111C2E] px-2.5 py-1 text-left text-[11px] text-slate-300 transition-colors hover:border-[#00E5A0]/50 hover:text-[#00E5A0]"
                >
                  {prompt}
                </button>
              ))}
            </div>

            {/* Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(inputValue);
              }}
              className="flex items-center gap-2 border-t border-[#203047] bg-[#0B1220] p-3"
            >
              <Input
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Ask about NDVI, hotspots, or policy..."
                className="h-9 border-[#203047] bg-[#060B14] text-xs text-white placeholder:text-slate-500"
              />
              <Button
                type="submit"
                size="icon"
                disabled={!inputValue.trim() || isTyping}
                className="size-9 shrink-0 bg-[#00E5A0] text-[#060B14] hover:bg-[#00E5A0]/90"
                aria-label="Send message"
              >
                <Send className="size-4" />
              </Button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Toggle Button */}
      <motion.button
        type="button"
        whileHover={{ scale: 1.04 }}
        whileTap={{ scale: 0.96 }}
        onClick={() => setChatOpen(!chatOpen)}
        aria-label="Toggle TVA Lens AI Assistant"
        className="ml-auto flex items-center gap-2.5 rounded-full border border-[#00E5A0]/45 bg-[#0B1220]/95 px-4 py-3 text-sm font-semibold text-white shadow-[0_12px_32px_rgba(0,229,160,0.22)] backdrop-blur-md transition-colors hover:border-[#00E5A0]"
      >
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00E5A0] opacity-75" />
          <span className="relative inline-flex size-2.5 rounded-full bg-[#00E5A0]" />
        </span>
        <Bot className="size-4 text-[#00E5A0]" />
        <span className="hidden sm:inline">AI Copilot</span>
      </motion.button>
    </div>
  );
}
