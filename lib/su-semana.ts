// Indicadores da última semana (segunda a domingo, ≥ 5 dias) face às 8 semanas anteriores, com os dados do SU e dos CSP.
// O nível vem destas regras (z-score); a IA só propõe as flags e cita estes indicadores.
import type { Level } from "./stats.ts";
import { porSemana, type DadosSemana } from "./dados-semana.ts";

/** Um indicador que a IA pode citar. O nível vem sempre das regras estatísticas. */
export type Indicator = { id: string; label: string; level: Level; detail: string };
export type SemanaSU = { semana: string; dias: number; base: number; indicadores: Indicator[] };

const SEMANAS_BASE = 8;
const MIN_BASE = 4;
const DIAS_MIN = 5;

type V = Record<string, number>;
const soma = (v: V, ...ids: string[]) => (ids.some((id) => v[id] != null) ? ids.reduce((s, id) => s + (v[id] ?? 0), 0) : NaN);
const pct = (a: number, b: number | undefined) => (b && Number.isFinite(a) ? (100 * a) / b : NaN);
const gripe = (v: V) => (v.dx_J09_J11 != null ? v.dx_J09_J11 : soma(v, "dx_J09", "dx_J10", "dx_J11"));
const urgentes = (v: V) => {
  if (v.pct_urgentes != null) return v.pct_urgentes;
  const total = soma(v, "pulseira_vermelho", "pulseira_laranja", "pulseira_amarelo", "pulseira_verde", "pulseira_azul", "pulseira_branco");
  return pct(soma(v, "pulseira_vermelho", "pulseira_laranja", "pulseira_amarelo"), total);
};

type Def = { id: string; label: string; unidade: string; sentido: 1 | -1; valor: (v: V, dias: number) => number };

/** sentido 1: subir é pior; -1: descer é pior. Só entram os indicadores com valor na semana atual. */
const DEFS: Def[] = [
  { id: "su:episodios", label: "Episódios de urgência (média diária)", unidade: "/dia", sentido: 1, valor: (v, d) => (v.episodios ?? NaN) / d },
  { id: "su:ira", label: "Infeções respiratórias agudas no SU (J00-J06, J09-J11, J20-J22)", unidade: " % dos episódios", sentido: 1, valor: (v) => pct(soma(v, "dx_J00_J06", "dx_J20_J22") + (Number.isFinite(gripe(v)) ? gripe(v) : 0), v.episodios) },
  { id: "su:gripe", label: "Gripe no SU (J09-J11)", unidade: "", sentido: 1, valor: gripe },
  { id: "su:internamento", label: "Episódios com destino a internamento", unidade: " % dos episódios", sentido: 1, valor: (v) => pct(v.dest_internamento ?? v.internamento_servico ?? NaN, v.episodios) },
  { id: "su:gripalinternamento", label: "Síndrome gripal com destino a internamento", unidade: "", sentido: 1, valor: (v) => v.gripal_internamento ?? NaN },
  { id: "su:uci", label: "Admissões em UCI", unidade: "", sentido: 1, valor: (v) => v.admissoes_uci ?? v.dest_uci ?? NaN },
  { id: "su:obitos", label: "Óbitos hospitalares", unidade: "", sentido: 1, valor: (v) => v.obitos_hosp ?? NaN },
  { id: "su:ocupacao", label: "Ocupação das enfermarias", unidade: " %", sentido: 1, valor: (v) => v.ocupacao_enf ?? NaN },
  { id: "su:triagem", label: "Tempo triagem → 1.ª observação", unidade: " min", sentido: 1, valor: (v) => v.tempo_triagem ?? NaN },
  { id: "su:triagem20", label: "Doentes com espera pela triagem > 20 min", unidade: " %", sentido: 1, valor: (v) => v.pct_triagem_20 ?? NaN },
  { id: "su:obstempo", label: "1.ª observação dentro do tempo de Manchester", unidade: " %", sentido: -1, valor: (v) => v.pct_obs_tempo ?? NaN },
  { id: "su:episodio", label: "Tempo médio do episódio até à resolução", unidade: " min", sentido: 1, valor: (v) => v.tempo_episodio ?? NaN },
  { id: "su:urgentes", label: "Episódios urgentes, muito urgentes e emergentes", unidade: " %", sentido: 1, valor: urgentes },
  { id: "su:readmissao", label: "Readmissões às 72 h", unidade: " %", sentido: 1, valor: (v) => v.pct_readmissao ?? NaN },
  { id: "su:80mais", label: "Episódios em pessoas com 80+ anos", unidade: " % dos episódios", sentido: 1, valor: (v) => pct(soma(v, "idade_80_89", "idade_90"), v.episodios) },
  { id: "su:cspabertas", label: "Consultas abertas nos CSP", unidade: "", sentido: 1, valor: (v) => v.csp_abertas ?? NaN },
  { id: "su:sac", label: "Consultas SAC", unidade: "", sentido: 1, valor: (v) => v.csp_sac ?? NaN },
  { id: "su:icpcira", label: "IRA nos CSP (ICPC-2)", unidade: "", sentido: 1, valor: (v) => v.icpc_ira ?? NaN },
  { id: "su:icpccalor", label: "Calor nos CSP (A88, S92, T11)", unidade: "", sentido: 1, valor: (v) => soma(v, "icpc_A88", "icpc_S92", "icpc_T11") },
  { id: "su:frio", label: "Temperatura mínima (média da semana)", unidade: " °C", sentido: -1, valor: (v) => v.tmin ?? NaN },
];

