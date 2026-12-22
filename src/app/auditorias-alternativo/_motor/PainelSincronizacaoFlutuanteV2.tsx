"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ResumoSincronizacaoV2 } from "./resumo-sincronizacao-v2";

const estilos = {
    concluido: { fundo: "bg-emerald-700 text-white", texto: "text-emerald-700 dark:text-emerald-300", simbolo: "✓" },
    pendente: { fundo: "bg-[#22365b] text-white", texto: "text-heading", simbolo: "↻" },
    conferindo: { fundo: "bg-[#22365b] text-white", texto: "text-heading", simbolo: "↻" },
    offline: { fundo: "bg-amber-500 text-slate-950", texto: "text-amber-700 dark:text-amber-300", simbolo: "↓" },
    atencao: { fundo: "bg-red-700 text-white", texto: "text-red-700 dark:text-red-300", simbolo: "!" },
};

export default function PainelSincronizacaoFlutuanteV2({ resumo, children }: {
    resumo: ResumoSincronizacaoV2;
    children: ReactNode;
}) {
    const [aberto, setAberto] = useState(false);
    const [area, setArea] = useState<{ inferior: number; altura: number; estreita: boolean } | null>(null);
    const regiao = useRef<HTMLDivElement>(null);
    const id = useId();
    const estilo = estilos[resumo.estado];

    // Mantém o controle dentro da área visual durante a abertura do
    // teclado e a mudança da barra do navegador, sem tocar na rolagem.
    useEffect(() => {
        const viewport = window.visualViewport;
        const cabecalho = document.querySelector(".quality-global-header");
        const atualizar = () => {
            const altura = viewport?.height ?? window.innerHeight;
            const topo = viewport?.offsetTop ?? 0;
            const inferior = Math.max(0, window.innerHeight - (altura + topo));
            // Não deixe o cabeçalho sticky encobrir os controles do painel.
            const alturaCabecalho = Math.max(0, Math.min(altura, (cabecalho?.getBoundingClientRect().bottom ?? topo) - topo));
            const next = {
                inferior: Math.round(inferior),
                altura: Math.max(0, Math.floor(altura - alturaCabecalho - 104)),
                estreita: altura < 400,
            };
            setArea(atual => atual && atual.inferior === next.inferior && atual.altura === next.altura &&
                atual.estreita === next.estreita ? atual : next);
        };
        atualizar();
        window.addEventListener("resize", atualizar);
        viewport?.addEventListener("resize", atualizar);
        viewport?.addEventListener("scroll", atualizar);
        const observador = typeof ResizeObserver !== "undefined" ? new ResizeObserver(atualizar) : null;
        if (cabecalho) observador?.observe(cabecalho);
        return () => {
            observador?.disconnect();
            window.removeEventListener("resize", atualizar);
            viewport?.removeEventListener("resize", atualizar);
            viewport?.removeEventListener("scroll", atualizar);
        };
    }, []);

    useEffect(() => {
        if (!aberto) return;
        const fecharFora = (evento: PointerEvent) => {
            if (evento.target instanceof Node && !regiao.current?.contains(evento.target)) setAberto(false);
        };
        const fecharEscape = (evento: KeyboardEvent) => {
            if (evento.key === "Escape") setAberto(false);
        };
        document.addEventListener("pointerdown", fecharFora);
        document.addEventListener("keydown", fecharEscape);
        return () => {
            document.removeEventListener("pointerdown", fecharFora);
            document.removeEventListener("keydown", fecharEscape);
        };
    }, [aberto]);

    const contagem = resumo.pendencias === null ? "…" : resumo.pendencias > 999 ? "999+" : String(resumo.pendencias);
    return (
        <div ref={regiao}
            className="fixed z-40 flex flex-col items-end gap-2 pointer-events-none"
            style={{ right: "max(0.75rem, env(safe-area-inset-right))", bottom: `calc(${area?.inferior ?? 0}px + max(0.75rem, env(safe-area-inset-bottom)))` }}
        >
            {aberto && (
                <section id={id} aria-label="Sincronização da auditoria"
                    className="pointer-events-auto flex max-w-[24rem] flex-col overflow-hidden rounded-2xl border border-ui-border bg-surface text-foreground shadow-2xl"
                    style={{ width: "calc(100vw - max(0.75rem, env(safe-area-inset-left)) - max(0.75rem, env(safe-area-inset-right)))", maxHeight: area ? area.altura + "px" : "calc(100dvh - 12rem)" }}
                >
                    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ui-border px-4 py-2">
                        <h2 className="font-semibold text-heading">Sincronização da auditoria</h2>
                        <button type="button" onClick={() => setAberto(false)}
                            aria-label="Fechar painel de sincronização"
                            className="min-h-11 min-w-11 rounded-lg border border-ui-border text-xl text-foreground touch-manipulation active:scale-95">
                            ×
                        </button>
                    </div>
                    <div className="min-h-0 overflow-y-auto overscroll-y-contain touch-pan-y p-4">
                        <p className={`text-sm font-semibold ${estilo.texto}`} role="status">{resumo.rotulo}</p>
                        <div className="mt-3">
                            <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
                                <span className="font-medium">Fotos confirmadas</span>
                                <strong className="tabular-nums text-heading">
                                    {resumo.totalFotos === null ? "—" : `${resumo.confirmadas}/${resumo.totalFotos}`}
                                </strong>
                            </div>
                            <div role={resumo.percentual === null || !resumo.totalFotos ? undefined : "progressbar"}
                                aria-label="Confirmação das fotografias desta versão da auditoria"
                                aria-valuemin={resumo.totalFotos ? 0 : undefined}
                                aria-valuemax={resumo.totalFotos || undefined}
                                aria-valuenow={resumo.confirmadas ?? undefined}
                                className="mt-2 h-2 overflow-hidden rounded-full bg-muted-surface border border-ui-border">
                                <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-300 motion-reduce:transition-none"
                                    style={{ width: `${resumo.percentual ?? 0}%` }} />
                            </div>
                            <p className="mt-1 text-xs text-muted-text">
                                {resumo.totalFotos === null ? "Conferindo o progresso local." :
                                    resumo.totalFotos === 0 ? "Nenhuma foto registrada nesta versão." :
                                    "Total desta versão, incluindo fotos já confirmadas."}
                            </p>
                        </div>
                        <div className="mt-3 border-t border-ui-border pt-3 text-sm">{children}</div>
                        {resumo.estado === "pendente" && resumo.rotulo !== "Gravando no celular" && <p className="mt-3 text-sm font-medium text-heading">Continue respondendo normalmente. Não é necessário sair nem atualizar a página.</p>}
                    </div>
                </section>
            )}
            <button type="button" aria-label={`Sincronização: ${resumo.rotulo}; ${resumo.pendencias === null ? "pendências não confirmadas" : resumo.pendencias + " pendências"}`}
                aria-expanded={aberto} aria-controls={aberto ? id : undefined}
                title={resumo.rotulo}
                onClick={() => setAberto(atual => !atual)}
                className={`pointer-events-auto flex shrink-0 flex-col items-center justify-center rounded-full border-2 border-white/80 font-semibold shadow-lg touch-manipulation transition active:scale-95 motion-reduce:transition-none ${area?.estreita ? "h-12 w-12" : "h-14 w-14"} ${estilo.fundo}`}>
                <span aria-hidden="true" className="text-xl leading-none">{aberto ? "×" : estilo.simbolo}</span>
                <span aria-hidden="true" className="mt-0.5 text-xs leading-none tabular-nums">{contagem}</span>
            </button>
        </div>
    );
}
