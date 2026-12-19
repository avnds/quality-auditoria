import { lerRegistroOffline, lerArquivoEvidencia, guardarSnapshotOffline, logoutOfflineEmCurso, type EscopoOffline } from "./registro-auditoria";
import { confirmarEvidenciaSincronizada, validarConfirmacaoEvidencia, iniciarEnvioFoto, adiarFotoComFalha, type FalhaHttpFoto } from "./evidencias-pendentes";
import { confirmarRespostaSincronizada, adiarRespostaComFalha } from "./respostas-pendentes";
import { marcarFotoEmEnvio, registrarAdiamentoFotos } from "./diagnostico-fotos";
import { fotoPronta, respostaDaFoto, respostaCompleta, respostasProntas, TIMEOUT_REQUISICAO } from "./politica-fila";
import { vigiarPrazoV2 } from "./retomada";
import { consultarPendenciasMotor } from "@/lib/auditorias-v2/protecao-motores";

export class TimeoutEnvioV2 extends Error {
    constructor(public readonly limiteMs: number) {
        super("Tempo limite de " + limiteMs / 1000 + " segundos atingido.");
        this.name = "TimeoutEnvioV2";
    }
}
export class SessaoBloqueadaV2 extends Error {
    constructor(mensagem: string) { super(mensagem); this.name = "SessaoBloqueadaV2"; }
}
class ErroHttpFoto extends Error {
    constructor(public readonly http: FalhaHttpFoto, mensagem: string) { super(mensagem); this.name = "ErroHttpFoto"; }
}

async function interpretarRetornoFoto(retorno: Response): Promise<unknown> {
    // O gateway pode responder 413 em texto ou HTML, sem JSON.
    const dados = await retorno.json().catch(() => null);
    if (!retorno.ok) {
        const codigo = typeof dados?.codigo === "string" ? dados.codigo : undefined;
        const mensagem = retorno.status === 413
            ? "Foto grande demais para o limite de envio do servidor (HTTP 413). Baixe a cópia local antes de substituí-la por um arquivo menor."
            : retorno.status === 415
                ? "Formato recusado pelo servidor (HTTP 415)."
                : typeof dados?.message === "string" ? dados.message : "Falha HTTP " + retorno.status + " ao enviar fotografia.";
        throw new ErroHttpFoto({ status: retorno.status, codigo }, mensagem);
    }
    return dados;
}
// Prazo real da requisição, incluindo leitura da resposta. Sem retry embutido.
export async function fetchOffline(url: string, opcoes: RequestInit = {}, limite = TIMEOUT_REQUISICAO): Promise<Response> {
    const controlador = new AbortController();
    const usuarioInicial = localStorage.getItem("quality:offline:usuario");
    const interromper = () => controlador.abort();
    let expirou = false;
    const operacaoId = opcoes.body instanceof FormData ? opcoes.body.get("operacaoId") : null;
    const cancelarFoto = (evento: Event) => {
        if (operacaoId && (evento as CustomEvent<string>).detail === operacaoId) interromper();
    };
    window.addEventListener("quality:offline:v2:cancelar-foto", cancelarFoto);
    const verificarBloqueio = (evento: StorageEvent) => {
        if (evento.key === "quality:offline:bloqueio" || evento.key === null ||
            (evento.key === "quality:offline:usuario" && evento.newValue !== usuarioInicial)) interromper();
    };
    window.addEventListener("storage", verificarBloqueio);
    window.addEventListener("quality:offline:logout", interromper);
    opcoes.signal?.addEventListener("abort", interromper, { once: true });
    if (opcoes.signal?.aborted) interromper();
    const prazo = vigiarPrazoV2(limite, () => { expirou = true; controlador.abort(); });
    // Alguns navegadores demoram a rejeitar fetch/body após abort(). A fila
    // não pode ficar esperando indefinidamente por esse callback. O servidor
    // ainda pode concluir uma foto; a próxima tentativa usa o mesmo ID.
    let rejeitarAbort: (() => void) | undefined;
    const interrompida = new Promise<never>((_, reject) => {
        rejeitarAbort = () => reject(expirou ? new TimeoutEnvioV2(limite) : new DOMException("Envio interrompido", "AbortError"));
        controlador.signal.addEventListener("abort", rejeitarAbort, { once: true });
    });
    const checarPrazo = () => {
        prazo.verificar();
        if (expirou) throw new TimeoutEnvioV2(limite);
        if (controlador.signal.aborted) throw new DOMException("Envio interrompido", "AbortError");
    };
    try {
        // Instala o consumidor da rejeição antes de iniciar a requisição.
        const resposta = await medirOffline("HTTP cabeçalhos", () => Promise.race([
            interrompida,
            Promise.resolve().then(() => { checarPrazo(); return fetch(url, { ...opcoes, signal: controlador.signal }); }),
        ]));
        checarPrazo();
        const corpo = await medirOffline("HTTP corpo", () => Promise.race([interrompida, resposta.arrayBuffer()]));
        checarPrazo();
        return new Response(corpo.byteLength ? corpo : null, {
            status: resposta.status, statusText: resposta.statusText, headers: resposta.headers,
        });
    } catch (erro) {
        if (expirou) throw new TimeoutEnvioV2(limite);
        throw erro;
    } finally {
        prazo.cancelar();
        if (rejeitarAbort) controlador.signal.removeEventListener("abort", rejeitarAbort);
        window.removeEventListener("quality:offline:v2:cancelar-foto", cancelarFoto);
        window.removeEventListener("storage", verificarBloqueio);
        window.removeEventListener("quality:offline:logout", interromper);
        opcoes.signal?.removeEventListener("abort", interromper);
    }
}

