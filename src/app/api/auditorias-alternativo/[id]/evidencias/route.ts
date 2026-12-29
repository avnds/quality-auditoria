// API exclusiva da execução alternativa (V2). O contrato original permanece intacto.
import { salvarEvidenciaLocal, removerEvidenciaLocal } from "@/lib/desktop/salvar-evidencia-local";
import { abrirArquivoDesktop } from "@/lib/desktop/abrir-arquivo-local";
import { del, get, head, put } from "@vercel/blob";
import { NextResponse } from "next/server";
import db from "@/lib/db";
import { sqlItemEditavelNaRevisao } from "@/lib/auditorias/revisao-direcionada-servidor";
import { requirePermissionV2 as requirePermission } from "@/lib/auditorias-v2/autorizacao-servidor";
import {
    forbiddenResponse,
    unauthorizedResponse,
} from "@/lib/auth/auth-response";

type RouteContext = {
    params: Promise<{
        id: string;
    }>;
};

const TIPOS_PERMITIDOS = [
    "image/jpeg",
    "image/png",
    "image/webp",
] as const;

const TAMANHO_MAXIMO = 10 * 1024 * 1024;

// Um timeout do Turso após o commit não informa se o INSERT/UPDATE
// ocorreu. Nunca apague a nova imagem nesse caminho ambíguo. A repetição
// idempotente confirma o registro E a existência do arquivo.
async function confirmarArquivoExistente(uri: string): Promise<boolean> {
    try {
        if (process.env.QUALITY_RUNTIME === "desktop") {
            const prefixo = "desktop:evidencia:";
            if (!uri.startsWith(prefixo)) return false;
            const arquivo = abrirArquivoDesktop("evidencia", uri.slice(prefixo.length));
            if (!arquivo) return false;
            const tamanho = Number(arquivo.headers.get("Content-Length") ?? 0);
            await arquivo.body?.cancel().catch(() => {});
            return tamanho > 0;
        }
        return (await head(uri)).size > 0;
    } catch (erro) {
        console.warn("Não foi possível confirmar o arquivo de evidência V2:", erro instanceof Error ? erro.name : "erro");
        return false;
    }
}

function arquivoNaoConfirmado() {
    return NextResponse.json({
        success: false,
        codigo: "ARQUIVO_NAO_CONFIRMADO",
        message: "O registro existe, mas o arquivo não pôde ser confirmado. A fotografia local deve ser preservada.",
    }, { status: 503 });
}

// A fotografia anterior pode continuar referenciada por outra versão.
// Se a consulta falhar, preserve o arquivo; uma limpeza será possível depois.
async function removerAnteriorSemReferencias(uri: string): Promise<void> {
    try {
        const referencias = await db.execute({
            sql: "SELECT 1 FROM evidencias WHERE arquivo_uri = ? LIMIT 1",
            args: [uri],
        });
        if (referencias.rows.length) return;
        if (uri.startsWith("desktop:evidencia:")) {
            removerEvidenciaLocal(uri.slice("desktop:evidencia:".length));
        } else if (process.env.QUALITY_RUNTIME !== "desktop") {
            await del(uri);
        }
    } catch (erro) {
        console.warn("Arquivo anterior preservado após falha de limpeza V2:", erro instanceof Error ? erro.name : "erro");
    }
}

function obterExtensao(contentType: string) {
    switch (contentType) {
        case "image/jpeg":
            return "jpg";
        case "image/png":
            return "png";
        case "image/webp":
            return "webp";
        default:
            return null;
    }
}

