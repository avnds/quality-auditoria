import { lerRegistroOffline, type EscopoOffline } from "./registro-auditoria";
import { confirmarEvidenciaSincronizada } from "./evidencias-pendentes";
import { confirmarRespostaSincronizada } from "./respostas-pendentes";

// Compatível com navegadores que não implementam AbortSignal.timeout.
export async function fetchOffline(url: string, opcoes: RequestInit = {}): Promise<Response> {
    const controlador = new AbortController();
    const limite = opcoes.body instanceof FormData ? 90000 : 15000;
    const timer = setTimeout(() => controlador.abort(), limite);
    try {
        const resposta = await medirOffline("HTTP cabeçalhos", () => fetch(url, { ...opcoes, signal: controlador.signal }));
        // Consome o corpo dentro do prazo, não apenas os cabeçalhos.
        const corpo = await medirOffline("HTTP corpo", () => resposta.arrayBuffer());
        return new Response(corpo.byteLength ? corpo : null, {
            status: resposta.status, statusText: resposta.statusText, headers: resposta.headers,
        });
    } finally {
        clearTimeout(timer);
    }
}

// Diagnóstico temporário, sem dados pessoais ou conteúdo das requisições.
export function emitirDiagnosticoOffline(etapa: string, detalhe = "") {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("quality:offline:diagnostico", {
            detail: { etapa, detalhe, horario: Date.now() },
        }));
    }
}

async function medirOffline<T>(etapa: string, tarefa: () => Promise<T>): Promise<T> {
    const inicio = performance.now();
    emitirDiagnosticoOffline(etapa + " — início");
    try {
        const resultado = await tarefa();
        emitirDiagnosticoOffline(etapa + " — fim", Math.round(performance.now() - inicio) + " ms" +
            (resultado instanceof Response ? " | HTTP " + resultado.status : ""));
        return resultado;
    } catch (erro) {
        emitirDiagnosticoOffline(etapa + " — falha", Math.round(performance.now() - inicio) + " ms | " +
            (erro instanceof Error ? erro.name : "erro"));
        throw erro;
    }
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
    const registro = await medirOffline("leitura IndexedDB", () => lerRegistroOffline(escopo));
    if (!registro || (!Object.keys(registro.respostas).length && !registro.evidencias.length)) return;
    const verificacao = await medirOffline("consulta auditoria", () => fetchOffline(url, { cache: "no-store" }));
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
        const atual = await medirOffline("leitura IndexedDB", () => lerRegistroOffline(escopo));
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
    const restante = await medirOffline("leitura IndexedDB", () => lerRegistroOffline(escopo));
    if (!restante || Object.keys(restante.respostas).length || !restante.evidencias.length) return;
    const consulta = await medirOffline("consulta auditoria", () => fetchOffline(url, { cache: "no-store" }));
    const atualizado = await consulta.json();
    if (!consulta.ok || !atualizado.success || atualizado.auditoria?.usuario_id !== escopo.usuarioId ||
        atualizado.auditoria?.versao?.id !== escopo.versaoId || !atualizado.auditoria?.pode_responder ||
        !["ABERTA", "EM_CORRECAO"].includes(atualizado.auditoria.versao.status)) {
        throw new Error("Não foi possível validar as respostas das evidências.");
    }
    const itensComFalha = new Set<string>();
    const falhas: string[] = [];
    for (const evidencia of restante.evidencias) {
        if (!navigator.onLine) return;
        const atual = await medirOffline("leitura IndexedDB", () => lerRegistroOffline(escopo));
        if (!atual?.evidencias.some(e => e.operacaoId === evidencia.operacaoId)) continue;
        if (Object.keys(atual.respostas).length) return;
        const itens = atualizado.auditoria.setores.flatMap(
            (setor: { secoes: { itens: { id: string; resposta?: { id: string; resultado: string } }[] }[] }) =>
                setor.secoes.flatMap(secao => secao.itens)
        ) as { id: string; resposta?: { id: string; resultado: string } }[];
        const resposta = itens.find(item => item.id === evidencia.itemId)?.resposta;
        if (!resposta || !["NAO_CONFORME", "PARCIALMENTE_CONFORME"].includes(resposta.resultado)) continue;
        if (evidencia.tipo === "remover" || !evidencia.arquivo) continue;
        if (itensComFalha.has(evidencia.itemId)) continue;
        try {
            const inicioForm = performance.now();
            const form = new FormData();
            // Os bytes já são materializados antes da gravação offline.
            const nome = evidencia.nomeArquivo || "evidencia.jpg";
            const arquivo = evidencia.arquivo;
            if (arquivo.size === 0) {
                throw new Error("Não foi possível recuperar os bytes da fotografia.");
            }
            form.append("arquivo", arquivo, nome);
            form.append("operacaoId", evidencia.operacaoId);
            if (evidencia.tipo === "adicionar") form.append("respostaId", resposta.id);
            else if (evidencia.evidenciaId) form.append("evidenciaId", evidencia.evidenciaId);
            else continue;
            emitirDiagnosticoOffline("FormData", Math.round(performance.now() - inicioForm) + " ms | " + arquivo.size + " bytes");
            const retorno = await medirOffline("envio fotografia", () => fetchOffline(url + "/evidencias", {
                method: evidencia.tipo === "adicionar" ? "POST" : "PUT",
                body: form,
            }));
            const data = await retorno.json();
            if (!retorno.ok || !data.evidencia?.id) throw new Error(data.message || "Falha ao sincronizar fotografia.");
            await medirOffline("confirmação IndexedDB", () => confirmarEvidenciaSincronizada(escopo, evidencia.operacaoId));
        } catch (erro) {
            itensComFalha.add(evidencia.itemId);
            falhas.push(erro instanceof Error ? erro.message : String(erro));
        }
    }
    if (falhas.length) throw new Error(`Falha ao sincronizar evidências de ${itensComFalha.size} item(ns): ${falhas.join('; ')}`);
}
