import { atualizarRegistroOffline, lerRegistroOffline, logoutOfflineEmCurso, type EscopoOffline } from "./registro-auditoria";
import { confirmarEvidenciaSincronizada, prepararEvidenciaPendenteParaEnvio } from "./evidencias-pendentes";
import { confirmarRespostaSincronizada } from "./respostas-pendentes";

// Compatível com navegadores que não implementam AbortSignal.timeout.
export async function fetchOffline(url: string, opcoes: RequestInit = {}): Promise<Response> {
    const controlador = new AbortController();
    const usuarioInicial = localStorage.getItem("quality:offline:usuario");
    const interromper = () => controlador.abort();
    const operacaoId = opcoes.body instanceof FormData ? opcoes.body.get("operacaoId") : null;
    const cancelarFoto = (evento: Event) => {
        if (operacaoId && (evento as CustomEvent<string>).detail === operacaoId) interromper();
    };
    window.addEventListener("quality:offline:cancelar-foto", cancelarFoto);
    const verificarBloqueio = (evento: StorageEvent) => {
        if (evento.key === "quality:offline:bloqueio" || evento.key === null ||
            (evento.key === "quality:offline:usuario" && evento.newValue !== usuarioInicial)) interromper();
    };
    window.addEventListener("storage", verificarBloqueio);
    window.addEventListener("quality:offline:logout", interromper);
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
        window.removeEventListener("quality:offline:cancelar-foto", cancelarFoto);
        window.removeEventListener("storage", verificarBloqueio);
        window.removeEventListener("quality:offline:logout", interromper);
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
            (erro instanceof Error ? erro.name + ": " + erro.message : "erro"));
        throw erro;
    }
}

const aguardarRecuperacao = async (motivo: string) => {
    emitirDiagnosticoOffline("Recuperação rápida", motivo + " | 1000 ms");
    await new Promise<void>(resolve => setTimeout(resolve, 1000));
};

async function consultarAuditoria(url: string): Promise<Response> {
    try {
        return await fetchOffline(url, { cache: "no-store" });
    } catch (erro) {
        if (!(erro instanceof TypeError) || !navigator.onLine || document.hidden) throw erro;
        await aguardarRecuperacao("consulta inicial");
        if (!navigator.onLine || document.hidden) throw erro;
        return fetchOffline(url, { cache: "no-store" });
    }
}

const emExecucao = new Map<string, Promise<void>>();

