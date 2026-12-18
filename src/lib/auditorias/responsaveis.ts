type NomesResponsaveis = {
    gerente_setor_nome?: unknown;
    encarregado_nome?: unknown;
    responsaveis_legado?: boolean;
};

function nome(valor: unknown): string | null {
    return typeof valor === "string" ? valor.trim() || null : null;
}

// As auditorias antigas guardavam somente um par de responsáveis para a
// auditoria inteira. Preserve os nomes originais sem consultar o cadastro atual
// e identifique expressamente que não havia individualização por setor.
export function responsaveisHistoricosDoSetor(setor: NomesResponsaveis, auditoria: NomesResponsaveis) {
    const gerente = nome(setor.gerente_setor_nome);
    const encarregado = nome(setor.encarregado_nome);
    if (setor.responsaveis_legado !== undefined) {
        return { gerente_setor_nome: gerente, encarregado_nome: encarregado, responsaveis_legado: setor.responsaveis_legado };
    }
    const gerenteLegado = nome(auditoria.gerente_setor_nome);
    const encarregadoLegado = nome(auditoria.encarregado_nome);
    // Ambos NULL significam ausência de individualização antiga. Uma string
    // vazia gravada numa edição explícita significa "Não informado".
    const legado = setor.gerente_setor_nome == null && setor.encarregado_nome == null &&
        Boolean(gerenteLegado || encarregadoLegado);
    return {
        gerente_setor_nome: legado ? gerenteLegado : gerente,
        encarregado_nome: legado ? encarregadoLegado : encarregado,
        responsaveis_legado: legado,
    };
}
