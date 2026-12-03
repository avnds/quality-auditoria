import { lerRegistroOffline, type EscopoOffline } from "./registro-auditoria";
import { confirmarEvidenciaSincronizada } from "./evidencias-pendentes";
import { confirmarRespostaSincronizada } from "./respostas-pendentes";

// Compatível com navegadores que não implementam AbortSignal.timeout.
export async function fetchOffline(url: string, opcoes: RequestInit = {}): Promise<Response> {
    const controlador = new AbortController();
    const limite = opcoes.body instanceof FormData ? 90000 : 15000;
    const timer = setTimeout(() => controlador.abort(), limite);
    try {
        const resposta = await fetch(url, { ...opcoes, signal: controlador.signal });
        // Consome o corpo dentro do prazo, não apenas os cabeçalhos.
        const corpo = await resposta.arrayBuffer();
        return new Response(corpo.byteLength ? corpo : null, {
            status: resposta.status, statusText: resposta.statusText, headers: resposta.headers,
        });
    } finally {
        clearTimeout(timer);
    }
}

export function diagnosticoFoto(etapa: string) {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("quality:diagnostico-foto", { detail: etapa }));
}

const emExecucao = new Map<string, Promise<void>>();

// Serializa envios no mesmo contexto de execução, inclusive os imediatos.
export async function comFilaDeEnvio<T>(escopo: EscopoOffline, tarefa: () => Promise<T>): Promise<T> {
    const chave = JSON.stringify([escopo.usuarioId, escopo.auditoriaId, escopo.versaoId]);
    const anterior = emExecucao.get(chave) ?? Promise.resolve();
    const atual = anterior.catch(() => {}).then(async () => {
        // Web Locks serializa também entre abas, quando disponível.
        if (typeof navigator !== "undefined" && navigator.locks) {
            return navigator.locks.request("quality:envio:" + chave, { mode: "exclusive" }, tarefa);
        }
        return tarefa();
    });
    const barreira = atual.then(() => {}, () => {});
    emExecucao.set(chave, barreira);
    try { return await atual; }
    finally { if (emExecucao.get(chave) === barreira) emExecucao.delete(chave); }
}

export function sincronizarRespostas(
    escopo: EscopoOffline,
    aoConfirmar: (itemId: string, respostaId: string) => void
): Promise<void> {
    const chave = JSON.stringify([escopo.usuarioId, escopo.auditoriaId, escopo.versaoId]);
    const existente = emExecucao.get(chave);
    if (existente) return existente;
    return comFilaDeEnvio(escopo, () => executar(escopo, aoConfirmar));
}

