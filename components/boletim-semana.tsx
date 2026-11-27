"use client";
// Boletim da semana: a equipa larga o Excel com os dados da urgência hospitalar e dos CSP (os únicos que não são públicos).
// O ficheiro é lido neste browser; as regras e, para o resto, a IA (só com os nomes das colunas) associam cada coluna a um campo;
// a equipa confirma; o relatório compara a semana com as 8 anteriores e a IA escreve síntese e flags a partir de indicadores agregados.
import { useEffect, useMemo, useState } from "react";
import { Chip, fmt, fmtDate } from "@/components/ui";
import { SimpleLine } from "@/components/charts";
import { CAMPOS, GRUPOS, POR_ID, VAZIO, aplicarMapa, analisarFolhas, juntarDados, porSemana, validarDados, type DadosSemana, type FolhaDados, type Linha } from "@/lib/dados-semana";
import { indicadoresDaSemana, type Indicator } from "@/lib/su-semana";
import { parseCSV } from "@/lib/analise";
import type { AiFlag } from "@/lib/ai";
import { apagar as apagarPartilhado, guardar } from "@/lib/partilha";

export const CHAVE_SU = "su-semanal-v1" as const;
export const CHAVE_BOLETIM = "boletim-semana-v1" as const;

type FlagsSU = { flags: AiFlag[]; sintese: string[]; model: string; generated: string };
/** O boletim da semana guardado para a página Comunicação. */
export type BoletimGuardado = FlagsSU & { semana: string; assinatura: string; indicadores: Indicator[]; gerado: string };
type Pendente = { nomes: string[]; folhas: FolhaDados[] };

/** Dados guardados neste browser (o formato antigo é convertido; vazio se não houver ou estiverem corrompidos). */
export function lerSU(): DadosSemana {
  try {
    return validarDados(JSON.parse(localStorage.getItem(CHAVE_SU) ?? "null")) ?? VAZIO;
  } catch {
    return VAZIO;
  }
}

/** Boletim da semana guardado (síntese e flags), ou null. */
export function lerBoletim(): BoletimGuardado | null {
  try {
    const j = JSON.parse(localStorage.getItem(CHAVE_BOLETIM) ?? "null") as BoletimGuardado | null;
    return j && /^\d{4}-\d{2}-\d{2}$/.test(j.semana) && Array.isArray(j.flags) && Array.isArray(j.sintese) ? j : null;
  } catch {
    return null;
  }
}

/** Sem IA: uma flag por indicador em Atenção ou Alerta. */
function flagsRegras(ind: Indicator[]): FlagsSU {
  const sinais = ind.filter((i) => i.level === "alerta" || i.level === "atencao").sort((a, b) => (a.level === "alerta" ? -1 : 0) - (b.level === "alerta" ? -1 : 0));
  return {
    flags: sinais.map((i) => ({ indicadores: [i.id], level: i.level, titulo: i.label, evidencia: i.detail, investigar: "" })),
    sintese: [sinais.length ? `${sinais.length} indicador(es) acima do esperado face às 8 semanas anteriores: ${sinais.map((i) => i.label).join("; ")}.` : "Nenhum indicador acima do esperado face às semanas anteriores."],
    model: "regras estatísticas",
    generated: "regras",
  };
}

const PAPEL: Record<string, string> = { data: "Data", grupo: "Grupo etário", servico: "Serviço" };
const ORIGEM: Record<string, string> = { regra: "reconhecida", ia: "sugerida pela IA", manual: "escolhida à mão" };
const dataPt = (iso: string) => iso.split("-").reverse().join("/");
const valorTxt = (id: string, v: number) => {
  const tipo = POR_ID.get(id)?.tipo;
  return tipo === "contagem" ? fmt(v) : `${fmt(v, 1)}${tipo === "percentagem" ? " %" : tipo === "minutos" ? " min" : " °C"}`;
};

