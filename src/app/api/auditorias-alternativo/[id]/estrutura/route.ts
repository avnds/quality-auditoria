// API exclusiva da execução alternativa (V2). O contrato original permanece intacto.
import { NextResponse } from "next/server";
import type { Client, Transaction } from "@libsql/client";
import db from "@/lib/db";
import { requirePermissionV2 as requirePermission } from "@/lib/auditorias-v2/autorizacao-servidor";
import { forbiddenResponse, unauthorizedResponse } from "@/lib/auth/auth-response";

type RouteContext = { params: Promise<{ id: string }> };
type Executor = Client | Transaction;
type Usuario = { id: string; perfil: string };

class Falha extends Error {
    constructor(message: string, readonly status = 400) { super(message); }
}

function texto(v: unknown): string {
    if (typeof v !== "string" || v.trim().length > 200) throw new Falha("Informe nomes válidos de até 200 caracteres.");
    return v.trim();
}

function objeto(v: unknown): Record<string, unknown> {
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Falha("Dados inválidos.");
    return v as Record<string, unknown>;
}

function identificador(v: unknown): string {
    if (typeof v !== "string" || !v.trim() || v.length > 200) throw new Falha("Identificador inválido.");
    return v.trim();
}

async function autorizar() {
    const auth = await requirePermission("auditorias.executar");
    if (!auth.autorizado) {
        return { resposta: auth.motivo === "NAO_AUTENTICADO" ? unauthorizedResponse() : forbiddenResponse() } as const;
    }
    const iniciar = await requirePermission("auditorias.iniciar");
    if (!iniciar.autorizado || !["MASTER", "SUPERVISORA", "CONSULTOR"].includes(auth.usuario.perfil)) {
        return { resposta: forbiddenResponse() } as const;
    }
    return { usuario: auth.usuario } as const;
}

async function contexto(executor: Executor, id: string, usuario: Usuario) {
    const resultado = await executor.execute({
        sql: `
            SELECT a.id, a.loja_id, a.auditor_id, a.gerente_loja_nome,
                   a.gerente_setor_nome, a.encarregado_nome,
                   av.id AS versao_id, av.status, av.revisao_direcionada
            FROM auditorias a JOIN auditoria_versoes av ON av.auditoria_id = a.id
            WHERE a.id = ?
              AND av.numero = (SELECT MAX(numero) FROM auditoria_versoes WHERE auditoria_id = a.id)
        `,
        args: [id],
    });
    const atual = resultado.rows[0];
    if (!atual) throw new Falha("Auditoria não encontrada.", 404);
    if (usuario.perfil === "CONSULTOR") {
        const vinculo = await executor.execute({
            sql: "SELECT 1 FROM usuario_lojas WHERE usuario_id = ? AND loja_id = ?",
            args: [usuario.id, atual.loja_id],
        });
        if (atual.auditor_id !== usuario.id || !vinculo.rows.length) throw new Falha("Sem autorização para alterar esta auditoria.", 403);
    }
    if (!["ABERTA", "EM_CORRECAO"].includes(String(atual.status))) {
        throw new Falha("A estrutura só pode ser alterada enquanto a auditoria estiver aberta ou em correção.", 409);
    }
    if (String(atual.status) === "EM_CORRECAO" && atual.revisao_direcionada !== null) {
        throw new Falha("A estrutura não pode ser alterada durante uma revisão direcionada.", 409);
    }
    return atual;
}

