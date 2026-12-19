// Bloqueio entre abas V2 e consulta não destrutiva às pendências V1.
// A V1 não adota o lock de execução: não prometer exclusão mútua total.
import { LIMITE_ARMAZENAMENTO_V2, lerTransacaoV2, vigiarPrazoV2 } from "@/lib/offline-v2/retomada";
import { BANCO_V2 } from "@/lib/offline-v2/registro-auditoria";

export type MotorAuditoria = "v1" | "v2";
const BANCOS: Record<MotorAuditoria, string> = { v1: "quality-auditorias-offline", v2: BANCO_V2 };
export type PendenciasMotor = { respostas: number; evidencias: number };

export async function consultarPendenciasMotor(motor: MotorAuditoria, usuarioId: string, auditoriaId: string): Promise<PendenciasMotor> {
    if (!usuarioId || !auditoriaId) throw new Error("Escopo de execução incompleto.");
    // Abrir sem especificar versão. Se não existe, abortar criação, sem escrever nada.
    return new Promise((resolve, reject) => {
        const pedido = indexedDB.open(BANCOS[motor]);
        let ausente = false, encerrado = false;
        const vazio = () => ({ respostas: 0, evidencias: 0 });
        const prazo = vigiarPrazoV2(LIMITE_ARMAZENAMENTO_V2, () => {
            encerrado = true;
            reject(new Error("Tempo limite ao verificar o armazenamento do outro motor."));
        });
        pedido.onupgradeneeded = evento => {
            if (evento.oldVersion === 0) ausente = true;
            pedido.transaction?.abort();
        };
        pedido.onerror = () => {
            prazo.cancelar();
            if (ausente) resolve(vazio());
            else reject(pedido.error ?? new Error("Não foi possível verificar o outro motor."));
        };
        pedido.onblocked = () => { prazo.cancelar(); encerrado = true; reject(new Error("Armazenamento do outro motor bloqueado.")); };
        pedido.onsuccess = () => {
            prazo.cancelar();
            const db = pedido.result;
            if (encerrado) { db.close(); return; }
            try {
                const tx = db.transaction("execucoes", "readonly");
                const cursor = tx.objectStore("execucoes").openCursor();
                const totais = vazio();
                cursor.onsuccess = () => {
                    const linha = cursor.result;
                    if (!linha) return;
                    const r = linha.value;
                    if (r.escopo?.usuarioId === usuarioId && r.escopo?.auditoriaId === auditoriaId) {
                        totais.respostas += Object.keys(r.respostas ?? {}).length;
                        totais.evidencias += r.evidencias?.length ?? 0;
                    }
                    linha.continue();
                };
                void lerTransacaoV2(tx, cursor, () => totais, "Verificação do outro motor interrompida.")
                    .then(resolve, reject).finally(() => db.close());
            } catch (erro) { db.close(); reject(erro); }
        };
    });
}
export type BloqueioExecucao = { liberar: () => void };
// Um único lock por auditoria, inclusive entre versões e usuários do mesmo
// navegador. Não é um lock entre dispositivos/origens.
export async function reservarExecucao(motor: MotorAuditoria, usuarioId: string, auditoriaId: string): Promise<BloqueioExecucao> {
    if (!usuarioId || !auditoriaId) throw new Error("Escopo de execução incompleto.");
    if (!navigator.locks) throw new Error("Este navegador não oferece o bloqueio seguro entre os motores. Use a execução original.");
    return new Promise((resolve, reject) => {
        void navigator.locks.request("quality:auditoria:execucao:" + auditoriaId, { mode: "exclusive", ifAvailable: true }, async lock => {
            if (!lock) throw new Error("Esta auditoria já está em execução em outra aba.");
            const outro = motor === "v1" ? "v2" : "v1";
            const pendencias = await consultarPendenciasMotor(outro, usuarioId, auditoriaId);
            if (pendencias.respostas || pendencias.evidencias) {
                throw new Error("Existem dados não sincronizados no outro motor. Termine a sincronização por ele antes de trocar.");
            }
            await new Promise<void>(liberar => resolve({ liberar }));
        }).catch(reject);
    });
}


export async function verificarPendenciasV1(usuarioId: string, auditoriaId: string): Promise<void> {
    const pendencias = await consultarPendenciasMotor("v1", usuarioId, auditoriaId);
    if (pendencias.respostas || pendencias.evidencias) {
        throw new Error("Existem dados pendentes na execução original. Sincronize-os por ela antes de continuar na alternativa.");
    }
}
