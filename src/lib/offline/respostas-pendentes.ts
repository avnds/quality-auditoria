import {
    atualizarRegistroOffline,
    lerRegistroOffline,
    type EscopoOffline,
    type RespostaOffline,
} from "./registro-auditoria";

export type AlteracaoResposta = Omit<RespostaOffline, "revisao">;

function chaveResposta(resposta: Pick<RespostaOffline, "auditoriaSetorId" | "itemId">): string {
    return JSON.stringify([resposta.auditoriaSetorId, resposta.itemId]);
}

// Chamado somente pelo fluxo de salvamento, nunca por cada tecla.
export async function registrarRespostaPendente(
    escopo: EscopoOffline,
    alteracao: AlteracaoResposta
): Promise<RespostaOffline> {
    const resposta = { ...alteracao, revisao: crypto.randomUUID() };
    await atualizarRegistroOffline(escopo, (atual) => ({
        ...atual,
        respostas: { ...atual.respostas, [chaveResposta(resposta)]: resposta },
        evidencias: resposta.resultado === "CONFORME" || resposta.resultado === "NAO_APLICAVEL"
            ? atual.evidencias.filter(e => e.itemId !== resposta.itemId)
            : atual.evidencias,
    }));
    return resposta;
}

export async function listarRespostasPendentes(escopo: EscopoOffline): Promise<RespostaOffline[]> {
    const registro = await lerRegistroOffline(escopo);
    return Object.values(registro?.respostas ?? {});
}

// Uma confirmação antiga não pode apagar uma edição mais recente.
export async function confirmarRespostaSincronizada(
    escopo: EscopoOffline,
    resposta: RespostaOffline
): Promise<void> {
    await atualizarRegistroOffline(escopo, (atual) => {
        const chave = chaveResposta(resposta);
        if (atual.respostas[chave]?.revisao !== resposta.revisao) return atual;
        const respostas = { ...atual.respostas };
        delete respostas[chave];
        return { ...atual, respostas };
    });
}
