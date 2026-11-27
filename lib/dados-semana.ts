// Dados semanais da urgência hospitalar (CH) e dos CSP: catálogo de campos, leitura flexível do Excel e agregação por semana.
// Corre no browser; os valores nunca vão para o servidor (à IA só chegam nomes de colunas ou indicadores agregados).
import type { Table } from "./analise.ts";

export type Tipo = "contagem" | "percentagem" | "minutos" | "graus";
export type Grupo = "Urgência (CH)" | "Diagnósticos ICD-10 (CH)" | "CSP" | "ICPC-2 (CSP)" | "Contexto";
export type Campo = { id: string; rotulo: string; grupo: Grupo; tipo: Tipo; padroes: RegExp[] };

const IDADES = [0, 10, 20, 30, 40, 50, 60, 70, 80];

/**
 * Catálogo, pela ordem em que as regras são testadas (as mais específicas primeiro).
 * Os padrões comparam o nome da coluna sem acentos, em minúsculas e com espaços simples.
 */
export const CAMPOS: Campo[] = [
  // Urgência: percentagens e tempos primeiro, porque os nomes contêm «triagem», «urgentes», «referenciados»…
  { id: "pct_triagem_20", rotulo: "% de doentes com espera pela triagem > 20 min", grupo: "Urgência (CH)", tipo: "percentagem", padroes: [/triagem.*(>|superior|mais de) ?(a )?20/, /20 ?min.*triagem/] },
  { id: "pct_obs_tempo", rotulo: "% com 1.ª observação dentro do tempo da triagem de Manchester", grupo: "Urgência (CH)", tipo: "percentagem", padroes: [/(dentro|cumpr|preconizad).*(tempo|manchester|prioridade)/, /observacao.*(dentro|preconizad)/] },
  { id: "pct_referenciados", rotulo: "% de episódios referenciados pelo CS, SNS 24 ou INEM", grupo: "Urgência (CH)", tipo: "percentagem", padroes: [/referenciados/] },
  { id: "pct_urgentes", rotulo: "% de episódios urgentes, muito urgentes e emergentes", grupo: "Urgência (CH)", tipo: "percentagem", padroes: [/muito urgentes|emergentes/, /^(%|percentagem|proporcao).*urgentes/] },
  { id: "pct_readmissao", rotulo: "% de readmissões às 72 h (mesma queixa)", grupo: "Urgência (CH)", tipo: "percentagem", padroes: [/readmiss/] },
  { id: "ocupacao_enf", rotulo: "Ocupação das enfermarias (%)", grupo: "Urgência (CH)", tipo: "percentagem", padroes: [/ocupa\w*.*enfermaria/, /^ocupacao( \(%\))?$/] },
  { id: "tempo_episodio", rotulo: "Tempo médio do episódio até à resolução (min)", grupo: "Urgência (CH)", tipo: "minutos", padroes: [/tempo.*(episodio|resolu)/] },
  { id: "tempo_triagem", rotulo: "Tempo médio triagem → 1.ª observação (min)", grupo: "Urgência (CH)", tipo: "minutos", padroes: [/tempo.*triagem/, /triagem.*(1\.?a|primeira) observ/] },
  { id: "gripal_internamento", rotulo: "Episódios por síndrome gripal com destino a internamento", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/gripal/] },
  { id: "dest_uci", rotulo: "Episódios com destino a UCI", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/destino.*(uci|cuidados intensivos)/, /^uci$/] },
  { id: "admissoes_uci", rotulo: "Admissões em UCI", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/admiss\w*.*(uci|cuidados intensivos)/] },
  // Folha por serviço e grupo etário: campo próprio, para não somar duas vezes com o total diário de internamentos.
  { id: "internamento_servico", rotulo: "Internamentos por serviço e grupo etário", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/internament\w* por servico/, /por servico.*internament/] },
  { id: "dest_internamento", rotulo: "Episódios com destino a internamento", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/destino.*internamento/, /^internament/] },
  { id: "obitos_hosp", rotulo: "Óbitos hospitalares", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/obitos hospital/, /obitos (no|do) hospital/] },
  { id: "obitos_su", rotulo: "Óbitos no serviço de urgência", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/^falecidos/, /obitos (no|na|do) (su|urgencia)/] },
  { id: "pulseira_vermelho", rotulo: "Pulseira vermelha (emergente)", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/vermelh/] },
  { id: "pulseira_laranja", rotulo: "Pulseira laranja (muito urgente)", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/laranj/] },
  { id: "pulseira_amarelo", rotulo: "Pulseira amarela (urgente)", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/amarel/] },
  { id: "pulseira_verde", rotulo: "Pulseira verde (pouco urgente)", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/^(pulseira |cor |triagem )?verde/] },
  { id: "pulseira_azul", rotulo: "Pulseira azul (não urgente)", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/^(pulseira |cor |triagem )?azul/] },
  { id: "pulseira_branco", rotulo: "Pulseira branca", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/^(pulseira |cor |triagem )?branc/] },
  ...IDADES.map((a): Campo => ({
    id: `idade_${a}_${a + 9}`, rotulo: `Episódios ${a}–${a + 9} anos`, grupo: "Urgência (CH)", tipo: "contagem",
    padroes: [new RegExp(`^(episodios )?${a} ?(a|-) ?${a + 9}( anos)?$`)],
  })),
  { id: "idade_90", rotulo: "Episódios 90+ anos", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/^(episodios )?(90 ?\+|90 ?(a|-) ?99|100 ou mais|mais de 90)( anos)?/] },
  { id: "episodios", rotulo: "Episódios de urgência", grupo: "Urgência (CH)", tipo: "contagem", padroes: [/^(n\S* )?(total )?(de )?episodios( de)?( urgencia| uh| su)?( hospitalar)?( diarios| total)?$/, /^total( de episodios)?$/, /^afluencia/] },
  // Diagnósticos ICD-10 (contagens; a proporção calcula-se sobre os episódios)
  { id: "dx_A09", rotulo: "A09 Gastroenterite e colite infeciosa", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^a ?09\b/, /^gastroenterite( e colite)?( de origem infeciosa)?$/] },
  { id: "dx_E86_0", rotulo: "E86.0 Desidratação", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^e ?86(\.0)?\b/, /^desidratacao$/] },
  { id: "dx_I20_0", rotulo: "I20.0 Angina instável", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^i ?20(\.0)?\b/, /angina/] },
  { id: "dx_I21", rotulo: "I21 Enfarte agudo do miocárdio", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^i ?21\b/, /enfarte/] },
  { id: "dx_I24_9", rotulo: "I24.9 Outras doenças isquémicas agudas", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^i ?24(\.9)?\b/, /isquemic/] },
  { id: "dx_J00_J06", rotulo: "J00-J06 Infeções agudas do trato respiratório superior", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^j ?00 ?(-|a) ?j ?06\b/, /trato respiratorio superior/] },
  { id: "dx_J09_J11", rotulo: "J09-J11 Gripe (total)", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^j ?09 ?(-|a) ?j ?11\b/] },
  { id: "dx_J09", rotulo: "J09 Gripe aviária", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^j ?09\b/, /gripe aviaria/] },
  { id: "dx_J10", rotulo: "J10 Gripe por vírus sazonal identificado", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^j ?10\b/, /sazonal identificado/] },
  { id: "dx_J11", rotulo: "J11 Gripe por vírus não identificado", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^j ?11\b/, /virus nao identificado/] },
  { id: "dx_J20_J22", rotulo: "J20-J22 Infeções agudas do trato respiratório inferior", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^j ?20 ?(-|a) ?j ?22\b/, /trato respiratorio inferior/] },
  { id: "dx_J44", rotulo: "J44 DPOC", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^j ?44\b/, /dpoc|pulmonar obstrutiva/] },
  { id: "dx_J45", rotulo: "J45 Asma", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^j ?45\b/, /^asma/] },
  { id: "dx_R11", rotulo: "R11 Náuseas e vómitos", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^r ?11\b/, /nauseas/] },
  { id: "dx_R19_7", rotulo: "R19.7 Diarreia não especificada", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^r ?19(\.7)?\b/, /^diarreia/] },
  { id: "dx_T58", rotulo: "T58 Monóxido de carbono", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^t ?58\b/, /monoxido/] },
  { id: "dx_T68", rotulo: "T68 Hipotermia", grupo: "Diagnósticos ICD-10 (CH)", tipo: "contagem", padroes: [/^t ?68\b/, /hipotermia/] },
  // CSP: «referenciações» (CSP) distingue-se de «referenciados» (urgência)
  { id: "csp_sns24", rotulo: "Referenciações SNS 24 (CSP)", grupo: "CSP", tipo: "contagem", padroes: [/referenciac\w*.*sns ?24/, /^sns ?24$/] },
  { id: "csp_abertas", rotulo: "Consultas abertas (CSP)", grupo: "CSP", tipo: "contagem", padroes: [/consultas? abertas/, /doenca aguda/] },
  { id: "csp_programadas", rotulo: "Consultas programadas (CSP)", grupo: "CSP", tipo: "contagem", padroes: [/consultas? programadas/] },
  { id: "csp_sac", rotulo: "Consultas SAC (atendimento complementar)", grupo: "CSP", tipo: "contagem", padroes: [/\bsac\b/, /atendimento complementar/] },
  // ICPC-2 (CSP)
  { id: "icpc_ira", rotulo: "IRA — infeções respiratórias agudas (ICPC-2)", grupo: "ICPC-2 (CSP)", tipo: "contagem", padroes: [/^ira\b/, /^r ?80\b/, /infe\w* respiratorias agudas/] },
  { id: "icpc_A04", rotulo: "A04 Mal-estar / cansaço geral", grupo: "ICPC-2 (CSP)", tipo: "contagem", padroes: [/^a ?04\b/, /mal-?estar|cansaco/] },
  { id: "icpc_A08", rotulo: "A08 Inchaço geral", grupo: "ICPC-2 (CSP)", tipo: "contagem", padroes: [/^a ?08\b/, /inchaco/] },
  { id: "icpc_A88", rotulo: "A88 Golpe de calor / exaustão pelo calor", grupo: "ICPC-2 (CSP)", tipo: "contagem", padroes: [/^a ?88\b/, /golpe de calor|exaustao/] },
  { id: "icpc_D70_D73", rotulo: "D70/D73 Gastroenterite (ICPC-2)", grupo: "ICPC-2 (CSP)", tipo: "contagem", padroes: [/^d ?70\b/] },
  { id: "icpc_K07", rotulo: "K07 Tornozelos inchados / edema", grupo: "ICPC-2 (CSP)", tipo: "contagem", padroes: [/^k ?07\b/, /tornozelo/] },
  { id: "icpc_K77", rotulo: "K77 Insuficiência cardíaca", grupo: "ICPC-2 (CSP)", tipo: "contagem", padroes: [/^k ?77\b/, /insuficiencia cardiaca/] },
  { id: "icpc_S92", rotulo: "S92 Erupção provocada pelo calor", grupo: "ICPC-2 (CSP)", tipo: "contagem", padroes: [/^s ?92\b/, /erupcao/] },
  { id: "icpc_T11", rotulo: "T11 Desidratação (ICPC-2)", grupo: "ICPC-2 (CSP)", tipo: "contagem", padroes: [/^t ?11\b/] },
  // Contexto (o ficheiro antigo trazia temperaturas)
  { id: "tmed", rotulo: "Temperatura média (°C)", grupo: "Contexto", tipo: "graus", padroes: [/^(temp\w*[ _]?)?med(ia)?$/, /^t ?med\b/] },
  { id: "tmin", rotulo: "Temperatura mínima (°C)", grupo: "Contexto", tipo: "graus", padroes: [/^temp\w*[ _]?minima/, /^t ?min\b/] },
  { id: "tmax", rotulo: "Temperatura máxima (°C)", grupo: "Contexto", tipo: "graus", padroes: [/^temp\w*[ _]?maxima/, /^t ?max\b/] },
];
export const POR_ID = new Map(CAMPOS.map((c) => [c.id, c]));
export const GRUPOS: Grupo[] = ["Urgência (CH)", "Diagnósticos ICD-10 (CH)", "CSP", "ICPC-2 (CSP)", "Contexto"];

