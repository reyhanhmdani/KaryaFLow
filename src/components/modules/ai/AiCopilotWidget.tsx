"use client";

import React, { useState, useTransition } from "react";
import { Sparkles, X, Send, Loader2, ShieldCheck } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { askHrCopilotAction } from "@/actions/ai.actions";
import { Role } from "@/generated/prisma/client";

interface AiCopilotWidgetProps {
  role: Role;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  source?: "gemini_live" | "preview_fallback";
}

export function AiCopilotWidget({ role }: AiCopilotWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isPending, startTransition] = useTransition();

  const quickPrompts =
    role === "EMPLOYEE"
      ? [
          "Sisa kuota cuti saya berapa?",
          "Bagaimana slip gaji terakhir saya?",
          "Rekap presensi & telat saya bulan ini",
        ]
      : [
          "Berapa antrean cuti yang masih pending?",
          "Ringkasan payroll & pencairan bulan ini",
          "Bagaimana kedisiplinan & KPI tim saat ini?",
        ];

  const handleSend = (textToSend?: string) => {
    const query = (textToSend ?? input).trim();
    if (query.length < 2 || isPending) return;

    const nextHistory = [...messages, { role: "user" as const, content: query }];
    setMessages(nextHistory);
    if (!textToSend) setInput("");

    startTransition(async () => {
      const res = await askHrCopilotAction({
        message: query,
        history: messages.map((m) => ({ role: m.role, content: m.content })),
      });

      if (!res.success) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: res.error },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: res.data.reply,
            source: res.data.source,
          },
        ]);
      }
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSend();
  };

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="mb-3 w-[calc(100vw-2rem)] sm:w-[390px] bg-white border border-[#E2DED3] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[75dvh]"
          >
            {/* Header */}
            <div className="px-4 py-3 bg-[#1B1C1E] text-[#F6F4EE] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-[#F7C331] text-[#1B1C1E] flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-display font-bold tracking-tight">
                    KaryaFlow Copilot
                  </p>
                  <p className="text-[10px] text-[#A6A8B1] flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                    <span>Akses Terproteksi ({role})</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Tutup KaryaFlow Copilot"
                className="p-1.5 rounded-lg text-[#A6A8B1] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FAF8F4] min-h-[220px]">
              {messages.length === 0 ? (
                <div className="space-y-3">
                  <p className="text-xs text-[#4E5058] leading-relaxed">
                    Tanyakan ringkasan presensi, sisa cuti, slip gaji, atau operasional HR sesuai hak akses akun Anda.
                  </p>
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#73757D]">
                      Pertanyaan Cepat
                    </p>
                    {quickPrompts.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleSend(q)}
                        className="w-full text-left text-xs px-3 py-2 rounded-xl bg-white border border-[#E2DED3] hover:border-[#1B1C1E] text-[#1B1C1E] transition-colors cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex ${
                      m.role === "user" ? "justify-end" : "justify-start"
                    }`}
                  >
                    <div
                      data-testid={
                        m.role === "assistant" ? "copilot-assistant-reply" : undefined
                      }
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        m.role === "user"
                          ? "bg-[#1B1C1E] text-[#F6F4EE]"
                          : "bg-white border border-[#E2DED3] text-[#1B1C1E]"
                      }`}
                    >
                      <p className="whitespace-pre-line">{m.content}</p>
                    </div>
                  </div>
                ))
              )}

              {isPending && (
                <div className="flex justify-start">
                  <div className="bg-white border border-[#E2DED3] rounded-2xl px-3.5 py-2.5 text-xs text-[#73757D] flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C88E0B]" />
                    <span>Memeriksa data akun...</span>
                  </div>
                </div>
              )}
            </div>

            {/* Input Form */}
            <form
              onSubmit={handleSubmit}
              className="p-3 bg-white border-t border-[#E2DED3] flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Tanya seputar data HR Anda..."
                disabled={isPending}
                className="flex-1 px-3 py-2 text-xs bg-[#FAF8F4] border border-[#E2DED3] rounded-xl text-[#1B1C1E] focus:outline-none focus:border-[#1B1C1E]"
              />
              <button
                type="submit"
                disabled={isPending || input.trim().length < 2}
                aria-label="Kirim pertanyaan AI"
                className="p-2 rounded-xl bg-[#F7C331] hover:bg-[#EAB31C] text-[#1B1C1E] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Toggle Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label="Buka KaryaFlow Copilot"
        className="ml-auto flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#1B1C1E] hover:bg-[#2C2D30] text-[#F6F4EE] border border-white/10 shadow-lg transition-all cursor-pointer"
      >
        <Sparkles className="w-4 h-4 text-[#F7C331]" />
        <span className="text-xs font-semibold">Tanya AI</span>
      </button>
    </div>
  );
}
