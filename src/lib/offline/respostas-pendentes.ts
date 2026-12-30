import { removerConfirmacaoItem } from "@/lib/auditorias/revisao-direcionada";
import {
    atualizarRegistroOffline,
    lerRegistroOffline,
    type EscopoOffline,
    type RespostaOffline,
} from "./registro-auditoria";
import { limparDiagnosticoFoto } from "./diagnostico-fotos";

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
    let fotosRemovidas: string[] = [];
    await atualizarRegistroOffline(escopo, (atual) => {
        const removerFotos = resposta.resultado === "CONFORME" || resposta.resultado === "NAO_APLICAVEL";
        if (removerFotos) fotosRemovidas = atual.evidencias.filter(e => e.itemId === resposta.itemId).map(e => e.operacaoId);
        return {
            ...atual,
            ...(atual.confirmacoesRevisao ? { confirmacoesRevisao: removerConfirmacaoItem(atual.confirmacoesRevisao, resposta.itemId) } : {}),
            respostas: { ...atual.respostas, [chaveResposta(resposta)]: resposta },
            evidencias: removerFotos ? atual.evidencias.filter(e => e.itemId !== resposta.itemId) : atual.evidencias,
        };
    });
    fotosRemovidas.forEach(limparDiagnosticoFoto);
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
