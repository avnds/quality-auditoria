"use client";

import { useEffect, useState } from "react";
import { descartarCapturaTemporaria, gravarCapturaTemporaria, type CapturaTemporaria } from "@/lib/offline-v2/capturas-temporarias";

export default function CartaoCapturaTemporaria({ captura, podeGravar }: {
    captura: CapturaTemporaria; podeGravar: boolean;
}) {
    const [url, setUrl] = useState("");
    const [falhaVisual, setFalhaVisual] = useState(false);
    const [demorada, setDemorada] = useState(false);
    const ocupada = captura.estado === "gravando" || captura.estado === "aguardando";
    useEffect(() => {
        setUrl("");
        setFalhaVisual(false);
        let local = "";
        try {
            local = URL.createObjectURL(captura.arquivo);
            setUrl(local);
        } catch { setFalhaVisual(true); }
        return () => { if (local) URL.revokeObjectURL(local); };
    }, [captura.arquivo]);
    useEffect(() => {
        setDemorada(false);
        if (!ocupada) return;
        const atraso = window.setTimeout(() => setDemorada(true), 10000);
        return () => window.clearTimeout(atraso);
    }, [ocupada, captura.tentativasLocais]);
    const classe = "flex min-h-[36px] w-full items-center justify-center rounded border border-ui-border px-1 py-1 text-xs font-medium touch-manipulation transition active:scale-95 disabled:opacity-60";
    return <div className="rounded-lg border border-red-400 bg-surface p-2">
        <div className="w-24">
            {url && captura.copiaIndependente && !falhaVisual
                ? <img src={url} alt="Captura ainda não gravada" onError={() => setFalhaVisual(true)} className="h-24 w-24 rounded object-cover" />
                : <div className="flex h-24 w-24 items-center justify-center rounded border border-ui-border p-1 text-center text-xs text-muted-text">Captura não gravada</div>}
            <p role="status" className="mt-1 text-center text-[10px] font-semibold leading-4 text-red-700 dark:text-red-300">
                {ocupada ? (demorada ? "Gravação demorada" : "Gravando…") : "Não gravada"}
            </p>
            {captura.erro && <details className="my-1 text-[10px] text-red-700 dark:text-red-300">
                <summary className="cursor-pointer underline">Ver motivo</summary>
                <p className="break-words">{captura.erro}</p>
            </details>}
            <div className="mt-1 flex flex-col gap-1">
                {url && <a className={classe} href={url} download={captura.nomeArquivo || "evidencia.jpg"} aria-label="Baixar cópia da captura não gravada">Baixar</a>}
                {!ocupada && podeGravar && <button type="button" className={classe} onClick={() => void gravarCapturaTemporaria(captura.operacaoId)}>Gravar</button>}
                {!ocupada && <button type="button" className={classe + " text-red-700 dark:text-red-300"} onClick={() => {
                    if (window.confirm("Descartar esta captura? Ela ainda não foi gravada no dispositivo.") &&
                        window.confirm("Confirma o descarte definitivo desta captura não gravada?")) {
                        descartarCapturaTemporaria(captura.operacaoId);
                    }
                }}>Cancelar</button>}
            </div>
        </div>
    </div>;
}
