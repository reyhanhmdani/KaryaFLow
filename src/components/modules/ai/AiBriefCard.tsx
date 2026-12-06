"use client";

import React, { useState, useTransition } from "react";
import { Sparkles, Loader2, RefreshCw, Lightbulb, AlertCircle } from "lucide-react";
import { generateExecutiveBriefAction } from "@/actions/ai.actions";
import { ExecutiveBriefResult } from "@/services/ai.service";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";

interface AiBriefCardProps {
  role: string;
}

export function AiBriefCard({ role }: AiBriefCardProps) {
  const [brief, setBrief] = useState<ExecutiveBriefResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleGenerate = () => {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await generateExecutiveBriefAction();
      if (!res.success) {
        setErrorMsg(res.error);
      } else {
        setBrief(res.data);
      }
    });
  };

  return (
    <Card className="border-[#E2DED3] bg-white">
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#1B1C1E] text-[#F7C331] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <CardTitle>
                  {role === "EXECUTIVE" ? "AI Executive Brief" : "AI HR Operational Brief"}
                </CardTitle>
                {brief && (
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                      brief.source === "gemini_live"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-amber-50 text-amber-800 border-amber-200"
                    }`}
                  >
                    {brief.source === "gemini_live" ? "Gemini AI Live" : "Mode Preview"}
                  </span>
                )}
              </div>
              <CardDescription>
                Ringkasan otomatis kondisi absensi, antrean cuti, payroll, &amp; prioritas tindakan
              </CardDescription>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={isPending}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1B1C1E] hover:bg-[#2C2D30] text-[#F7C331] text-xs font-semibold transition-all cursor-pointer disabled:opacity-60 self-start sm:self-auto shrink-0"
          >
            {isPending ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Menganalisis...</span>
              </>
            ) : brief ? (
              <>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Perbarui Analisis</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Analisis AI Sekarang</span>
              </>
            )}
          </button>
        </div>
      </CardHeader>

      {(brief || errorMsg) && (
        <CardContent className="space-y-3">
          {errorMsg && (
            <div className="flex items-center gap-2 p-3 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {brief && (
            <div className="space-y-3">
              <p className="text-xs sm:text-sm text-[#1B1C1E] font-medium leading-relaxed">
                {brief.summary}
              </p>

              <ul className="space-y-1.5">
                {brief.highlights.map((item, idx) => (
                  <li
                    key={idx}
                    className="text-xs text-[#4E5058] flex items-start gap-2 bg-[#FAF8F4] border border-[#E2DED3]/80 rounded-xl px-3 py-2"
                  >
                    <span className="font-mono font-bold text-[#C88E0B] shrink-0">
                      0{idx + 1}
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-[#1B1C1E]">
                <Lightbulb className="w-4 h-4 text-[#C88E0B] shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Rekomendasi Prioritas: </span>
                  <span className="text-[#4E5058]">{brief.recommendedAction}</span>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