export const norm = (s: unknown) =>
  String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[–—]/g, "-").toLowerCase().replace(/\s+/g, " ").trim();

/** Campo do catálogo para um nome de coluna (regras), ou null. */
export function campoPorNome(nome: string): string | null {
  const n = norm(nome);
  return CAMPOS.find((c) => c.padroes.some((p) => p.test(n)))?.id ?? null;
}

/* ------------------------------------------------------------------ */
/* Leitura das folhas                                                  */
/* ------------------------------------------------------------------ */

export type Linha = (string | number | boolean | Date | null)[];
export type Papel = "data" | "grupo" | "servico";
export type ColunaFolha = { chave: string; indice: number; nome: string; papel: Papel | null; campo: string | null; origem: "regra" | "ia" | "manual" | null; tipo: "numero" | "texto" | "data" | "vazio" };
export type FolhaDados = { ficheiro: string; folha: string; linhas: Linha[]; colunas: ColunaFolha[] };

const isoDe = (d: Date) => d.toISOString().slice(0, 10);

export function dataIso(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : isoDe(v);
  if (typeof v === "number" && v > 20000 && v < 80000) return isoDe(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5));
  const s = String(v ?? "").trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return iso[0];
  const pt = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  return pt ? `${pt[3]}-${pt[2].padStart(2, "0")}-${pt[1].padStart(2, "0")}` : null;
}

