"use client";

import { useState } from "react";

type EditarItemButtonProps = {
    checklistId: string;
    versaoId: string;
    secaoId: string;
    item: {
        id: string;
        texto: string;
        orientacao: string | null;
        ordem: number;
        item_vencimento: number | null;
    };

};

export default function EditarItemButton({
    checklistId,
    versaoId,
    secaoId,
    item,

}: EditarItemButtonProps) {
    const [aberto, setAberto] = useState(false);
    const [texto, setTexto] = useState(item.texto);
    const [orientacao, setOrientacao] = useState(item.orientacao ?? "");
    const [ordem, setOrdem] = useState(String(item.ordem));
    const [salvando, setSalvando] = useState(false);
    const [erro, setErro] = useState("");
    const [itemVencimento, setItemVencimento] = useState(
        Number(item.item_vencimento) === 1
    );


    function abrir() {
        setTexto(item.texto);
        setOrientacao(item.orientacao ?? "");
        setOrdem(String(item.ordem));
        setErro("");
        setAberto(true);
        setItemVencimento(Number(item.item_vencimento) === 1);
    }

    async function handleSalvar(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setErro("");

        const textoLimpo = texto.trim();
        const ordemNumero = Number(ordem);

        if (!textoLimpo) {
            setErro("O texto do item é obrigatório.");
            return;
        }

        if (!Number.isInteger(ordemNumero) || ordemNumero <= 0) {
            setErro("A ordem deve ser um número inteiro maior que zero.");
            return;
        }

        setSalvando(true);

        try {
            const resposta = await fetch(
                `/api/checklists/${checklistId}/versoes/${versaoId}/secoes/${secaoId}/itens/${item.id}`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        texto: textoLimpo,
                        orientacao: orientacao.trim(),
                        ordem: ordemNumero,
                        item_vencimento: itemVencimento,
                    }),
                }
            );

            const dados = await resposta.json();

            if (!resposta.ok) {
                setErro(
                    dados.message ||
                    "Não foi possível editar o item."
                );
                return;
            }

            setAberto(false);
            window.location.reload();
        } catch (error) {
            console.error("Erro ao editar item:", error);
            setErro("Não foi possível editar o item. Tente novamente.");
        } finally {
            setSalvando(false);
        }
    }

    return (
        <>
            <button
                type="button"
                onClick={abrir}
                className="rounded-lg border border-ui-border px-3 py-2 text-xs font-semibold text-heading transition hover:bg-muted-surface"
            >
                Editar
            </button>

            {aberto && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
                    <div className="w-full max-w-lg rounded-2xl bg-surface shadow-xl">
                        <div className="flex items-start justify-between border-b border-ui-border px-6 py-5">
                            <div>
                                <h2 className="text-lg font-bold text-heading">
                                    Editar Item
                                </h2>
                                <p className="mt-1 text-sm text-muted-text">
                                    Atualize os dados do item do checklist.
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={() => setAberto(false)}
                                className="text-xl leading-none text-muted-text transition hover:text-muted-text"
                                aria-label="Fechar"
                            >
                                ×
                            </button>
                        </div>

                        <form
                            onSubmit={handleSalvar}
                            className="space-y-5 px-6 py-5"
                        >
                            {erro && (
                                <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                                    {erro}
                                </div>
                            )}

                            <div>
                                <label
                                    htmlFor={`editar-item-texto-${item.id}`}
                                    className="mb-1.5 block text-sm font-semibold text-foreground"
                                >
                                    Item
                                </label>

                                <textarea
                                    id={`editar-item-texto-${item.id}`}
                                    value={texto}
                                    onChange={(event) =>
                                        setTexto(event.target.value)
                                    }
                                    maxLength={1000}
                                    rows={4}
                                    className="w-full rounded-xl border border-ui-border px-4 py-3 text-sm text-foreground outline-none transition focus:border-[#22365b] focus:ring-2 focus:ring-[#22365b]/10"
                                    required
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor={`editar-item-orientacao-${item.id}`}
                                    className="mb-1.5 block text-sm font-semibold text-foreground"
                                >
                                    Orientação
                                </label>

                                <textarea
                                    id={`editar-item-orientacao-${item.id}`}
                                    value={orientacao}
                                    onChange={(event) =>
                                        setOrientacao(event.target.value)
                                    }
                                    maxLength={1000}
                                    rows={3}
                                    className="w-full rounded-xl border border-ui-border px-4 py-3 text-sm text-foreground outline-none transition focus:border-[#22365b] focus:ring-2 focus:ring-[#22365b]/10"
                                />
                            </div>

                            <div>

                                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-ui-border p-4">
                                    <input
                                        type="checkbox"
                                        checked={itemVencimento}
                                        onChange={(event) =>
                                            setItemVencimento(event.target.checked)
                                        }
                                        disabled={salvando}
                                        className="mt-1 h-4 w-4 accent-[#22365b]"
                                    />

                                    <span>
                                        <span className="block text-sm font-semibold text-foreground">
                                            Item de validade
                                        </span>
                                        <span className="mt-1 block text-xs leading-5 text-muted-text">
                                            Marque quando uma resposta “Não Conforme” neste item
                                            deverá reduzir em 30 pontos percentuais a nota da seção.
                                        </span>
                                    </span>
                                </label>
                                <label
                                    htmlFor={`editar-item-ordem-${item.id}`}
                                    className="mb-1.5 block text-sm font-semibold text-foreground"
                                >
                                    Ordem
                                </label>

                                <input
                                    id={`editar-item-ordem-${item.id}`}
                                    type="number"
                                    min={1}
                                    step={1}
                                    value={ordem}
                                    onChange={(event) =>
                                        setOrdem(event.target.value)
                                    }
                                    className="w-full rounded-xl border border-ui-border px-4 py-3 text-sm text-foreground outline-none transition focus:border-[#22365b] focus:ring-2 focus:ring-[#22365b]/10"
                                    required
                                />
                            </div>

                            <div className="flex justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setAberto(false)}
                                    className="rounded-xl border border-ui-border px-4 py-2.5 text-sm font-semibold text-muted-text transition hover:bg-muted-surface"
                                    disabled={salvando}
                                >
                                    Cancelar
                                </button>

                                <button
                                    type="submit"
                                    disabled={salvando}
                                    className="rounded-xl bg-[#22365b] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1b2d4c] disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {salvando
                                        ? "Salvando..."
                                        : "Salvar alterações"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </>
    );
}