export async function GET(
    request: Request,
    context: RouteContext
) {
    try {
        const resultadoPermissao =
            await requirePermission(
                "auditorias.adicionar_evidencia"
            );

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
        const { id: auditoriaId } =
            await context.params;

        const url = new URL(request.url);

        const evidenciaId =
            url.searchParams.get(
                "evidenciaId"
            )?.trim();

        if (!evidenciaId) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Evidência não informada.",
                },
                { status: 400 }
            );
        }

        const auditoriaResult =
            await db.execute({
                sql: `
                    SELECT
                        a.id,
                        a.loja_id
                    FROM auditorias a
                    WHERE a.id = ?
                    LIMIT 1
                `,
                args: [auditoriaId],
            });

        if (
            auditoriaResult.rows.length ===
            0
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Auditoria não encontrada.",
                },
                { status: 404 }
            );
        }

        const auditoria =
            auditoriaResult.rows[0];

        if (
            usuario.perfil !== "MASTER" &&
            usuario.perfil !== "SUPERVISORA"
        ) {
            const autorizacaoResult =
                await db.execute({
                    sql: `
                        SELECT 1
                        FROM usuario_lojas
                        WHERE usuario_id = ?
                          AND loja_id = ?
                        LIMIT 1
                    `,
                    args: [
                        usuario.id,
                        String(
                            auditoria.loja_id
                        ),
                    ],
                });

            if (
                autorizacaoResult.rows.length ===
                0
            ) {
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

        const evidenciaResult =
            await db.execute({
                sql: `
                    SELECT
                        e.id,
                        e.arquivo_uri,
                        e.ordem
                    FROM evidencias e

                    INNER JOIN auditoria_respostas ar
                        ON ar.id = e.resposta_id

                    INNER JOIN auditoria_setores aus
                        ON aus.id =
                           ar.auditoria_setor_id

                    INNER JOIN auditoria_versoes av
                        ON av.id =
                           aus.auditoria_versao_id

                    WHERE e.id = ?
                      AND av.auditoria_id = ?

                    LIMIT 1
                `,
                args: [
                    evidenciaId,
                    auditoriaId,
                ],
            });

        if (
            evidenciaResult.rows.length ===
            0
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Evidência não encontrada para esta auditoria.",
                },
                { status: 404 }
            );
        }

        const evidencia =
            evidenciaResult.rows[0];

        if (process.env.QUALITY_RUNTIME === "desktop") {
            const uriLocal = String(evidencia.arquivo_uri);
            const idArquivo = uriLocal.startsWith("desktop:evidencia:")
                ? uriLocal.slice("desktop:evidencia:".length)
                : evidenciaId;
            const local = abrirArquivoDesktop("evidencia", idArquivo);
            return local ?? NextResponse.json({ success: false, message: "Arquivo offline não encontrado." }, { status: 404 });
        }

        const blob = await get(
            String(
                evidencia.arquivo_uri
            ),
            {
                access: "private",
            }
        );

        if (!blob) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Arquivo da evidência não encontrado.",
                },
                { status: 404 }
            );
        }

        return new Response(
            blob.stream,
            {
                status: 200,
                headers: {
                    "Content-Type":
                        blob.blob.contentType ??
                        "application/octet-stream",
                    "Content-Length":
                        String(
                            blob.blob.size
                        ),
                    "Cache-Control":
                        "private, no-store",
                },
            }
        );
    } catch (error) {
        console.error(
            "Erro ao visualizar evidência:",
            error
        );

        return NextResponse.json(
            {
                success: false,
                message:
                    "Não foi possível visualizar a evidência.",
            },
            { status: 500 }
        );
    }
}

