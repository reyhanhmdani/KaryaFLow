import { GoogleGenAI } from "@google/genai";
import { getJakartaTimeParts } from "@/lib/date";
import { formatIDR } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getAttendanceSummary } from "./attendance.service";
import { getExecutiveOverview } from "./executive.service";
import { listLeaveRequests } from "./leave.service";
import { listPayrolls } from "./payroll.service";
import { computeObjectiveRates } from "./performance.service";
import { SessionUserDTO } from "@/types";

const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

// In-memory sliding-window rate limiter per user (melindungi kuota API pada Demo Mode publik)
const RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 15;
const requestLog = new Map<string, number[]>();

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key.length > 10 && !key.includes("your-api-key"));
}

function getGeminiClient(): GoogleGenAI | null {
  if (!isGeminiConfigured()) return null;
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY!.trim() });
}

function assertRateLimit(userId: string) {
  const now = Date.now();
  const timestamps = (requestLog.get(userId) ?? []).filter(
    (ts) => now - ts < RATE_WINDOW_MS
  );
  if (timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    throw new Error(
      "Batas penggunaan AI sementara tercapai (maks 15 permintaan per 5 menit). Coba lagi sebentar lagi."
    );
  }
  timestamps.push(now);
  requestLog.set(userId, timestamps);
}

export interface ExecutiveBriefResult {
  summary: string;
  highlights: string[];
  recommendedAction: string;
  source: "gemini_live" | "preview_fallback";
  model: string;
}

export async function generateExecutiveBrief(
  user: SessionUserDTO
): Promise<ExecutiveBriefResult> {
  assertRateLimit(user.id);
  const { year, month } = getJakartaTimeParts();
  const overview = await getExecutiveOverview(year, month);
  const ops = overview.hrOperations;

  const hrLateTotal = overview.hrAttendanceDiscipline.reduce(
    (sum, h) => sum + h.lateCount,
    0
  );
  const avgTeamComposite =
    overview.staffScorecards.length > 0
      ? Number(
          (
            overview.staffScorecards.reduce(
              (sum, s) =>
                sum +
                (s.attendanceRate * 0.3 +
                  s.punctualityRate * 0.3 +
                  s.taskCompletionRate * 0.4),
              0
            ) / overview.staffScorecards.length
          ).toFixed(1)
        )
      : 0;

  const fallbackResult: ExecutiveBriefResult = {
    summary: `Operasional periode ${month}/${year} mencakup ${overview.activeEmployeeCount} staf aktif dengan total payroll ${formatIDR(ops.payrollTotalNet)} dan rata-rata skor performa tim ${avgTeamComposite}/100.`,
    highlights: [
      `Antrean cuti pending: ${ops.leavePendingCount} permohonan${
        ops.avgLeaveProcessingHours !== null
          ? ` (rata-rata respon HR ${ops.avgLeaveProcessingHours} jam)`
          : ""
      }.`,
      `Status payroll: ${ops.payrollPaidCount} cair, ${ops.payrollProcessedCount} diproses, dan ${ops.payrollDraftCount} masih draft.`,
      `Disiplin HR Admin: tercatat ${hrLateTotal} keterlambatan pada bulan berjalan dengan cakupan review KPI ${ops.performanceCoveragePercent}%.`,
    ],
    recommendedAction:
      ops.leavePendingCount > 0
        ? "Prioritaskan peninjauan antrean cuti pending dan selesaikan verifikasi slip gaji draft sebelum akhir periode."
        : ops.performanceCoveragePercent < 100
        ? "Lengkapi evaluasi KPI staf yang belum dinilai bulan ini agar scorecard tim 100% terisi."
        : "Pertahankan kedisiplinan tim dan pastikan pencairan payroll berjalan sesuai jadwal.",
    source: "preview_fallback",
    model: "deterministic-fallback",
  };

  const client = getGeminiClient();
  if (!client) {
    return fallbackResult;
  }

  const contextPayload = {
    roleViewer: user.role,
    period: `${month}/${year}`,
    activeEmployees: overview.activeEmployeeCount,
    leavePendingCount: ops.leavePendingCount,
    avgLeaveProcessingHours: ops.avgLeaveProcessingHours,
    payroll: {
      totalNetFormatted: formatIDR(ops.payrollTotalNet),
      paidCount: ops.payrollPaidCount,
      processedCount: ops.payrollProcessedCount,
      draftCount: ops.payrollDraftCount,
    },
    hrAttendanceDiscipline: overview.hrAttendanceDiscipline.map((h) => ({
      name: h.fullName,
      present: h.presentCount,
      late: h.lateCount,
      totalLateMinutes: h.totalLateMinutes,
    })),
    avgTeamCompositeScore: avgTeamComposite,
    kpiCoveragePercent: ops.performanceCoveragePercent,
  };

  try {
    const interaction = await client.interactions.create({
      model: DEFAULT_GEMINI_MODEL,
      store: false,
      system_instruction:
        "Anda adalah AI HR & Executive Advisor untuk sistem HRIS KaryaFlow. Jawab HANYA dalam format JSON valid tanpa markdown fence dengan struktur: { \"summary\": string, \"highlights\": string[] (maks 3 poin singkat), \"recommendedAction\": string }. Gunakan Bahasa Indonesia profesional, ringkas, dan berbasis angka persis dari data.",
      input: `Buat ringkasan eksekutif dari data operasional berikut:\n${JSON.stringify(
        contextPayload
      )}`,
      generation_config: {
        temperature: 0.3,
        max_output_tokens: 450,
      },
    });

    const raw = (interaction.output_text ?? "").trim();
    const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as Partial<ExecutiveBriefResult>;

    if (
      typeof parsed.summary === "string" &&
      Array.isArray(parsed.highlights) &&
      typeof parsed.recommendedAction === "string"
    ) {
      return {
        summary: parsed.summary,
        highlights: parsed.highlights.slice(0, 3).map(String),
        recommendedAction: parsed.recommendedAction,
        source: "gemini_live",
        model: DEFAULT_GEMINI_MODEL,
      };
    }
    return fallbackResult;
  } catch {
    return fallbackResult;
  }
}