const media = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const dp = (a: number[]) => { const m = media(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(a.length - 1, 1)); };
const fmt = (x: number, d = 1) => x.toLocaleString("pt-PT", { maximumFractionDigits: d });
const dataPt = (d: string) => d.split("-").reverse().join("/");

/** Última semana com pelo menos 5 dias face às 8 anteriores. Nível pelo z no sentido «pior»: ≥ 1 Atenção, ≥ 2 Alerta. */
export function indicadoresDaSemana(dados: Pick<DadosSemana, "dias">): SemanaSU | null {
  const semanas = porSemana(dados).filter((s) => s.dias >= DIAS_MIN);
  if (!semanas.length) return null;
  const atual = semanas[semanas.length - 1];
  const base = semanas.slice(-1 - SEMANAS_BASE, -1);
  const indicadores = DEFS.flatMap((d): Indicator[] => {
    const v = d.valor(atual.valores, atual.dias);
    if (!Number.isFinite(v)) return [];
    const vals = base.map((s) => d.valor(s.valores, s.dias)).filter(Number.isFinite);
    if (vals.length < MIN_BASE) return [{ id: d.id, label: d.label, level: "sem-dados", detail: `Semana de ${dataPt(atual.semana)}: ${fmt(v)}${d.unidade}. Semanas anteriores insuficientes para comparar.` }];
    const m = media(vals), s = dp(vals);
    // Sem variação nas semanas anteriores, qualquer mudança no sentido «pior» é sinal forte.
    const z = s > 0 ? (d.sentido * (v - m)) / s : d.sentido * (v - m) > 0 ? 3 : 0;
    const level: Level = z >= 2 ? "alerta" : z >= 1 ? "atencao" : "normal";
    const varPct = m ? ((v - m) / m) * 100 : 0;
    return [{ id: d.id, label: d.label, level, detail: `Semana de ${dataPt(atual.semana)}: ${fmt(v)}${d.unidade}; média das ${vals.length} semanas anteriores ${fmt(m)}${d.unidade} (DP ${fmt(s)}); ${varPct >= 0 ? "+" : "−"}${fmt(Math.abs(varPct), 0)} %; z = ${fmt(d.sentido * z, 1)}.` }];
  });
  return { semana: atual.semana, dias: atual.dias, base: base.length, indicadores };
}
