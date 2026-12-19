// Testes das APIs V2 reais com banco SQLite descartável e sessão simulada.
// Nenhuma chamada ao Turso, Blob ou à Vercel.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createClient } from "@libsql/client";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire(import.meta.url);
const sqlite = createClient({ url: "file::memory:" });
await sqlite.execute("CREATE TABLE usuarios (id TEXT PRIMARY KEY, nome TEXT, perfil TEXT, ativo INTEGER, motor_v2_liberado INTEGER, atualizado_em TEXT)");
await sqlite.execute("CREATE TABLE usuario_permissao (usuario_id TEXT, permissao_id TEXT, PRIMARY KEY(usuario_id,permissao_id))");
for (const [id,perfil,ativo,flag] of [
    ["m","MASTER",1,null],["s","SUPERVISORA",1,null],["c","CONSULTOR",1,1],
    ["n","CONSULTOR",1,null],["d","CONSULTOR",1,0],["i","CONSULTOR",0,1],
    ["sem","CONSULTOR",1,1],
]) await sqlite.execute({sql:"INSERT INTO usuarios VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)",args:[id,id,perfil,ativo,flag]});
const permissoes=["auditorias.visualizar","auditorias.executar","auditorias.responder","auditorias.iniciar","auditorias.adicionar_evidencia","auditorias.finalizar","auditorias.corrigir","relatorios.visualizar"];
for (const id of ["s","c","n","d","i"]) for (const perm of permissoes) await sqlite.execute({sql:"INSERT INTO usuario_permissao VALUES (?,?)",args:[id,perm]});
let usuarioId=null, consultas=0;
globalThis.testCurrentUser=async()=>{
    if(!usuarioId)return null;
    const row=(await sqlite.execute({sql:"SELECT * FROM usuarios WHERE id=?",args:[usuarioId]})).rows[0];
    return row?{id:row.id,nome:row.nome,email:row.id+"@test.invalid",perfil:row.perfil}:null;
};
globalThis.testDb={
    execute:async comando=>{
        const sql=typeof comando==="string"?comando:comando.sql;
        assert(sql.includes("motor_v2_liberado") && sql.trim().startsWith("SELECT"),"A API passou pela autorização e tentou acessar dados de negócio sem permissão");
        consultas++;
        return sqlite.execute(comando);
    }
};
const stubs={
    "@/lib/db":"export default globalThis.testDb;",
    "@/lib/auth/current-user":"export async function getCurrentUser(){return globalThis.testCurrentUser()}",
    "@/lib/auth/authorization":"export async function temPermissao(){throw Error('Não deveria ser consultado antes da autorização V2')}",
    "next/server":"export const NextResponse={json:(data,opts)=>Response.json(data,opts)};",
    "@vercel/blob":"export async function get(){throw Error('Blob bloqueado')} export async function put(){throw Error('Blob bloqueado')} export async function del(){throw Error('Blob bloqueado')} export async function head(){throw Error('Blob bloqueado')}",
    "@/lib/desktop/salvar-evidencia-local":"export async function salvarEvidenciaLocal(){throw Error('Bloqueado')} export function removerEvidenciaLocal(){throw Error('Bloqueado')}",
    "@/lib/desktop/abrir-arquivo-local":"export function abrirArquivoDesktop(){throw Error('Bloqueado')}",
};
const plugin={name:"isolamento",setup(b){
    b.onResolve({filter:/.*/},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:"stub"}:null);
    b.onLoad({filter:/.*/,namespace:"stub"},a=>({contents:stubs[a.path],loader:"js"}));
}};
async function carregar(entry) {
    const r=await build({entryPoints:[entry],bundle:true,write:false,platform:"node",format:"cjs",tsconfig:"tsconfig.json",plugins:[plugin]});
    const modulo={exports:{}};
    new Function("module","exports","require",r.outputFiles[0].text)(modulo,modulo.exports,require);
    return modulo.exports;
}
const {requirePermissionV2}=await carregar("src/lib/auditorias-v2/autorizacao-servidor.ts");
for(const [id,resultado] of [[null,false],["m",true],["s",true],["c",true],["n",false],["d",false],["i",false],["sem",false]]) {
    usuarioId=id;
    assert.equal((await requirePermissionV2("auditorias.executar")).autorizado,resultado);
}
usuarioId="c";
assert.equal((await requirePermissionV2("permissao.inexistente")).autorizado,false);
await sqlite.execute("DELETE FROM usuario_permissao WHERE usuario_id='c' AND permissao_id='auditorias.visualizar'");
assert.equal((await requirePermissionV2("auditorias.executar")).autorizado,false);
await sqlite.execute("INSERT INTO usuario_permissao VALUES ('c','auditorias.visualizar')");
assert.equal((await requirePermissionV2("auditorias.executar")).autorizado,true);
await sqlite.execute("UPDATE usuarios SET motor_v2_liberado=0 WHERE id='c'");
assert.equal((await requirePermissionV2("auditorias.executar")).autorizado,false);
console.log("PASS: perfis ativos, permissões originais, acesso opcional, ausência de flag e revogação verificados em SQLite isolado.");

