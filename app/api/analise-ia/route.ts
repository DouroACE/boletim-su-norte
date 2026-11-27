// POST /api/analise-ia — recebe só o resumo agregado (sem registos) e devolve a análise da IA.
// Pedidos: análise geral (sem "tipo"), padrões de um estudo ("padroes"), flags da semana do SU ("flags-su")
// rascunhos de comunicados ("comunicado") e mapeamento de colunas de um Excel ("mapear-colunas", só nomes). Os valores nunca chegam aqui.
import { aiAnalise, aiPadroes, aiFlagsSU, aiComunicado, aiMapearColunas, validarPedidoFlags, validarPedidoComunicado, validarPedidoMapa, type AiFlag, type ColunaParaMapear, type Publico } from "@/lib/ai";
import { CAMPOS } from "@/lib/dados-semana";
import type { Indicator } from "@/lib/su-semana";
import { validarResumoPadroes } from "@/lib/analise";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 100 * 1024;

const json = (body: { ok: boolean; text?: string[]; flags?: AiFlag[]; mapa?: Record<string, string | null>; generated?: string; model?: string; error?: string }, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) return json({ ok: false, error: "Resumo demasiado grande (máx. 100 KB)." }, 400);

  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BYTES) return json({ ok: false, error: "Resumo demasiado grande (máx. 100 KB)." }, 400);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "O pedido não é JSON válido." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "O corpo tem de ser um objeto JSON." }, 400);

  const tipo = (body as { tipo?: unknown }).tipo;

  if (tipo === "flags-su") {
    const erro = validarPedidoFlags(body);
    if (erro) return json({ ok: false, error: erro }, 400);
    const b = body as { semana: string; indicadores: Indicator[] };
    const r = await aiFlagsSU(b.indicadores.map(({ id, label, level, detail }) => ({ id, label, level, detail })), b.semana);
    return json({ ok: true, flags: r.flags, text: r.sintese, model: r.model, generated: r.generated }, 200);
  }

  if (tipo === "mapear-colunas") {
    const erro = validarPedidoMapa(body);
    if (erro) return json({ ok: false, error: erro }, 400);
    const colunas = (body as { colunas: ColunaParaMapear[] }).colunas.map(({ chave, folha, nome, tipo: t }) => ({ chave, folha, nome, tipo: t }));
    const r = await aiMapearColunas(colunas, CAMPOS.map(({ id, rotulo, tipo: t }) => ({ id, rotulo, tipo: t })));
    if (!r) return json({ ok: false, error: "IA indisponível neste momento (sem chave configurada ou erro do fornecedor)." }, 503);
    return json({ ok: true, mapa: r.mapa, model: r.model }, 200);
  }

  if (tipo === "comunicado") {
    const erro = validarPedidoComunicado(body);
    if (erro) return json({ ok: false, error: erro }, 400);
    const b = body as { publico: Publico; contexto: string };
    const r = await aiComunicado(b.publico, b.contexto);
    if (!r) return json({ ok: false, error: "IA indisponível neste momento (sem chave configurada ou erro do fornecedor)." }, 503);
    return json({ ok: true, text: r.text, model: r.model }, 200);
  }

  if (tipo === "padroes") {
    const erro = validarResumoPadroes(body);
    if (erro) return json({ ok: false, error: erro }, 400);
    const r = await aiPadroes(raw);
    if (!r) return json({ ok: false, error: "IA indisponível neste momento (sem chave configurada ou erro do fornecedor)." }, 503);
    return json({ ok: true, text: r.text, model: r.model }, 200);
  }

  const r = await aiAnalise(raw);
  if (!r) return json({ ok: false, error: "IA indisponível neste momento (sem chave configurada ou erro do fornecedor)." }, 503);
  return json({ ok: true, text: r.text, model: r.model }, 200);
}
