import { lerRegistroOffline, type EscopoOffline } from "./registro-auditoria";
import { confirmarRespostaSincronizada } from "./respostas-pendentes";

const emExecucao = new Map<string, Promise<void>>();

export function sincronizarRespostas(
    escopo: EscopoOffline,
    aoConfirmar: (itemId: string, respostaId: string) => void
): Promise<void> {
    const chave = JSON.stringify([escopo.usuarioId, escopo.auditoriaId, escopo.versaoId]);
    const existente = emExecucao.get(chave);
    if (existente) return existente;
    const tarefa = executar(escopo, aoConfirmar).finally(() => emExecucao.delete(chave));
    emExecucao.set(chave, tarefa);
    return tarefa;
}

async function executar(
    escopo: EscopoOffline,
    aoConfirmar: (itemId: string, respostaId: string) => void
): Promise<void> {
    if (!navigator.onLine) return;
    const url = "/api/auditorias/" + encodeURIComponent(escopo.auditoriaId);
    const registro = await lerRegistroOffline(escopo);
    if (!registro || !Object.keys(registro.respostas).length) return;
    const verificacao = await fetch(url, { cache: "no-store" });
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
        const retorno = await fetch(url + "/respostas", {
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
}