export interface KpiDraftResult {
  draft: string;
  source: "gemini_live" | "preview_fallback";
}

export async function draftPerformanceFeedback(
  actorUserId: string,
  input: {
    employeeId: string;
    periodMonth: number;
    periodYear: number;
    taskCompletionRate: number;
  }
): Promise<KpiDraftResult> {
  assertRateLimit(actorUserId);

  const employee = await prisma.employeeProfile.findUnique({
    where: { id: input.employeeId },
    select: { fullName: true, position: true, department: true },
  });
  if (!employee) {
    throw new Error("Profil karyawan tidak ditemukan.");
  }

  const objective = await computeObjectiveRates(
    input.employeeId,
    input.periodYear,
    input.periodMonth
  );

  const composite = Number(
    (
      objective.attendanceRate * 0.3 +
      objective.punctualityRate * 0.3 +
      input.taskCompletionRate * 0.4
    ).toFixed(1)
  );

  const fallbackDraft = `${employee.fullName} menunjukkan capaian target kerja sebesar ${input.taskCompletionRate}% dengan tingkat kehadiran ${objective.attendanceRate}% pada periode ${input.periodMonth}/${input.periodYear} (skor komposit ${composite}). ${
    objective.punctualityRate < 85
      ? "Perlu peningkatan konsistensi ketepatan waktu clock-in sebelum pukul 09:00 WIB."
      : "Kedisiplinan waktu masuk kerja terjaga dengan baik, pertahankan performa eksekusi sprint berikutnya."
  }`;

  const client = getGeminiClient();
  if (!client) {
    return { draft: fallbackDraft, source: "preview_fallback" };
  }

  try {
    const interaction = await client.interactions.create({
      model: DEFAULT_GEMINI_MODEL,
      store: false,
      system_instruction:
        "Anda adalah HR Manager & People Lead yang menulis catatan evaluasi kinerja bulanan karyawan dalam Bahasa Indonesia. Tulis 2–3 kalimat yang objektif, konstruktif, spesifik berdasarkan metrik yang diberikan, tanpa bullet list atau sapaan pembuka.",
      input: JSON.stringify({
        nama: employee.fullName,
        jabatan: employee.position,
        departemen: employee.department,
        periode: `${input.periodMonth}/${input.periodYear}`,
        kehadiranPersen: objective.attendanceRate,
        ketepatanWaktuPersen: objective.punctualityRate,
        capaianTargetOkrPersen: input.taskCompletionRate,
        skorKomposit: composite,
      }),
      generation_config: {
        temperature: 0.45,
        max_output_tokens: 220,
      },
    });

    const text = (interaction.output_text ?? "").trim();
    if (text.length >= 10) {
      return { draft: text, source: "gemini_live" };
    }
    return { draft: fallbackDraft, source: "preview_fallback" };
  } catch {
    return { draft: fallbackDraft, source: "preview_fallback" };
  }
}

