// Handler real, SQLite isolado, armazenamento de objetos simulado.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createClient } from "@libsql/client";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const require=createRequire(import.meta.url);
const pasta=await mkdtemp(join(tmpdir(),"quality-v2-test-"));
const db=createClient({url:"file:"+join(pasta,"respostas.sqlite")});
await db.batch([
    "CREATE TABLE auditorias (id TEXT PRIMARY KEY, loja_id TEXT, auditor_id TEXT)",
    "CREATE TABLE auditoria_versoes (id TEXT PRIMARY KEY, auditoria_id TEXT, numero INTEGER, status TEXT)",
    "CREATE TABLE auditoria_setores (id TEXT PRIMARY KEY, auditoria_versao_id TEXT, checklist_versao_id TEXT)",
    "CREATE TABLE checklist_secoes (id TEXT PRIMARY KEY, checklist_versao_id TEXT)",
    "CREATE TABLE checklist_itens (id TEXT PRIMARY KEY, checklist_secao_id TEXT, ativo INTEGER)",
    "CREATE TABLE auditoria_respostas (id TEXT PRIMARY KEY, auditoria_setor_id TEXT, checklist_item_id TEXT, resultado TEXT, observacao TEXT, respondido_em TEXT, UNIQUE(auditoria_setor_id,checklist_item_id))",
    "CREATE TABLE evidencias (id TEXT PRIMARY KEY, resposta_id TEXT, arquivo_uri TEXT)",
    "INSERT INTO auditorias VALUES ('a','l','u')",
    "INSERT INTO auditoria_versoes VALUES ('v','a',1,'ABERTA')",
    "INSERT INTO auditoria_setores VALUES ('s','v','cv')",
    "INSERT INTO checklist_secoes VALUES ('sec','cv')",
    "INSERT INTO checklist_itens VALUES ('i','sec',1)",
    "INSERT INTO auditoria_respostas VALUES ('r','s','i','NAO_CONFORME','obs',CURRENT_TIMESTAMP)",
    "INSERT INTO evidencias VALUES ('f1','r','https://mock.invalid/compartilhado')",
    "INSERT INTO evidencias VALUES ('f2','r','https://mock.invalid/privado')",
    "INSERT INTO evidencias VALUES ('historica','r-antiga','https://mock.invalid/compartilhado')",
],"write");
globalThis.testRespostaDB=db;
const removidas=[];
globalThis.testRemover=uri=>removidas.push(uri);
const stubs={
    "@/lib/db":"export default globalThis.testRespostaDB",
    "@/lib/auditorias-v2/autorizacao-servidor":"export async function requirePermissionV2(){return {autorizado:true,usuario:{id:'u',perfil:'MASTER'}}}",
    "next/server":"export const NextResponse={json:(d,o)=>Response.json(d,o)}",
    "@vercel/blob":"export async function del(uri){globalThis.testRemover(uri)}",
    "@/lib/desktop/salvar-evidencia-local":"export function removerEvidenciaLocal(id){globalThis.testRemover('desktop:evidencia:'+id)}",
};
const bundle=await build({entryPoints:["src/app/api/auditorias-alternativo/[id]/respostas/route.ts"],bundle:true,write:false,platform:"node",format:"cjs",tsconfig:"tsconfig.json",plugins:[{name:"isolamento",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:"stub"}:null);b.onLoad({filter:/.*/,namespace:"stub"},a=>({contents:stubs[a.path]}));}}]});
const mod={exports:{}};
new Function("module","exports","require",bundle.outputFiles[0].text)(mod,mod.exports,require);
const enviar=async(autorizadas,resultado="CONFORME",observacao="")=>mod.exports.POST(new Request("http://teste.invalid/api/auditorias-alternativo/a/respostas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({auditoriaSetorId:"s",checklistItemId:"i",resultado,observacao,evidenciasAutorizadas:autorizadas})}),{params:Promise.resolve({id:"a"})});
const fotos=async()=>(await db.execute("SELECT id FROM evidencias WHERE resposta_id='r' ORDER BY id")).rows.map(row=>row.id);
const resultado=async()=>(await db.execute("SELECT resultado FROM auditoria_respostas WHERE id='r'")).rows[0].resultado;
assert.equal((await enviar([],"NAO_CONFORME")).status,400);
for(const ids of [undefined,[],["f1"]]){
    const conflito=await enviar(ids);
    assert.equal(conflito.status,409);
    assert.equal((await conflito.json()).codigo,"EVIDENCIAS_NAO_AUTORIZADAS");
    assert.deepEqual(await fotos(),["f1","f2"]);
    assert.equal(await resultado(),"NAO_CONFORME");
    assert.equal(removidas.length,0);
}
assert.equal((await enviar(["f1","f2"])).status,200);
assert.deepEqual(await fotos(),[]);
assert.equal(await resultado(),"CONFORME");
assert.deepEqual(removidas,["https://mock.invalid/privado"]);
assert.equal((await db.execute("SELECT COUNT(*) AS n FROM evidencias WHERE id='historica'")).rows[0].n,1);
assert.equal((await enviar(["f1","f2"])).status,200);
assert.equal(removidas.length,1);
console.log("PASS: API V2 recusou descarte sem autorização e parcial, autorizou somente IDs conhecidos, preservou arquivo referenciado e rejeitou observação vazia.");

// Altera dados logo antes da transação de envio, após todas as consultas
// preliminares terem aprovado a auditoria. O guard SQL precisa impedi-lo.
await db.batch([
    "ALTER TABLE auditoria_versoes ADD COLUMN enviada_em TEXT",
    "ALTER TABLE auditoria_setores ADD COLUMN ordem INTEGER DEFAULT 1",
    "ALTER TABLE checklist_secoes ADD COLUMN ordem INTEGER DEFAULT 1",
    "ALTER TABLE checklist_itens ADD COLUMN ordem INTEGER DEFAULT 1",
    "CREATE TABLE auditoria_historico (id TEXT PRIMARY KEY,auditoria_id TEXT,usuario_id TEXT,acao TEXT,detalhes TEXT)",
],"write");
let inject;
globalThis.testRespostaDB={
    execute:cmd=>db.execute(cmd),
    transaction:async modo=>{
        if(inject){const q=inject;inject=undefined;await db.execute(q);}
        return db.transaction(modo);
    }
};
const validacaoBundle=await build({entryPoints:["src/app/api/auditorias-alternativo/[id]/enviar-validacao/route.ts"],bundle:true,write:false,platform:"node",format:"cjs",tsconfig:"tsconfig.json",plugins:[{name:"isolamento",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:"stub"}:null);b.onLoad({filter:/.*/,namespace:"stub"},a=>({contents:stubs[a.path]}));}}]});
const validacao={exports:{}};
new Function("module","exports","require",validacaoBundle.outputFiles[0].text)(validacao,validacao.exports,require);
const enviarValidacao=()=>validacao.exports.POST(new Request("http://teste.invalid/api/auditorias-alternativo/a/enviar-validacao",{method:"POST"}),{params:Promise.resolve({id:"a"})});
const status=async()=>(await db.execute("SELECT status FROM auditoria_versoes WHERE id='v'")).rows[0].status;
for(const q of [
    "UPDATE auditoria_respostas SET resultado='NAO_CONFORME', observacao='obs' WHERE id='r'",
    "UPDATE auditoria_respostas SET resultado='PARCIALMENTE_CONFORME', observacao='' WHERE id='r'",
    "DELETE FROM auditoria_respostas WHERE id='r'",
]){
    inject=q;
    assert.equal((await enviarValidacao()).status,409);
    assert.equal(await status(),"ABERTA");
    assert.equal((await db.execute("SELECT COUNT(*) AS n FROM auditoria_historico")).rows[0].n,0);
    await db.execute("INSERT INTO auditoria_respostas VALUES ('r','s','i','CONFORME',NULL,CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET resultado='CONFORME',observacao=NULL");
}
assert.equal((await enviarValidacao()).status,200);
assert.equal(await status(),"ENVIADA");
assert.equal((await db.execute("SELECT COUNT(*) AS n FROM auditoria_historico")).rows[0].n,1);
db.close();
await rm(pasta,{recursive:true,force:true});
console.log("PASS: envio V2 revalida respostas, observações e fotos dentro da transação; alteração concorrente não fecha auditoria inválida.");
