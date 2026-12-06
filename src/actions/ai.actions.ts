"use server";

import { z } from "zod";
import { requireExecutiveOrHr, requireHrAdmin, requireUser } from "@/lib/auth";
import {
  askHrCopilot,
  CopilotReplyResult,
  draftPerformanceFeedback,
  ExecutiveBriefResult,
  generateExecutiveBrief,
  KpiDraftResult,
} from "@/services/ai.service";
import { ActionResult } from "@/types";

export async function generateExecutiveBriefAction(): Promise<
  ActionResult<ExecutiveBriefResult>
> {
  try {
    const user = await requireExecutiveOrHr();
    const data = await generateExecutiveBrief(user);
    return { success: true, data };
  } catch (err: unknown) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Gagal menghasilkan ringkasan AI.",
    };
  }
}

const kpiDraftSchema = z.object({
  employeeId: z.string().min(1),
  periodMonth: z.number().int().min(1).max(12),
  periodYear: z.number().int().min(2020).max(2100),
  taskCompletionRate: z.number().min(0).max(100),
});

export async function draftPerformanceFeedbackAction(
  rawInput: z.infer<typeof kpiDraftSchema>
): Promise<ActionResult<KpiDraftResult>> {
  try {
    const user = await requireHrAdmin();
    const parsed = kpiDraftSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: "Data evaluasi KPI tidak valid." };
    }

    const data = await draftPerformanceFeedback(user.id, parsed.data);
    return { success: true, data };
  } catch (err: unknown) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Gagal menyusun draf evaluasi AI.",
    };
  }
}

const copilotSchema = z.object({
  message: z.string().trim().min(2, "Pertanyaan minimal 2 karakter.").max(500),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(1000),
      })
    )
    .max(8)
    .optional(),
});

export async function askHrCopilotAction(
  rawInput: z.infer<typeof copilotSchema>
): Promise<ActionResult<CopilotReplyResult>> {
  try {
    const user = await requireUser();
    const parsed = copilotSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Pertanyaan tidak valid.",
      };
    }

    const data = await askHrCopilot(
      user,
      parsed.data.message,
      parsed.data.history ?? []
    );
    return { success: true, data };
  } catch (err: unknown) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Gagal menghubungi KaryaFlow Copilot.",
    };
  }
}