async function buildRoleScopedContext(user: SessionUserDTO) {
  const { year, month } = getJakartaTimeParts();

  // RBAC ketat: EMPLOYEE hanya melihat data pribadinya sendiri
  if (user.role === "EMPLOYEE") {
    if (!user.employeeProfile) {
      return {
        role: "EMPLOYEE",
        note: "Akun belum terhubung ke profil kepegawaian aktif.",
      };
    }

    const profile = user.employeeProfile;
    const [summary, leaves, payrolls, objective] = await Promise.all([
      getAttendanceSummary(profile.id, year, month),
      listLeaveRequests({ employeeId: profile.id }),
      listPayrolls({ employeeId: profile.id }),
      computeObjectiveRates(profile.id, year, month),
    ]);

    const latestPayroll = payrolls[0] ?? null;

    return {
      role: "EMPLOYEE",
      periode: `${month}/${year}`,
      nama: profile.fullName,
      jabatan: `${profile.position} (${profile.department})`,
      sisaKuotaCutiHari: profile.leaveQuota,
      rekapPresensiBulanIni: {
        hariKerjaEfektif: summary.effectiveWorkingDays,
        hadirTepatWaktu: summary.presentDays,
        terlambat: summary.lateDays,
        cutiIzin: summary.onLeaveDays,
        alpa: summary.absentDays,
      },
      pengajuanCutiTerbaru: leaves.slice(0, 3).map((l) => ({
        tipe: l.leaveType,
        tanggal: `${l.startDate} s/d ${l.endDate}`,
        status: l.status,
      })),
      slipGajiTerakhir: latestPayroll
        ? {
            periode: `${latestPayroll.periodMonth}/${latestPayroll.periodYear}`,
            gajiBersih: formatIDR(latestPayroll.netSalary),
            potonganTerlambat: formatIDR(latestPayroll.lateDeduction),
            potonganUnpaidLeave: formatIDR(latestPayroll.unpaidLeaveDeduction),
            potonganBpjs: formatIDR(latestPayroll.taxBpjsDeduction),
            status: latestPayroll.status,
          }
        : null,
      skorObjektifBulanIni: objective,
    };
  }

  // HR_ADMIN & EXECUTIVE mendapat ringkasan tim
  const overview = await getExecutiveOverview(year, month);
  return {
    role: user.role,
    readOnly: user.role === "EXECUTIVE",
    periode: `${month}/${year}`,
    jumlahStafAktif: overview.activeEmployeeCount,
    operasionalHR: {
      antreanCutiPending: overview.hrOperations.leavePendingCount,
      cutiDisetujui: overview.hrOperations.leaveApprovedCount,
      cutiDitolak: overview.hrOperations.leaveRejectedCount,
      rataRataResponJam: overview.hrOperations.avgLeaveProcessingHours,
      totalPayroll: formatIDR(overview.hrOperations.payrollTotalNet),
      payrollCair: overview.hrOperations.payrollPaidCount,
      payrollDiproses: overview.hrOperations.payrollProcessedCount,
      payrollDraft: overview.hrOperations.payrollDraftCount,
    },
    kedisiplinanHR: overview.hrAttendanceDiscipline.map((h) => ({
      nama: h.fullName,
      hadir: h.presentCount,
      terlambat: h.lateCount,
      totalMenitTelat: h.totalLateMinutes,
    })),
    performaStaf: overview.staffScorecards.map((s) => ({
      nama: s.employeeName,
      departemen: s.department,
      kehadiranPersen: s.attendanceRate,
      ketepatanWaktuPersen: s.punctualityRate,
      kpiTargetPersen: s.taskCompletionRate,
    })),
  };
}

export interface CopilotReplyResult {
  reply: string;
  source: "gemini_live" | "preview_fallback";
}

