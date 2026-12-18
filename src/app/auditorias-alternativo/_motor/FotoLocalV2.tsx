"use client";

import { useEffect, useRef, useState } from "react";
import { lerArquivoEvidencia, type EvidenciaOffline, type EscopoOffline } from "@/lib/offline-v2/registro-auditoria";
import { criarFilaVisual } from "@/lib/offline-v2/leitura-visual";

const lerMiniatura = criarFilaVisual(2);

// Só abre os bytes de fotografias que estão perto da área visível. O cartão,
// os contadores e as ações não dependem desta leitura. O URL é liberado ao sair.
export default function FotoLocalV2({ foto, escopo, ampliada = false, abrir }: {
    foto: EvidenciaOffline; escopo: EscopoOffline; ampliada?: boolean; abrir?: () => void;
}) {
    const elemento = useRef<HTMLDivElement>(null);
    const fotoAtual = useRef(foto);
    fotoAtual.current = foto;
    const [visivel, setVisivel] = useState(ampliada);
    const [url, setUrl] = useState("");
    const [falha, setFalha] = useState(false);
    const [tentativa, setTentativa] = useState(0);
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
            className={ampliada ? "max-h-[75vh] max-w-full object-contain" : "h-24 w-24 rounded object-cover"} />
        : <span className={(ampliada ? "min-h-[96px] p-4" : "h-24 w-24 p-1") + " flex items-center justify-center rounded border text-center text-xs " +
            (falha ? "text-red-700 dark:text-red-300" : "text-muted-text")}>
            {falha ? "Não foi possível visualizar. Foto pendente." : "Foto salva. Carregando…"}
        </span>;
    return <div ref={elemento}>
        {ampliada ? <>
            {imagem}
            {falha && <button type="button" className="mt-2 min-h-[44px] rounded border px-3" onClick={() => setTentativa(t => t + 1)}>Tentar visualizar</button>}
        </> : <button type="button" onClick={abrir} className="block touch-manipulation" aria-label="Ampliar foto pendente">{imagem}</button>}
    </div>;
}
