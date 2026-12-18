// Fila exclusiva das miniaturas. Nunca interfere com a fila de envio ou
// com a leitura dos metadados (contadores e confirmações da interface).
export function criarFilaVisual(limite = 2) {
    if (!Number.isInteger(limite) || limite < 1) throw new Error("Limite inválido.");
    let emCurso = 0;
    const espera: (() => void)[] = [];
    function avancar() {
        while (emCurso < limite && espera.length) espera.shift()!();
    }
    return function ler<T>(tarefa: () => Promise<T>, ativo: () => boolean): Promise<T | undefined> {
        return new Promise((resolve, reject) => {
            espera.push(() => {
                if (!ativo()) { resolve(undefined); return; }
                emCurso++;
                Promise.resolve().then(tarefa).then(resolve, reject).finally(() => {
                    emCurso--;
                    avancar();
                });
            });
            avancar();
        });
    };
}
