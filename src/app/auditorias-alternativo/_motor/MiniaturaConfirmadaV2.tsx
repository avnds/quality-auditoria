"use client";

import { useEffect, useState } from "react";

// Uma confirmação do servidor não depende do download da miniatura.
// Falhas de visualização não são falhas de envio e não recriam operações.
export default function MiniaturaConfirmadaV2({ auditoriaId, evidencia, ampliada = false, abrir }: {
    auditoriaId: string; evidencia: { id: string; ordem: number; versao?: number }; ampliada?: boolean; abrir?: () => void;
}) {
    const [falhou, setFalhou] = useState(false);
    const [tentativa, setTentativa] = useState(0);
    useEffect(() => { setFalhou(false); setTentativa(0); }, [auditoriaId, evidencia.id, evidencia.versao]);
    useEffect(() => {
        if (!falhou) return;
        const tentar = () => {
            if (!navigator.onLine || document.hidden) return;
            setFalhou(false);
            setTentativa(atual => atual + 1);
        };
        window.addEventListener("online", tentar);
        window.addEventListener("pageshow", tentar);
        document.addEventListener("visibilitychange", tentar);
        return () => {
            window.removeEventListener("online", tentar);
            window.removeEventListener("pageshow", tentar);
            document.removeEventListener("visibilitychange", tentar);
        };
    }, [falhou]);

    if (falhou) return <button type="button"
        className={(ampliada ? "min-h-[100px] p-4" : "h-28 w-28 p-1") + " flex flex-col items-center justify-center gap-1 rounded border text-center text-xs text-amber-700 dark:text-amber-300 touch-manipulation active:opacity-70"}
        onClick={() => { setFalhou(false); setTentativa(atual => atual + 1); }}>
        <span>Foto enviada</span><span>Visualização indisponível</span><span className="underline">Tentar visualizar</span>
    </button>;

    const imagem = <img
        src={`/api/auditorias-alternativo/${encodeURIComponent(auditoriaId)}/evidencias?evidenciaId=${encodeURIComponent(evidencia.id)}&v=${evidencia.versao ?? 0}&retry=${tentativa}`}
        loading={ampliada ? "eager" : "lazy"} onError={() => setFalhou(true)}
        alt={`Evidência ${evidencia.ordem}`}
        className={ampliada ? "max-h-[80vh] max-w-full rounded-lg object-contain" : "h-28 w-28 object-cover"} />;
    return ampliada ? imagem : <button type="button" onClick={abrir} className="block cursor-zoom-in touch-manipulation" aria-label={`Abrir Foto ${evidencia.ordem}`}>{imagem}</button>;
}
