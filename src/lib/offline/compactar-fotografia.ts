// Margem para os campos e cabeçalhos multipart da requisição.
export const LIMITE_FOTOGRAFIA_ENVIO = 3_000_000;

export async function compactarFotografia(arquivo: Blob): Promise<Blob> {
    if (!arquivo.size) throw new Error("Fotografia vazia.");
    if (arquivo.size <= LIMITE_FOTOGRAFIA_ENVIO) return arquivo;
    const url = URL.createObjectURL(arquivo);
    const imagem = new Image();
    const canvas = document.createElement("canvas");
    const prazo = performance.now() + 20000;
    async function comPrazo<T>(tarefa: Promise<T>): Promise<T> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            return await Promise.race([tarefa, new Promise<T>((_, reject) => {
                timer = setTimeout(() => reject(new Error("Tempo de compactação excedido.")), Math.max(0, prazo - performance.now()));
            })]);
        } finally {
            if (timer !== undefined) clearTimeout(timer);
        }
    }
    try {
        await comPrazo(new Promise<void>((resolve, reject) => {
            imagem.onload = () => resolve();
            imagem.onerror = () => reject(new Error("Não foi possível abrir a fotografia para compactação."));
            imagem.src = url;
        }));
        if (!imagem.naturalWidth || !imagem.naturalHeight) throw new Error("Dimensões inválidas da fotografia.");
        // Limita a memória do canvas em dispositivos móveis.
        let escala = Math.min(1, 4096 / Math.max(imagem.naturalWidth, imagem.naturalHeight));
        const contexto = canvas.getContext("2d");
        if (!contexto) throw new Error("Compactação de fotografias indisponível.");
        for (let tentativa = 0; tentativa < 6; tentativa++) {
            canvas.width = Math.max(1, Math.round(imagem.naturalWidth * escala));
            canvas.height = Math.max(1, Math.round(imagem.naturalHeight * escala));
            contexto.fillStyle = "#ffffff";
            contexto.fillRect(0, 0, canvas.width, canvas.height);
            contexto.drawImage(imagem, 0, 0, canvas.width, canvas.height);
            for (const qualidade of [0.92, 0.85, 0.78]) {
                const resultado = await comPrazo(new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", qualidade)));
                if (resultado && resultado.type === "image/jpeg" && resultado.size > 0 && resultado.size <= LIMITE_FOTOGRAFIA_ENVIO) return resultado;
            }
            escala *= 0.8;
        }
        throw new Error("Não foi possível reduzir a fotografia ao tamanho seguro de envio.");
    } finally {
        imagem.onload = null;
        imagem.onerror = null;
        URL.revokeObjectURL(url);
        canvas.width = 0;
        canvas.height = 0;
    }
}

export function nomeFotografiaCompactada(nome: string | undefined, arquivo: Blob): string {
    if (arquivo.type === "image/jpeg") return (nome || "evidencia").replace(/\.[^.]+$/, "") + ".jpg";
    return nome || (arquivo.type === "image/png" ? "evidencia.png" : "evidencia.webp");
}