async function executar(
    escopo: EscopoOffline,
    aoConfirmar: (itemId: string, respostaId: string) => void
): Promise<void> {
    if (!navigator.onLine) return;
    const url = "/api/auditorias/" + encodeURIComponent(escopo.auditoriaId);
    const registro = await lerRegistroOffline(escopo);
    if (!registro || (!Object.keys(registro.respostas).length && !registro.evidencias.length)) return;
    const verificacao = await fetchOffline(url, { cache: "no-store" });
    if (!verificacao.ok) throw new Error("Não foi possível validar a sessão.");
    const dados = await verificacao.json();
    const auditoria = dados.auditoria;
    if (!dados.success || auditoria?.usuario_id !== escopo.usuarioId ||
        auditoria?.versao?.id !== escopo.versaoId || !auditoria?.pode_responder ||
        !["ABERTA", "EM_CORRECAO"].includes(auditoria.versao.status)) {
        throw new Error("A auditoria não está autorizada para sincronização.");
    }
    for (const resposta of Object.values(registro.respostas)) {
        if (!navigator.onLine) return;
        const atual = await lerRegistroOffline(escopo);
        if (!Object.values(atual?.respostas ?? {}).some(r => r.revisao === resposta.revisao)) continue;
        const retorno = await fetchOffline(url + "/respostas", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                auditoriaSetorId: resposta.auditoriaSetorId,
                checklistItemId: resposta.itemId,
                resultado: resposta.resultado,
                observacao: resposta.observacao,
            }),
        });
        const data = await retorno.json();
        if (!retorno.ok || !data.success || !data.resposta?.id) {
            throw new Error(data.message || "Falha ao sincronizar resposta.");
        }
        await confirmarRespostaSincronizada(escopo, resposta);
        aoConfirmar(resposta.itemId, String(data.resposta.id));
    }
    const restante = await lerRegistroOffline(escopo);
    diagnosticoFoto("Fila após respostas: " + (restante?.evidencias.length ?? 0) + " fotos; " + Object.keys(restante?.respostas ?? {}).length + " respostas");
    if (!restante || Object.keys(restante.respostas).length || !restante.evidencias.length) return;
    const consulta = await fetchOffline(url, { cache: "no-store" });
    const atualizado = await consulta.json();
    if (!consulta.ok || !atualizado.success || atualizado.auditoria?.usuario_id !== escopo.usuarioId ||
        atualizado.auditoria?.versao?.id !== escopo.versaoId || !atualizado.auditoria?.pode_responder ||
        !["ABERTA", "EM_CORRECAO"].includes(atualizado.auditoria.versao.status)) {
        throw new Error("Não foi possível validar as respostas das evidências.");
    }
    for (const evidencia of restante.evidencias) {
        if (!navigator.onLine) return;
        const atual = await lerRegistroOffline(escopo);
        if (!atual?.evidencias.some(e => e.operacaoId === evidencia.operacaoId)) continue;
        if (Object.keys(atual.respostas).length) return;
        const itens = atualizado.auditoria.setores.flatMap(
            (setor: { secoes: { itens: { id: string; resposta?: { id: string; resultado: string } }[] }[] }) =>
                setor.secoes.flatMap(secao => secao.itens)
        ) as { id: string; resposta?: { id: string; resultado: string } }[];
        const resposta = itens.find(item => item.id === evidencia.itemId)?.resposta;
        if (!resposta || !["NAO_CONFORME", "PARCIALMENTE_CONFORME"].includes(resposta.resultado)) { diagnosticoFoto("Foto ignorada: resposta ausente ou resultado incompatível"); continue; }
        if (evidencia.tipo === "remover" || !evidencia.arquivo) { diagnosticoFoto("Foto ignorada: operação de remoção ou arquivo ausente"); continue; }
        diagnosticoFoto("Arquivo recuperado: " + evidencia.arquivo.type + " / " + evidencia.arquivo.size + " bytes");
        const form = new FormData();
        // WebKit pode manter referências ao arquivo original após a leitura do IndexedDB.
        // Materialize os bytes antes de montar o multipart no iOS.
        const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
            (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        const nome = evidencia.nomeArquivo || "evidencia.jpg";
        const arquivo = ios
            ? new File([await evidencia.arquivo.arrayBuffer()], nome, { type: evidencia.arquivo.type })
            : evidencia.arquivo;
        if (arquivo.size !== evidencia.arquivo.size || arquivo.size === 0) {
            throw new Error("Não foi possível recuperar os bytes da fotografia.");
        }
        form.append("arquivo", arquivo, nome);
        form.append("operacaoId", evidencia.operacaoId);
        if (evidencia.tipo === "adicionar") form.append("respostaId", resposta.id);
        else if (evidencia.evidenciaId) form.append("evidenciaId", evidencia.evidenciaId);
        else continue;
        diagnosticoFoto("FormData preparado; iniciando " + evidencia.tipo);
        const retorno = await fetchOffline(url + "/evidencias", {
            method: evidencia.tipo === "adicionar" ? "POST" : "PUT",
            body: form,
        });
        const data = await retorno.json();
        diagnosticoFoto("Upload HTTP " + retorno.status + "; confirmação: " + Boolean(data.evidencia?.id));
        if (!retorno.ok || !data.evidencia?.id) throw new Error(data.message || "Falha ao sincronizar fotografia.");
        await confirmarEvidenciaSincronizada(escopo, evidencia.operacaoId);
        diagnosticoFoto("Operação confirmada e removida da fila");
    }
}
