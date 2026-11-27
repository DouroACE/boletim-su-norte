// GET /api/modelo-dados → modelo .xlsx em branco dos dados semanais da urgência hospitalar e dos CSP.
import writeExcelFile from "write-excel-file/node";
import { FOLHAS_MODELO } from "@/lib/modelo-dados";

export const dynamic = "force-static";
export const runtime = "nodejs";

type Cell = { value: string; type: typeof String; fontWeight?: "bold" };
const t = (value: string, bold = false): Cell => ({ value, type: String, ...(bold ? { fontWeight: "bold" as const } : {}) });

const LEIA_ME = [
  "Dados semanais de Saúde Sazonal · ULS Santo António (urgência hospitalar e CSP)",
  "",
  "1. Preencha as folhas de uma semana (segunda a domingo); uma linha por dia na coluna Data (dd/mm/aaaa).",
  "2. Só totais agregados: nunca nomes, números de processo ou uma linha por doente.",
  "3. Pode deixar colunas vazias, acrescentar colunas ou usar nomes diferentes: a app reconhece os nomes habituais e sugere os restantes.",
  "4. Largue o ficheiro no Boletim (bloco «Boletim da semana»), reveja as colunas e confirme.",
  "",
  ...FOLHAS_MODELO.map((f) => `${f.folha}: ${f.nota}`),
];

export async function GET() {
  const sheets = [
    { sheet: "Leia-me", data: LEIA_ME.map((l, i) => [t(l, i === 0)]), columns: [{ width: 120 }] },
    ...FOLHAS_MODELO.map((f) => ({
      sheet: f.folha,
      data: [f.cabecalho.map((h) => t(h, true))],
      columns: f.cabecalho.map((h) => ({ width: Math.max(12, Math.min(40, h.length + 4)) })),
      stickyRowsCount: 1,
    })),
  ];
  const buffer = await writeExcelFile(sheets as unknown as Parameters<typeof writeExcelFile>[0]).toBuffer();
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="ULSSA_dados_semanais_SU_CSP_modelo.xlsx"',
    },
  });
}
