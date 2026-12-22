"use client";

import { useEffect, useRef, useState } from "react";
import { lerArquivoEvidencia, lerArquivoOriginalEvidencia, type EvidenciaOffline, type EscopoOffline } from "@/lib/offline-v2/registro-auditoria";
import { podeCompactarFotoV2 } from "@/lib/offline-v2/compactar-foto";
import { EVENTO_DIAGNOSTICO_FOTO, fotoEmEnvio } from "@/lib/offline-v2/diagnostico-fotos";
import { criarFilaVisual } from "@/lib/offline-v2/leitura-visual";

const lerMiniatura = criarFilaVisual(2);

// Só abre os bytes de fotografias que estão perto da área visível. O cartão,
// os contadores e as ações não dependem desta leitura. O URL é liberado ao sair.
export default function FotoLocalV2({ foto, escopo, ampliada = false, web = true, abrir, compactar, compactando = false, erroCompactacao }: {
    foto: EvidenciaOffline; escopo: EscopoOffline; ampliada?: boolean; web?: boolean; abrir?: () => void; compactar?: () => void; compactando?: boolean; erroCompactacao?: string;
}) {
    const elemento = useRef<HTMLDivElement>(null);
    const fotoAtual = useRef(foto);
    fotoAtual.current = foto;
    const [visivel, setVisivel] = useState(ampliada);
    const [url, setUrl] = useState("");
    const [falha, setFalha] = useState(false);
    const [tentativa, setTentativa] = useState(0);
    const [enviando, setEnviando] = useState(false);
    const [prepararOriginal, setPrepararOriginal] = useState(0);
    const [urlOriginal, setUrlOriginal] = useState("");
    const [erroOriginal, setErroOriginal] = useState(false);
    useEffect(() => {
        if (!ampliada) return;
        const atualizar = () => setEnviando(fotoEmEnvio(foto.operacaoId));
        atualizar();
        window.addEventListener(EVENTO_DIAGNOSTICO_FOTO, atualizar);
        return () => window.removeEventListener(EVENTO_DIAGNOSTICO_FOTO, atualizar);
    }, [ampliada, foto.operacaoId]);
    useEffect(() => {
        if (!ampliada || !prepararOriginal || !foto.arquivoOriginalLocal) return;
        let ativo = true;
        let local = "";
        void lerArquivoOriginalEvidencia(escopo, fotoAtual.current).then(arquivo => {
            if (!ativo) return;
            local = URL.createObjectURL(arquivo);
            setUrlOriginal(local);
        }).catch(() => { if (ativo) setErroOriginal(true); });
        return () => { ativo = false; if (local) URL.revokeObjectURL(local); };
    }, [ampliada, prepararOriginal, escopo.usuarioId, escopo.auditoriaId, escopo.versaoId, foto.operacaoId, foto.arquivoOriginalLocal?.sha256]);

    useEffect(() => {
        if (ampliada || !("IntersectionObserver" in window)) { setVisivel(true); return; }
        const observar = new IntersectionObserver(([entrada]) => setVisivel(!!entrada?.isIntersecting), { rootMargin: "160px" });
        if (elemento.current) observar.observe(elemento.current);
        return () => observar.disconnect();
    }, [ampliada]);
    useEffect(() => {
        setUrl("");
        setFalha(false);
        if (!visivel) return;
        let ativo = true;
        let local = "";
        // Ampliar por toque não fica atrás das miniaturas fora de tela.
        const carregar = () => lerArquivoEvidencia(escopo, fotoAtual.current);
        const leitura = ampliada ? carregar() : lerMiniatura(carregar, () => ativo);
        void leitura.then(arquivo => {
            if (!ativo || !arquivo) return;
            local = URL.createObjectURL(arquivo);
            setUrl(local);
        }).catch(() => {
            if (ativo) setFalha(true);
        });
        return () => {
            ativo = false;
            if (local) URL.revokeObjectURL(local);
        };
    }, [escopo.usuarioId, escopo.auditoriaId, escopo.versaoId, foto.operacaoId, foto.arquivoLocal?.sha256, visivel, tentativa, ampliada]);

    const imagem = url && !falha
        ? <img src={url} onError={() => setFalha(true)} alt={ampliada ? "Evidência local ampliada" : "Evidência salva no dispositivo"}
            className={ampliada ? "max-h-[50vh] max-w-full object-contain" : "h-24 w-24 rounded object-cover"} />
        : <span className={(ampliada ? "min-h-[96px] p-4" : "h-24 w-24 p-1") + " flex items-center justify-center rounded border text-center text-xs " +
            (falha ? "text-red-700 dark:text-red-300" : "text-muted-text")}>
            {falha ? "Não foi possível visualizar. Foto pendente." : "Foto salva. Carregando…"}
        </span>;
    return <div ref={elemento}>
        {ampliada ? <>
            {imagem}
            {url && <a href={url} download={foto.nomeArquivo || "evidencia.jpg"} className="mt-2 inline-flex min-h-[44px] items-center rounded border px-3 text-sm font-medium touch-manipulation active:opacity-70">Baixar cópia local</a>}
            {podeCompactarFotoV2(foto, web) && <>
                <p className="mt-2 max-w-md text-sm text-amber-700 dark:text-amber-300">Foto de {((foto.arquivoLocal?.tamanho ?? foto.arquivo?.size ?? 0) / 1_000_000).toFixed(2).replace(".", ",")} MB. Pode exceder o limite de envio. Compacte no dispositivo para no máximo 4 MB e reenvie sem perder a original.</p>
                {compactar && <button type="button" disabled={compactando || enviando} onClick={compactar} className="mt-2 flex min-h-[44px] items-center rounded border border-amber-600 px-3 text-sm font-medium touch-manipulation active:scale-95 disabled:opacity-60">
                    {compactando ? "Compactando…" : enviando ? "Aguarde o envio" : "Compactar e reenviar"}
                </button>}
            </>}
            {erroCompactacao && <p role="alert" className="mt-2 max-w-md text-sm text-red-700 dark:text-red-300">{erroCompactacao}</p>}
            {foto.arquivoOriginalLocal && <div className="mt-2 max-w-md space-y-2">
                <p className="text-sm text-emerald-700 dark:text-emerald-300">Compactada: {(foto.arquivoOriginalLocal.tamanho / 1_000_000).toFixed(2).replace(".", ",")} MB → {((foto.arquivoLocal?.tamanho ?? 0) / 1_000_000).toFixed(2).replace(".", ",")} MB. Original preservada até a confirmação do envio.</p>
                {urlOriginal ? <a href={urlOriginal} download={foto.nomeArquivoOriginal || (foto.arquivoOriginalLocal.tipo === "image/png" ? "original.png" : foto.arquivoOriginalLocal.tipo === "image/webp" ? "original.webp" : "original.jpg")} className="inline-flex min-h-[44px] items-center rounded border px-3 text-sm">Baixar original</a> :
                    <button type="button" disabled={prepararOriginal > 0 && !erroOriginal} onClick={() => { setErroOriginal(false); setPrepararOriginal(n => n + 1); }} className="min-h-[44px] rounded border px-3 text-sm disabled:opacity-60">{prepararOriginal ? erroOriginal ? "Tentar preparar original" : "Preparando original…" : "Preparar download original"}</button>}
                {erroOriginal && <p className="text-sm text-red-700 dark:text-red-300">Não foi possível ler a original. Nenhum descarte foi solicitado.</p>}
            </div>}
            {foto.ultimaFalha && <p role="status" className="mt-2 max-w-md text-sm text-amber-700 dark:text-amber-300">{foto.ultimaFalha}</p>}
            {falha && <button type="button" className="mt-2 min-h-[44px] rounded border px-3" onClick={() => setTentativa(t => t + 1)}>Tentar visualizar</button>}
        </> : <button type="button" onClick={abrir} className="block touch-manipulation" aria-label="Ampliar foto pendente">{imagem}</button>}
    </div>;
}
