// API exclusiva da execução alternativa (V2). O contrato original permanece intacto.
import { NextResponse } from "next/server";
import db from "@/lib/db";
import { sqlItemEditavelNaRevisao } from "@/lib/auditorias/revisao-direcionada-servidor";
import { requirePermissionV2 as requirePermission } from "@/lib/auditorias-v2/autorizacao-servidor";
import {
    forbiddenResponse,
    unauthorizedResponse,
} from "@/lib/auth/auth-response";

import { del } from "@vercel/blob";
import { removerEvidenciaLocal } from "@/lib/desktop/salvar-evidencia-local";

type RouteContext = {
    params: Promise<{
        id: string;
    }>;
};

const RESULTADOS_VALIDOS = [
    "CONFORME",
    "PARCIALMENTE_CONFORME",
    "NAO_CONFORME",
    "NAO_APLICAVEL",
] as const;

type Resultado = (typeof RESULTADOS_VALIDOS)[number];

export async function POST(
    request: Request,
    context: RouteContext
) {
    try {
        const resultadoPermissao =
            await requirePermission("auditorias.responder");

        if (!resultadoPermissao.autorizado) {
            if (
                resultadoPermissao.motivo ===
                "NAO_AUTENTICADO"
            ) {
                return unauthorizedResponse();
            }

            return forbiddenResponse();
        }

        const usuario = resultadoPermissao.usuario;
        const { id } = await context.params;

        const body = await request.json();

        const auditoriaSetorId = String(
            body.auditoriaSetorId ?? ""
        ).trim();

        const checklistItemId = String(
            body.checklistItemId ?? ""
        ).trim();

        const resultado = String(
            body.resultado ?? ""
        ).trim() as Resultado;

        const observacao =
            body.observacao === null ||
                body.observacao === undefined
                ? ""
                : String(body.observacao).trim();

        const evidenciasAutorizadas = new Set<string>(
            Array.isArray(body.evidenciasAutorizadas)
                ? body.evidenciasAutorizadas.filter((valor: unknown): valor is string => typeof valor === "string")
                : []
        );

        if (
            !auditoriaSetorId ||
            !checklistItemId ||
            !RESULTADOS_VALIDOS.includes(resultado)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "Dados da resposta inválidos.",
                },
                { status: 400 }
            );
        }

        const exigeObservacao =
            resultado === "PARCIALMENTE_CONFORME" ||
            resultado === "NAO_CONFORME";

        if (exigeObservacao && !observacao) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "É obrigatório informar uma observação para este resultado.",
                },
                { status: 400 }
            );
        }

        const auditoriaResult = await db.execute({
            sql: `
                SELECT
                    a.id,
                    a.loja_id,
                    a.auditor_id,
                    av.id AS auditoria_versao_id,
                    av.status
                FROM auditorias a
                INNER JOIN auditoria_versoes av
                    ON av.auditoria_id = a.id
                WHERE a.id = ?
                  AND av.numero = (
                      SELECT MAX(av2.numero)
                      FROM auditoria_versoes av2
                      WHERE av2.auditoria_id = a.id
                  )
                LIMIT 1
            `,
            args: [id],
        });

        if (auditoriaResult.rows.length === 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "Auditoria não encontrada.",
                },
                { status: 404 }
            );
        }

        const auditoria = auditoriaResult.rows[0];

        if (String(auditoria.auditor_id) !== String(usuario.id)) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Somente o auditor responsável pode alterar as respostas desta auditoria.",
                },
                { status: 403 }
            );
        }

        if (
            usuario.perfil !== "MASTER" &&
            usuario.perfil !== "SUPERVISORA"
        ) {
            const autorizacaoResult = await db.execute({
                sql: `
                    SELECT 1
                    FROM usuario_lojas
                    WHERE usuario_id = ?
                      AND loja_id = ?
                    LIMIT 1
                `,
                args: [
                    usuario.id,
                    String(auditoria.loja_id),
                ],
            });

            if (autorizacaoResult.rows.length === 0) {
                return NextResponse.json(
                    {
                        success: false,
                        message:
                            "Você não possui autorização para esta auditoria.",
                    },
                    { status: 403 }
                );
            }
        }

        if (
            String(auditoria.status) !== "ABERTA" &&
            String(auditoria.status) !== "EM_CORRECAO"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Esta auditoria não está aberta para respostas.",
                },
                { status: 409 }
            );
        }

        const setorResult = await db.execute({
            sql: `
                SELECT 1
                FROM auditoria_setores
                WHERE id = ?
                  AND auditoria_versao_id = ?
                LIMIT 1
            `,
            args: [
                auditoriaSetorId,
                String(auditoria.auditoria_versao_id),
            ],
        });

        if (setorResult.rows.length === 0) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Setor da auditoria inválido.",
                },
                { status: 400 }
            );
        }

        const itemResult = await db.execute({
            sql: `
                SELECT 1
                FROM checklist_itens ci
                INNER JOIN checklist_secoes cs
                    ON cs.id = ci.checklist_secao_id
                INNER JOIN auditoria_setores aus
                    ON aus.checklist_versao_id =
                       cs.checklist_versao_id
                WHERE ci.id = ?
                  AND aus.id = ?
                  AND ci.ativo = 1
                LIMIT 1
            `,
            args: [
                checklistItemId,
                auditoriaSetorId,
            ],
        });

        if (itemResult.rows.length === 0) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Item do checklist inválido para este setor.",
                },
                { status: 400 }
            );
        }

        const existenteResult = await db.execute({
            sql: `
                SELECT id
                FROM auditoria_respostas
                WHERE auditoria_setor_id = ?
                  AND checklist_item_id = ?
                LIMIT 1
            `,
            args: [
                auditoriaSetorId,
                checklistItemId,
            ],
        });

        if (existenteResult.rows.length > 0) {
            const respostaId = String(
                existenteResult.rows[0].id
            );

            const limparEvidencias =
                resultado === "CONFORME" ||
                resultado === "NAO_APLICAVEL";

            let evidenciasAntigas: { arquivo_uri: string }[] = [];

            if (limparEvidencias) {
                // A confirmação da consultora autoriza apenas os IDs que
                // ela conhecia. Uma fotografia que chegou durante o envio
                // ou por outro motor nunca pode ser excluída silenciosamente.
                const tx = await db.transaction("write");
                try {
                    const evidenciasResult = await tx.execute({
                        sql: "SELECT id, arquivo_uri FROM evidencias WHERE resposta_id = ?",
                        args: [respostaId],
                    });
                    if (evidenciasResult.rows.some(row => !evidenciasAutorizadas.has(String(row.id)))) {
                        await tx.rollback();
                        return NextResponse.json({
                            success: false,
                            codigo: "EVIDENCIAS_NAO_AUTORIZADAS",
                            message: "Há fotografias que não foram autorizadas para descarte. Confirme novamente a alteração.",
                        }, { status: 409 });
                    }
                    evidenciasAntigas = evidenciasResult.rows.map(row => ({ arquivo_uri: String(row.arquivo_uri) }));
                    const atualizacao = await tx.execute({
                        sql: `
                            UPDATE auditoria_respostas
                            SET resultado = ?, observacao = NULL, respondido_em = CURRENT_TIMESTAMP
                            WHERE id = ?
                              AND EXISTS (
                                  SELECT 1
                                  FROM auditoria_setores aus
                                  INNER JOIN auditoria_versoes av ON av.id = aus.auditoria_versao_id
                                  INNER JOIN auditorias a ON a.id = av.auditoria_id
                                  WHERE aus.id = auditoria_respostas.auditoria_setor_id
                                    AND av.id = ?
                                    AND av.status IN ('ABERTA', 'EM_CORRECAO')
                        AND ${sqlItemEditavelNaRevisao("av", "aus.id", "auditoria_respostas.checklist_item_id")}
                                    AND a.auditor_id = ?
                              )
                        `,
                        args: [resultado, respostaId, String(auditoria.auditoria_versao_id), usuario.id],
                    });
                    if (atualizacao.rowsAffected !== 1) {
                        await tx.rollback();
                        return NextResponse.json({ success: false, message: "A auditoria mudou de estado ou você não pode mais alterar esta resposta." }, { status: 409 });
                    }
                    await tx.execute({ sql: "DELETE FROM evidencias WHERE resposta_id = ?", args: [respostaId] });
                    await tx.commit();
                } catch (error) {
                    try { await tx.rollback(); } catch { /* Commit pode ter sido confirmado. */ }
                    throw error;
                } finally { tx.close(); }

                // Os arquivos são externos ao banco.
                // Falhas no Blob não devem restaurar evidências
                // que já foram removidas do banco.
                for (const evidencia of evidenciasAntigas) {
                    try {
                        // Preserva arquivos ainda referenciados em outra versão.
                        const referencia = await db.execute({ sql: "SELECT 1 FROM evidencias WHERE arquivo_uri = ? LIMIT 1", args: [evidencia.arquivo_uri] });
                        if (referencia.rows.length) continue;
                        if (evidencia.arquivo_uri.startsWith("desktop:evidencia:")) {
                            const idArquivo = evidencia.arquivo_uri.slice("desktop:evidencia:".length);
                            removerEvidenciaLocal(idArquivo);
                        } else {
                            await del(evidencia.arquivo_uri);
                        }
                    } catch (erro) {
                        console.error(
                            "Falha ao excluir arquivo de evidência:",
                            evidencia.arquivo_uri,
                            erro
                        );
                    }
                }
            } else {
                const atualizacao = await db.execute({
                    sql: `
                UPDATE auditoria_respostas
                SET resultado = ?,
                    observacao = ?,
                    respondido_em = CURRENT_TIMESTAMP
                WHERE id = ?
                  AND EXISTS (
                      SELECT 1
                      FROM auditoria_setores aus
                      INNER JOIN auditoria_versoes av ON av.id = aus.auditoria_versao_id
                      INNER JOIN auditorias a ON a.id = av.auditoria_id
                      WHERE aus.id = auditoria_respostas.auditoria_setor_id
                        AND av.id = ?
                        AND av.status IN ('ABERTA', 'EM_CORRECAO')
                        AND ${sqlItemEditavelNaRevisao("av", "aus.id", "auditoria_respostas.checklist_item_id")}
                        AND a.auditor_id = ?
                  )
            `,
                    args: [
                        resultado,
                        observacao || null,
                        respostaId,
                        String(auditoria.auditoria_versao_id),
                        usuario.id,
                    ],
                });

                if (atualizacao.rowsAffected !== 1) {
                    return NextResponse.json(
                        { success: false, message: "A auditoria mudou de estado ou você não pode mais alterar esta resposta." },
                        { status: 409 }
                    );
                }
            }

            return NextResponse.json({
                success: true,
                resposta: {
                    id: respostaId,
                    auditoriaSetorId,
                    checklistItemId,
                    resultado,
                    observacao: limparEvidencias
                        ? null
                        : observacao || null,
                    evidencias: limparEvidencias
                        ? []
                        : undefined,
                },
                atualizado: true,
            });
        }

        const respostaId = crypto.randomUUID();

        const insercao = await db.execute({
            sql: `
                INSERT INTO auditoria_respostas (
                    id,
                    auditoria_setor_id,
                    checklist_item_id,
                    resultado,
                    observacao,
                    respondido_em
                )
                SELECT ?, ?, ?, ?, ?, CURRENT_TIMESTAMP
                WHERE EXISTS (
                    SELECT 1
                    FROM auditoria_setores aus
                    INNER JOIN auditoria_versoes av ON av.id = aus.auditoria_versao_id
                    INNER JOIN auditorias a ON a.id = av.auditoria_id
                    WHERE aus.id = ?
                      AND av.id = ?
                      AND av.status IN ('ABERTA', 'EM_CORRECAO')
                      AND ${sqlItemEditavelNaRevisao("av", "aus.id", "?")}
                      AND a.auditor_id = ?
                )
            `,
            args: [
                respostaId,
                auditoriaSetorId,
                checklistItemId,
                resultado,
                observacao || null,
                auditoriaSetorId,
                String(auditoria.auditoria_versao_id),
                checklistItemId,
                usuario.id,
            ],
        });

        if (insercao.rowsAffected !== 1) {
            return NextResponse.json(
                { success: false, message: "A auditoria mudou de estado ou você não pode mais inserir respostas." },
                { status: 409 }
            );
        }

        return NextResponse.json({
            success: true,
            resposta: {
                id: respostaId,
                auditoriaSetorId,
                checklistItemId,
                resultado,
                observacao: observacao || null,
            },
            criado: true,
        });
    } catch (error) {
        console.error(
            "Erro ao salvar resposta da auditoria:",
            error
        );

        return NextResponse.json(
            {
                success: false,
                message:
                    "Não foi possível salvar a resposta.",
            },
            { status: 500 }
        );
    }
}