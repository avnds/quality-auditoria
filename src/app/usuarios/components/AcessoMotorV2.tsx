"use client";

import { useRef, useState } from "react";

type Consultora = { id: string; nome: string; ativo: boolean; liberado: boolean };

export default function AcessoMotorV2() {
    const [consultoras, setConsultoras] = useState<Consultora[]>([]);
    const [carregando, setCarregando] = useState(false);
    const [carregado, setCarregado] = useState(false);
    const [salvandoId, setSalvandoId] = useState<string | null>(null);
    const [erro, setErro] = useState("");
    const [mensagem, setMensagem] = useState("");
    const ocupado = useRef(false);

    async function carregar() {
        if (ocupado.current) return;
        ocupado.current = true;
        setCarregando(true);
        setErro("");
        setMensagem("");
        try {
            const resposta = await fetch("/api/usuarios/acesso-motor-v2", { cache: "no-store" });
            const dados = await resposta.json();
            if (!resposta.ok || !dados.success || !Array.isArray(dados.consultoras)) {
                throw new Error(dados.message || "Não foi possível consultar o acesso.");
            }
            setConsultoras(dados.consultoras);
            setCarregado(true);
        } catch (e) {
            setCarregado(false);
            setErro(e instanceof Error ? e.message : "Não foi possível consultar o acesso.");
        } finally {
            ocupado.current = false;
            setCarregando(false);
        }
    }

    async function alterar(consultora: Consultora, liberado: boolean) {
        if (!carregado || ocupado.current) return;
        ocupado.current = true;
        setSalvandoId(consultora.id);
        setErro("");
        setMensagem("");
        try {
            const resposta = await fetch("/api/usuarios/acesso-motor-v2", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ usuarioId: consultora.id, liberado }),
            });
            const dados = await resposta.json();
            if (!resposta.ok || !dados.success || dados.usuarioId !== consultora.id || dados.liberado !== liberado) {
                throw new Error(dados.message || "Não foi possível salvar a autorização.");
            }
            setConsultoras(atual => atual.map(c => c.id === consultora.id ? { ...c, liberado } : c));
            setMensagem(liberado ? "Acesso autorizado." : "Acesso retirado.");
        } catch (e) {
            setErro(e instanceof Error ? e.message : "Não foi possível salvar a autorização.");
        } finally {
            ocupado.current = false;
            setSalvandoId(null);
        }
    }

    return (
        <details onToggle={evento => { if (evento.currentTarget.open) void carregar(); }}
            className="mt-6 rounded-2xl border border-ui-border bg-surface p-5 shadow-sm">
            <summary className="cursor-pointer text-lg font-semibold text-heading">
                Acesso a Auditar
            </summary>
            <div className="mt-4 space-y-3">
                <p className="text-sm text-muted-text">
                    Selecione as consultoras autorizadas. MASTER e SUPERVISORA terão acesso pelo perfil.
                    Após liberar o acesso, a consultora deve atualizar a página para ver Auditar no menu.
                    Retirar o acesso não apaga as pendências já armazenadas no dispositivo.
                </p>
                {carregando && <p role="status" className="text-sm text-muted-text">Consultando autorizações...</p>}
                {erro && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{erro}</p>}
                {mensagem && <p role="status" className="text-sm font-medium text-green-700 dark:text-green-300">{mensagem}</p>}
                {carregado && consultoras.length === 0 && <p className="text-sm text-muted-text">Nenhuma consultora cadastrada.</p>}
                {carregado && consultoras.map(c => (
                    <label key={c.id} className="flex min-h-[48px] items-center justify-between gap-3 rounded-lg border border-ui-border bg-muted-surface px-3 py-2">
                        <span className="min-w-0">
                            <span className="block break-words font-medium text-foreground">{c.nome}</span>
                            <span className="text-xs text-muted-text">
                                {salvandoId === c.id ? "Salvando..." :
                                    (c.liberado ? "Autorizada" : "Somente V1") + (c.ativo ? "" : " · Inativa")}
                            </span>
                        </span>
                        <input type="checkbox" checked={c.liberado}
                            disabled={carregando || salvandoId !== null}
                            onChange={e => void alterar(c, e.currentTarget.checked)}
                            className="h-5 w-5 shrink-0 accent-[#22365b] disabled:opacity-50"
                            aria-label={`Autorizar Auditar para ${c.nome}`} />
                    </label>
                ))}
                <button type="button" onClick={() => void carregar()} disabled={carregando || salvandoId !== null}
                    className="rounded-lg border border-ui-border px-3 py-2 text-sm font-semibold text-heading active:opacity-70 disabled:opacity-50">
                    Atualizar autorizações
                </button>
            </div>
        </details>
    );
}
