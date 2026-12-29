import { removerConfirmacaoItem } from "@/lib/auditorias/revisao-direcionada";
import {
    atualizarRegistroOffline,
    lerRegistroOffline,
    type EscopoOffline,
    type RespostaOffline,
} from "./registro-auditoria";
import { limparDiagnosticoFoto } from "./diagnostico-fotos";
import { itemSnapshot, esperaProgressiva } from "./politica-fila";

export type AlteracaoResposta = Pick<RespostaOffline, "auditoriaSetorId" | "itemId" | "resultado" | "observacao">;

function chaveResposta(resposta: Pick<RespostaOffline, "auditoriaSetorId" | "itemId">): string {
    return JSON.stringify([resposta.auditoriaSetorId, resposta.itemId]);
}

// Chamado somente pelo fluxo de salvamento, nunca por cada tecla.
export async function registrarRespostaPendente(
    escopo: EscopoOffline,
    alteracao: AlteracaoResposta,
    descartesConfirmados: ReadonlySet<string> = new Set()
): Promise<RespostaOffline> {
    const resposta: RespostaOffline = {
        ...alteracao, revisao: crypto.randomUUID(), falhasEnvio: 0, proximaTentativaEm: 0,
        evidenciasAutorizadas: ["CONFORME", "NAO_APLICAVEL"].includes(alteracao.resultado) ? [...descartesConfirmados] : undefined,
    };
    let fotosRemovidas: string[] = [];
    await atualizarRegistroOffline(escopo, (atual) => {
        const removerFotos = resposta.resultado === "CONFORME" || resposta.resultado === "NAO_APLICAVEL";
        if (removerFotos) {
            fotosRemovidas = atual.evidencias.filter(e => e.itemId === resposta.itemId).map(e => e.operacaoId);
            if (fotosRemovidas.some(id => !descartesConfirmados.has(id))) {
                throw new Error("Existem fotografias não autorizadas para descarte. Confirme a alteração novamente.");
            }
        }
        return {
            ...atual,
            ...(atual.confirmacoesRevisao ? { confirmacoesRevisao: removerConfirmacaoItem(atual.confirmacoesRevisao, resposta.itemId) } : {}),
            respostas: { ...atual.respostas, [chaveResposta(resposta)]: resposta },
            evidencias: removerFotos ? atual.evidencias.filter(e => e.itemId !== resposta.itemId) : atual.evidencias,
        };
    }, { excluir: descartesConfirmados });
    fotosRemovidas.forEach(limparDiagnosticoFoto);
    return resposta;
}

export async function listarRespostasPendentes(escopo: EscopoOffline): Promise<RespostaOffline[]> {
    const registro = await lerRegistroOffline(escopo);
    return Object.values(registro?.respostas ?? {});
}

// Respostas confirmadas também passam para o snapshot na mesma transação.
// Uma confirmação antiga nunca apaga uma edição mais recente.
export async function confirmarRespostaSincronizada(
    escopo: EscopoOffline,
    resposta: RespostaOffline,
    dados: unknown,
): Promise<string> {
    const retorno = dados as { success?: boolean; resposta?: {
        id?: string; auditoriaSetorId?: string; checklistItemId?: string; resultado?: string; observacao?: string | null;
    } } | null;
    const r = retorno?.resposta;
    const aceitaFoto = ["NAO_CONFORME", "PARCIALMENTE_CONFORME"].includes(resposta.resultado);
    const observacao = aceitaFoto ? resposta.observacao.trim() : "";
    if (retorno?.success !== true || typeof r?.id !== "string" || !r.id ||
        r.auditoriaSetorId !== resposta.auditoriaSetorId || r.checklistItemId !== resposta.itemId ||
        r.resultado !== resposta.resultado || (r.observacao ?? "") !== observacao) {
        throw new Error("Confirmação da resposta não corresponde ao envio.");
    }
    const respostaId = r.id;
    await atualizarRegistroOffline(escopo, atual => {
        const item = itemSnapshot(atual, resposta.itemId, resposta.auditoriaSetorId);
        if (!item) throw new Error("Item confirmado não encontrado no snapshot. Resposta preservada.");
        item.resposta = {
            id: respostaId, resultado: resposta.resultado, observacao: observacao || null,
            respondido_em: item.resposta?.respondido_em ?? null,
            evidencias: aceitaFoto && item.resposta?.id === respostaId ? item.resposta.evidencias : [],
        };
        const chave = chaveResposta(resposta);
        const respostas = { ...atual.respostas };
        if (respostas[chave]?.revisao === resposta.revisao) delete respostas[chave];
        return { ...atual, respostas };
    });
    return respostaId;
}
export async function adiarRespostaComFalha(escopo: EscopoOffline, resposta: RespostaOffline, bloqueioEnvio?: string): Promise<void> {
    await atualizarRegistroOffline(escopo, atual => {
        const chave = chaveResposta(resposta);
        const r = atual.respostas[chave];
        if (!r || r.revisao !== resposta.revisao) return atual;
        const falhasEnvio = (r.falhasEnvio ?? 0) + 1;
        return { ...atual, respostas: { ...atual.respostas, [chave]: {
            ...r, falhasEnvio, bloqueioEnvio, proximaTentativaEm: Date.now() + esperaProgressiva(falhasEnvio),
        } } };
    });
}
