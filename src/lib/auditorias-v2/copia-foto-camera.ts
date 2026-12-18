// Preferência por usuário e navegador/origem. Não é uma autorização do sistema operacional.
const PREFIXO = "quality:v2:copia-foto-camera:";
const preferenciasTemporarias = new Map<string, boolean>();

export function lerPreferenciaCopiaFoto(usuarioId: string): boolean | null {
    if (preferenciasTemporarias.has(usuarioId)) return preferenciasTemporarias.get(usuarioId)!;
    try {
        const valor = window.localStorage.getItem(PREFIXO + usuarioId);
        if (valor === "sim") return true;
        if (valor === "nao") return false;
        return null;
    } catch {
        return null;
    }
}

export function guardarPreferenciaCopiaFoto(usuarioId: string, ativada: boolean): void {
    try {
        window.localStorage.setItem(PREFIXO + usuarioId, ativada ? "sim" : "nao");
        preferenciasTemporarias.delete(usuarioId);
    } catch {
        // Se o navegador impedir a persistência, a opção ainda vale nesta sessão.
        preferenciasTemporarias.set(usuarioId, ativada);
    }
}

/**
 * Solicita apenas um download dos bytes locais. Não usa rede, IndexedDB ou a fila.
 * O navegador controla a pasta de destino e pode bloquear/pedir confirmação.
 * true significa apenas que a solicitação foi disparada, não que o arquivo foi salvo.
 */
export function solicitarCopiaFoto(arquivo: Blob): boolean {
    let url: string | undefined;
    let link: HTMLAnchorElement | undefined;

    try {
        const extensoes: Record<string, string> = {
            "image/jpeg": "jpg",
            "image/png": "png",
            "image/webp": "webp",
            "image/heic": "heic",
            "image/heif": "heif",
        };
        const extensao = extensoes[arquivo.type];
        if (!extensao || !arquivo.size) return false;

        link = document.createElement("a");
        if (!("download" in link)) return false;
        const data = new Date().toISOString().replace(/[-:.]/g, "");
        const sufixo = Math.random().toString(36).slice(2, 8);
        url = URL.createObjectURL(arquivo);
        link.href = url;
        link.download = `Quality-${data}-${sufixo}.${extensao}`;
        link.hidden = true;
        document.body.appendChild(link);
        link.click();
        return true;
    } catch {
        return false;
    } finally {
        link?.remove();
        if (url) {
            // Dá tempo ao navegador para iniciar a leitura, sem reter a foto indefinidamente.
            const urlDownload = url;
            window.setTimeout(() => URL.revokeObjectURL(urlDownload), 30000);
        }
    }
}
