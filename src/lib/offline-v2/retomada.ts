// Eventos de retomada exclusivos da V2. Não dependem de um intervalo de polling.
export function paginaVisivelV2(): boolean {
    return typeof document !== "undefined" && !document.hidden && document.visibilityState !== "hidden";
}

export function observarRetomadaV2(retomar: () => void): () => void {
    if (typeof window === "undefined") return () => {};
    const aoVoltar = () => { if (paginaVisivelV2()) retomar(); };
    window.addEventListener("pageshow", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    if (typeof document !== "undefined") document.addEventListener?.("visibilitychange", aoVoltar);
    return () => {
        window.removeEventListener("pageshow", aoVoltar);
        window.removeEventListener("focus", aoVoltar);
        if (typeof document !== "undefined") document.removeEventListener?.("visibilitychange", aoVoltar);
    };
}

// No iOS o timer pode ficar suspenso durante minutos. Ao voltar, compara
// o relógio com o prazo ORIGINAL, sem reiniciar a contagem.
export function vigiarPrazoV2(limiteMs: number, expirar: () => void) {
    const ate = Date.now() + limiteMs;
    let encerrado = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancelar = () => {
        encerrado = true;
        if (timer !== undefined) clearTimeout(timer);
        remover();
    };
    const verificar = () => {
        if (encerrado) return;
        if (timer !== undefined) clearTimeout(timer);
        const restante = ate - Date.now();
        if (restante <= 0) {
            cancelar();
            expirar();
        } else timer = setTimeout(verificar, restante);
    };
    const remover = observarRetomadaV2(verificar);
    verificar();
    return { cancelar, verificar };
}

export const LIMITE_ARMAZENAMENTO_V2 = 15000;

// A espera de leitura pode terminar sem confirmação do navegador: nenhuma
// transação de escrita usa este atalho. Uma confirmação tardia é ignorada.
export function lerTransacaoV2<T>(tx: IDBTransaction, pedido: IDBRequest, resultado: () => T, mensagem: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const prazo = vigiarPrazoV2(LIMITE_ARMAZENAMENTO_V2, () => {
            try { tx.abort(); } catch { /* A leitura pode já ter terminado. */ }
            reject(new Error(mensagem + " Tempo limite de leitura atingido."));
        });
        tx.oncomplete = () => {
            prazo.cancelar();
            try { resolve(resultado()); } catch (erro) { reject(erro); }
        };
        tx.onabort = () => { prazo.cancelar(); reject(tx.error ?? new Error(mensagem)); };
        tx.onerror = () => { prazo.cancelar(); reject(tx.error ?? pedido.error ?? new Error(mensagem)); };
    });
}
