import type { EvidenciaOffline } from "./registro-auditoria";

export const LIMITE_FOTO_COMPACTADA_V2 = 4_000_000;
export function podeCompactarFotoV2(foto: EvidenciaOffline, web: boolean): boolean {
    const tamanho = foto.arquivoLocal?.tamanho ?? foto.arquivo?.size ?? 0;
    return web && foto.tipo !== "remover" && tamanho > 0 && !foto.arquivoOriginalLocal &&
        (tamanho > 4_400_000 || foto.ultimaFalhaHttp?.split(":")[0] === "413");
}

async function comImagem<T>(arquivo: Blob, tarefa: (imagem: HTMLImageElement) => Promise<T>): Promise<T> {
    const url = URL.createObjectURL(arquivo);
    const imagem = new Image();
    try {
        await new Promise<void>((resolve, reject) => {
            const prazo = setTimeout(() => reject(new Error("Tempo limite para abrir a fotografia.")), 15_000);
            imagem.onload = () => { clearTimeout(prazo); resolve(); };
            imagem.onerror = () => { clearTimeout(prazo); reject(new Error("Não foi possível decodificar a fotografia.")); };
            imagem.src = url;
        });
        if (!imagem.naturalWidth || !imagem.naturalHeight) throw new Error("Fotografia inválida.");
        return await tarefa(imagem);
    } finally {
        imagem.onload = null;
        imagem.onerror = null;
        imagem.removeAttribute("src");
        URL.revokeObjectURL(url);
    }
}

function jpeg(canvas: HTMLCanvasElement, qualidade: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
        const prazo = setTimeout(() => reject(new Error("Tempo limite na compactação.")), 15_000);
        try {
            canvas.toBlob(blob => {
                clearTimeout(prazo);
                if (!blob || blob.type !== "image/jpeg" || !blob.size) reject(new Error("O navegador não conseguiu compactar a fotografia."));
                else resolve(blob);
            }, "image/jpeg", qualidade);
        } catch (erro) { clearTimeout(prazo); reject(erro); }
    });
}

// Sem rede. Prioriza resolução e qualidade; só reduz dimensões se necessário.
// Limita a área de canvas para reduzir a pressão de memória no iOS.
export async function compactarFotoV2(original: Blob): Promise<Blob> {
    const alvo = Math.min(LIMITE_FOTO_COMPACTADA_V2, Math.floor(original.size * 0.9));
    if (alvo < 1) throw new Error("Fotografia inválida.");
    const resultado = await comImagem(original, async imagem => {
        const largura = imagem.naturalWidth, altura = imagem.naturalHeight;
        let escala = Math.min(1, 4096 / Math.max(largura, altura), Math.sqrt(12_000_000 / (largura * altura)));
        const canvas = document.createElement("canvas");
        try {
            for (let etapa = 0; etapa < 5; etapa++, escala *= 0.82) {
                canvas.width = Math.max(1, Math.floor(largura * escala));
                canvas.height = Math.max(1, Math.floor(altura * escala));
                const ctx = canvas.getContext("2d");
                if (!ctx) throw new Error("Compactação indisponível neste navegador.");
                ctx.fillStyle = "#fff";
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(imagem, 0, 0, canvas.width, canvas.height);
                for (const qualidade of [0.94, 0.88, 0.80, 0.72, 0.64]) {
                    const blob = await jpeg(canvas, qualidade);
                    if (blob.size <= alvo) return blob;
                }
            }
            throw new Error("Não foi possível reduzir a fotografia ao limite de envio.");
        } finally {
            canvas.width = 1;
            canvas.height = 1;
        }
    });
    // Confirma que a cópia gerada é realmente decodificável antes de persistir.
    await comImagem(resultado, async () => {});
    return resultado;
}