export async function POST(
    request: Request,
    context: RouteContext
) {
    try {
        const resultadoPermissao =
            await requirePermission(
                "auditorias.adicionar_evidencia"
            );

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
        const { id: auditoriaId } =
            await context.params;

        let formData: FormData;
        try {
            formData = await request.formData();
        } catch (erro) {
            console.error("Falha na leitura multipart da evidência:", erro);
            return NextResponse.json(
                { success: false, message: "Não foi possível interpretar o arquivo enviado.", codigo: "MULTIPART_INVALIDO" },
                { status: 400 }
            );
        }

        const respostaId = String(
            formData.get("respostaId") ?? ""
        ).trim();

        const arquivo = formData.get("arquivo");
        const operacaoId = String(formData.get("operacaoId") ?? "").trim();
        if (operacaoId && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operacaoId)) {
            return NextResponse.json({ success: false, message: "Operação inválida." }, { status: 400 });
        }
        const evidenciaId = operacaoId || crypto.randomUUID();

        if (!respostaId) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Resposta da auditoria não informada.",
                },
                { status: 400 }
            );
        }

        if (!(arquivo instanceof File)) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Arquivo de evidência não informado.",
                },
                { status: 400 }
            );
        }

        if (arquivo.size <= 0) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "O arquivo de evidência está vazio.",
                },
                { status: 400 }
            );
        }

        if (arquivo.size > TAMANHO_MAXIMO) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "A imagem deve ter no máximo 10 MB.",
                },
                { status: 400 }
            );
        }

        if (
            !TIPOS_PERMITIDOS.includes(
                arquivo.type as (typeof TIPOS_PERMITIDOS)[number]
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Formato de imagem não permitido. Use JPG, PNG ou WEBP.",
                },
                { status: 400 }
            );
        }

        const extensao = obterExtensao(
            arquivo.type
        );

        if (!extensao) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Não foi possível identificar o formato da imagem.",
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
                    av.status AS auditoria_status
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
            args: [auditoriaId],
        });

        if (auditoriaResult.rows.length === 0) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Auditoria não encontrada.",
                },
                { status: 404 }
            );
        }

        const auditoria =
            auditoriaResult.rows[0];

        if (String(auditoria.auditor_id) !== String(usuario.id)) {
            return NextResponse.json({ success: false, message: "Somente o auditor responsável pode alterar evidências." }, { status: 403 });
        }

        if (
            usuario.perfil !== "MASTER" &&
            usuario.perfil !== "SUPERVISORA"
        ) {
            const autorizacaoResult =
                await db.execute({
                    sql: `
                        SELECT 1
                        FROM usuario_lojas
                        WHERE usuario_id = ?
                          AND loja_id = ?
                        LIMIT 1
                    `,
                    args: [
                        usuario.id,
                        String(
                            auditoria.loja_id
                        ),
                    ],
                });

            if (
                autorizacaoResult.rows.length ===
                0
            ) {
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
            String(auditoria.auditoria_status) !== "ABERTA" &&
            String(auditoria.auditoria_status) !== "EM_CORRECAO"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Esta auditoria não está aberta para receber evidências.",
                },
                { status: 409 }
            );
        }

        const respostaResult =
            await db.execute({
                sql: `
                    SELECT
                        ar.id,
                        ar.resultado,
                        ar.auditoria_setor_id
                    FROM auditoria_respostas ar

                    INNER JOIN auditoria_setores aus
                        ON aus.id =
                           ar.auditoria_setor_id

                    INNER JOIN auditoria_versoes av ON av.id = aus.auditoria_versao_id

                    WHERE ar.id = ?
                      AND aus.auditoria_versao_id = ?
                      AND ${sqlItemEditavelNaRevisao("av", "aus.id", "ar.checklist_item_id")}

                    LIMIT 1
                `,
                args: [
                    respostaId,
                    String(
                        auditoria.auditoria_versao_id
                    ),
                ],
            });

        if (
            respostaResult.rows.length ===
            0
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Resposta não encontrada para esta auditoria.",
                },
                { status: 404 }
            );
        }

        const resposta =
            respostaResult.rows[0];

        const resultadoResposta = String(
            resposta.resultado
        );

        if (
            resultadoResposta !==
            "NAO_CONFORME" &&
            resultadoResposta !==
            "PARCIALMENTE_CONFORME"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Este resultado não permite adicionar evidências.",
                },
                { status: 409 }
            );
        }

        if (operacaoId) {
            const existente = await db.execute({
                sql: "SELECT id, ordem, arquivo_uri FROM evidencias WHERE id = ? AND resposta_id = ?",
                args: [evidenciaId, respostaId],
            });
            if (existente.rows.length) {
                if (!await confirmarArquivoExistente(String(existente.rows[0].arquivo_uri))) return arquivoNaoConfirmado();
                return NextResponse.json({ success: true, evidencia: { id: evidenciaId, respostaId, ordem: Number(existente.rows[0].ordem) } });
            }
        }
        const evidenciasResult =
            await db.execute({
                sql: `
                    SELECT COUNT(*) AS total
                    FROM evidencias
                    WHERE resposta_id = ?
                `,
                args: [respostaId],
            });

        const totalEvidencias = Number(
            evidenciasResult.rows[0]?.total ?? 0
        );

        if (totalEvidencias >= 2) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Esta resposta já possui o máximo de 2 evidências.",
                },
                { status: 409 }
            );
        }

        // A posição é escolhida atomicamente pelo INSERT, após o upload.

        if (process.env.QUALITY_RUNTIME === "desktop") {
            const arquivoLocalId = crypto.randomUUID();
            const uri = await salvarEvidenciaLocal(arquivoLocalId, arquivo);
            const insercaoLocal = await db.execute({
                sql: `INSERT INTO evidencias (id, resposta_id, arquivo_uri, ordem, capturada_em)
                      SELECT ?, ?, ?, CASE WHEN EXISTS (SELECT 1 FROM evidencias WHERE resposta_id = ? AND ordem = 1) THEN 2 ELSE 1 END, CURRENT_TIMESTAMP
                      WHERE EXISTS (
                          SELECT 1 FROM auditoria_respostas ar
                          INNER JOIN auditoria_setores aus ON aus.id = ar.auditoria_setor_id
                          INNER JOIN auditoria_versoes av ON av.id = aus.auditoria_versao_id
                          INNER JOIN auditorias a ON a.id = av.auditoria_id
                          WHERE ar.id = ?
                            AND av.id = ?
                            AND av.status IN ('ABERTA', 'EM_CORRECAO')
                            AND ${sqlItemEditavelNaRevisao("av", "aus.id", "ar.checklist_item_id")}
                            AND a.auditor_id = ?
                            AND ar.resultado IN ('NAO_CONFORME', 'PARCIALMENTE_CONFORME')
                            AND (SELECT COUNT(*) FROM evidencias e WHERE e.resposta_id = ar.id) < 2
                            AND NOT EXISTS (SELECT 1 FROM evidencias e WHERE e.id = ?)
                      )`,
                args: [evidenciaId, respostaId, uri, respostaId, respostaId, String(auditoria.auditoria_versao_id), usuario.id, evidenciaId],
            });
            if (insercaoLocal.rowsAffected !== 1) {
                if (insercaoLocal.rowsAffected !== 0) throw new Error("Resultado de gravação inconclusivo.");
                removerEvidenciaLocal(arquivoLocalId);
                return NextResponse.json(
                    { success: false, message: "A auditoria mudou de estado ou o limite de evidências foi atingido." },
                    { status: 409 }
                );
            }
            const gravada = await db.execute({ sql: "SELECT ordem FROM evidencias WHERE id = ? AND resposta_id = ?", args: [evidenciaId, respostaId] });
            return NextResponse.json({ success: true, evidencia: { id: evidenciaId, respostaId, arquivoUri: uri, ordem: Number(gravada.rows[0]?.ordem), capturadaEm: new Date().toISOString() } });
        }

        const pathname =
            `auditorias/${auditoriaId}/respostas/${respostaId}/${Date.now()}.${extensao}`;

        const blob = await put(
            pathname,
            arquivo,
            {
                access: "private",
                addRandomSuffix: true,
                contentType: arquivo.type,

            }
        );


        const insercaoEvidencia = await db.execute({
            sql: `
                INSERT INTO evidencias (
                    id,
                    resposta_id,
                    arquivo_uri,
                    ordem,
                    capturada_em
                )
                SELECT ?, ?, ?, CASE WHEN EXISTS (SELECT 1 FROM evidencias WHERE resposta_id = ? AND ordem = 1) THEN 2 ELSE 1 END, CURRENT_TIMESTAMP
                WHERE EXISTS (
                    SELECT 1
                    FROM auditoria_respostas ar
                    INNER JOIN auditoria_setores aus ON aus.id = ar.auditoria_setor_id
                    INNER JOIN auditoria_versoes av ON av.id = aus.auditoria_versao_id
                    INNER JOIN auditorias a ON a.id = av.auditoria_id
                    WHERE ar.id = ?
                      AND av.id = ?
                      AND av.status IN ('ABERTA', 'EM_CORRECAO')
                            AND ${sqlItemEditavelNaRevisao("av", "aus.id", "ar.checklist_item_id")}
                      AND a.auditor_id = ?
                      AND ar.resultado IN ('NAO_CONFORME', 'PARCIALMENTE_CONFORME')
                      AND (SELECT COUNT(*) FROM evidencias e WHERE e.resposta_id = ar.id) < 2
                                AND NOT EXISTS (SELECT 1 FROM evidencias e WHERE e.id = ?)
                )
            `,
            args: [
                evidenciaId,
                respostaId,
                blob.url,
                respostaId,
                respostaId,
                String(auditoria.auditoria_versao_id),
                usuario.id,
                evidenciaId,
            ],
        });

        if (insercaoEvidencia.rowsAffected !== 1) {
            if (insercaoEvidencia.rowsAffected !== 0) throw new Error("Resultado de gravação inconclusivo.");
            await del(blob.url).catch((erro) => console.error("Falha ao limpar upload não autorizado:", erro));
            return NextResponse.json(
                { success: false, message: "A auditoria mudou de estado ou o limite de evidências foi atingido." },
                { status: 409 }
            );
        }

        const gravada = await db.execute({ sql: "SELECT ordem FROM evidencias WHERE id = ? AND resposta_id = ?", args: [evidenciaId, respostaId] });
        return NextResponse.json({
            success: true,
            evidencia: {
                id: evidenciaId,
                respostaId,
                arquivoUri: blob.url,
                ordem: Number(gravada.rows[0]?.ordem),
                capturadaEm:
                    new Date().toISOString(),
            },
        });
    } catch (error) {
        console.error(
            "Erro ao salvar evidência:",
            error
        );

        // Não há prova de rollback: o arquivo pode estar referenciado.
        // Preservar é preferível a apagar uma fotografia realmente gravada.

        return NextResponse.json(
            {
                success: false,
                message:
                    "Não foi possível salvar a evidência.",
            },
            { status: 500 }
        );
    }
}