export async function askHrCopilot(
  user: SessionUserDTO,
  question: string,
  history: Array<{ role: "user" | "assistant"; content: string }> = []
): Promise<CopilotReplyResult> {
  assertRateLimit(user.id);
  const contextData = await buildRoleScopedContext(user);

  const client = getGeminiClient();
  if (!client) {
    // Deterministic smart preview fallback
    const q = question.toLowerCase();
    if (
      user.role === "EMPLOYEE" &&
      "sisaKuotaCutiHari" in contextData &&
      contextData.pengajuanCutiTerbaru
    ) {
      if (q.includes("cuti") || q.includes("kuota")) {
        return {
          reply: `Halo ${contextData.nama}, sisa kuota cuti tahunan kamu saat ini adalah ${contextData.sisaKuotaCutiHari} hari. (${contextData.pengajuanCutiTerbaru.length} riwayat pengajuan terbaru tercatat di sistem).`,
          source: "preview_fallback",
        };
      }
      if (q.includes("gaji") || q.includes("slip") || q.includes("potongan")) {
        const slip = contextData.slipGajiTerakhir;
        return {
          reply: slip
            ? `Slip gaji terakhir periode ${slip.periode} berstatus ${slip.status} dengan take-home pay ${slip.gajiBersih} (potongan telat ${slip.potonganTerlambat}, BPJS ${slip.potonganBpjs}).`
            : "Belum ada slip gaji yang diterbitkan oleh HR untuk akun kamu.",
          source: "preview_fallback",
        };
      }
      return {
        reply: `Ringkasan bulan ${contextData.periode} untuk ${contextData.nama}: hadir tepat waktu ${contextData.rekapPresensiBulanIni?.hadirTepatWaktu} hari, terlambat ${contextData.rekapPresensiBulanIni?.terlambat} kali, sisa cuti ${contextData.sisaKuotaCutiHari} hari. (Mode Preview — tambahkan GEMINI_API_KEY untuk jawaban AI penuh).`,
        source: "preview_fallback",
      };
    }

    if ("operasionalHR" in contextData && contextData.operasionalHR) {
      const ops = contextData.operasionalHR;
      return {
        reply: `Ringkasan tim periode ${contextData.periode} (${contextData.jumlahStafAktif} staf aktif): ${ops.antreanCutiPending} cuti menunggu approval, total payroll ${ops.totalPayroll} (${ops.payrollDraft} draft, ${ops.payrollCair} cair). (Mode Preview — tambahkan GEMINI_API_KEY untuk tanya-jawab AI penuh).`,
        source: "preview_fallback",
      };
    }

    return {
      reply:
        "Mode Preview aktif. Tambahkan GEMINI_API_KEY di environment untuk mengaktifkan asisten AI Gemini secara penuh.",
      source: "preview_fallback",
    };
  }

  const recentHistory = history
    .slice(-4)
    .map((h) => `${h.role === "user" ? "User" : "Copilot"}: ${h.content}`)
    .join("\n");

  try {
    const interaction = await client.interactions.create({
      model: DEFAULT_GEMINI_MODEL,
      store: false,
      system_instruction: `Anda adalah KaryaFlow Copilot, asisten HRIS internal yang membantu pengguna berdasarkan DATA TEROTORISASI sesuai peran (${user.role}).
Aturan ketat:
1. Jawab ringkas, ramah, dalam Bahasa Indonesia, langsung berdasarkan JSON data konteks di bawah.
2. JANGAN pernah mengarang angka atau menjawab data karyawan lain jika role adalah EMPLOYEE.
3. Jika data tidak ada di konteks, katakan terus terang bahwa data tersebut tidak tersedia pada hak akses akun ini.

Konteks Data Akun Saat Ini:
${JSON.stringify(contextData)}`,
      input: recentHistory
        ? `${recentHistory}\nUser: ${question}`
        : question,
      generation_config: {
        temperature: 0.3,
        max_output_tokens: 350,
      },
    });

    const reply = (interaction.output_text ?? "").trim();
    if (reply) {
      return { reply, source: "gemini_live" };
    }
    throw new Error("Empty response");
  } catch {
    return {
      reply:
        "Maaf, layanan AI Gemini sedang sibuk atau API key belum valid. Silakan coba lagi sebentar lagi.",
      source: "preview_fallback",
    };
  }
}
