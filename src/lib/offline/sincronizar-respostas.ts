import { lerRegistroOffline, logoutOfflineEmCurso, type EscopoOffline } from "./registro-auditoria";
import { confirmarEvidenciaSincronizada } from "./evidencias-pendentes";
import { confirmarRespostaSincronizada } from "./respostas-pendentes";
import { iniciarTentativaFoto, registrarAdiamentoFotos, registrarFalhaRetornoFoto } from "./diagnostico-fotos";

// Compatível com navegadores que não implementam AbortSignal.timeout.
export async function fetchOffline(url: string, opcoes: RequestInit = {}): Promise<Response> {
    const controlador = new AbortController();
    const usuarioInicial = localStorage.getItem("quality:offline:usuario");
    let cancelamentoVoluntario = false;
    const interromper = () => { cancelamentoVoluntario = true; controlador.abort(); };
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
    let concluirTentativa: ((falhou: boolean) => void) | undefined;
    let falhou = false;
    try {
        const resposta = await medirOffline("HTTP cabeçalhos", () => {
            if (typeof operacaoId === "string") concluirTentativa = iniciarTentativaFoto(operacaoId);
            return fetch(url, { ...opcoes, signal: controlador.signal });
        });
        // Consome o corpo dentro do prazo, não apenas os cabeçalhos.
        const corpo = await medirOffline("HTTP corpo", () => resposta.arrayBuffer());
        falhou = !resposta.ok;
        return new Response(corpo.byteLength ? corpo : null, {
            status: resposta.status, statusText: resposta.statusText, headers: resposta.headers,
        });
    } catch (erro) {
        falhou = true;
        throw erro;
    } finally {
        concluirTentativa?.(falhou && !cancelamentoVoluntario);
        clearTimeout(timer);
        window.removeEventListener("quality:offline:cancelar-foto", cancelarFoto);
        window.removeEventListener("storage", verificarBloqueio);
        window.removeEventListener("quality:offline:logout", interromper);
    }
}

// O diagnóstico distingue falhas HTTP de respostas bem-sucedidas sem evidência válida.
export async function lerRetornoFoto(retorno: Response, operacaoId: string) {
    try {
        const dados = await retorno.json();
        if (retorno.ok && !dados?.evidencia?.id) registrarFalhaRetornoFoto(operacaoId);
        return dados;
    } catch (erro) {
        if (retorno.ok) registrarFalhaRetornoFoto(operacaoId);
        throw erro;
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
    if (!restante || !restante.evidencias.length) return;
    if (Object.keys(restante.respostas).length) {
        registrarAdiamentoFotos(restante.evidencias.map(e => e.operacaoId));
        return;
    }
    const houveRespostas = Object.keys(registro.respostas).length > 0;
    const consulta = houveRespostas ? await medirOffline("consulta auditoria", () => consultarAuditoria(url)) : null;
    const atualizado = consulta ? await consulta.json() : dados;
    if ((consulta && !consulta.ok) || !atualizado.success || atualizado.auditoria?.usuario_id !== escopo.usuarioId ||
        atualizado.auditoria?.versao?.id !== escopo.versaoId || !atualizado.auditoria?.pode_responder ||
        !["ABERTA", "EM_CORRECAO"].includes(atualizado.auditoria.versao.status)) {
        throw new Error("Não foi possível validar as respostas das evidências.");
    }
    const itensComFalha = new Set<string>();
    const falhas: string[] = [];
    const loteInicial = new Set(restante.evidencias.map(e => e.operacaoId));
    const visitadas = new Set<string>();
    // A leitura por foto já existia. Respeita a posição atual sem ampliar o lote.
    for (let posicao = 0; posicao < loteInicial.size; posicao++) {
        if (!navigator.onLine || (logoutOfflineEmCurso(escopo.usuarioId) || localStorage.getItem("quality:offline:usuario") !== escopo.usuarioId)) return;
        const atual = await medirOffline("leitura IndexedDB", () => lerRegistroOffline(escopo));
        if (!atual) return;
        if (Object.keys(atual.respostas).length) {
            registrarAdiamentoFotos(atual.evidencias.filter(e => !visitadas.has(e.operacaoId)).map(e => e.operacaoId));
            return;
        }
        const evidencia = atual.evidencias.find(e => !visitadas.has(e.operacaoId));
        if (!evidencia || !loteInicial.has(evidencia.operacaoId)) break;
        visitadas.add(evidencia.operacaoId);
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
        if (itensComFalha.has(evidencia.itemId)) continue;
        try {
            const nome = evidencia.nomeArquivo || "evidencia.jpg";
            const arquivo = evidencia.arquivo;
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
                if (!pendente?.arquivo || Object.keys(recente?.respostas ?? {}).length) {
                    if (pendente?.arquivo && Object.keys(recente?.respostas ?? {}).length) {
                        registrarAdiamentoFotos([evidencia.operacaoId]);
                    }
                    throw erro;
                }
                const original = pendente.arquivo;
                const reconstruido = await medirOffline("reconstrução fotografia iOS", async () =>
                    new File([await original.arrayBuffer()], nome, { type: original.type }));
                if (!reconstruido.size || reconstruido.size !== original.size) throw erro;
                retorno = await enviar(reconstruido);
            }
            const data = await lerRetornoFoto(retorno, evidencia.operacaoId);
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
