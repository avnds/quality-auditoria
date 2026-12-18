import { responsaveisHistoricosDoSetor } from "@/lib/auditorias/responsaveis";

type Nomes = Parameters<typeof responsaveisHistoricosDoSetor>[0];

export default function ResponsaveisSetor({ setor, auditoria }: { setor: Nomes; auditoria: Nomes }) {
    const nomes = responsaveisHistoricosDoSetor(setor, auditoria);
    return (
        <div className="mt-2 space-y-1 text-sm text-muted-text break-words">
            {nomes.responsaveis_legado && (
                <p className="text-xs italic">Responsáveis gerais da auditoria antiga (não individualizados por setor).</p>
            )}
            <p><span className="font-medium">Gerente do setor:</span> {nomes.gerente_setor_nome || "Não informado"}</p>
            <p><span className="font-medium">Encarregado do setor:</span> {nomes.encarregado_nome || "Não informado"}</p>
        </div>
    );
}