export function BoletimSemana() {
  const [dados, setDados] = useState<DadosSemana>(VAZIO);
  const [pendente, setPendente] = useState<Pendente | null>(null);
  const [flagsSU, setFlagsSU] = useState<FlagsSU | null>(null);
  const [aGerar, setAGerar] = useState(false);
  const [arrastar, setArrastar] = useState(false);
  const [estado, setEstado] = useState("");

  useEffect(() => setDados(lerSU()), []);
  const semanas = useMemo(() => porSemana(dados), [dados]);
  const semanaSU = useMemo(() => indicadoresDaSemana(dados), [dados]);
  const assinatura = semanaSU ? `${semanaSU.semana}|${semanaSU.indicadores.map((i) => i.detail).join("|")}` : "";

  async function gerar(forcar = false) {
    if (!semanaSU) return;
    const guardado = lerBoletim();
    if (!forcar && guardado?.assinatura === assinatura) { setFlagsSU(guardado); return; }
    const regras = flagsRegras(semanaSU.indicadores);
    setFlagsSU(regras);
    setAGerar(true);
    let r: FlagsSU = regras;
    try {
      const res = await fetch("/api/analise-ia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo: "flags-su", semana: semanaSU.semana, indicadores: semanaSU.indicadores }) });
      const j = (await res.json()) as { ok: boolean; flags?: AiFlag[]; text?: string[]; model?: string; generated?: string };
      if (j.ok && j.flags && j.text) r = { flags: j.flags, sintese: j.text, model: j.model ?? "", generated: j.generated ?? "ia" };
    } catch {
      /* sem servidor: ficam as regras */
    }
    setAGerar(false);
    setFlagsSU(r);
    guardar(CHAVE_BOLETIM, { ...r, semana: semanaSU.semana, assinatura, indicadores: semanaSU.indicadores, gerado: new Date().toISOString() } satisfies BoletimGuardado);
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (semanaSU) void gerar(); else setFlagsSU(null); }, [assinatura]);

  /** Lê os ficheiros, aplica as regras e pede à IA sugestões (só com os nomes) para as colunas de números que sobram. */
  async function ler(lista: File[]) {
    if (!lista.length) return;
    setEstado("A ler…");
    const folhas: FolhaDados[] = [];
    const notas: string[] = [];
    for (const f of lista) {
      try {
        const ext = f.name.split(".").pop()?.toLowerCase();
        const brutas: { sheet: string; data: Linha[] }[] = ext === "csv" ? [{ sheet: "CSV", data: parseCSV(await f.text()) }]
          : ext === "xlsx" ? ((await (await import("read-excel-file/browser")).default(f)) as unknown as { sheet: string; data: Linha[] }[]) : [];
        if (!brutas.length) { notas.push(`${f.name}: use .xlsx ou .csv.`); continue; }
        const lidas = analisarFolhas(f.name, brutas);
        if (!lidas.length) notas.push(`${f.name}: nenhuma folha com uma coluna de datas.`);
        folhas.push(...lidas);
      } catch (e) {
        notas.push(`${f.name}: não foi possível ler (${(e as Error).message}).`);
      }
    }
    if (!folhas.length) { setEstado(notas.join(" ")); return; }
    const semCampo = folhas.flatMap((fd, fi) => fd.colunas.filter((c) => !c.papel && !c.campo && c.tipo === "numero").map((c) => ({ chave: `${fi}:${c.indice}`, folha: fd.folha, nome: c.nome, tipo: c.tipo })));
    if (semCampo.length) {
      setEstado(`A pedir à IA sugestões para ${semCampo.length} coluna(s) (só os nomes)…`);
      try {
        const res = await fetch("/api/analise-ia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo: "mapear-colunas", colunas: semCampo }) });
        const j = (await res.json()) as { ok: boolean; mapa?: Record<string, string | null> };
        for (const [chave, campo] of Object.entries(j.ok ? j.mapa ?? {} : {})) {
          const [fi, ci] = chave.split(":").map(Number);
          const col = folhas[fi]?.colunas.find((c) => c.indice === ci);
          if (col && campo) { col.campo = campo; col.origem = "ia"; }
        }
        if (!j.ok) notas.push("A IA não respondeu: escolha à mão as colunas que faltam.");
      } catch {
        notas.push("A IA não respondeu: escolha à mão as colunas que faltam.");
      }
    }
    setPendente({ nomes: lista.map((f) => f.name), folhas });
    setEstado(["Reveja as colunas e confirme.", ...notas].join(" "));
  }

  function mudarCampo(fi: number, indice: number, campo: string) {
    setPendente((p) => p && { ...p, folhas: p.folhas.map((f, k) => (k !== fi ? f : { ...f, colunas: f.colunas.map((c) => (c.indice !== indice ? c : { ...c, campo: campo || null, origem: campo ? "manual" : null })) })) });
  }

  function confirmar() {
    if (!pendente) return;
    const r = aplicarMapa(pendente.folhas);
    if (!r.dias) { setEstado("Nenhum dia com valores nas colunas escolhidas."); return; }
    const novo: DadosSemana = { ...juntarDados(dados, r.dados), ficheiros: [...dados.ficheiros, { nome: pendente.nomes.join(", "), dias: r.dias, de: r.de, ate: r.ate, carregado: new Date().toISOString().slice(0, 10) }] };
    const ok = guardar(CHAVE_SU, novo);
    setDados(novo);
    setPendente(null);
    setEstado(`${r.dias} dia(s) carregados (${dataPt(r.de)} a ${dataPt(r.ate)}).${r.avisos.length ? ` ${r.avisos.join(" ")}` : ""}${ok ? "" : " Não foi possível guardar neste browser."}`);
  }

  function apagar() {
    if (!window.confirm("Apagar os dados da semana e o boletim deste browser? Os ficheiros originais não são afetados.")) return;
    apagarPartilhado(CHAVE_SU);
    apagarPartilhado(CHAVE_BOLETIM);
    setDados(VAZIO);
    setEstado("Dados apagados deste browser.");
  }

  const zona = (
    <div
      className={`zona-largar${arrastar ? " ativa" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setArrastar(true); }}
      onDragLeave={() => setArrastar(false)}
      onDrop={(e) => { e.preventDefault(); setArrastar(false); void ler(Array.from(e.dataTransfer.files)); }}
    >
      <p><b>Largue aqui o Excel da semana</b> (urgência hospitalar e CSP), ou escolha o ficheiro. Pode ter nomes de colunas diferentes do modelo.</p>
      <div className="row-actions">
        <label className="btn">
          Escolher ficheiro(s)
          <input type="file" accept=".xlsx,.csv" multiple className="sr-only" onChange={(e) => { void ler(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </label>
        <a className="btn ghost" href="/api/modelo-dados" download>Descarregar modelo Excel</a>
        {semanaSU && <button type="button" className="btn ghost" onClick={() => void gerar(true)} disabled={aGerar}>{aGerar ? "A gerar…" : "Gerar de novo com IA"}</button>}
        {Object.keys(dados.dias).length > 0 && <button type="button" className="btn danger" onClick={apagar}>Apagar dados deste browser</button>}
      </div>
    </div>
  );

  const revisao = pendente && (
    <div className="card revisao-colunas">
      <h3>Colunas encontradas</h3>
      <p className="hint">As regras reconhecem os nomes habituais; a IA sugere os restantes só a partir dos nomes (os valores não saem deste browser). Corrija o que for preciso e confirme.</p>
      {pendente.folhas.map((f, fi) => (
        <details key={fi} open={f.colunas.some((c) => c.origem === "ia" || (!c.papel && !c.campo && c.tipo === "numero"))}>
          <summary>{f.ficheiro} · {f.folha}: {f.colunas.filter((c) => c.campo).length} coluna(s) com campo, {f.linhas.length} linha(s)</summary>
          <div className="table-wrap">
            <table className="uls-table">
              <thead><tr><th scope="col">Coluna</th><th scope="col">Campo</th><th scope="col">Origem</th></tr></thead>
              <tbody>
                {f.colunas.map((c) => (
                  <tr key={c.indice}>
                    <th scope="row">{c.nome}</th>
                    <td data-label="Campo">
                      {c.papel ? <span>{PAPEL[c.papel]}</span> : (
                        <select aria-label={`Campo para ${c.nome}`} value={c.campo ?? ""} onChange={(e) => mudarCampo(fi, c.indice, e.target.value)}>
                          <option value="">Ignorar</option>
                          {GRUPOS.map((g) => <optgroup key={g} label={g}>{CAMPOS.filter((x) => x.grupo === g).map((x) => <option key={x.id} value={x.id}>{x.rotulo}</option>)}</optgroup>)}
                        </select>
                      )}
                    </td>
                    <td data-label="Origem"><small>{c.papel ? "coluna de apoio" : c.origem ? ORIGEM[c.origem] : c.tipo === "numero" ? "sem campo" : "texto (ignorada)"}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
      <div className="row-actions">
        <button type="button" className="btn" onClick={confirmar}>Usar estes dados</button>
        <button type="button" className="btn ghost" onClick={() => { setPendente(null); setEstado(""); }}>Cancelar</button>
      </div>
    </div>
  );

  if (!semanas.length) {
    return (
      <section id="local" aria-labelledby="h-local" className="card">
        <h2 id="h-local">Boletim da semana · urgência hospitalar e CSP (equipa)</h2>
        <p className="hint">Os dados públicos deste boletim atualizam-se sozinhos. Os da urgência hospitalar e dos CSP não são públicos: a equipa larga aqui, todas as semanas, o Excel com esses dados. O ficheiro é lido só neste browser e o relatório da semana é montado com síntese e flags de IA.</p>
        {zona}
        <p className="hint" role="status" aria-live="polite">{estado}</p>
        {revisao}
      </section>
    );
  }

  const atual = semanas.at(-1)!;
  const base = semanas.slice(-9, -1);
  const mediaBase = (id: string) => { const v = base.map((s) => s.valores[id]).filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const evolucao = (id: string, porDia = false) => semanas.slice(-26).filter((s) => s.valores[id] != null).map((s) => ({ date: s.semana, value: porDia ? s.valores[id] / s.dias : s.valores[id] }));
  const quebra = (id: string) => dados.quebras[id]?.[atual.semana];
  const internamento = quebra("internamento_servico");
  const grupos = (q: Record<string, number>) => [...new Set(Object.keys(q).map((k) => k.split("|")[1]))].sort();
  const servicos = (q: Record<string, number>) => [...new Set(Object.keys(q).map((k) => k.split("|")[0]))].sort();
  const cspIds = ["csp_abertas", "csp_sns24", "csp_programadas", "csp_sac"].filter((id) => quebra(id));

  return (
    <section id="local" aria-labelledby="h-local">
      <div className="section-head">
        <h2 id="h-local">Boletim da semana de {fmtDate(atual.semana, { day: "numeric", month: "long", year: "numeric" })} · urgência hospitalar e CSP</h2>
        <p>{atual.dias} dia(s) com dados nesta semana; comparação com as {base.length} semanas anteriores. Ficheiros: {dados.ficheiros.map((f) => f.nome).join("; ") || "—"}.</p>
      </div>
      {zona}
      <p className="hint" role="status" aria-live="polite">{estado}</p>
      {revisao}

      {semanaSU && flagsSU && (
        <article className="card ai flags-su" style={{ margin: "16px 0" }} aria-labelledby="h-flags-su">
          <div className="ai-meta">
            <h3 id="h-flags-su">Síntese e flags da semana</h3>
            <span className="tag">{aGerar ? "A gerar com IA…" : flagsSU.generated === "ia" ? `Gerado por IA · ${flagsSU.model}` : "Regras estatísticas"}</span>
            <span className="tag warn">Por validar pela equipa de Saúde Pública</span>
          </div>
          <p className="hint">O nível de cada flag vem das regras (z ≥ 1 Atenção, z ≥ 2 Alerta, face às semanas anteriores); a IA só junta e explica os indicadores.</p>
          {flagsSU.sintese.length > 0 && <ul className="sintese-su">{flagsSU.sintese.map((l, i) => <li key={i}>{l}</li>)}</ul>}
          {flagsSU.flags.length ? (
            <div className="patterns">
              {flagsSU.flags.map((f, i) => (
                <article key={i} className={`pattern lv-${f.level}`}>
                  <Chip level={f.level} />
                  <h3>{f.titulo}</h3>
                  {f.evidencia && <p>{f.evidencia}</p>}
                  {f.investigar && <p><b>A verificar:</b> {f.investigar}</p>}
                  <p className="hint">Indicadores: {f.indicadores.map((id) => semanaSU.indicadores.find((x) => x.id === id)?.label ?? id).join("; ")}</p>
                </article>
              ))}
            </div>
          ) : <p>Nenhum indicador acima do esperado face às semanas anteriores.</p>}
          <details className="method">
            <summary>Indicadores da semana</summary>
            <ul>{semanaSU.indicadores.map((x) => <li key={x.id}><Chip level={x.level} /> <b>{x.label}.</b> {x.detail}</li>)}</ul>
          </details>
        </article>
      )}

      {GRUPOS.map((g) => {
        const campos = CAMPOS.filter((c) => c.grupo === g && atual.valores[c.id] != null);
        if (!campos.length) return null;
        const prop = g === "Diagnósticos ICD-10 (CH)" && atual.valores.episodios;
        return (
          <details key={g} className="card dobra" open={g !== "Contexto"} style={{ marginTop: 16 }}>
            <summary><h3>{g}</h3></summary>
            <div className="table-wrap">
              <table className="uls-table">
                <thead><tr><th scope="col">Indicador</th><th scope="col">Esta semana</th>{prop && <th scope="col">% dos episódios</th>}<th scope="col">Média das {base.length} semanas anteriores</th><th scope="col">Variação</th></tr></thead>
                <tbody>
                  {campos.map((c) => {
                    const v = atual.valores[c.id], m = mediaBase(c.id);
                    return (
                      <tr key={c.id}>
                        <th scope="row">{c.rotulo}</th>
                        <td data-label="Esta semana" className="num">{valorTxt(c.id, v)}</td>
                        {prop && <td data-label="% dos episódios">{fmt((100 * v) / (atual.valores.episodios as number), 2)} %</td>}
                        <td data-label="Média anterior">{m == null ? "—" : valorTxt(c.id, m)}</td>
                        <td data-label="Variação">{m ? `${v >= m ? "+" : "−"}${fmt(Math.abs((100 * (v - m)) / m), 0)} %` : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}

      <div className="grid g-2" style={{ marginTop: 16 }}>
        {evolucao("episodios").length > 1 && (
          <article className="card"><h3>Episódios de urgência por dia (média semanal)</h3><SimpleLine data={evolucao("episodios", true)} unit="/dia" label="Média diária de episódios de urgência por semana" digits={0} /></article>
        )}
        {evolucao("csp_abertas").length > 1 && (
          <article className="card"><h3>Consultas abertas nos CSP por semana</h3><SimpleLine data={evolucao("csp_abertas")} unit="" label="Consultas abertas nos CSP por semana" color="var(--c4)" digits={0} /></article>
        )}
      </div>

      {internamento && (
        <details className="card dobra" open style={{ marginTop: 16 }}>
          <summary><h3>Internamentos por serviço e grupo etário (semana)</h3></summary>
          <div className="table-wrap">
            <table className="uls-table">
              <thead><tr><th scope="col">Serviço</th>{grupos(internamento).map((gr) => <th key={gr} scope="col">{gr || "—"}</th>)}<th scope="col">Total</th></tr></thead>
              <tbody>
                {servicos(internamento).map((s) => (
                  <tr key={s}>
                    <th scope="row">{s || "—"}</th>
                    {grupos(internamento).map((gr) => <td key={gr} data-label={gr}>{fmt(internamento[`${s}|${gr}`] ?? 0)}</td>)}
                    <td data-label="Total" className="num">{fmt(Object.entries(internamento).filter(([k]) => k.startsWith(`${s}|`)).reduce((a, [, n]) => a + n, 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {cspIds.length > 0 && (
        <details className="card dobra" open style={{ marginTop: 16 }}>
          <summary><h3>CSP por grupo etário (semana)</h3></summary>
          <div className="table-wrap">
            <table className="uls-table">
              <thead><tr><th scope="col">Grupo etário</th>{cspIds.map((id) => <th key={id} scope="col">{POR_ID.get(id)!.rotulo}</th>)}</tr></thead>
              <tbody>
                {[...new Set(cspIds.flatMap((id) => grupos(quebra(id)!)))].sort().map((gr) => (
                  <tr key={gr}>
                    <th scope="row">{gr || "—"}</th>
                    {cspIds.map((id) => <td key={id} data-label={POR_ID.get(id)!.rotulo}>{fmt(Object.entries(quebra(id)!).filter(([k]) => k.split("|")[1] === gr).reduce((a, [, n]) => a + n, 0))}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
