import { removerConfirmacaoItem } from "@/lib/auditorias/revisao-direcionada";
import { atualizarRegistroOffline, lerRegistroOffline, prepararBytesFotografia, type BytesFotografia, type EscopoOffline, type EvidenciaOffline } from "./registro-auditoria";
import { fotoEmEnvio, limparDiagnosticoFoto, refletirContadoresFoto, lerDiagnosticoFoto } from "./diagnostico-fotos";
import { solicitarPersistenciaOffline } from "./persistencia";

import { itemSnapshot, esperaProgressiva, timeoutFotografia } from "./politica-fila";

export async function registrarEvidenciaPendente(
    escopo: EscopoOffline,
    alteracao: Pick<EvidenciaOffline, "itemId" | "evidenciaId" | "tipo" | "arquivo" | "nomeArquivo">,
    idsConfirmados: string[] = [],
    idCaptura?: string
): Promise<EvidenciaOffline> {
    if (alteracao.tipo === "remover" || !alteracao.arquivo) throw new Error("Selecione uma fotografia.");
    const arquivo = alteracao.arquivo;
    if (arquivo.size > 10 * 1024 * 1024) throw new Error("A imagem deve ter no máximo 10 MB.");
    if (!["image/jpeg", "image/png", "image/webp"].includes(arquivo.type)) throw new Error("Formato de imagem não suportado.");
    if (alteracao.tipo === "substituir" && !alteracao.evidenciaId) throw new Error("Fotografia original não identificada.");
    void solicitarPersistenciaOffline();
    const bytes = await prepararBytesFotografia(arquivo);
    const { arquivo: _arquivo, ...dados } = alteracao;
    const operacao: EvidenciaOffline = { ...dados, operacaoId: idCaptura ?? crypto.randomUUID(), criadaEm: Date.now(), tentativas: 0, falhas: 0, proximaTentativaEm: 0 };
    const registro = await atualizarRegistroOffline(escopo, atual => {
        const existente = atual.evidencias.find(e => e.operacaoId === operacao.operacaoId);
        if (existente) {
            if (!idCaptura || existente.itemId !== operacao.itemId || existente.tipo !== operacao.tipo ||
                existente.evidenciaId !== operacao.evidenciaId || existente.arquivoLocal?.sha256 !== bytes.sha256) {
                throw new Error("Identificador da captura em conflito.");
            }
            // Repetir uma mesma reserva não cria uma segunda operação.
            return atual;
        }
        const item = itemSnapshot(atual, alteracao.itemId);
        const respostaPendente = Object.values(atual.respostas).find(r => r.itemId === alteracao.itemId);
        if (respostaPendente && ["CONFORME", "NAO_APLICAVEL"].includes(respostaPendente.resultado)) {
            throw new Error("Existe uma alteração de resposta incompatível com fotografias. Salve a nova resposta primeiro.");
        }
        if (alteracao.tipo === "substituir" && atual.evidencias.some(e => e.tipo === "substituir" && e.evidenciaId === alteracao.evidenciaId)) {
            throw new Error("Já existe uma substituição pendente desta fotografia. Aguarde ou cancele a anterior.");
        }
        if (alteracao.tipo === "adicionar") {
            const ids = new Set([...idsConfirmados, ...(item?.resposta?.evidencias ?? []).map(e => e.id)]);
            for (const e of atual.evidencias) {
                if (e.itemId === alteracao.itemId && e.tipo === "adicionar") ids.add(e.operacaoId);
            }
            if (ids.size >= 2) throw new Error("Limite de duas fotografias por item atingido.");
        }
        return { ...atual, ...(atual.confirmacoesRevisao ? { confirmacoesRevisao: removerConfirmacaoItem(atual.confirmacoesRevisao, alteracao.itemId) } : {}), evidencias: [...atual.evidencias, operacao] };
    }, { gravar: { operacaoId: operacao.operacaoId, arquivo: bytes, permitirRepeticao: !!idCaptura } });
    const salvo = registro.evidencias.find(e => e.operacaoId === operacao.operacaoId)!;
    // Não crie outro Blob após o commit: uma falha nessa etapa não deve parecer falha de gravação.
    return { ...salvo, arquivo };
}
export async function listarEvidenciasPendentes(escopo: EscopoOffline): Promise<EvidenciaOffline[]> {
    return (await lerRegistroOffline(escopo))?.evidencias ?? [];
}

