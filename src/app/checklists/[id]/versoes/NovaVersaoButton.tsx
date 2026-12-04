"use client";

import { useState } from "react";

type NovaVersaoButtonProps = {
    checklistId: string;
};

export default function NovaVersaoButton({
    checklistId,
}: NovaVersaoButtonProps) {
    const [aberto, setAberto] = useState(false);
    const [descricao, setDescricao] = useState("");
    const [salvando, setSalvando] = useState(false);
    const [erro, setErro] = useState("");
    const [modo, setModo] = useState<"copiar" | "vazia">("copiar");

    function abrir() {
        setDescricao("");
        setErro("");
        setAberto(true);
        setModo("copiar");
    }

    function fechar() {
        if (salvando) return;
        setAberto(false);
    }

    async function criarVersao() {
        setErro("");

        if (descricao.trim().length > 500) {
            setErro("A descrição deve ter no máximo 500 caracteres.");
            return;
        }

        setSalvando(true);

        try {
            const response = await fetch(
                `/api/checklists/${checklistId}/versoes`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        descricao: descricao.trim() || null,
                        modo,
                    }),
                }
            );

            const data = await response.json();

            if (!response.ok) {
                setErro(
                    data.message ||
                    "Não foi possível criar a versão. Tente novamente."
                );
                return;
            }

            window.location.reload();
        } catch {
            setErro(
                "Não foi possível criar a versão. Tente novamente."
            );
        } finally {
            setSalvando(false);
        }
    }

    return (
        <>
            <button
                type="button"
                onClick={abrir}
                className="rounded-xl bg-[#22365b] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
            >
                + Nova Versão
            </button>

            {aberto && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
                    <div className="w-full max-w-lg rounded-2xl bg-surface p-6 shadow-xl">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <h2 className="text-lg font-bold text-heading">
                                    Nova Versão
                                </h2>

                                <p className="mt-1 text-sm text-muted-text">
                                    O número da versão será gerado automaticamente.
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={fechar}
                                disabled={salvando}
                                className="text-xl leading-none text-muted-text transition hover:text-muted-text disabled:opacity-50"
                                aria-label="Fechar"
                            >
                                ×
                            </button>
                        </div>

                        <div className="mt-6">
                            <label
                                htmlFor="descricao-versao"
                                className="mb-2 block text-sm font-semibold text-foreground"
                            >
                                Descrição da versão
                            </label>

                            <div className="mt-6">
                                <p className="mb-3 text-sm font-semibold text-foreground">
                                    Como deseja iniciar a versão?
                                </p>

                                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-ui-border p-4">
                                    <input
                                        type="radio"
                                        name="modo-versao"
                                        value="copiar"
                                        checked={modo === "copiar"}
                                        onChange={() => setModo("copiar")}
                                        className="mt-1"
                                    />

                                    <span>
                                        <span className="block text-sm font-semibold text-foreground">
                                            Copiar versão anterior
                                        </span>
                                        <span className="mt-1 block text-sm text-muted-text">
                                            Reutiliza as seções e os itens existentes, que poderão ser
                                            ajustados na nova versão.
                                        </span>
                                    </span>
                                </label>

                                <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-ui-border p-4">
                                    <input
                                        type="radio"
                                        name="modo-versao"
                                        value="vazia"
                                        checked={modo === "vazia"}
                                        onChange={() => setModo("vazia")}
                                        className="mt-1"
                                    />

                                    <span>
                                        <span className="block text-sm font-semibold text-foreground">
                                            Começar do zero
                                        </span>
                                        <span className="mt-1 block text-sm text-muted-text">
                                            Cria a versão sem seções e sem itens.
                                        </span>
                                    </span>
                                </label>
                            </div>

                            <textarea
                                id="descricao-versao"
                                value={descricao}
                                onChange={(event) =>
                                    setDescricao(event.target.value)
                                }
                                maxLength={500}
                                rows={4}
                                placeholder="Ex.: Atualização dos itens de higiene e temperatura."
                                className="w-full rounded-xl border border-ui-border px-4 py-3 text-sm text-foreground outline-none transition placeholder:text-muted-text focus:border-[#22365b] focus:ring-2 focus:ring-[#22365b]/10"
                            />

                            <p className="mt-1 text-right text-xs text-muted-text">
                                {descricao.length}/500
                            </p>
                        </div>

                        {erro && (
                            <div className="mt-4 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                                {erro}
                            </div>
                        )}

                        <div className="mt-6 flex justify-end gap-3">
                            <button
                                type="button"
                                onClick={fechar}
                                disabled={salvando}
                                className="rounded-xl border border-ui-border px-4 py-2.5 text-sm font-semibold text-muted-text transition hover:bg-muted-surface disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                Cancelar
                            </button>

                            <button
                                type="button"
                                onClick={criarVersao}
                                disabled={salvando}
                                className="rounded-xl bg-[#22365b] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {salvando ? "Criando..." : "Criar Versão"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
