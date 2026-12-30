import type { Client, Transaction } from "@libsql/client";
import {
    validarItensDaVersao,
    type ItemRevisao,
} from "./revisao-direcionada";

export async function verificarItensDaVersao(
    executor: Client | Transaction,
    versaoId: string,
    itens: ItemRevisao[],
): Promise<void> {
    const consulta = await executor.execute({
        sql: `SELECT aus.id AS auditoria_setor_id, ci.id AS checklist_item_id
            FROM auditoria_setores aus
            JOIN checklist_secoes cs ON cs.checklist_versao_id = aus.checklist_versao_id
            JOIN checklist_itens ci ON ci.checklist_secao_id = cs.id AND ci.ativo = 1
            WHERE aus.auditoria_versao_id = ?`,
        args: [versaoId],
    });
    validarItensDaVersao(itens, consulta.rows.map(linha => ({
        auditoriaSetorId: String(linha.auditoria_setor_id),
        checklistItemId: String(linha.checklist_item_id),
    })));
}

// Os argumentos abaixo devem ser expressões SQL fixas do código da API,
// nunca identificadores ou parâmetros recebidos do usuário.
export function sqlItemEditavelNaRevisao(
    versao: string,
    setor: string,
    item: string,
): string {
    return `(
        ${versao}.status <> 'EM_CORRECAO'
        OR ${versao}.revisao_direcionada IS NULL
        OR EXISTS (
            SELECT 1
            FROM json_each(${versao}.revisao_direcionada, '$.itens') AS revisao_item
            WHERE json_extract(revisao_item.value, '$.auditoriaSetorId') = ${setor}
              AND json_extract(revisao_item.value, '$.checklistItemId') = ${item}
        )
    )`;
}
