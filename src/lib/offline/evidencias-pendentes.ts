import { compactarFotografia, nomeFotografiaCompactada, LIMITE_FOTOGRAFIA_ENVIO } from "./compactar-fotografia";
import { atualizarRegistroOffline, lerRegistroOffline, type EscopoOffline, type EvidenciaOffline } from "./registro-auditoria";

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
    let nomeArquivo = alteracao.nomeArquivo;
    let bloqueioEnvio: EvidenciaOffline["bloqueioEnvio"];
    if (alteracao.tipo !== "remover" && arquivo) {
        const original = arquivo;
        try {
            arquivo = await compactarFotografia(original);
            if (arquivo !== original) nomeArquivo = nomeFotografiaCompactada(nomeArquivo, arquivo);
        } catch {
            arquivo = original;
            bloqueioEnvio = "COMPACTACAO";
        }
    }
    const operacao: EvidenciaOffline = { ...alteracao, arquivo, nomeArquivo, bloqueioEnvio, operacaoId: crypto.randomUUID() };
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
        return { ...atual, evidencias: [...atual.evidencias, operacao] };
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
}

/** Recupera uma operação antiga sem criar outro ID nem ressuscitar uma operação cancelada. */
export async function prepararEvidenciaPendenteParaEnvio(
    escopo: EscopoOffline,
    operacaoId: string
): Promise<EvidenciaOffline | undefined> {
    const anterior = (await lerRegistroOffline(escopo))?.evidencias.find(e => e.operacaoId === operacaoId);
    if (!anterior?.arquivo || anterior.arquivo.size <= LIMITE_FOTOGRAFIA_ENVIO) return anterior;
    const original = anterior.arquivo;
    const compactado = await compactarFotografia(original);
    if (!compactado.size || compactado.size > LIMITE_FOTOGRAFIA_ENVIO) throw new Error("Fotografia acima do limite seguro.");
    const registro = await atualizarRegistroOffline(escopo, atual => ({
        ...atual,
        evidencias: atual.evidencias.map(e => {
            if (e.operacaoId !== operacaoId || !e.arquivo || e.arquivo.size <= LIMITE_FOTOGRAFIA_ENVIO) return e;
            if (e.arquivo.size !== original.size || e.arquivo.type !== original.type) throw new Error("Fotografia pendente alterada durante o processamento.");
            return { ...e, arquivo: compactado, nomeArquivo: nomeFotografiaCompactada(e.nomeArquivo, compactado) };
        }),
    }));
    return registro.evidencias.find(e => e.operacaoId === operacaoId);
}