function listar(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?listar(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const arquivos=listar("src/app/api/auditorias-alternativo").filter(f=>f.endsWith("route.ts"));
let handlers=0;
for(const arquivo of arquivos) {
    const mod=await carregar(arquivo);
    const original=arquivo.replace("api/auditorias-alternativo","api/auditorias");
    const clone=fs.readFileSync(arquivo,"utf8").replace(/^\/\/ API exclusiva.*\n/,"").replace('import { requirePermissionV2 as requirePermission } from "@/lib/auditorias-v2/autorizacao-servidor";','import { requirePermission } from "@/lib/auth/require-permission";');
    if (!arquivo.endsWith("/evidencias/route.ts") && !arquivo.endsWith("/respostas/route.ts") && !arquivo.endsWith("/enviar-validacao/route.ts")) {
        assert.equal(clone.replace(/\r\n/g,"\n"),fs.readFileSync(original,"utf8").replace(/\r\n/g,"\n"),"A lógica de negócio não deve mudar nesta etapa");
    }
    for(const method of ["GET","POST","PUT","DELETE","PATCH"]) if(typeof mod[method]==="function"){
        handlers++;
        for(const [id,expected] of [[null,401],["c",403],["n",403],["i",403],["sem",403]]) {
            usuarioId=id;
            const res=await mod[method](new Request("http://test.invalid/api/auditorias-alternativo/a",{method,...(method!=="GET"?{body:"{}"}:{})}),{params:Promise.resolve({id:"a"})});
            assert.equal(res.status,expected,arquivo+" "+method+" "+id);
        }
    }
}
assert.equal(arquivos.length,10);
console.log(`PASS: ${handlers} métodos em ${arquivos.length} APIs V2 bloqueiam sessão ausente, revogada, sem flag, inativa ou sem permissão antes da lógica de negócio.`);
console.log("PASS: sete APIs preservam a lógica original; evidências, respostas e envio para validação V2 recebem proteções independentes.");
sqlite.close();

// Seletor: V1 original permanece o fallback, inclusive em falha da autorização experimental.
const menuPlugin={name:"seletor-menu",setup(b){
    const modulos={
        "@/app/components/GlobalMenu":"export default function GlobalMenuV1(){}",
        "@/app/auditorias-alternativo/_motor/menu/GlobalMenuV2":"export default function GlobalMenuV2(){}",
        "@/lib/auditorias-v2/autorizacao-servidor":"export async function autorizarMotorV2(){return globalThis.testMenuAuth()}",
    };
    b.onResolve({filter:/.*/},a=>Object.hasOwn(modulos,a.path)?{path:a.path,namespace:"menu"}:null);
    b.onLoad({filter:/.*/,namespace:"menu"},a=>({contents:modulos[a.path],loader:"js"}));
}};
const bundle=await build({entryPoints:["src/app/components/SeletorMenuMotor.tsx"],bundle:true,write:false,platform:"node",format:"cjs",jsx:"automatic",plugins:[menuPlugin]});
const mod={exports:{}};
new Function("module","exports","require",bundle.outputFiles[0].text)(mod,mod.exports,require);
globalThis.testMenuAuth=async()=>({autorizado:false});
assert.equal((await mod.exports.default()).type.name,"GlobalMenuV1");
globalThis.testMenuAuth=async()=>({autorizado:true,usuario:{id:"c"}});
assert.equal((await mod.exports.default()).type.name,"GlobalMenuV2");
globalThis.testMenuAuth=async()=>{throw Error("Migration indisponível (simulação)");};
assert.equal((await mod.exports.default()).type.name,"GlobalMenuV1");
console.log("PASS: seletor retorna o menu V1 original para quem não tem acesso ou em falha da verificação.");

// Componente real de logout: simulação da interação de toque, autenticação,
// IndexedDB e navegação. Não executa logout de verdade.
const logoutStubs={
    "react":"export const useState=v=>[v,()=>{}]; export const useRef=v=>({current:v});",
    "react/jsx-runtime":"export const jsx=(type,props)=>({type,props}); export const jsxs=jsx;",
    "next/navigation":"export const useRouter=()=>({push:p=>globalThis.logoutEventos.push('push:'+p),refresh:()=>globalThis.logoutEventos.push('refresh')});",
    "@/lib/offline/registro-auditoria":"export async function registrosDoUsuarioOffline(id,excluir=false){return globalThis.logoutRegistros('v1',id,excluir)}",
    "@/lib/offline-v2/registro-auditoria":"export async function registrosDoUsuarioOffline(id,excluir=false){return globalThis.logoutRegistros('v2',id,excluir)}",
    "@/lib/offline-v2/capturas-temporarias":"export const possuiCapturaTemporaria=id=>globalThis.logoutTemCapturas(id);",
    "@/lib/offline-v2/bloquear-acesso":"export async function bloquearAcessoOfflineV2(){globalThis.logoutEventos.push('bloquear')}",
};
const logoutPlugin={name:"logout",setup(b){
    b.onResolve({filter:/.*/},a=>Object.hasOwn(logoutStubs,a.path)?{path:a.path,namespace:"logout"}:null);
    b.onLoad({filter:/.*/,namespace:"logout"},a=>({contents:logoutStubs[a.path],loader:"js"}));
}};
const logoutBundle=await build({entryPoints:["src/app/auditorias-alternativo/_motor/menu/LogoutButtonV2.tsx"],bundle:true,write:false,platform:"node",format:"cjs",jsx:"automatic",plugins:[logoutPlugin]});
const logoutMod={exports:{}};
new Function("module","exports","require",logoutBundle.outputFiles[0].text)(logoutMod,logoutMod.exports,require);
const storage=new Map();
globalThis.localStorage={setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
async function logoutTeste({decisoes=[],httpOk=true,pendencias=true,erroLeitura=false,captura=false,capturaDurante=false,rascunho=false,rascunhoDurante=false}={}) {
    globalThis.logoutEventos=[];
    const e=globalThis.logoutEventos;
    globalThis.logoutTemCapturas=id=>{assert.equal(id,"u");return captura||(capturaDurante&&e.includes("contar:v2"));};
    globalThis.logoutRegistros=async (motor,id,excluir)=>{
        assert.equal(id,"u");
        e.push((excluir?"excluir:":"contar:")+motor);
        if(erroLeitura&&motor==="v2"&&!excluir)throw Error("Armazenamento indisponível");
        return {respostas:pendencias?1:0,evidencias:pendencias?2:0};
    };
    globalThis.window={
        confirm:()=>{e.push("confirmar");return decisoes.shift()??false;},
        alert:()=>e.push("alerta"),
        dispatchEvent:ev=>{e.push("evento:"+ev.type); if(ev.type==="quality:offline:v2:verificar-rascunhos"&&(rascunho||(rascunhoDurante&&e.includes("contar:v2"))))ev.preventDefault();},
    };
    globalThis.fetch=async(url,op)=>{assert.equal(url,"/api/auth/logout");assert.equal(op.method,"POST");e.push("logout-servidor");return Response.json({}, {status:httpOk?200:500});};
    await logoutMod.exports.default({usuarioId:"u"}).props.onClick();
    assert(!storage.has("quality:logout:u"));
    return e;
}
for (const decisoes of [[false],[true,false]]) {
    const e=await logoutTeste({decisoes});
    assert(!e.includes("logout-servidor")&&!e.some(x=>x.startsWith("excluir")));
}
let e=await logoutTeste({decisoes:[true,true],httpOk:false});
assert(e.includes("logout-servidor")&&!e.some(x=>x.startsWith("excluir")));
e=await logoutTeste({erroLeitura:true});
assert(!e.includes("logout-servidor")&&!e.some(x=>x.startsWith("excluir")));
e=await logoutTeste({decisoes:[true,true]});
assert.equal(e.filter(x=>x==="confirmar").length,2);
assert(e.indexOf("logout-servidor")<e.indexOf("bloquear")&&e.indexOf("bloquear")<e.indexOf("excluir:v1")&&e.indexOf("bloquear")<e.indexOf("excluir:v2"));
assert(e.includes("push:/login")&&e.includes("evento:quality:offline:v2:tentar-novamente"));
e=await logoutTeste({pendencias:false});
assert(!e.includes("confirmar")&&e.includes("excluir:v1")&&e.includes("excluir:v2"));
console.log("PASS: logout alternativo conta ambos os motores, respeita cancelamento nas duas confirmações, preserva pendências em falhas e só exclui após sucesso do servidor.");

for (const opcoes of [{captura:true},{capturaDurante:true,decisoes:[true,true]},{rascunho:true},{rascunhoDurante:true,decisoes:[true,true]}]){
    const e=await logoutTeste(opcoes);
    assert(e.includes("alerta"));
    assert(!e.includes("logout-servidor")&&!e.some(x=>x.startsWith("excluir")));
}
console.log("PASS: logout V2 recusa saída enquanto existir uma captura não gravada, inclusive se chegar durante a verificação.");