export type ConfirmacaoEvidencia = { id: string; respostaId: string; ordem: number };
// A API compartilhada já garante idempotência: POST devolve o ID da operação
// como ID da evidência, PUT confirma o ID original e a associação à resposta.
export function validarConfirmacaoEvidencia(dados: unknown, operacao: EvidenciaOffline, respostaId: string): ConfirmacaoEvidencia {
    const retorno = dados as { success?: boolean; evidencia?: Partial<ConfirmacaoEvidencia> } | null;
    const evidencia = retorno?.evidencia;
    const idEsperado = operacao.tipo === "adicionar" ? operacao.operacaoId : operacao.evidenciaId;
    if (retorno?.success !== true || !idEsperado || !respostaId || evidencia?.id !== idEsperado ||
        evidencia.respostaId !== respostaId || !Number.isInteger(evidencia.ordem) ||
        evidencia.ordem! < 1 || evidencia.ordem! > 2) {
        throw new Error("Confirmação da fotografia não corresponde ao envio. A cópia local foi preservada.");
    }
    return { id: evidencia.id, respostaId, ordem: evidencia.ordem! };
}
export async function confirmarEvidenciaSincronizada(
    escopo: EscopoOffline, operacaoId: string, confirmacao: ConfirmacaoEvidencia
): Promise<void> {
    await atualizarRegistroOffline(escopo, atual => {
        const operacao = atual.evidencias.find(e => e.operacaoId === operacaoId);
        if (!operacao) return atual;
        validarConfirmacaoEvidencia({ success: true, evidencia: confirmacao }, operacao, confirmacao.respostaId);
        const item = itemSnapshot(atual, operacao.itemId);
        if (!item?.resposta || item.resposta.id !== confirmacao.respostaId) {
            throw new Error("A resposta confirmada ainda não consta no registro local. Fotografia preservada.");
        }
        // Atualiza o snapshot antes de retirar a pendência, na mesma transação.
        // Nunca deixa uma foto confirmada desaparecer dos contadores locais.
        const e = { id: confirmacao.id, ordem: confirmacao.ordem, ...(operacao.tipo === "substituir" ? { versao: Date.now() } : {}) };
        item.resposta.evidencias = [...item.resposta.evidencias.filter(f => f.id !== e.id), e].sort((a,b) => a.ordem - b.ordem);
        return { ...atual, evidencias: atual.evidencias.filter(e => e.operacaoId !== operacaoId) };
    }, { excluir: new Set([operacaoId]) });
    limparDiagnosticoFoto(operacaoId);
}
export async function descartarEvidenciaPendente(escopo: EscopoOffline, operacaoId: string): Promise<void> {
    await atualizarRegistroOffline(escopo, atual => ({ ...atual, evidencias: atual.evidencias.filter(e => e.operacaoId !== operacaoId) }),
        { excluir: new Set([operacaoId]) });
    limparDiagnosticoFoto(operacaoId);
}
export function fotoNoFimDaFila(evidencias: EvidenciaOffline[], operacaoId: string): EvidenciaOffline[] {
    const foto = evidencias.find(e => e.operacaoId === operacaoId);
    if (!foto || (!foto.arquivoLocal && !foto.arquivo) || foto.tipo === "remover") return evidencias;
    return [...evidencias.filter(e => e.operacaoId !== operacaoId), { ...foto, reenvioSolicitado: true, proximaTentativaEm: 0, bloqueioEnvio: undefined, ultimaFalhaHttp: undefined, repeticoesHttp: 0 }];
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

// Chamado sob o lock da fila, somente depois da codificação e verificação.
export async function guardarFotoCompactada(escopo: EscopoOffline, operacaoId: string, original: BytesFotografia, compactado: BytesFotografia): Promise<void> {
    const registro = await atualizarRegistroOffline(escopo, atual => {
        if (fotoEmEnvio(operacaoId)) throw new Error("A fotografia está sendo enviada. Aguarde.");
        const foto = atual.evidencias.find(e => e.operacaoId === operacaoId);
        if (!foto || foto.tipo === "remover") throw new Error("A fotografia já foi confirmada ou cancelada.");
        const evidencias = fotoNoFimDaFila(atual.evidencias, operacaoId).map(e =>
            e.operacaoId === operacaoId ? {
                ...e, ultimaFalha: undefined, tentativaEmCurso: false,
                falhas: (e.falhas ?? lerDiagnosticoFoto(operacaoId).falhas) + (e.tentativaEmCurso ? 1 : 0),
            } : e
        );
        return { ...atual, evidencias };
    }, { compactar: { operacaoId, original, compactado } });
    const foto = registro.evidencias.find(e => e.operacaoId === operacaoId);
    if (foto) { try { refletirContadoresFoto(foto); } catch { /* Notificação opcional após gravar. */ } }
}

// Contadores persistidos na fila: nem recarregar nem reenfileirar reinicia T/F.
export async function iniciarEnvioFoto(escopo: EscopoOffline, operacaoId: string): Promise<{ evidencia: EvidenciaOffline; timeout: number } | null> {
    let iniciada: EvidenciaOffline | undefined;
    await atualizarRegistroOffline(escopo, atual => {
        const foto = atual.evidencias.find(e => e.operacaoId === operacaoId);
        if (!foto || foto.bloqueioEnvio || Object.values(atual.respostas).some(r => r.itemId === foto.itemId)) return atual;
        const legado = lerDiagnosticoFoto(operacaoId);
        iniciada = {
            ...foto,
            tentativas: (foto.tentativas ?? legado.tentativas) + 1,
            falhas: (foto.falhas ?? legado.falhas) + (foto.tentativaEmCurso ? 1 : 0),
            tentativaEmCurso: true,
            reenvioSolicitado: false,
            proximaTentativaEm: 0,
        };
        return { ...atual, evidencias: atual.evidencias.map(e => e.operacaoId === operacaoId ? iniciada! : e) };
    });
    if (!iniciada) return null;
    refletirContadoresFoto(iniciada);
    return { evidencia: iniciada, timeout: timeoutFotografia(iniciada.tentativas!) };
}
export type FalhaHttpFoto = { status: number; codigo?: string };
export async function adiarFotoComFalha(escopo: EscopoOffline, operacaoId: string, motivo: string, http?: FalhaHttpFoto): Promise<void> {
    let adiada: EvidenciaOffline | undefined;
    await atualizarRegistroOffline(escopo, atual => {
        const foto = atual.evidencias.find(e => e.operacaoId === operacaoId);
        if (!foto) return atual;
        const falhas = (foto.falhas ?? lerDiagnosticoFoto(operacaoId).falhas) + (foto.tentativaEmCurso ? 1 : 0);
        const falhasPreparacao = (foto.falhasPreparacao ?? 0) + (foto.tentativaEmCurso ? 0 : 1);
        const chaveHttp = http ? String(http.status) + (http.codigo ? ":" + http.codigo : "") : undefined;
        const repeticoes = chaveHttp ? (chaveHttp === foto.ultimaFalhaHttp ? (foto.repeticoesHttp ?? 0) + 1 : 1) : 0;
        const exigeAtencao = http && ([413, 415].includes(http.status) ||
            (repeticoes >= 3 && ([400, 404, 409, 422].includes(http.status) || http.codigo === "ARQUIVO_NAO_CONFIRMADO")));
        adiada = {
            ...foto, falhas, falhasPreparacao, tentativaEmCurso: false, ultimaFalha: motivo,
            ultimaFalhaHttp: chaveHttp, repeticoesHttp: repeticoes,
            bloqueioEnvio: exigeAtencao ? motivo : undefined,
            proximaTentativaEm: Date.now() + esperaProgressiva(Math.max(falhas, falhasPreparacao)),
            reenvioSolicitado: false,
        };
        return { ...atual, evidencias: [...atual.evidencias.filter(e => e.operacaoId !== operacaoId), adiada] };
    });
    if (adiada) refletirContadoresFoto(adiada);
}