const SQL_DISPONIVEIS = `
    SELECT s.id AS setor_id, s.nome AS setor_nome, ls.gerente_setor_nome, ls.encarregado_nome,
           cv.id AS checklist_versao_id, cv.numero, c.nome AS checklist_nome
    FROM loja_setores ls
    JOIN lojas l ON l.id = ls.loja_id AND l.ativo = 1
    JOIN setores s ON s.id = ls.setor_id AND s.ativo = 1
    JOIN checklists c ON c.setor_id = s.id AND c.ativo = 1
    JOIN checklist_versoes cv ON cv.checklist_id = c.id AND cv.publicada = 1
    WHERE ls.loja_id = ? AND ls.ativo = 1
      AND NOT EXISTS (SELECT 1 FROM auditoria_setores aus WHERE aus.auditoria_versao_id = ? AND aus.setor_id = s.id)
      AND EXISTS (
          SELECT 1 FROM checklist_secoes cs JOIN checklist_itens ci ON ci.checklist_secao_id = cs.id
          WHERE cs.checklist_versao_id = cv.id AND ci.ativo = 1
      )
`;

function respErro(error: unknown) {
    if (error instanceof Falha) return NextResponse.json({ success: false, message: error.message }, { status: error.status });
    console.error("Erro ao alterar estrutura da auditoria:", error);
    return NextResponse.json({ success: false, message: "Não foi possível consultar ou alterar a auditoria." }, { status: 500 });
}

export async function GET(_request: Request, context: RouteContext) {
    try {
        const auth = await autorizar();
        if (auth.resposta) return auth.resposta;
        const { id } = await context.params;
        const atual = await contexto(db, id, auth.usuario);
        const [setores, disponiveis] = await Promise.all([
            db.execute({
                sql: `SELECT aus.id, s.nome, aus.gerente_setor_nome, aus.encarregado_nome
                      FROM auditoria_setores aus JOIN setores s ON s.id = aus.setor_id
                      WHERE aus.auditoria_versao_id = ? ORDER BY aus.ordem`,
                args: [atual.versao_id],
            }),
            db.execute({
                sql: SQL_DISPONIVEIS + " ORDER BY s.nome, c.nome, cv.numero",
                args: [atual.loja_id, atual.versao_id],
            }),
        ]);
        return NextResponse.json({
            success: true, versaoId: atual.versao_id,
            gerenteLoja: atual.gerente_loja_nome,
            gerenteLegado: atual.gerente_setor_nome, encarregadoLegado: atual.encarregado_nome,
            setores: setores.rows, disponiveis: disponiveis.rows,
        });
    } catch (error) { return respErro(error); }
}

