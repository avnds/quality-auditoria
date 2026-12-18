// Executa os handlers V2 reais com Blob/desktop/Turso simulados.
// O erro de rede após commit não representa rollback.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const arquivos = new Map(), evidencias = new Map(), operacoes = new Map();
let falharAposCommit = false, rejeitarGravacao = false, uploads = 0, exclusoes = 0, consultasHead = 0;
const armazenar = (uri, arquivo) => { uploads++; arquivos.set(uri, arquivo.size); return uri; };
const remover = uri => { exclusoes++; arquivos.delete(uri); };
globalThis.arqV2Teste = {
    put: async (_path, arquivo) => ({url:armazenar("https://mock.invalid/" + crypto.randomUUID(), arquivo)}),
    del: async uri => remover(uri),
    head: async uri => {
        consultasHead++;
        if (!arquivos.has(uri)) throw Error("BlobNotFoundError");
        return {size:arquivos.get(uri)};
    },
    salvar: async (id, arquivo) => armazenar("desktop:evidencia:"+id, arquivo),
    remover: id => remover("desktop:evidencia:"+id),
    abrir: (_tipo,id) => arquivos.has("desktop:evidencia:"+id)
        ? new Response(null,{headers:{"Content-Length":String(arquivos.get("desktop:evidencia:"+id))}}) : null,
};
const resultado = (rows=[],rowsAffected=0) => ({rows,rowsAffected});
function executar({sql,args=[]}) {
    const q = sql.replace(/\s+/g," ").trim();
    if(q.startsWith("SELECT a.id, a.loja_id, a.auditor_id")) return resultado([{id:"a",loja_id:"l",auditor_id:"u",auditoria_versao_id:"v",auditoria_status:"ABERTA"}]);
    if(q.startsWith("SELECT ar.id, ar.resultado")) return resultado([{id:"r",resultado:"NAO_CONFORME",auditoria_setor_id:"s"}]);
    if(q.startsWith("SELECT id, ordem, arquivo_uri FROM evidencias")) {
        const e=evidencias.get(args[0]); return resultado(e?.resposta_id===args[1] ? [e] : []);
    }
    if(q.startsWith("SELECT COUNT(*) AS total FROM evidencias")) return resultado([{total:[...evidencias.values()].filter(e=>e.resposta_id===args[0]).length}]);
    if(q.startsWith("SELECT ordem FROM evidencias")) return resultado(evidencias.has(args[0])?[evidencias.get(args[0])]:[]);
    if(q.startsWith("SELECT e.id, e.resposta_id, e.arquivo_uri")) return resultado(evidencias.has(args[0])?[{...evidencias.get(args[0]),resultado:"NAO_CONFORME"}]:[]);
    if(q.startsWith("SELECT evidencia_id, auditoria_versao_id, usuario_id, tipo FROM evidencias_operacoes")) return resultado(operacoes.has(args[0])?[operacoes.get(args[0])]:[]);
    if(q.startsWith("SELECT 1 FROM evidencias WHERE arquivo_uri")) return resultado([...evidencias.values()].some(e=>e.arquivo_uri===args[0])?[{1:1}]:[]);
    if(q.startsWith("INSERT INTO evidencias (")) {
        if(rejeitarGravacao) return resultado();
        evidencias.set(args[0], {id:args[0],resposta_id:args[1],arquivo_uri:args[2],ordem:1});
        if(falharAposCommit) { falharAposCommit=false; throw Error("Resposta do commit perdida (POST)"); }
        return resultado([],1);
    }
    throw Error("SQL não previsto: "+q);
}
globalThis.dbV2Teste = {
    execute:async cmd=>executar(cmd),
    transaction:async()=>{
        let troca, operacao;
        return {
            execute:async ({sql,args})=>{
                const q=sql.trim();
                if(q.startsWith("UPDATE evidencias")){
                    if(rejeitarGravacao)return resultado();
                    troca={id:args[1],uri:args[0]};return resultado([],1);
                }
                if(q.startsWith("INSERT INTO evidencias_operacoes")) {
                    operacao={id:args[0],evidencia_id:args[1],auditoria_versao_id:args[2],usuario_id:args[3],tipo:"substituir"};return resultado([],1);
                }
                throw Error("SQL transacional não previsto");
            },
            commit:async()=>{
                if(troca)evidencias.get(troca.id).arquivo_uri=troca.uri;
                if(operacao)operacoes.set(operacao.id,operacao);
                if(falharAposCommit){falharAposCommit=false;throw Error("Resposta do commit perdida (PUT)");}
            },
            rollback:async()=>{},close:()=>{},
        };
    },
};
const mods = {
    "@/lib/db":"export default globalThis.dbV2Teste;",
    "@/lib/auditorias-v2/autorizacao-servidor":"export async function requirePermissionV2(){return {autorizado:true,usuario:{id:'u',perfil:'MASTER'}}}",
    "next/server":"export const NextResponse={json:(d,o)=>Response.json(d,o)}",
    "@vercel/blob":"export const {put,del,head}=globalThis.arqV2Teste; export async function get(){throw Error('GET não previsto')}",
    "@/lib/desktop/salvar-evidencia-local":"export const salvarEvidenciaLocal=globalThis.arqV2Teste.salvar; export const removerEvidenciaLocal=globalThis.arqV2Teste.remover;",
    "@/lib/desktop/abrir-arquivo-local":"export const abrirArquivoDesktop=globalThis.arqV2Teste.abrir;",
};
const bundle=await build({entryPoints:["src/app/api/auditorias-alternativo/[id]/evidencias/route.ts"],bundle:true,write:false,platform:"node",format:"cjs",tsconfig:"tsconfig.json",plugins:[{name:"fake",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mods,a.path)?{path:a.path,namespace:"fake"}:null);b.onLoad({filter:/.*/,namespace:"fake"},a=>({contents:mods[a.path]}));}}]});
const mod={exports:{}};
new Function("module","exports","require",bundle.outputFiles[0].text)(mod,mod.exports,require);
async function enviar(metodo, op, id) {
    const form=new FormData();
    form.append("arquivo",new Blob(["foto simulada"],{type:"image/jpeg"}),"foto.jpg");
    form.append("operacaoId",op);
    form.append(metodo==="POST"?"respostaId":"evidenciaId",id);
    return mod.exports[metodo](new Request("http://mock.invalid/api/auditorias-alternativo/a/evidencias",{method:metodo,body:form}),{params:Promise.resolve({id:"a"})});
}
for(const modo of ["web","desktop"]) {
    process.env.QUALITY_RUNTIME=modo;
    arquivos.clear();evidencias.clear();operacoes.clear();uploads=0;exclusoes=0;consultasHead=0;
    const op=crypto.randomUUID();
    falharAposCommit=true;
    assert.equal((await enviar("POST",op,"r")).status,500);
    const original=evidencias.get(op).arquivo_uri;
    assert(arquivos.has(original));assert.equal(exclusoes,0);
    const reenvio=await enviar("POST",op,"r");
    assert.equal(reenvio.status,200);assert.equal((await reenvio.json()).evidencia.id,op);
    assert.equal(uploads,1);assert.equal(evidencias.size,1);
    // Uma referência histórica sem arquivo nunca recebe falso OK.
    const tamanho=arquivos.get(original);arquivos.delete(original);
    const ausente=await enviar("POST",op,"r");
    assert.equal(ausente.status,503);assert.equal((await ausente.json()).codigo,"ARQUIVO_NAO_CONFIRMADO");
    arquivos.set(original,tamanho);
    const troca=crypto.randomUUID();
    falharAposCommit=true;
    assert.equal((await enviar("PUT",troca,op)).status,500);
    const novo=evidencias.get(op).arquivo_uri;
    assert.notEqual(novo,original);assert(arquivos.has(novo));assert(arquivos.has(original));assert.equal(exclusoes,0);
    assert.equal((await enviar("PUT",troca,op)).status,200);assert.equal(uploads,2);
    arquivos.delete(novo);
    assert.equal((await enviar("PUT",troca,op)).status,503);
    arquivos.set(novo,tamanho);
    // Uma gravação explicitamente rejeitada limpa apenas o arquivo recém-criado.
    rejeitarGravacao=true;
    assert.equal((await enviar("PUT",crypto.randomUUID(),op)).status,409);
    rejeitarGravacao=false;assert(arquivos.has(novo));assert.equal(exclusoes,1);
    // Uma referência de outra versão impede que a troca remova imagem compartilhada.
    evidencias.set("outra-versao",{id:"outra-versao",resposta_id:"antiga",arquivo_uri:novo,ordem:1});
    assert.equal((await enviar("PUT",crypto.randomUUID(),op)).status,200);
    assert(arquivos.has(novo));assert.equal(exclusoes,1);
    if(modo==="web")assert(consultasHead>=4);
    console.log("PASS: "+modo+" — commit confirmado no banco com resposta perdida não apaga arquivo, reenvio idempotente verifica existência, falta de arquivo não confirma, conflito limpa exclusivamente novo arquivo e referência histórica é preservada.");
}
