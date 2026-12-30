import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createClient } from "@libsql/client";
import { build } from "esbuild";

const bundle = await build({
    stdin: {
        contents: `export * from "./src/lib/auditorias/revisao-direcionada"; export * from "./src/lib/auditorias/revisao-direcionada-servidor";`,
        resolveDir: process.cwd(),
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
});
const {
    lerRevisaoDirecionada, validarItensRevisao, validarConfirmacoesRevisao, validarSolicitacoesRevisao,
    verificarItensDaVersao, sqlItemEditavelNaRevisao,
} = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

const selecionado = { auditoriaSetorId: "carnes", checklistItemId: "temperatura" };
const outroSetor = { auditoriaSetorId: "padaria", checklistItemId: "temperatura" };
const outroItem = { auditoriaSetorId: "carnes", checklistItemId: "limpeza" };
const revisao = { id: "rodada-1", itens: [selecionado] };
assert.equal(lerRevisaoDirecionada(null), null);
assert.deepEqual(lerRevisaoDirecionada(JSON.stringify(revisao)), revisao);
for (const invalido of ["", "{}", "null", undefined, JSON.stringify({ id: "r", itens: [] })]) {
    assert.throws(() => lerRevisaoDirecionada(invalido));
}
assert.throws(() => validarItensRevisao([]));
assert.throws(() => validarItensRevisao([selecionado, selecionado]));
assert.throws(() => validarConfirmacoesRevisao(revisao, "rodada-antiga", [selecionado]));
assert.throws(() => validarConfirmacoesRevisao(revisao, revisao.id, []));
assert.throws(() => validarConfirmacoesRevisao(revisao, revisao.id, [outroSetor]));
assert.throws(() => validarConfirmacoesRevisao(revisao, revisao.id, [selecionado, outroItem]));
validarConfirmacoesRevisao(revisao, revisao.id, [selecionado]);
assert.throws(() => validarSolicitacoesRevisao([selecionado]));
assert.throws(() => validarSolicitacoesRevisao([{ ...selecionado, comentario: "   " }]));
assert.throws(() => validarSolicitacoesRevisao([{ ...selecionado, comentario: "a".repeat(2001) }]));
const comComentario = validarSolicitacoesRevisao([{ ...selecionado, comentario: "  Rever foto  " }]);
assert.deepEqual(comComentario, [{ ...selecionado, comentario: "Rever foto" }]);
const revisaoComComentario = { id: "rodada-com-comentario", itens: comComentario };
assert.deepEqual(lerRevisaoDirecionada(JSON.stringify(revisaoComComentario)), revisaoComComentario);
validarConfirmacoesRevisao(revisaoComComentario, revisaoComComentario.id, [selecionado]);

const db = createClient({ url: ":memory:" });
try {
    await db.executeMultiple(`
        CREATE TABLE auditoria_versoes (id TEXT PRIMARY KEY, status TEXT);
        CREATE TABLE auditoria_setores (id TEXT PRIMARY KEY, auditoria_versao_id TEXT, checklist_versao_id TEXT);
        CREATE TABLE checklist_secoes (id TEXT PRIMARY KEY, checklist_versao_id TEXT);
        CREATE TABLE checklist_itens (id TEXT PRIMARY KEY, checklist_secao_id TEXT, ativo INTEGER);
        INSERT INTO auditoria_versoes VALUES ('v', 'EM_CORRECAO'), ('outra', 'EM_CORRECAO');
        INSERT INTO auditoria_setores VALUES ('carnes','v','cv'), ('padaria','v','cv'), ('externo','outra','cv');
        INSERT INTO checklist_secoes VALUES ('sec','cv');
        INSERT INTO checklist_itens VALUES ('temperatura','sec',1), ('limpeza','sec',1), ('inativo','sec',0);
    `);
    await db.execute((await readFile("src/lib/db/migrations/20261229_01_revisao_direcionada.sql", "utf8")).trim());
    await verificarItensDaVersao(db, "v", [selecionado, outroSetor]);
    await assert.rejects(verificarItensDaVersao(db, "v", [{ auditoriaSetorId: "externo", checklistItemId: "temperatura" }]));
    await assert.rejects(verificarItensDaVersao(db, "v", [{ auditoriaSetorId: "carnes", checklistItemId: "inativo" }]));
    const consulta = async () => (await db.execute(`
        SELECT aus.id AS setor, ci.id AS item FROM auditoria_versoes av
        JOIN auditoria_setores aus ON aus.auditoria_versao_id=av.id
        JOIN checklist_secoes cs ON cs.checklist_versao_id=aus.checklist_versao_id
        JOIN checklist_itens ci ON ci.checklist_secao_id=cs.id AND ci.ativo=1
        WHERE av.id='v' AND ${sqlItemEditavelNaRevisao("av", "aus.id", "ci.id")}
    `)).rows;
    assert.equal((await consulta()).length, 4, "Devolução legada mantém acesso");
    await db.execute({ sql: "UPDATE auditoria_versoes SET revisao_direcionada=? WHERE id='v'", args: [JSON.stringify(revisao)] });
    assert.deepEqual((await consulta()).map(r => [r.setor,r.item]), [["carnes","temperatura"]]);
    await db.execute("UPDATE auditoria_versoes SET status='ABERTA' WHERE id='v'");
    assert.equal((await consulta()).length, 4, "Regra não altera auditoria aberta");
    await assert.rejects(db.execute("UPDATE auditoria_versoes SET revisao_direcionada='JSON inválido' WHERE id='v'"));
} finally {
    db.close();
}
console.log("PASSOU: migração, devolução legada, validação de pares setor/item, isolamento por versão, bloqueio SQL e confirmação de rodada.");
