// Versão exclusiva para o logout efetuado pelo menu alternativo.
export async function bloquearAcessoOfflineV2(): Promise<void> {
    window.dispatchEvent(new Event("quality:offline:logout"));
    try {
        for (const chave of Object.keys(sessionStorage)) {
            if (chave.startsWith("quality:offline:")) sessionStorage.removeItem(chave);
        }
        localStorage.removeItem("quality:offline:usuario");
        localStorage.setItem("quality:offline:bloqueio", crypto.randomUUID());
    } catch (erro) { console.warn("Falha ao invalidar autorização offline:", erro); }
    try {
        if ("caches" in window) {
            const nomes = await caches.keys();
            await Promise.all(nomes.filter(nome =>
                (nome.startsWith("quality-auditoria-static-") || nome.startsWith("quality-auditoria-v2-static-")) &&
                nome.endsWith("-paginas")).map(nome => caches.delete(nome)));
        }
    } catch (erro) { console.warn("Falha ao limpar cache de navegação:", erro); }
}