// Serializa envios no mesmo contexto de execução, inclusive os imediatos.
export async function comFilaDeEnvio<T>(escopo: EscopoOffline, tarefa: () => Promise<T>): Promise<T> {
    const chave = JSON.stringify([escopo.usuarioId, escopo.auditoriaId, escopo.versaoId]);
    const verificarAutorizacao = () => {
        if ((logoutOfflineEmCurso(escopo.usuarioId) || localStorage.getItem("quality:offline:usuario") !== escopo.usuarioId)) throw new Error("Autorização offline encerrada.");
    };
    const anterior = emExecucao.get(chave) ?? Promise.resolve();
    const atual = anterior.catch(() => {}).then(async () => {
        verificarAutorizacao();
        // Web Locks serializa também entre abas, quando disponível.
        if (typeof navigator !== "undefined" && navigator.locks) {
            return navigator.locks.request("quality:envio:" + chave, { mode: "exclusive" }, () => { verificarAutorizacao(); return tarefa(); });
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
    aoConfirmar: (itemId: string, respostaId: string) => void,
    operacaoPrioritaria?: string
): Promise<void> {
    const chave = JSON.stringify([escopo.usuarioId, escopo.auditoriaId, escopo.versaoId]);
    const existente = emExecucao.get(chave);
    if (existente && !operacaoPrioritaria) return existente;
    return comFilaDeEnvio(escopo, () => executar(escopo, aoConfirmar, operacaoPrioritaria));
}

async function executar(
    escopo: EscopoOffline,
    aoConfirmar: (itemId: string, respostaId: string) => void,
    operacaoPrioritaria?: string
): Promise<void> {
    if (!navigator.onLine) return;
    const url = "/api/auditorias/" + encodeURIComponent(escopo.auditoriaId);
    const registro = await medirOffline("leitura IndexedDB", () => lerRegistroOffline(escopo));
    if (!registro || (!Object.keys(registro.respostas).length && !registro.evidencias.length)) return;
    const verificacao = await medirOffline("consulta auditoria", () => consultarAuditoria(url));
    if (!verificacao.ok) throw new Error("Não foi possível validar a sessão.");
    const dados = await verificacao.json();
    const auditoria = dados.auditoria;
    if (!dados.success || auditoria?.usuario_id !== escopo.usuarioId ||
        auditoria?.versao?.id !== escopo.versaoId || !auditoria?.pode_responder ||
        !["ABERTA", "EM_CORRECAO"].includes(auditoria.versao.status)) {
        throw new Error("A auditoria não está autorizada para sincronização.");
    }
    for (const resposta of Object.values(registro.respostas)) {
        if (!navigator.onLine || (logoutOfflineEmCurso(escopo.usuarioId) || localStorage.getItem("quality:offline:usuario") !== escopo.usuarioId)) return;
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
    const houveRespostas = Object.keys(registro.respostas).length > 0;
    const consulta = houveRespostas ? await medirOffline("consulta auditoria", () => consultarAuditoria(url)) : null;
    const atualizado = consulta ? await consulta.json() : dados;
    if ((consulta && !consulta.ok) || !atualizado.success || atualizado.auditoria?.usuario_id !== escopo.usuarioId ||
        atualizado.auditoria?.versao?.id !== escopo.versaoId || !atualizado.auditoria?.pode_responder ||
        !["ABERTA", "EM_CORRECAO"].includes(atualizado.auditoria.versao.status)) {
        throw new Error("Não foi possível validar as respostas das evidências.");
    }
    const itensComFalha = new Set<string>();
    const evidenciasComFalha = new Set<string>();
    const chaveEvidencia = (e: typeof restante.evidencias[number]) => JSON.stringify([e.itemId, e.evidenciaId ?? e.operacaoId]);
    const falhas: string[] = [];
    const alvo = restante.evidencias.find(e => e.operacaoId === operacaoPrioritaria);
    const fila = alvo ? [...restante.evidencias.filter(e => e.itemId === alvo.itemId), ...restante.evidencias.filter(e => e.itemId !== alvo.itemId)] : restante.evidencias;
    for (const evidencia of fila) {
        if (!navigator.onLine || (logoutOfflineEmCurso(escopo.usuarioId) || localStorage.getItem("quality:offline:usuario") !== escopo.usuarioId)) return;
        const atual = await medirOffline("leitura IndexedDB", () => lerRegistroOffline(escopo));
        const operacaoAtual = atual?.evidencias.find(e => e.operacaoId === evidencia.operacaoId);
        if (!atual || !operacaoAtual) continue;
        if (operacaoAtual.bloqueioEnvio && operacaoPrioritaria !== evidencia.operacaoId) {
            evidenciasComFalha.add(chaveEvidencia(evidencia));
            continue;
        }
        if (Object.keys(atual.respostas).length) return;
        const itens = atualizado.auditoria.setores.flatMap(
            (setor: { secoes: { itens: { id: string; resposta?: { id: string; resultado: string } }[] }[] }) =>
                setor.secoes.flatMap(secao => secao.itens)
        ) as { id: string; resposta?: { id: string; resultado: string } }[];
        const resposta = itens.find(item => item.id === evidencia.itemId)?.resposta;
        if (!resposta || !["NAO_CONFORME", "PARCIALMENTE_CONFORME"].includes(resposta.resultado)) {
            itensComFalha.add(evidencia.itemId);
            falhas.push("Fotografia pendente sem resposta compatível.");
            emitirDiagnosticoOffline("Fotografia bloqueada", "Resposta incompatível ou ausente");
            continue;
        }
        if (evidencia.tipo === "remover" || !evidencia.arquivo) {
            itensComFalha.add(evidencia.itemId);
            falhas.push("Operação de fotografia incompatível ou arquivo indisponível.");
            emitirDiagnosticoOffline("Fotografia bloqueada", "Operação incompatível ou arquivo indisponível");
            continue;
        }
        if (itensComFalha.has(evidencia.itemId) || evidenciasComFalha.has(chaveEvidencia(evidencia))) continue;
        try {
            let preparada;
            try {
                preparada = operacaoAtual.arquivo && operacaoAtual.arquivo.size <= 3_000_000 ? operacaoAtual : await medirOffline("preparação fotografia pendente", () => prepararEvidenciaPendenteParaEnvio(escopo, evidencia.operacaoId));
            } catch (erro) {
                await atualizarRegistroOffline(escopo, registro => ({
                    ...registro, evidencias: registro.evidencias.map(e => e.operacaoId === evidencia.operacaoId ? { ...e, bloqueioEnvio: "COMPACTACAO" } : e),
                }));
                evidenciasComFalha.add(chaveEvidencia(evidencia));
                emitirDiagnosticoOffline("Fotografia bloqueada", "Falha na preparação; arquivo preservado");
                continue;
            }
            if (!preparada?.arquivo) continue;
            const conferido = await lerRegistroOffline(escopo);
            if (!conferido?.evidencias.some(e => e.operacaoId === evidencia.operacaoId)) continue;
            if (Object.keys(conferido.respostas).length || !navigator.onLine || document.hidden) return;
            const nome = preparada.nomeArquivo || "evidencia.jpg";
            const arquivo = preparada.arquivo;
            if (!arquivo.size) throw new Error("Não foi possível recuperar os bytes da fotografia.");
            if (evidencia.tipo !== "adicionar" && !evidencia.evidenciaId) throw new Error("Fotografia original não identificada.");
            const enviar = (blob: Blob) => {
                if ((logoutOfflineEmCurso(escopo.usuarioId) || localStorage.getItem("quality:offline:usuario") !== escopo.usuarioId)) throw new Error("Autorização offline encerrada.");
                const inicioForm = performance.now();
                const form = new FormData();
                form.append("arquivo", blob, nome);
                form.append("operacaoId", evidencia.operacaoId);
                if (evidencia.tipo === "adicionar") form.append("respostaId", resposta.id);
                else form.append("evidenciaId", evidencia.evidenciaId!);
                emitirDiagnosticoOffline("FormData", Math.round(performance.now() - inicioForm) + " ms | " + blob.size + " bytes");
                return medirOffline("envio fotografia", () => fetchOffline(url + "/evidencias", {
                    method: evidencia.tipo === "adicionar" ? "POST" : "PUT",
                    body: form,
                }));
            };
            let retorno: Response;
            try {
                retorno = await enviar(arquivo);
            } catch (erro) {
                const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
                    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
                if (!ios || !(erro instanceof TypeError) || !navigator.onLine || document.hidden) throw erro;
                await aguardarRecuperacao("fotografia iOS");
                if (!navigator.onLine || document.hidden) throw erro;
                const recente = await lerRegistroOffline(escopo);
                const pendente = recente?.evidencias.find(e => e.operacaoId === evidencia.operacaoId);
                if (!pendente?.arquivo || Object.keys(recente?.respostas ?? {}).length) throw erro;
                const original = pendente.arquivo;
                const reconstruido = await medirOffline("reconstrução fotografia iOS", async () =>
                    new File([await original.arrayBuffer()], nome, { type: original.type }));
                if (!reconstruido.size || reconstruido.size !== original.size) throw erro;
                retorno = await enviar(reconstruido);
            }
            if (retorno.status === 413) {
                await atualizarRegistroOffline(escopo, registro => ({
                    ...registro, evidencias: registro.evidencias.map(e => e.operacaoId === evidencia.operacaoId ? { ...e, bloqueioEnvio: "HTTP_413" } : e),
                }));
                evidenciasComFalha.add(chaveEvidencia(evidencia));
                emitirDiagnosticoOffline("Fotografia bloqueada", "HTTP 413; arquivo preservado");
                continue;
            }
            const data = await retorno.json();
            if (!retorno.ok || !data.evidencia?.id) throw new Error(data.message || "Falha ao sincronizar fotografia.");
            await medirOffline("confirmação IndexedDB", () => confirmarEvidenciaSincronizada(escopo, evidencia.operacaoId));
        } catch (erro) {
            const recente = await lerRegistroOffline(escopo);
            if (!recente?.evidencias.some(e => e.operacaoId === evidencia.operacaoId)) continue;
            itensComFalha.add(evidencia.itemId);
            falhas.push(erro instanceof Error ? erro.message : String(erro));
        }
    }
    if (falhas.length) throw new Error(`Falha ao sincronizar evidências de ${itensComFalha.size} item(ns): ${falhas.join('; ')}`);
}
