// Usa a ação DEVOLVIDA já prevista no schema do histórico.
// O prefixo distingue uma reabertura de finalizada da devolução normal.
export function prefixoReabertura(versaoId: string): string {
    return `Reabertura de relatório [${versaoId}]`;
}

// Os fragmentos usam aliases fixos: av (versão) e r (relatório).
const filtroReabertura = `
    h.auditoria_id = av.auditoria_id
    AND h.acao = 'DEVOLVIDA'
    AND instr(h.detalhes, 'Reabertura de relatório [' || av.id || ']') = 1
`;

export const ULTIMA_REABERTURA_SQL = `(
    SELECT h.id FROM auditoria_historico h
    WHERE ${filtroReabertura}
    ORDER BY julianday(h.criado_em) DESC, h.id DESC
    LIMIT 1
)`;

// Histórico anterior sem reabertura mantém o PDF válido.
// Após reabertura, só um PDF gerado depois do evento pode ser baixado.
export const RELATORIO_ATUAL_SQL = `NOT EXISTS (
    SELECT 1 FROM auditoria_historico h
    WHERE ${filtroReabertura}
      AND (
          julianday(r.gerado_em) IS NULL
          OR julianday(h.criado_em) IS NULL
          OR julianday(h.criado_em) >= julianday(r.gerado_em)
      )
)`;