export function emitirDiagnosticoOffline(etapa: string, detalhe = "") {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("quality:offline:v2:diagnostico", {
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
function mensagem(erro: unknown) { return erro instanceof Error ? erro.message : String(erro); }

const emExecucao = new Map<string, Promise<void>>();
function chaveEscopo(escopo: EscopoOffline) { return JSON.stringify([escopo.usuarioId, escopo.auditoriaId, escopo.versaoId]); }
function verificarAutorizacao(escopo: EscopoOffline) {
    if (logoutOfflineEmCurso(escopo.usuarioId) || localStorage.getItem("quality:offline:usuario") !== escopo.usuarioId) {
        throw new SessaoBloqueadaV2("Autorização offline encerrada.");
    }
}
export async function comFilaDeEnvio<T>(escopo: EscopoOffline, tarefa: () => Promise<T>, automatico = false): Promise<T> {
    const chave = chaveEscopo(escopo);
    const anterior = emExecucao.get(chave) ?? Promise.resolve();
    const atual = anterior.catch(() => {}).then(async () => {
        verificarAutorizacao(escopo);
        const executar = async () => {
            verificarAutorizacao(escopo);
            // Somente consulta V1. Nenhuma escrita ou mudança nas APIs originais.
            const pendencias = await consultarPendenciasMotor("v1", escopo.usuarioId, escopo.auditoriaId);
            if (pendencias.evidencias || pendencias.respostas) {
                throw new SessaoBloqueadaV2("Há pendências na execução original. Sincronize por ela antes de continuar na alternativa.");
            }
            return tarefa();
        };
        if (navigator.locks) {
            // Mantém o protocolo de lock já utilizado pela V1 sem alterá-lo.
            return navigator.locks.request("quality:envio:" + chave, { mode: "exclusive", ...(automatico ? { ifAvailable: true } : {}) }, lock => {
                if (!lock) throw new Error("Fila de envio ocupada em outra aba. Aguardando liberação.");
                return executar();
            });
        }
        return executar();
    });
    const barreira = atual.then(() => {}, () => {});
    emExecucao.set(chave, barreira);
    try { return await atual; }
    finally { if (emExecucao.get(chave) === barreira) emExecucao.delete(chave); }
}

export async function aguardarFilaDeEnvio(escopo: EscopoOffline): Promise<void> {
    await emExecucao.get(chaveEscopo(escopo));
}

// Cada ciclo libera a fila após até três respostas e UMA fotografia.
// Novas capturas gravam localmente, mas nunca fazem upload fora desta fila.
export function sincronizarRespostas(
    escopo: EscopoOffline, aoConfirmar: (itemId: string, respostaId: string) => void,
    sinal?: AbortSignal,
): Promise<void> {
    return comFilaDeEnvio(escopo, () => executar(escopo, aoConfirmar, sinal), true);
}
async function executar(escopo: EscopoOffline, aoConfirmar: (itemId: string, respostaId: string) => void, sinal?: AbortSignal): Promise<void> {
    const podeEnviar = () => !sinal?.aborted && navigator.onLine && !document.hidden &&
        !logoutOfflineEmCurso(escopo.usuarioId) && localStorage.getItem("quality:offline:usuario") === escopo.usuarioId;
    if (!podeEnviar()) return;
    const url = "/api/auditorias-alternativo/" + encodeURIComponent(escopo.auditoriaId);
    const antes = await lerRegistroOffline(escopo);
    if (!podeEnviar() || !antes || (!Object.keys(antes.respostas).length && !antes.evidencias.length)) return;
    const verificacao = await medirOffline("consulta auditoria", () => fetchOffline(url, { cache: "no-store", signal: sinal }));
    if (verificacao.status === 401 || verificacao.status === 403) throw new SessaoBloqueadaV2("Sessão não autorizada. Pendências preservadas.");
    if (!verificacao.ok) throw new Error("Não foi possível validar a sessão.");
    const dados = await verificacao.json();
    const auditoria = dados.auditoria;
    if (!dados.success || auditoria?.usuario_id !== escopo.usuarioId ||
        auditoria?.versao?.id !== escopo.versaoId || !auditoria?.pode_responder ||
        !["ABERTA", "EM_CORRECAO"].includes(auditoria.versao.status)) {
        throw new SessaoBloqueadaV2("A auditoria não está autorizada para sincronização. Pendências preservadas.");
    }
    await guardarSnapshotOffline(escopo, auditoria);
    const registro = await lerRegistroOffline(escopo);
    if (!registro || !podeEnviar()) return;
    let houveConflitoDeDescarte = false;
    for (const resposta of respostasProntas(registro, Date.now())) {
        if (!podeEnviar()) return;
        const atual = await lerRegistroOffline(escopo);
        if (!Object.values(atual?.respostas ?? {}).some(r => r.revisao === resposta.revisao)) continue;
        try {
            const retorno = await fetchOffline(url + "/respostas", {
                method: "POST", headers: { "Content-Type": "application/json" }, signal: sinal,
                body: JSON.stringify({
                    auditoriaSetorId: resposta.auditoriaSetorId, checklistItemId: resposta.itemId,
                    resultado: resposta.resultado, observacao: resposta.observacao,
                    evidenciasAutorizadas: resposta.evidenciasAutorizadas ?? [],
                }),
            });
            if (retorno.status === 401 || retorno.status === 403) throw new SessaoBloqueadaV2("Sessão não autorizada.");
            const data = await retorno.json();
            if (retorno.status === 409 && data.codigo === "EVIDENCIAS_NAO_AUTORIZADAS") {
                await adiarRespostaComFalha(escopo, resposta, "Existem fotografias que não foram autorizadas para descarte.");
                houveConflitoDeDescarte = true;
                emitirDiagnosticoOffline("Resposta aguardando confirmação", "Fotografias não autorizadas preservadas.");
                continue;
            }
            if (!retorno.ok) throw new Error(data.message || "Falha ao sincronizar resposta.");
            const respostaId = await confirmarRespostaSincronizada(escopo, resposta, data);
            aoConfirmar(resposta.itemId, respostaId);
        } catch (erro) {
            if (erro instanceof SessaoBloqueadaV2) throw erro;
            if (!podeEnviar()) return;
            emitirDiagnosticoOffline("Resposta pendente", mensagem(erro));
            await adiarRespostaComFalha(escopo, resposta);
        }
    }
    if (!podeEnviar()) return;
    if (houveConflitoDeDescarte) {
        // Uma única leitura adicional: mostra a fotografia que apareceu
        // entre a consulta inicial e o descarte recusado pelo servidor.
        try {
            const retorno = await fetchOffline(url, { cache: "no-store", signal: sinal });
            if (retorno.status === 401 || retorno.status === 403) throw new SessaoBloqueadaV2("Sessão não autorizada.");
            const dado = await retorno.json();
            const atualizado = dado.auditoria;
            if (retorno.ok && dado.success && atualizado?.usuario_id === escopo.usuarioId &&
                atualizado?.versao?.id === escopo.versaoId && atualizado.pode_responder &&
                ["ABERTA", "EM_CORRECAO"].includes(atualizado.versao.status)) {
                await guardarSnapshotOffline(escopo, atualizado);
            }
        } catch (erro) {
            if (erro instanceof SessaoBloqueadaV2) throw erro;
            emitirDiagnosticoOffline("Consulta após conflito indisponível", mensagem(erro));
        }
    }
    if (!podeEnviar()) return;
    const atual = await lerRegistroOffline(escopo);
    if (!atual) return;
    const evidencia = fotoPronta(atual, Date.now());
    const adiadas = atual.evidencias.filter(e => !e.bloqueioEnvio && !respostaDaFoto(atual, e) &&
        !Object.values(atual.respostas).some(r => r.itemId === e.itemId && (!respostaCompleta(r) || !!r.bloqueioEnvio)))
        .map(e => e.operacaoId);
    if (adiadas.length) registrarAdiamentoFotos(adiadas);
    if (!evidencia) return;
    const resposta = respostaDaFoto(atual,evidencia)!;
    const concluirEnvio = marcarFotoEmEnvio(evidencia.operacaoId);
    try {
        const arquivo = await medirOffline("leitura e integridade da fotografia", () => lerArquivoEvidencia(escopo, evidencia));
        if (!arquivo.size || evidencia.tipo === "remover" || (evidencia.tipo === "substituir" && !evidencia.evidenciaId)) {
            throw new Error("Operação ou arquivo indisponível.");
        }
        if (!podeEnviar()) return;
        // FormData sempre novo, reconstruído a partir dos bytes validados.
        const form = new FormData();
        form.append("arquivo", arquivo, evidencia.nomeArquivo || "evidencia.jpg");
        form.append("operacaoId", evidencia.operacaoId);
        if (evidencia.tipo === "adicionar") form.append("respostaId", resposta.id);
        else form.append("evidenciaId", evidencia.evidenciaId!);
        const iniciada = await iniciarEnvioFoto(escopo, evidencia.operacaoId);
        if (!iniciada) return;
        if (!podeEnviar()) {
            await adiarFotoComFalha(escopo, evidencia.operacaoId, "Envio interrompido antes da requisição.");
            return;
        }
        emitirDiagnosticoOffline("Envio fotografia", "Tentativa " + iniciada.evidencia.tentativas + " | limite " + iniciada.timeout / 1000 + " s | " + arquivo.size + " bytes");
        const retorno = await medirOffline("envio fotografia", () => fetchOffline(url + "/evidencias", {
            method: evidencia.tipo === "adicionar" ? "POST" : "PUT", body: form, signal: sinal,
        }, iniciada.timeout));
        if (retorno.status === 401 || retorno.status === 403) throw new SessaoBloqueadaV2("Sessão não autorizada.");
        const data = await interpretarRetornoFoto(retorno);
        const confirmacao = validarConfirmacaoEvidencia(data, evidencia, resposta.id);
        await medirOffline("confirmação IndexedDB", () => confirmarEvidenciaSincronizada(escopo, evidencia.operacaoId, confirmacao));
        emitirDiagnosticoOffline("Fotografia confirmada", "Cópia local retirada após confirmação.");
    } catch (erro) {
        // Inclui timeout, falha de rede, erro HTTP, retorno inválido e leitura
        // incorreta. Não faz retry imediato: a operação volta ao fim.
        await adiarFotoComFalha(escopo, evidencia.operacaoId, mensagem(erro), erro instanceof ErroHttpFoto ? erro.http : undefined);
        emitirDiagnosticoOffline("Fotografia preservada na fila", mensagem(erro));
        if (erro instanceof SessaoBloqueadaV2) throw erro;
    } finally {
        concluirEnvio();
    }
}
