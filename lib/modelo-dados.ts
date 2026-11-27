// Folhas do modelo Excel semanal (urgência hospitalar e CSP). Os cabeçalhos são reconhecidos pelas regras de lib/dados-semana.ts.
export const FOLHAS_MODELO: { folha: string; nota: string; cabecalho: string[] }[] = [
  {
    folha: "CH_diario",
    nota: "Uma linha por dia. Percentagens em % (ex.: 12,5) ou em fração do Excel; tempos em minutos.",
    cabecalho: [
      "Data", "Episódios de urgência", "0-9 anos", "10-19 anos", "20-29 anos", "30-39 anos", "40-49 anos", "50-59 anos", "60-69 anos", "70-79 anos", "80-89 anos", "90+ anos",
      "Destino internamento", "Destino UCI", "Síndrome gripal com destino a internamento", "Óbitos hospitalares", "Admissões em UCI",
      "Ocupação enfermarias (%)", "Tempo médio triagem - 1.ª observação (min)", "Tempo médio do episódio até à resolução (min)",
      "% referenciados CS, SNS 24 ou INEM", "% urgentes, muito urgentes e emergentes", "% espera pela triagem superior a 20 min",
      "% 1.ª observação dentro do tempo preconizado (Manchester)", "% readmissão às 72 h",
      "Pulseira vermelha", "Pulseira laranja", "Pulseira amarela", "Pulseira verde", "Pulseira azul", "Pulseira branca",
    ],
  },
  {
    folha: "CH_diagnosticos",
    nota: "Uma linha por dia: número de episódios de urgência com cada código ICD-10 (a proporção é calculada pela app).",
    cabecalho: ["Data", "A09", "E86.0", "I20.0", "I21", "I24.9", "J00-J06", "J09", "J10", "J11", "J20-J22", "J44", "J45", "R11", "R19.7", "T58", "T68"],
  },
  {
    folha: "CH_internamento",
    nota: "Uma linha por dia, serviço de internamento e grupo etário.",
    cabecalho: ["Data", "Serviço", "Grupo etário", "Internamentos por serviço e grupo etário"],
  },
  {
    folha: "CSP",
    nota: "Uma linha por dia e grupo etário (ou uma por semana, com a data da segunda-feira).",
    cabecalho: ["Data", "Grupo etário", "Consultas abertas", "Referenciações SNS 24", "Consultas programadas", "Consultas SAC"],
  },
  {
    folha: "CSP_ICPC2",
    nota: "Uma linha por dia: número de ocorrências por diagnóstico ativo ICPC-2.",
    cabecalho: ["Data", "IRA (R80, R29.01, A77.01, R71-R83, R99)", "A04", "A08", "A88", "D70-D73", "K07", "K77", "S92", "T11"],
  },
];