export async function POST(request: Request, context: RouteContext) {
    try {
        const auth = await autorizar();
        if (auth.resposta) return auth.resposta;
        const usuario = auth.usuario;
        const { id } = await context.params;
        const body = objeto(await request.json().catch(() => null));
        const versaoId = identificador(body.versaoId);
        const acao = body.acao;
        if ((acao !== "responsaveis" && acao !== "adicionar") || body.confirmado !== true) {
            throw new Falha("Confirme a alteração antes de salvar.");
        }
        if (!Array.isArray(body.setores) || body.setores.length > 200) throw new Falha("Seleção de setores inválida.");
        const tx = await db.transaction("write");
        try {
            const atual = await contexto(tx, id, usuario);
            if (atual.versao_id !== versaoId) throw new Falha("A versão mudou. Atualize a página.", 409);
            const alteracoes: unknown[] = [];
            if (acao === "responsaveis") {
                if (body.gerenteLoja !== undefined) {
                    const gerente = objeto(body.gerenteLoja);
                    const nome = texto(gerente.nome) || null;
                    if (atual.gerente_loja_nome !== gerente.original) throw new Falha("O gerente da loja foi alterado por outra pessoa. Atualize os dados.", 409);
                    await tx.execute({ sql: "UPDATE auditorias SET gerente_loja_nome = ? WHERE id = ?", args: [nome, id] });
                    alteracoes.push({ gerenteLoja: { anterior: atual.gerente_loja_nome, novo: nome } });
                }
                const ids = new Set<string>();
                for (const dados of body.setores) {
                    const setor = objeto(dados);
                    const setorId = identificador(setor.id);
                    if (ids.has(setorId)) throw new Falha("Setor repetido.");
                    ids.add(setorId);
                    // String vazia distingue um setor explicitamente individualizado
                    // mas sem nome dos responsáveis históricos gerais de uma auditoria antiga.
                    const gerente = texto(setor.gerente);
                    const encarregado = texto(setor.encarregado);
                    const originais = await tx.execute({
                        sql: "SELECT gerente_setor_nome, encarregado_nome FROM auditoria_setores WHERE id = ? AND auditoria_versao_id = ?",
                        args: [setorId, versaoId],
                    });
                    const original = originais.rows[0];
                    if (!original) throw new Falha("Setor não pertence à versão.", 400);
                    if (original.gerente_setor_nome !== setor.gerenteOriginal || original.encarregado_nome !== setor.encarregadoOriginal) {
                        throw new Falha("Responsáveis do setor foram alterados por outra pessoa. Atualize os dados.", 409);
                    }
                    await tx.execute({
                        sql: "UPDATE auditoria_setores SET gerente_setor_nome = ?, encarregado_nome = ? WHERE id = ? AND auditoria_versao_id = ?",
                        args: [gerente, encarregado, setorId, versaoId],
                    });
                    alteracoes.push({ setorId, anterior: { gerente: original.gerente_setor_nome, encarregado: original.encarregado_nome }, novo: { gerente, encarregado } });
                }
            } else {
                if (!body.setores.length) throw new Falha("Selecione pelo menos um setor.");
                const disponiveis = await tx.execute({ sql: SQL_DISPONIVEIS, args: [atual.loja_id, versaoId] });
                const ordemResult = await tx.execute({ sql: "SELECT COALESCE(MAX(ordem),0) AS ultima FROM auditoria_setores WHERE auditoria_versao_id = ?", args: [versaoId] });
                let ordem = Number(ordemResult.rows[0].ultima);
                const ids = new Set<string>();
                for (const dados of body.setores) {
                    const setor = objeto(dados);
                    const setorId = identificador(setor.setorId);
                    const checklist = identificador(setor.checklistVersaoId);
                    const gerente = texto(setor.gerente);
                    const encarregado = texto(setor.encarregado);
                    if (ids.has(setorId)) throw new Falha("O mesmo setor não pode ser adicionado duas vezes.");
                    ids.add(setorId);
                    if (!disponiveis.rows.some(op => op.setor_id === setorId && op.checklist_versao_id === checklist)) {
                        throw new Falha("Setor ou checklist indisponível, já adicionado ou não vinculado à loja. Atualize os dados.", 409);
                    }
                    const auditoriaSetorId = crypto.randomUUID();
                    await tx.execute({
                        sql: `INSERT INTO auditoria_setores (id, auditoria_versao_id, setor_id, checklist_versao_id, ordem, gerente_setor_nome, encarregado_nome)
                              VALUES (?, ?, ?, ?, ?, ?, ?)`,
                        args: [auditoriaSetorId, versaoId, setorId, checklist, ++ordem, gerente, encarregado],
                    });
                    alteracoes.push({ auditoriaSetorId, setorId, checklist, gerente, encarregado });
                }
            }
            if (!alteracoes.length) throw new Falha("Nenhuma alteração para salvar.");
            await tx.execute({
                sql: "INSERT INTO auditoria_historico(id,auditoria_id,usuario_id,acao,detalhes) VALUES (?, ?, ?, 'CORRIGIDA', ?)",
                args: [crypto.randomUUID(), id, usuario.id, JSON.stringify({ tipo: acao === "responsaveis" ? "RESPONSAVEIS_ALTERADOS" : "SETORES_ADICIONADOS", versaoId, alteracoes })],
            });
            await tx.commit();
            return NextResponse.json({ success: true });
        } catch (error) {
            try { await tx.rollback(); } catch { /* preserva o erro original */ }
            throw error;
        }
    } catch (error) { return respErro(error); }
}
