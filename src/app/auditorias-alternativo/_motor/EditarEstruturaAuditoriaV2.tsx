"use client";

import { useEffect, useRef, useState } from "react";

type Setor = { id: string; nome: string; gerente_setor_nome: string | null; encarregado_nome: string | null };
type Opcao = { setor_id: string; setor_nome: string; gerente_setor_nome: string | null; encarregado_nome: string | null; checklist_versao_id: string; numero: number; checklist_nome: string };
type Dados = { success: boolean; message?: string; versaoId: string; gerenteLoja: string | null; gerenteLegado: string | null; encarregadoLegado: string | null; setores: Setor[]; disponiveis: Opcao[] };
type Nomes = { gerente: string; encarregado: string; individualizar?: boolean };
type Selecionado = Nomes & { checklistVersaoId: string };
type Modo = "responsaveis" | "adicionar";
const inputClass = "mt-1 w-full rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm text-foreground";
const botaoSecundario = "rounded-lg border border-ui-border bg-surface px-4 py-2 text-sm font-semibold text-heading hover:bg-muted-surface disabled:opacity-60";

export default function EditarEstruturaAuditoriaV2({
    auditoriaId, versaoId, verificarPendencias,
}: {
    auditoriaId: string;
    versaoId: string;
    verificarPendencias: () => Promise<void>;
}) {
    const [modo, setModo] = useState<Modo | null>(null);
    const [dados, setDados] = useState<Dados | null>(null);
    const [gerenteLoja, setGerenteLoja] = useState("");
    const [nomes, setNomes] = useState<Record<string, Nomes>>({});
    const [selecionados, setSelecionados] = useState<Record<string, Selecionado>>({});
    const [carregando, setCarregando] = useState(false);
    const [salvando, setSalvando] = useState(false);
    const [salvo, setSalvo] = useState(false);
    const [erro, setErro] = useState("");
    const dialog = useRef<HTMLDialogElement>(null);
    const ocupado = useRef(false);

    useEffect(() => {
        if (modo && dialog.current && !dialog.current.open) dialog.current.showModal();
    }, [modo]);

    async function abrir(novoModo: Modo) {
        if (ocupado.current) return;
        ocupado.current = true;
        setErro("");
        setDados(null);
        setSelecionados({});
        setSalvo(false);
        setModo(novoModo);
        setCarregando(true);
        try {
            await verificarPendencias();
            const response = await fetch(`/api/auditorias-alternativo/${encodeURIComponent(auditoriaId)}/estrutura`, { cache: "no-store" });
            const retorno = await response.json() as Dados;
            if (!response.ok || !retorno.success || retorno.versaoId !== versaoId) throw new Error(retorno.message || "A auditoria foi alterada. Atualize a página.");
            setDados(retorno);
            setGerenteLoja(retorno.gerenteLoja ?? "");
            setNomes(Object.fromEntries(retorno.setores.map(setor => [setor.id, {
                gerente: setor.gerente_setor_nome ?? "", encarregado: setor.encarregado_nome ?? "", individualizar: false,
            }])));
        } catch (e) {
            setErro(e instanceof Error ? e.message : "Não foi possível consultar a auditoria.");
        } finally {
            ocupado.current = false;
            setCarregando(false);
        }
    }

    function fechar() {
        if (ocupado.current) return;
        dialog.current?.close();
        setModo(null);
        setErro("");
    }

    async function atualizarPagina() {
        await verificarPendencias();
        window.location.reload();
    }

    async function confirmar() {
        if (!dados || !modo || ocupado.current || salvo) return;
        const setores = modo === "responsaveis"
            ? dados.setores.flatMap(setor => {
                const n = nomes[setor.id];
                if (!n || (n.gerente.trim() === (setor.gerente_setor_nome ?? "") &&
                    n.encarregado.trim() === (setor.encarregado_nome ?? "") && !n.individualizar)) return [];
                return [{ id: setor.id, gerente: n.gerente, encarregado: n.encarregado,
                    gerenteOriginal: setor.gerente_setor_nome, encarregadoOriginal: setor.encarregado_nome }];
            })
            : Object.entries(selecionados).map(([setorId, n]) => ({ setorId, ...n }));
        const gerenteAlterado = modo === "responsaveis" && gerenteLoja.trim() !== (dados.gerenteLoja ?? "");
        if (!setores.length && !gerenteAlterado) {
            setErro("Nenhuma alteração selecionada.");
            return;
        }

        const resumo = modo === "adicionar"
            ? Object.entries(selecionados).map(([setorId, n]) => {
                const opcao = dados.disponiveis.find(o => o.setor_id === setorId && o.checklist_versao_id === n.checklistVersaoId);
                return opcao ? `• ${opcao.setor_nome}: ${opcao.checklist_nome} v${opcao.numero}` : "";
            }).filter(Boolean).join("\n")
            : `${gerenteAlterado ? "Gerente da loja será atualizado.\n" : ""}${setores.length} setor(es) com responsáveis alterados.`;
        if (!window.confirm(`Confirma a alteração desta auditoria?\n\n${resumo}\n\nAs respostas e fotografias existentes serão preservadas.`)) return;

        ocupado.current = true;
        setSalvando(true);
        setErro("");
        try {
            await verificarPendencias();
            const response = await fetch(`/api/auditorias-alternativo/${encodeURIComponent(auditoriaId)}/estrutura`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    acao: modo, versaoId, confirmado: true, setores,
                    ...(gerenteAlterado ? { gerenteLoja: { nome: gerenteLoja, original: dados.gerenteLoja } } : {}),
                }),
            });
            const retorno = await response.json();
            if (!response.ok || !retorno.success) throw new Error(retorno.message || "Não foi possível salvar a alteração.");
            setSalvo(true);
            await atualizarPagina();
        } catch (e) {
            setErro(e instanceof Error ? e.message : "Não foi possível confirmar a alteração. Atualize os dados antes de repetir.");
        } finally {
            ocupado.current = false;
            setSalvando(false);
        }
    }

    const grupos = new Map<string, Opcao[]>();
    for (const opcao of dados?.disponiveis ?? []) {
        grupos.set(opcao.setor_id, [...(grupos.get(opcao.setor_id) ?? []), opcao]);
    }

    return (
        <>
            <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className={botaoSecundario} onClick={() => void abrir("responsaveis")}>Editar responsáveis</button>
                <button type="button" className={botaoSecundario} onClick={() => void abrir("adicionar")}>Adicionar setores / checklists</button>
            </div>
            {modo && (
                <dialog
                    ref={dialog}
                    onCancel={e => { e.preventDefault(); fechar(); }}
                    className="fixed inset-0 m-auto max-h-[85dvh] w-11/12 max-w-2xl overflow-y-auto rounded-xl border border-ui-border bg-surface p-0 text-foreground shadow-xl backdrop:bg-black/60"
                    aria-labelledby="titulo-editar-estrutura"
                >
                    <section className="space-y-4 p-4 md:p-6">
                        <h2 id="titulo-editar-estrutura" className="text-lg font-bold text-heading">{modo === "responsaveis" ? "Editar responsáveis da auditoria" : "Adicionar setores e checklists"}</h2>
                        <p className="text-sm text-muted-text">A alteração é exclusiva desta auditoria. Os setores, respostas e imagens existentes não serão removidos.</p>
                        {carregando && <p className="text-sm text-muted-text">Consultando dados...</p>}
                        {modo === "responsaveis" && dados && !salvo && (
                            <>
                                <label className="block text-sm font-semibold text-heading">Gerente da loja
                                    <input maxLength={200} className={inputClass} value={gerenteLoja} onChange={e => setGerenteLoja(e.target.value)} disabled={salvando} />
                                </label>
                                {dados.setores.map(setor => {
                                    const n = nomes[setor.id] ?? { gerente: "", encarregado: "" };
                                    const legado = setor.gerente_setor_nome == null && setor.encarregado_nome == null &&
                                        !!(dados.gerenteLegado || dados.encarregadoLegado);
                                    return (
                                        <fieldset key={setor.id} disabled={salvando} className="space-y-2 rounded-lg border border-ui-border p-3">
                                            <legend className="px-1 text-sm font-semibold text-heading">{setor.nome}</legend>
                                            {legado && (
                                                <div className="space-y-2 rounded-lg bg-muted-surface p-2 text-xs text-muted-text">
                                                    <p>Cadastro histórico geral: gerente {dados.gerenteLegado || "Não informado"}; encarregado {dados.encarregadoLegado || "Não informado"}.</p>
                                                    <label className="flex items-center gap-2">
                                                        <input type="checkbox" checked={!!n.individualizar} onChange={e => setNomes(atual => ({ ...atual, [setor.id]: { ...n, individualizar: e.target.checked } }))} />
                                                        Individualizar responsáveis deste setor (inclusive deixar em branco)
                                                    </label>
                                                </div>
                                            )}
                                            <label className="block text-sm text-heading">Gerente do setor
                                                <input maxLength={200} className={inputClass} value={n.gerente} onChange={e => setNomes(atual => ({ ...atual, [setor.id]: { ...n, gerente: e.target.value } }))} />
                                            </label>
                                            <label className="block text-sm text-heading">Encarregado do setor
                                                <input maxLength={200} className={inputClass} value={n.encarregado} onChange={e => setNomes(atual => ({ ...atual, [setor.id]: { ...n, encarregado: e.target.value } }))} />
                                            </label>
                                        </fieldset>
                                    );
                                })}
                            </>
                        )}
                        {modo === "adicionar" && dados && !salvo && (
                            <>
                                {grupos.size === 0 && <p className="rounded-lg bg-muted-surface p-3 text-sm text-muted-text">Nenhum setor adicional com checklist publicado está disponível para esta loja.</p>}
                                {[...grupos].map(([setorId, opcoes]) => {
                                    const primeiro = opcoes.find(o => o.numero === 1) ?? opcoes[0];
                                    const escolhido = selecionados[setorId];
                                    return (
                                        <fieldset key={setorId} disabled={salvando} className="space-y-2 rounded-lg border border-ui-border p-3">
                                            <label className="flex items-center gap-2 text-sm font-semibold text-heading">
                                                <input type="checkbox" checked={!!escolhido} onChange={e => {
                                                    const marcado = e.target.checked;
                                                    setSelecionados(atual => {
                                                        const proximo = { ...atual };
                                                        if (marcado) proximo[setorId] = { checklistVersaoId: primeiro.checklist_versao_id, gerente: primeiro.gerente_setor_nome ?? "", encarregado: primeiro.encarregado_nome ?? "" };
                                                        else delete proximo[setorId];
                                                        return proximo;
                                                    });
                                                }} />
                                                {primeiro.setor_nome}
                                            </label>
                                            {escolhido && <>
                                                <label className="block text-sm text-heading">Checklist
                                                    <select className={inputClass} value={escolhido.checklistVersaoId} onChange={e => setSelecionados(atual => ({ ...atual, [setorId]: { ...escolhido, checklistVersaoId: e.target.value } }))}>
                                                        {opcoes.map(o => <option key={o.checklist_versao_id} value={o.checklist_versao_id}>{o.checklist_nome} v{o.numero}</option>)}
                                                    </select>
                                                </label>
                                                <label className="block text-sm text-heading">Gerente do setor
                                                    <input className={inputClass} maxLength={200} value={escolhido.gerente} onChange={e => setSelecionados(atual => ({ ...atual, [setorId]: { ...escolhido, gerente: e.target.value } }))} />
                                                </label>
                                                <label className="block text-sm text-heading">Encarregado do setor
                                                    <input className={inputClass} maxLength={200} value={escolhido.encarregado} onChange={e => setSelecionados(atual => ({ ...atual, [setorId]: { ...escolhido, encarregado: e.target.value } }))} />
                                                </label>
                                            </>}
                                        </fieldset>
                                    );
                                })}
                            </>
                        )}
                        {salvo && <p className="text-sm font-semibold text-green-700 dark:text-green-300">Alteração salva. Atualize a tela quando não houver pendências locais.</p>}
                        {erro && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-300">{erro}</p>}
                        <div className="flex flex-wrap justify-end gap-2">
                            <button type="button" className={botaoSecundario} disabled={salvando || carregando} onClick={fechar}>{salvo ? "Fechar" : "Cancelar"}</button>
                            {!dados && !carregando && <button type="button" className={botaoSecundario} onClick={() => void abrir(modo)}>Tentar novamente</button>}
                            {dados && !salvo && <button type="button" className="rounded-lg bg-[#22365b] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={carregando || salvando || (modo === "adicionar" && !Object.keys(selecionados).length)} onClick={() => void confirmar()}>{salvando ? "Salvando..." : "Confirmar alterações"}</button>}
                            {salvo && <button type="button" className={botaoSecundario} onClick={() => void atualizarPagina().catch(e => setErro(e instanceof Error ? e.message : "Não foi possível atualizar."))}>Atualizar tela</button>}
                        </div>
                    </section>
                </dialog>
            )}
        </>
    );
}
