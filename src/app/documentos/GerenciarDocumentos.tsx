"use client";

import { useEffect, useState } from "react";
import CriarDocumentoCatalogo from "./CriarDocumentoCatalogo";

type Vinculo = { id: string; nome: string; ativo: number; periodicidade_meses: number | null; alerta_dias: number | null; periodicidade_padrao: number | null; alerta_padrao: number };
type Catalogo = { id: string; nome: string; ativo: number };
type Props = { lojaId: string; documentos: Vinculo[]; aoAtualizar: () => void; podeGerenciarCatalogo: boolean };
function numeroOpcional(valor: string) { return valor.trim() ? Number(valor) : null; }

export default function GerenciarDocumentos({ lojaId, documentos, aoAtualizar, podeGerenciarCatalogo }: Props) {
    const [catalogo, setCatalogo] = useState<Catalogo[]>([]);
    const [selecionados, setSelecionados] = useState<string[]>([]);
    const [busca, setBusca] = useState("");
    const [editando, setEditando] = useState<string | null>(null);
    const [periodicidade, setPeriodicidade] = useState("");
    const [alerta, setAlerta] = useState("");
    const [ocupado, setOcupado] = useState(false);
    const [erro, setErro] = useState("");
    const [mensagem, setMensagem] = useState("");
    const base = `/api/documentos/lojas/${encodeURIComponent(lojaId)}`;

    useEffect(() => {
        let ativo = true;
        void fetch("/api/documentos/catalogo").then(async (resposta) => {
            const json = await resposta.json();
            if (!resposta.ok || !json.success) throw new Error(json.message ?? "Erro ao consultar catálogo.");
            if (ativo) setCatalogo(json.documentos);
        }).catch((e) => { if (ativo) setErro(e instanceof Error ? e.message : "Erro ao carregar catálogo."); });
        return () => { ativo = false; };
    }, []);

    async function enviar(url: string, method: "POST" | "PATCH", body: object) {
        setOcupado(true); setErro(""); setMensagem("");
        try {
            const resposta = await fetch(url, {
                method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
            });
            const json = await resposta.json();
            if (!resposta.ok || !json.success) throw new Error(json.message ?? "Não foi possível salvar.");
            setMensagem(json.message ?? "Alteração salva.");
            setEditando(null);
            aoAtualizar();
        } catch (e) {
            setErro(e instanceof Error ? e.message : "Erro ao salvar.");
        } finally { setOcupado(false); }
    }

    function editar(doc: Vinculo) {
        setEditando(doc.id);
        setPeriodicidade(doc.periodicidade_meses === null ? "" : String(doc.periodicidade_meses));
        setAlerta(doc.alerta_dias === null ? "" : String(doc.alerta_dias));
    }

    const disponiveis = catalogo.filter((item) => Number(item.ativo) === 1 &&
        !documentos.some((doc) => doc.nome === item.nome));

    const filtrados = disponiveis.filter((item) => item.nome.toLowerCase().includes(busca.toLowerCase()));
    async function vincularLote() {
        if (!selecionados.length || ocupado) return;
        setOcupado(true); setErro(""); setMensagem("");
        try {
            const resposta = await fetch(base + "/lote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documento_ids: selecionados }) });
            const json = await resposta.json();
            if (!resposta.ok || !json.success) throw new Error(json.message ?? "Erro ao vincular.");
            setMensagem(json.quantidade + " documento(s) vinculado(s).");
            setSelecionados([]);
            aoAtualizar();
        } catch (e) { setErro(e instanceof Error ? e.message : "Erro ao vincular."); }
        finally { setOcupado(false); }
    }

    return <section className="rounded-xl border border-ui-border bg-surface p-5 shadow-sm">
        <h2 className="text-lg font-bold text-heading">Gerenciar documentos da loja</h2>
        <p className="mt-1 text-sm text-muted-text">Vincule documentos e ajuste os prazos de acompanhamento. O histórico é preservado.</p>
        <div className="mt-4 rounded-xl border border-ui-border bg-surface p-4 text-foreground">
            <h3 className="font-semibold text-heading">Vincular vários documentos</h3>
            <input type="search" placeholder="Buscar documentos..." aria-label="Buscar documentos" value={busca} onChange={(e) => setBusca(e.target.value)} className="mt-3 w-full rounded-lg border border-ui-border bg-surface p-2 text-sm text-foreground placeholder:text-muted-text" />
            <div className="mt-3 flex flex-wrap gap-4 text-sm text-foreground">
                <button type="button" disabled={ocupado} onClick={() => setSelecionados((atual) => [...new Set([...atual, ...filtrados.map((item) => item.id)])])} className="font-semibold text-heading">Selecionar resultados</button>
                <button type="button" disabled={ocupado} onClick={() => setSelecionados([])} className="font-semibold text-muted-text">Limpar</button>
                <span>{selecionados.length} selecionado(s)</span>
            </div>
            <div className="mt-3 max-h-64 space-y-1 overflow-y-auto">
                {filtrados.map((item) => <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-lg bg-surface p-2 text-sm font-medium text-foreground hover:bg-muted-surface">
                    <input type="checkbox" checked={selecionados.includes(item.id)} disabled={ocupado} onChange={(e) => setSelecionados((atual) => e.target.checked ? [...atual, item.id] : atual.filter((id) => id !== item.id))} />
                    {item.nome}
                </label>)}
                {!filtrados.length && <p className="text-sm text-muted-text">Nenhum documento disponível.</p>}
            </div>
            <button type="button" disabled={ocupado || !selecionados.length} onClick={() => void vincularLote()} className="mt-3 rounded-lg bg-[#22365b] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{ocupado ? "Vinculando..." : "Vincular selecionados"}</button>
        </div>
        {podeGerenciarCatalogo && <CriarDocumentoCatalogo aoCriar={(documento) => { setCatalogo((atual) => [...atual, documento]); setMensagem("Documento criado. Selecione-o para vincular à loja."); }} />}
        <div className="mt-5 space-y-2">
            {documentos.map((doc) => <div key={doc.id} className="rounded-lg border border-ui-border bg-surface p-3 text-foreground">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div><p className="font-semibold text-foreground">{doc.nome}</p>
                        <p className="text-xs text-muted-text">{Number(doc.ativo) === 1 ? "Ativo" : "Inativo"} • Periodicidade: {doc.periodicidade_meses ?? doc.periodicidade_padrao ?? "não definida"} meses • Alerta: {doc.alerta_dias ?? doc.alerta_padrao} dias</p>
                    </div>
                    <div className="flex gap-2">
                        <button type="button" disabled={ocupado} onClick={() => editando === doc.id ? setEditando(null) : editar(doc)}
                            className="rounded-lg border border-ui-border bg-surface px-3 py-2 text-xs font-semibold text-heading">Configurar</button>
                        <button type="button" disabled={ocupado} onClick={() => {
                            if (Number(doc.ativo) === 1) {
                                const justificativa = window.prompt(`Justificativa para inativar ${doc.nome}:`);
                                if (!justificativa?.trim()) return;
                                void enviar(`${base}/${encodeURIComponent(doc.id)}`, "PATCH", { ativo: 0, justificativa: justificativa.trim() });
                            } else if (window.confirm(`Reativar ${doc.nome}? Será iniciado um novo ciclo de verificação.`)) {
                                void enviar(`${base}/${encodeURIComponent(doc.id)}`, "PATCH", { ativo: 1 });
                            }
                        }} className="rounded-lg border border-[#c22a2e] dark:border-red-400 px-3 py-2 text-xs font-semibold text-[#c22a2e] dark:text-red-300">
                            {Number(doc.ativo) === 1 ? "Inativar" : "Reativar"}
                        </button>
                    </div>
                </div>
                {editando === doc.id && <div className="mt-3 flex flex-wrap items-end gap-3 border-t pt-3">
                    <label className="text-xs text-foreground">Periodicidade (meses)
                        <input type="number" min="1" max="1200" value={periodicidade} onChange={(e) => setPeriodicidade(e.target.value)} placeholder="Padrão" className="mt-1 block w-40 rounded-lg border border-ui-border bg-surface p-2 text-foreground" />
                    </label>
                    <label className="text-xs text-foreground">Alerta (dias)
                        <input type="number" min="0" max="3650" value={alerta} onChange={(e) => setAlerta(e.target.value)} placeholder="Padrão" className="mt-1 block w-40 rounded-lg border border-ui-border bg-surface p-2 text-foreground" />
                    </label>
                    <button type="button" disabled={ocupado} onClick={() => void enviar(`${base}/${encodeURIComponent(doc.id)}`, "PATCH", {
                        periodicidade_meses: numeroOpcional(periodicidade), alerta_dias: numeroOpcional(alerta),
                    })} className="rounded-lg bg-[#22365b] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Salvar</button>
                </div>}
            </div>)}
        </div>
        {erro && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{erro}</p>}
        {mensagem && <p className="mt-3 text-sm text-emerald-700">{mensagem}</p>}
    </section>;
}
