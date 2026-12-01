import { atualizarRegistroOffline, lerRegistroOffline, type EscopoOffline, type EvidenciaOffline } from "./registro-auditoria";

export async function registrarEvidenciaPendente(
    escopo: EscopoOffline,
    alteracao: Omit<EvidenciaOffline, "operacaoId">
): Promise<EvidenciaOffline> {
    if (alteracao.tipo !== "remover") {
        if (!alteracao.arquivo || alteracao.arquivo.size > 10 * 1024 * 1024) {
            throw new Error("A imagem deve ter no máximo 10 MB.");
        }
        if (!["image/jpeg", "image/png", "image/webp"].includes(alteracao.arquivo.type)) {
            throw new Error("Formato de imagem não suportado.");
        }
    }
    const operacao = { ...alteracao, operacaoId: crypto.randomUUID() };
    await atualizarRegistroOffline(escopo, (atual) => ({
        ...atual,
        evidencias: [...atual.evidencias, operacao],
    }));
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
}
