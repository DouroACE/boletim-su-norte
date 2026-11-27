// Verificação do catálogo, da leitura flexível e dos indicadores semanais (dados sintéticos): `node scripts/selfcheck-dados-semana.mjs`
import assert from "node:assert/strict";
import { CAMPOS, campoPorNome, analisarFolhas, aplicarMapa, juntarDados, porSemana, tabelaDados, validarDados, VAZIO } from "../lib/dados-semana.ts";
import { FOLHAS_MODELO } from "../lib/modelo-dados.ts";
import { indicadoresDaSemana } from "../lib/su-semana.ts";

// 1. Todos os cabeçalhos do modelo são reconhecidos, cada um num campo diferente.
const esperado = new Map();
for (const f of FOLHAS_MODELO) for (const h of f.cabecalho) {
  if (/^(data|servico|serviço|grupo etario|grupo etário)$/i.test(h)) continue;
  const id = campoPorNome(h);
  assert.ok(id, `sem campo: ${f.folha} · ${h}`);
  if (f.folha !== "CSP") { assert.ok(!esperado.has(id), `repetido: ${h} e ${esperado.get(id)}`); esperado.set(id, h); }
}
assert.ok(CAMPOS.every((c) => c.id && c.padroes.length));
// Nomes de outros ficheiros (ex.: o antigo «Afluência ao SU»).
const outros = { "Total": "episodios", "Infeções agudas do trato respiratório superior": "dx_J00_J06", "Infeções agudas do trato respiratório inferior": "dx_J20_J22",
  "Tempo médio triagem-1.ª observação": "tempo_triagem", "Falecidos": "obitos_su", "UCI": "dest_uci", "Temp_minima": "tmin", "100 ou mais anos": "idade_90",
  "J09-J11": "dx_J09_J11", "Nº total de episódios UH": "episodios", "N.º de episódios": "episodios", "Referenciações SNS24": "csp_sns24", "% referenciados pelo CS, SNS-24 ou INEM": "pct_referenciados" };
for (const [n, id] of Object.entries(outros)) if (id) assert.equal(campoPorNome(n), id, n);

// 2. Leitura: cabeçalho numa linha abaixo de um título, percentagens em fração, formato longo com grupo e serviço.
const d = (k) => new Date(Date.UTC(2026, 10, 9 + k)); // 2026-11-09 é segunda-feira
const folhas = [
  { sheet: "Folha qualquer", data: [["Relatório do SU"], ["Data", "Episódios de urgência", "Ocupação enfermarias (%)", "Coluna estranha"], [d(0), 300, 0.9, "x"], [d(1), 320, 0.92, "y"], ["Total", 620, null, null]] },
  { sheet: "Internamento", data: [["Data", "Serviço", "Grupo etário", "Internamentos por serviço e grupo etário"], [d(0), "Medicina", "80-89", 5], [d(0), "Cirurgia", "80-89", 2], [d(1), "Medicina", "70-79", 3]] },
  { sheet: "Sem datas", data: [["Nome", "Valor"], ["a", 1]] },
];
const lidas = analisarFolhas("teste.xlsx", folhas);
assert.equal(lidas.length, 2);
const c0 = lidas[0].colunas;
assert.equal(c0[0].papel, "data");
assert.equal(c0[1].campo, "episodios");
assert.equal(c0[3].campo, null); // texto: fica para a IA ou para a equipa
const r = aplicarMapa(lidas);
assert.deepEqual(r.dados.dias["2026-11-09"], { episodios: 300, ocupacao_enf: 90, internamento_servico: 7 });
assert.equal(r.dados.dias["2026-11-10"].ocupacao_enf, 92);
assert.deepEqual(r.dados.quebras.internamento_servico["2026-11-09"], { "Medicina|80-89": 5, "Cirurgia|80-89": 2, "Medicina|70-79": 3 });
assert.equal(r.dias, 2);

// 3. Juntar: o mesmo dia é substituído campo a campo; a mesma semana de quebras não se soma duas vezes.
const base = { ...VAZIO, ...juntarDados(VAZIO, r.dados) };
const outra = juntarDados(base, { v: 2, dias: { "2026-11-09": { episodios: 310 } }, quebras: { internamento_servico: { "2026-11-09": { "Medicina|80-89": 6 } } } });
assert.deepEqual(outra.dias["2026-11-09"], { episodios: 310, ocupacao_enf: 90, internamento_servico: 7 });
assert.deepEqual(outra.quebras.internamento_servico["2026-11-09"], { "Medicina|80-89": 6 });

// 4. Semanas e indicadores: 9 semanas estáveis e uma 10.ª com mais procura e menos observações a tempo.
const dias = {};
for (let k = 0; k < 70; k++) {
  const ultima = k >= 63;
  const iso = new Date(Date.UTC(2026, 8, 7 + k)).toISOString().slice(0, 10);
  dias[iso] = { episodios: ultima ? 380 : 300 + (k % 5), dx_J00_J06: ultima ? 40 : 15, dx_J10: ultima ? 12 : 1 + (k % 2), pct_obs_tempo: ultima ? 60 : 80 + (k % 3), csp_abertas: 400 + (k % 7) };
}
const sem = porSemana({ dias });
assert.equal(sem.length, 10);
assert.equal(sem[0].valores.pct_obs_tempo > 79, true); // percentagem em média, não somada
const s = indicadoresDaSemana({ dias });
const nivel = (id) => s.indicadores.find((i) => i.id === id)?.level;
assert.equal(s.semana, "2026-11-09");
assert.equal(nivel("su:episodios"), "alerta");
assert.equal(nivel("su:gripe"), "alerta");
assert.equal(nivel("su:obstempo"), "alerta"); // descer é pior
assert.equal(nivel("su:cspabertas"), "normal");
// Semanas anteriores sem variação e piora na atual: Alerta.
const fixos = {}; for (let k = 0; k < 42; k++) { const iso = new Date(Date.UTC(2026, 8, 7 + k)).toISOString().slice(0, 10); fixos[iso] = { pct_obs_tempo: k >= 35 ? 55 : 75 }; }
assert.equal(indicadoresDaSemana({ dias: fixos }).indicadores.find((i) => i.id === "su:obstempo").level, "alerta");
assert.equal(nivel("su:obitos"), undefined); // sem dados: não entra
assert.ok(s.indicadores.every((i) => /^su:[a-z0-9]+$/.test(i.id)));

// 5. Workspace e validação (formato antigo convertido).
assert.ok(tabelaDados({ dias }).columns.some((c) => c.name === "Episódios de urgência"));
assert.deepEqual(validarDados({ v: 1, registos: [{ date: "2026-01-05", total: 300, a90_99: 4, a100: 1, iras: 9 }], ficheiros: [] }).dias["2026-01-05"], { episodios: 300, idade_90: 5, dx_J00_J06: 9 });
assert.equal(validarDados({ v: 2, dias: { "2026-01-05": { inventado: 1 } }, quebras: {} }), null);
console.log("selfcheck-dados-semana: ok");