/** Número em número, «1 234,5», «12,5 %»; «<5», texto e vazios dão null. */
export function numero(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/[\s%]/g, "").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

const tipoDe = (vals: unknown[]): ColunaFolha["tipo"] => {
  const cheios = vals.filter((v) => v != null && String(v).trim() !== "");
  if (!cheios.length) return "vazio";
  if (cheios.filter((v) => dataIso(v)).length >= cheios.length * 0.8 && cheios.some((v) => v instanceof Date || /\d[/-]\d/.test(String(v)))) return "data";
  return cheios.filter((v) => numero(v) != null).length >= cheios.length * 0.8 ? "numero" : "texto";
};

const PAPEIS: [Papel, RegExp][] = [
  ["data", /^(data|dia|date|semana( de)?( inicio)?)$/],
  ["grupo", /^(grupo etario|faixa etaria|idade|grupo)$/],
  ["servico", /^(servico|especialidade|unidade)( de internamento)?$/],
];

/**
 * Folhas → colunas com papel (data, grupo etário, serviço) e campo sugerido pelas regras.
 * O cabeçalho é a linha (entre as 10 primeiras) com mais textos, seguida de dados; folhas sem coluna de datas ficam de fora.
 */
export function analisarFolhas(ficheiro: string, folhas: { sheet: string; data: Linha[] }[]): FolhaDados[] {
  const out: FolhaDados[] = [];
  for (const { sheet, data } of folhas) {
    const candidatas = data.slice(0, 10).map((l, i) => ({ i, textos: l.filter((c) => typeof c === "string" && c.trim() && numero(c) == null).length }));
    const cab = candidatas.filter((c) => c.textos >= 2).sort((a, b) => b.textos - a.textos || a.i - b.i)[0];
    if (!cab) continue;
    const linhas = data.slice(cab.i + 1).filter((l) => l.some((c) => c != null && String(c).trim() !== ""));
    const cabecalho = data[cab.i];
    const colunas: ColunaFolha[] = cabecalho.map((h, indice) => {
      const nome = String(h ?? "").trim() || `Coluna ${indice + 1}`;
      const tipo = tipoDe(linhas.slice(0, 40).map((l) => l[indice]));
      const papel = PAPEIS.find(([, re]) => re.test(norm(nome)))?.[0] ?? (tipo === "data" ? "data" : null);
      const campo = papel || tipo === "texto" || tipo === "vazio" ? null : campoPorNome(nome);
      return { chave: `${sheet}#${indice}`, indice, nome, papel, campo, origem: campo ? "regra" : null, tipo };
    });
    // Uma só coluna de datas: a primeira.
    const datas = colunas.filter((c) => c.papel === "data");
    datas.slice(1).forEach((c) => (c.papel = null));
    if (!datas.length) continue;
    out.push({ ficheiro, folha: sheet, linhas, colunas });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Dados guardados e agregação                                         */
/* ------------------------------------------------------------------ */

/** Dados guardados: um registo por dia (campo → valor) e quebras semanais (campo → semana → «serviço|grupo» → n). */
export type DadosSemana = {
  v: 2;
  dias: Record<string, Record<string, number>>;
  quebras: Record<string, Record<string, Record<string, number>>>;
  ficheiros: { nome: string; dias: number; de: string; ate: string; carregado: string }[];
};
export const VAZIO: DadosSemana = { v: 2, dias: {}, quebras: {}, ficheiros: [] };

const t = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
export const segunda = (d: string) => isoDe(new Date(t(d) - ((new Date(t(d)).getUTCDay() + 6) % 7) * 864e5));

/**
 * Aplica o mapeamento: soma as contagens do mesmo dia (várias linhas, grupos ou colunas para o mesmo campo) e faz a média
 * das percentagens, tempos e temperaturas. Percentagens em fração (0–1) passam a 0–100.
 */
export function aplicarMapa(folhas: FolhaDados[]): { dados: Omit<DadosSemana, "ficheiros">; dias: number; de: string; ate: string; avisos: string[] } {
  const soma = new Map<string, Map<string, { s: number; n: number }>>();
  const quebras: DadosSemana["quebras"] = {};
  const avisos: string[] = [];
  for (const f of folhas) {
    const iData = f.colunas.find((c) => c.papel === "data")!.indice;
    const iGrupo = f.colunas.find((c) => c.papel === "grupo")?.indice;
    const iServ = f.colunas.find((c) => c.papel === "servico")?.indice;
    const medidas = f.colunas.filter((c) => c.campo && POR_ID.has(c.campo));
    for (const c of medidas) {
      const campo = POR_ID.get(c.campo!)!;
      const vals = f.linhas.map((l) => numero(l[c.indice]));
      const fracao = campo.tipo === "percentagem" && vals.some((v) => v != null) && vals.every((v) => v == null || (v >= 0 && v <= 1));
      f.linhas.forEach((l, k) => {
        const d = dataIso(l[iData]);
        let v = vals[k];
        if (!d || v == null) return;
        if (fracao) v *= 100;
        const dia = soma.get(d) ?? new Map();
        const a = dia.get(campo.id) ?? { s: 0, n: 0 };
        a.s += v; a.n++;
        dia.set(campo.id, a);
        soma.set(d, dia);
        if (campo.tipo === "contagem" && (iGrupo != null || iServ != null)) {
          const chave = `${iServ != null ? String(l[iServ] ?? "").trim() : ""}|${iGrupo != null ? String(l[iGrupo] ?? "").trim() : ""}`;
          const sem = ((quebras[campo.id] ??= {})[segunda(d)] ??= {});
          sem[chave] = (sem[chave] ?? 0) + v;
        }
      });
    }
    if (!medidas.length) avisos.push(`${f.folha}: nenhuma coluna associada a um campo.`);
  }
  const dias: DadosSemana["dias"] = {};
  for (const [d, m] of soma) dias[d] = Object.fromEntries([...m].map(([id, a]) => [id, POR_ID.get(id)!.tipo === "contagem" ? a.s : a.s / a.n]));
  const ds = Object.keys(dias).sort();
  return { dados: { v: 2, dias, quebras }, dias: ds.length, de: ds[0] ?? "", ate: ds.at(-1) ?? "", avisos };
}

/** Junta dados novos: campos do mesmo dia são substituídos; quebras da mesma semana são substituídas (não se somam duas vezes). */
export function juntarDados(base: DadosSemana, novo: Omit<DadosSemana, "ficheiros">): Omit<DadosSemana, "ficheiros"> {
  const dias = { ...base.dias };
  for (const [d, r] of Object.entries(novo.dias)) dias[d] = { ...(dias[d] ?? {}), ...r };
  const quebras: DadosSemana["quebras"] = { ...base.quebras };
  for (const [campo, semanas] of Object.entries(novo.quebras)) quebras[campo] = { ...(quebras[campo] ?? {}), ...semanas };
  return { v: 2, dias, quebras };
}

export type Semana = { semana: string; dias: number; valores: Record<string, number> };

/** Semanas (segunda a domingo): contagens somadas, percentagens/tempos/temperaturas em média dos dias com valor. */
export function porSemana(dados: Pick<DadosSemana, "dias">): Semana[] {
  const m = new Map<string, { dias: Set<string>; acc: Map<string, { s: number; n: number }> }>();
  for (const [d, r] of Object.entries(dados.dias)) {
    const k = segunda(d);
    const s = m.get(k) ?? { dias: new Set(), acc: new Map() };
    s.dias.add(d);
    for (const [id, v] of Object.entries(r)) {
      const a = s.acc.get(id) ?? { s: 0, n: 0 };
      a.s += v; a.n++;
      s.acc.set(id, a);
    }
    m.set(k, s);
  }
  return [...m].sort(([a], [b]) => a.localeCompare(b)).map(([semana, s]) => ({
    semana,
    dias: s.dias.size,
    valores: Object.fromEntries([...s.acc].map(([id, a]) => [id, POR_ID.get(id)?.tipo === "contagem" ? a.s : a.s / a.n])),
  }));
}

/** Tabela «Data + um campo por coluna» para o Workspace (só os campos com algum valor). */
export function tabelaDados(dados: Pick<DadosSemana, "dias">): Table {
  const datas = Object.keys(dados.dias).sort();
  const ids = CAMPOS.map((c) => c.id).filter((id) => datas.some((d) => dados.dias[d][id] != null));
  return {
    nRows: datas.length,
    columns: [
      { name: "Data", type: "date", values: datas.map((d) => new Date(`${d}T00:00:00Z`)) },
      ...ids.map((id) => ({ name: POR_ID.get(id)!.rotulo, type: "number" as const, values: datas.map((d) => dados.dias[d][id] ?? null) })),
    ],
  };
}

/** Dados do formato antigo (v1: lista de registos do Excel «Afluência ao SU») → formato novo. */
const ANTIGO: Record<string, string> = {
  total: "episodios", a0_9: "idade_0_9", a10_19: "idade_10_19", a20_29: "idade_20_29", a30_39: "idade_30_39", a40_49: "idade_40_49",
  a50_59: "idade_50_59", a60_69: "idade_60_69", a70_79: "idade_70_79", a80_89: "idade_80_89", a90_99: "idade_90", a100: "idade_90",
  gastro: "dx_A09", angina: "dx_I20_0", iras: "dx_J00_J06", irai: "dx_J20_J22", diarreia: "dx_R19_7", desidratacao: "dx_E86_0",
  tempoTriagem: "tempo_triagem", falecidos: "obitos_su", internamento: "dest_internamento", uci: "dest_uci", tMed: "tmed", tMin: "tmin", tMax: "tmax",
};
export function converterAntigo(registos: Record<string, unknown>[]): DadosSemana["dias"] {
  const dias: DadosSemana["dias"] = {};
  for (const r of registos) {
    if (typeof r.date !== "string") continue;
    const dia: Record<string, number> = {};
    for (const [k, id] of Object.entries(ANTIGO)) {
      const v = r[k];
      if (typeof v === "number" && Number.isFinite(v)) dia[id] = (dia[id] ?? 0) + v;
    }
    dias[r.date] = dia;
  }
  return dias;
}

/** Valida o que vem do armazenamento (browser ou base partilhada). Aceita o formato antigo e converte-o. */
export function validarDados(x: unknown): DadosSemana | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const ficheiros = Array.isArray(o.ficheiros) ? (o.ficheiros as DadosSemana["ficheiros"]) : [];
  if (o.v === 1 && Array.isArray(o.registos)) return { v: 2, dias: converterAntigo(o.registos as Record<string, unknown>[]), quebras: {}, ficheiros };
  if (o.v !== 2 || !o.dias || typeof o.dias !== "object" || !o.quebras || typeof o.quebras !== "object") return null;
  for (const [d, r] of Object.entries(o.dias as object)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !r || typeof r !== "object") return null;
    if (!Object.entries(r).every(([id, v]) => POR_ID.has(id) && typeof v === "number" && Number.isFinite(v))) return null;
  }
  return { v: 2, dias: o.dias as DadosSemana["dias"], quebras: o.quebras as DadosSemana["quebras"], ficheiros };
}