export async function PUT(
    request: Request,
    context: RouteContext
) {
    try {
        const resultadoPermissao =
            await requirePermission(
                "auditorias.adicionar_evidencia"
            );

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
        const { id: auditoriaId } =
            await context.params;

        let formData: FormData;
        try {
            formData = await request.formData();
        } catch (erro) {
            console.error("Falha na leitura multipart da evidência:", erro);
            return NextResponse.json(
                { success: false, message: "Não foi possível interpretar o arquivo enviado.", codigo: "MULTIPART_INVALIDO" },
                { status: 400 }
            );
        }

        const evidenciaId = String(
            formData.get("evidenciaId") ?? ""
        ).trim();

        const arquivo = formData.get("arquivo");
        const operacaoId = String(formData.get("operacaoId") ?? "").trim();
        if (operacaoId && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operacaoId)) {
            return NextResponse.json({ success: false, message: "Operação inválida." }, { status: 400 });
        }

        if (!evidenciaId) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Evidência não informada.",
                },
                { status: 400 }
            );
        }

        if (!(arquivo instanceof File)) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Arquivo de evidência não informado.",
                },
                { status: 400 }
            );
        }

        if (arquivo.size <= 0) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "O arquivo de evidência está vazio.",
                },
                { status: 400 }
            );
        }

        if (arquivo.size > TAMANHO_MAXIMO) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "A imagem deve ter no máximo 10 MB.",
                },
                { status: 400 }
            );
        }

        if (
            !TIPOS_PERMITIDOS.includes(
                arquivo.type as (typeof TIPOS_PERMITIDOS)[number]
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Formato de imagem não permitido. Use JPG, PNG ou WEBP.",
                },
                { status: 400 }
            );
        }

        const extensao = obterExtensao(
            arquivo.type
        );

        if (!extensao) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Não foi possível identificar o formato da imagem.",
                },
                { status: 400 }
            );
        }

        const auditoriaResult =
            await db.execute({
                sql: `
                    SELECT
                        a.id,
                        a.loja_id,
                    a.auditor_id,
                        av.id AS auditoria_versao_id,
                        av.status AS auditoria_status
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
                args: [auditoriaId],
            });

        if (
            auditoriaResult.rows.length === 0
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Auditoria não encontrada.",
                },
                { status: 404 }
            );
        }

        const auditoria =
            auditoriaResult.rows[0];

        if (String(auditoria.auditor_id) !== String(usuario.id)) {
            return NextResponse.json({ success: false, message: "Somente o auditor responsável pode alterar evidências." }, { status: 403 });
        }

        if (
            usuario.perfil !== "MASTER" &&
            usuario.perfil !== "SUPERVISORA"
        ) {
            const autorizacaoResult =
                await db.execute({
                    sql: `
                        SELECT 1
                        FROM usuario_lojas
                        WHERE usuario_id = ?
                          AND loja_id = ?
                        LIMIT 1
                    `,
                    args: [
                        usuario.id,
                        String(
                            auditoria.loja_id
                        ),
                    ],
                });

            if (
                autorizacaoResult.rows.length ===
                0
            ) {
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
            String(auditoria.auditoria_status) !== "ABERTA" &&
            String(auditoria.auditoria_status) !== "EM_CORRECAO"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Esta auditoria não está aberta para substituir evidências.",
                },
                { status: 409 }
            );
        }

        const evidenciaResult =
            await db.execute({
                sql: `
                    SELECT
                        e.id,
                        e.resposta_id,
                        e.arquivo_uri,
                        e.ordem,
                        ar.resultado
                    FROM evidencias e

                    INNER JOIN auditoria_respostas ar
                        ON ar.id = e.resposta_id

                    INNER JOIN auditoria_setores aus
                        ON aus.id =
                           ar.auditoria_setor_id

                    INNER JOIN auditoria_versoes av ON av.id = aus.auditoria_versao_id

                    WHERE e.id = ?
                      AND aus.auditoria_versao_id = ?
                      AND ${sqlItemEditavelNaRevisao("av", "aus.id", "ar.checklist_item_id")}

                    LIMIT 1
                `,
                args: [
                    evidenciaId,
                    String(
                        auditoria.auditoria_versao_id
                    ),
                ],
            });

        if (
            evidenciaResult.rows.length === 0
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Evidência não encontrada para esta auditoria.",
                },
                { status: 404 }
            );
        }

        const evidencia =
            evidenciaResult.rows[0];

        const resultadoResposta =
            String(evidencia.resultado);

        if (
            resultadoResposta !==
            "NAO_CONFORME" &&
            resultadoResposta !==
            "PARCIALMENTE_CONFORME"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Esta resposta não permite substituir evidências.",
                },
                { status: 409 }
            );
        }


        if (operacaoId) {
            const anterior = await db.execute({
                sql: "SELECT evidencia_id, auditoria_versao_id, usuario_id, tipo FROM evidencias_operacoes WHERE operacao_id = ?",
                args: [operacaoId],
            });
            if (anterior.rows.length) {
                const op = anterior.rows[0];
                if (op.evidencia_id !== evidenciaId || op.auditoria_versao_id !== auditoria.auditoria_versao_id || op.usuario_id !== usuario.id || op.tipo !== "substituir") {
                    return NextResponse.json({ success: false, message: "Identificador de operação em conflito." }, { status: 409 });
                }
                if (!await confirmarArquivoExistente(String(evidencia.arquivo_uri))) return arquivoNaoConfirmado();
                return NextResponse.json({ success: true, evidencia: { id: evidenciaId, respostaId: String(evidencia.resposta_id), ordem: Number(evidencia.ordem) } });
            }
        }

        async function confirmarTroca(comando: { sql: string; args: string[] }) {
            if (!operacaoId) return db.execute(comando);
            const tx = await db.transaction("write");
            try {
                const resultado = await tx.execute(comando);
                if (resultado.rowsAffected === 1) {
                    await tx.execute({
                        sql: "INSERT INTO evidencias_operacoes (operacao_id, evidencia_id, auditoria_versao_id, usuario_id, tipo) VALUES (?, ?, ?, ?, 'substituir')",
                        args: [operacaoId, evidenciaId, String(auditoria.auditoria_versao_id), usuario.id],
                    });
                }
                await tx.commit();
                return resultado;
            } catch (erro) {
                await tx.rollback().catch(() => {});
                throw erro;
            } finally {
                tx.close();
            }
        }

        if (process.env.QUALITY_RUNTIME === "desktop") {
            // Publica a nova imagem em outro arquivo; a original só é removida
            // depois da confirmação da troca no banco.
            const novoArquivoId = crypto.randomUUID();
            const uri = await salvarEvidenciaLocal(novoArquivoId, arquivo);
            const substituicaoLocal = await confirmarTroca({
                    sql: `UPDATE evidencias
                          SET arquivo_uri = ?, capturada_em = CURRENT_TIMESTAMP
                          WHERE id = ?
                            AND arquivo_uri = ?
                            AND EXISTS (
                                SELECT 1 FROM auditoria_respostas ar
                                INNER JOIN auditoria_setores aus ON aus.id = ar.auditoria_setor_id
                                INNER JOIN auditoria_versoes av ON av.id = aus.auditoria_versao_id
                                INNER JOIN auditorias a ON a.id = av.auditoria_id
                                WHERE ar.id = evidencias.resposta_id
                                  AND av.id = ?
                                  AND av.status IN ('ABERTA', 'EM_CORRECAO')
                            AND ${sqlItemEditavelNaRevisao("av", "aus.id", "ar.checklist_item_id")}
                                  AND a.auditor_id = ?
                                  AND ar.resultado IN ('NAO_CONFORME', 'PARCIALMENTE_CONFORME')
                            )`,
                    args: [uri, evidenciaId, String(evidencia.arquivo_uri), String(auditoria.auditoria_versao_id), usuario.id],
                });
            if (substituicaoLocal.rowsAffected !== 1) {
                if (substituicaoLocal.rowsAffected !== 0) throw new Error("Resultado de gravação inconclusivo.");
                removerEvidenciaLocal(novoArquivoId);
                return NextResponse.json(
                    { success: false, message: "A evidência mudou ou a auditoria não permite mais alterações." },
                    { status: 409 }
                );
            }
            await removerAnteriorSemReferencias(String(evidencia.arquivo_uri));
            return NextResponse.json({
                success: true,
                evidencia: { id: evidenciaId, respostaId: String(evidencia.resposta_id), arquivoUri: uri, ordem: Number(evidencia.ordem) },
            });
        }

        const pathname =
            `auditorias/${auditoriaId}/respostas/${evidencia.resposta_id}/${Date.now()}.${extensao}`;

        const blob = await put(
            pathname,
            arquivo,
            {
                access: "private",
                addRandomSuffix: true,
                contentType: arquivo.type,
            }
        );


        const substituicao = await confirmarTroca({
            sql: `
                UPDATE evidencias
                SET arquivo_uri = ?, capturada_em = CURRENT_TIMESTAMP
                WHERE id = ?
                  AND arquivo_uri = ?
                  AND EXISTS (
                      SELECT 1 FROM auditoria_respostas ar
                      INNER JOIN auditoria_setores aus ON aus.id = ar.auditoria_setor_id
                      INNER JOIN auditoria_versoes av ON av.id = aus.auditoria_versao_id
                      INNER JOIN auditorias a ON a.id = av.auditoria_id
                      WHERE ar.id = evidencias.resposta_id
                        AND av.id = ?
                        AND av.status IN ('ABERTA', 'EM_CORRECAO')
                            AND ${sqlItemEditavelNaRevisao("av", "aus.id", "ar.checklist_item_id")}
                        AND a.auditor_id = ?
                        AND ar.resultado IN ('NAO_CONFORME', 'PARCIALMENTE_CONFORME')
                  )
            `,
            args: [blob.url, evidenciaId, String(evidencia.arquivo_uri), String(auditoria.auditoria_versao_id), usuario.id],
        });

        if (substituicao.rowsAffected !== 1) {
            if (substituicao.rowsAffected !== 0) throw new Error("Resultado de gravação inconclusivo.");
            await del(blob.url).catch((erro) => console.error("Falha ao limpar substituição não autorizada:", erro));
            return NextResponse.json(
                { success: false, message: "A evidência mudou ou a auditoria não permite mais alterações." },
                { status: 409 }
            );
        }

        await removerAnteriorSemReferencias(String(evidencia.arquivo_uri));

        return NextResponse.json({
            success: true,
            evidencia: {
                id: evidenciaId,
                respostaId:
                    String(
                        evidencia.resposta_id
                    ),
                arquivoUri: blob.url,
                ordem: Number(
                    evidencia.ordem
                ),
            },
        });
    } catch (error) {
        console.error(
            "Erro ao substituir evidência:",
            error
        );

        // Não há prova de rollback: o arquivo pode estar referenciado.
        // Preservar é preferível a apagar uma fotografia realmente gravada.

        return NextResponse.json(
            {
                success: false,
                message:
                    "Não foi possível substituir a evidência.",
            },
            { status: 500 }
        );
    }
}