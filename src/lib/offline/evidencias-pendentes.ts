import { removerConfirmacaoItem } from "@/lib/auditorias/revisao-direcionada";
import { atualizarRegistroOffline, lerRegistroOffline, type EscopoOffline, type EvidenciaOffline } from "./registro-auditoria";

import { fotoEmEnvio, limparDiagnosticoFoto } from "./diagnostico-fotos";

export async function registrarEvidenciaPendente(
    escopo: EscopoOffline,
    alteracao: Omit<EvidenciaOffline, "operacaoId">,
    idsConfirmados: string[] = []
): Promise<EvidenciaOffline> {
    if (alteracao.tipo !== "remover") {
        if (!alteracao.arquivo || alteracao.arquivo.size > 10 * 1024 * 1024) {
            throw new Error("A imagem deve ter no máximo 10 MB.");
        }
        if (!["image/jpeg", "image/png", "image/webp"].includes(alteracao.arquivo.type)) {
            throw new Error("Formato de imagem não suportado.");
        }
    }
    let arquivo = alteracao.arquivo;
    if (alteracao.tipo !== "remover" && arquivo) {
        const bytes = await arquivo.arrayBuffer();
        if (bytes.byteLength === 0 || bytes.byteLength !== arquivo.size) {
            throw new Error("Não foi possível ler a fotografia completa.");
        }
        arquivo = new Blob([bytes], { type: arquivo.type });
    }
    const operacao: EvidenciaOffline = { ...alteracao, arquivo, operacaoId: crypto.randomUUID() };
    await atualizarRegistroOffline(escopo, (atual) => {
        if (alteracao.tipo === "adicionar") {
            const snapshot = atual.snapshot as { setores?: { secoes: { itens: { id: string; resposta?: { evidencias: { id: string }[] } | null }[] }[] }[] } | undefined;
            const item = snapshot?.setores?.flatMap(s => s.secoes.flatMap(secao => secao.itens)).find(i => i.id === alteracao.itemId);
            const ids = new Set([...idsConfirmados, ...(item?.resposta?.evidencias ?? []).map(e => e.id)]);
            for (const e of atual.evidencias) {
                if (e.itemId === alteracao.itemId && e.tipo === "adicionar") ids.add(e.operacaoId);
            }
            if (ids.size >= 2) throw new Error("Limite de duas fotografias por item atingido.");
        }
        return { ...atual, ...(atual.confirmacoesRevisao ? { confirmacoesRevisao: removerConfirmacaoItem(atual.confirmacoesRevisao, alteracao.itemId) } : {}), evidencias: [...atual.evidencias, operacao] };
    });
    return operacao;
}

export async function listarEvidenciasPendentes(escopo: EscopoOffline): Promise<EvidenciaOffline[]> {
    return (await lerRegistroOffline(escopo))?.evidencias ?? [];
}

export async function confirmarEvidenciaSincronizada(
    escopo: EscopoOffline,
    operacaoId: string
): Promise<void> {
    await atualizarRegistroOffline(escopo, (atual) => ({
        ...atual,
        evidencias: atual.evidencias.filter((e) => e.operacaoId !== operacaoId),
    }));
    limparDiagnosticoFoto(operacaoId);
}

// Mantém o mesmo ID e Blob; apenas reposiciona uma operação já existente.
export function fotoNoFimDaFila(evidencias: EvidenciaOffline[], operacaoId: string): EvidenciaOffline[] {
    const foto = evidencias.find(e => e.operacaoId === operacaoId);
    if (!foto || !foto.arquivo || foto.tipo === "remover") return evidencias;
    return [...evidencias.filter(e => e.operacaoId !== operacaoId), { ...foto, reenvioSolicitado: true }];
}

export async function reenfileirarEvidenciaPendente(escopo: EscopoOffline, operacaoId: string): Promise<boolean> {
    let reposicionada = false;
    await atualizarRegistroOffline(escopo, atual => {
        if (fotoEmEnvio(operacaoId)) return atual;
        const evidencias = fotoNoFimDaFila(atual.evidencias, operacaoId);
        reposicionada = evidencias !== atual.evidencias;
        return reposicionada ? { ...atual, evidencias } : atual;
    });
    return reposicionada;
}
