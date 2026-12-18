"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { lerPreferenciaCopiaFoto, guardarPreferenciaCopiaFoto } from "@/lib/auditorias/copia-foto-camera";
import { lerPreferenciaCopiaFoto as lerPreferenciaV2, guardarPreferenciaCopiaFoto as guardarPreferenciaV2 } from "@/lib/auditorias-v2/copia-foto-camera";

type ItemMenu = {
    nome: string;
    href: string;
};

type GlobalMenuMobileProps = {
    itens: ItemMenu[];
    usuarioCopiaFotoId?: string;
};

export default function GlobalMenuMobileV2({
    itens,
    usuarioCopiaFotoId,
}: GlobalMenuMobileProps) {
    const [aberto, setAberto] = useState(false);
    const pathname = usePathname();
    const usaV2 = pathname === "/auditorias-alternativo" || pathname.startsWith("/auditorias-alternativo/");
    const [copiaFoto, setCopiaFoto] = useState<boolean | null>(null);

    function alternarMenu() {
        if (!aberto && usuarioCopiaFotoId) setCopiaFoto((usaV2 ? lerPreferenciaV2 : lerPreferenciaCopiaFoto)(usuarioCopiaFotoId));
        setAberto(!aberto);
    }

    function alternarCopiaFoto() {
        if (!usuarioCopiaFotoId) return;
        const novaPreferencia = copiaFoto !== true;
        (usaV2 ? guardarPreferenciaV2 : guardarPreferenciaCopiaFoto)(usuarioCopiaFotoId, novaPreferencia);
        setCopiaFoto(novaPreferencia);
    }

    return (
        <div className="lg:hidden">
            <button
                type="button"
                onClick={alternarMenu}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ui-border text-heading transition hover:bg-muted-surface"
                aria-label={aberto ? "Fechar menu" : "Abrir menu"}
                aria-expanded={aberto}
            >
                <span className="text-xl">
                    {aberto ? "✕" : "☰"}
                </span>
            </button>

            {aberto && (
                <div className="absolute left-0 right-0 top-full z-50 border-t border-ui-border bg-surface shadow-lg">
                    <nav className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
                        <div className="flex flex-col gap-1">
                            {itens.map((item) => {
                                const ativo =
                                    item.href === "/"
                                        ? pathname === "/"
                                        : pathname === item.href ||
                                          pathname.startsWith(
                                              `${item.href}/`
                                          );

                                return (
                                    <Link
                                        key={
                                            item.href +
                                            item.nome
                                        }
                                        href={item.href}
                                        onClick={() =>
                                            setAberto(false)
                                        }
                                        className={
                                            ativo
                                                ? "rounded-lg bg-[#22365b] px-4 py-3 text-sm font-semibold text-white"
                                                : "rounded-lg px-4 py-3 text-sm font-medium text-foreground transition hover:bg-muted-surface hover:text-heading"
                                        }
                                    >
                                        {item.nome}
                                    </Link>
                                );
                            })}
                        </div>
                        {usuarioCopiaFotoId && (
                            <div className="mt-2 border-t border-ui-border px-4 pt-2">
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={copiaFoto === true}
                                    onClick={alternarCopiaFoto}
                                    className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg text-left text-sm font-medium text-foreground touch-manipulation active:opacity-70"
                                >
                                    <span>Salvar fotos da câmera nos Arquivos</span>
                                    <span aria-hidden="true" className={`shrink-0 rounded-full px-2 py-1 text-xs ${copiaFoto === true ? "bg-[#22365b] text-white" : "bg-muted-surface text-muted-text"}`}>
                                        {copiaFoto === true ? "Ligado" : copiaFoto === false ? "Desligado" : "Perguntar"}
                                    </span>
                                </button>
                            </div>
                        )}
                    </nav>
                </div>
            )}
        </div>
    );
}