// Exercita o código real com uma implementação simulada do IndexedDB.
// Não substitui testes de durabilidade/fechamento em Safari e Chrome.
import assert from "node:assert/strict";
import fs from "node:fs";
import { build } from "esbuild";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const bancos = new Map();
const chave = key => JSON.stringify(key);
let corromperProximaGravacao = false;
let segurarProximaRequisicao = false;
let segurarProximaNotificacao = false;
let liberarNotificacao;
let requisicaoSuspensa = false;
function storeNova() { return new Map(); }
class Transacao {
    constructor(db, nomes, escrita) {
        this.db = db; this.escrita = escrita;
        this.stores = new Map(nomes.map(n => [n, new Map(db.stores.get(n))]));
        this.pendentes = 0; this.terminou = false;
        setImmediate(() => this.concluir());
    }
    concluir() {
        if (this.pendentes || this.terminou) return;
        this.terminou = true;
        if (this.escrita) for (const [n,s] of this.stores) this.db.stores.set(n,s);
        if (segurarProximaNotificacao) {
            segurarProximaNotificacao=false;
            liberarNotificacao=()=>this.oncomplete?.();
        } else this.oncomplete?.();
    }
    abort() {
        if (this.terminou) throw new DOMException("Transação concluída","InvalidStateError");
        this.terminou = true;
        setImmediate(() => this.onabort?.());
    }
    requisicao(fn) {
        const req = {};
        this.pendentes++;
        if (segurarProximaRequisicao) {
            segurarProximaRequisicao=false;
            requisicaoSuspensa=true;
            return req;
        }
        setImmediate(() => {
            if (this.terminou) return;
            try { req.result = fn(); req.onsuccess?.(); }
            catch (e) { this.error=e; this.abort(); }
            this.pendentes--; this.concluir();
        });
        return req;
    }
    objectStore(n) {
        const dados = this.stores.get(n);
        assert(dados);
        const escrever = (val,k) => {
            assert(this.escrita);
            const salvo = structuredClone(val);
            if (n==="fotografias" && corromperProximaGravacao) {
                corromperProximaGravacao=false;
                new Uint8Array(salvo.bytes)[0] ^= 255;
            }
            dados.set(chave(k),salvo);
        };
        return {
            get: k => this.requisicao(() => structuredClone(dados.get(chave(k)))),
            add: (v,k) => this.requisicao(() => { if(dados.has(chave(k))) throw Error("duplicado"); escrever(v,k); }),
            put: (v,k) => this.requisicao(() => escrever(v,k)),
            delete: k => this.requisicao(() => { assert(this.escrita); dados.delete(chave(k)); }),
            openCursor: () => {
                const req={}; const entries=[...dados]; let i=0;
                const proximo=()=>{
                    this.pendentes++;
                    setImmediate(()=>{
                        if(this.terminou)return;
                        const entrada=entries[i++];
                        req.result=entrada?{value:structuredClone(entrada[1]),continue:proximo,delete:()=>{assert(this.escrita);dados.delete(entrada[0]);}}:null;
                        req.onsuccess?.(); this.pendentes--; this.concluir();
                    });
                };
                proximo();return req;
            }
        };
    }
}
globalThis.indexedDB = {
    open(nome,versao) {
        const req={};
        setImmediate(()=>{
            const anterior=bancos.get(nome);
            const db=anterior ?? {versao:0,stores:new Map()};
            let abortado=false;
            req.result={
                objectStoreNames:{contains:n=>db.stores.has(n)},
                createObjectStore:n=>db.stores.set(n,storeNova()),
                transaction:(n,modo)=>new Transacao(db,typeof n==="string"?[n]:n,modo==="readwrite"),
                close:()=>{},
            };
            const v=versao??(anterior?.versao||1);
            if(db.versao<v){
                req.transaction={abort:()=>{abortado=true;}};
                req.onupgradeneeded?.({oldVersion:db.versao});
                if(abortado){req.error=Error("AbortError");req.onerror?.();return;}
                db.versao=v;bancos.set(nome,db);
            }
            req.onsuccess?.();
        });
        return req;
    }
};
const ls=new Map();
globalThis.localStorage={getItem:k=>ls.get(k)??null,setItem:(k,v)=>ls.set(k,String(v)),removeItem:k=>ls.delete(k)};
globalThis.window=new EventTarget();
Object.defineProperty(globalThis,"navigator",{configurable:true,value:{onLine:true,storage:{persisted:async()=>false,persist:async()=>false}}});
const locks=new Set();
navigator.locks={request:async(k,_op,fn)=>{
    if(locks.has(k))return fn(null);
    locks.add(k);try{return await fn({name:k});}finally{locks.delete(k);}
}};
async function carregar(){
    const r=await build({stdin:{contents:`
        export * from './src/lib/offline-v2/registro-auditoria';
        export * from './src/lib/offline-v2/compactar-foto';
        export * from './src/lib/offline-v2/retomada';
        export * from './src/lib/offline-v2/evidencias-pendentes';
        export * from './src/lib/offline-v2/capturas-temporarias';
        export * from './src/lib/offline-v2/respostas-pendentes';
        export * from './src/lib/offline-v2/persistencia';
        export * from './src/lib/offline-v2/leitura-visual';
        export * from './src/lib/offline-v2/politica-fila';
        export * from './src/lib/offline-v2/sincronizar-respostas';
        export * from './src/lib/auditorias-v2/protecao-motores';`,
        resolveDir:process.cwd(),sourcefile:"test-v2.ts"},tsconfig:"tsconfig.json",
        bundle:true,platform:"node",format:"cjs",write:false});
    const mod={exports:{}};new Function("module","exports","require",r.outputFiles[0].text)(mod,mod.exports,require);
    return mod.exports;
}
let lib=await carregar();
const escopo={usuarioId:"u",auditoriaId:"a",versaoId:"v"};
ls.set("quality:offline:usuario","u");
const snapshot={setores:[{auditoria_setor_id:"s",secoes:[{itens:Array.from({length:26},(_,i)=>({id:"i"+i,resposta:{id:"r"+i,resultado:"NAO_CONFORME",evidencias:[]}}))}]}]};
await lib.guardarSnapshotOffline(escopo,snapshot);
const fotos=[];
for(let i=0;i<50;i++){
    const bytes=new Uint8Array(8192).fill(i+1);
    fotos.push(await lib.registrarEvidenciaPendente(escopo,{itemId:"i"+Math.floor(i/2),tipo:"adicionar",arquivo:new Blob([bytes],{type:"image/jpeg"}),nomeArquivo:i+".jpg"}));
}
const v2=bancos.get(lib.BANCO_V2);
const ler=()=>lib.lerRegistroOffline(escopo);
const record=await ler();
assert.equal(record.evidencias.length,50);
assert.equal(v2.stores.get("fotografias").size,50);
assert(record.evidencias.every(e=>!e.arquivo&&e.arquivoLocal.sha256.length===64));
await assert.rejects(lib.registrarEvidenciaPendente(escopo,{itemId:"i0",tipo:"adicionar",arquivo:new Blob(["a"],{type:"image/jpeg"})}),/Limite/);
console.log("PASS: 50 fotografias individuais em ArrayBuffer; metadados separados; terceira fotografia recusada.");
// Simula uma leitura visual lenta com 50 fotos persistidas. Metadados e
// confirmação não podem esperar a liberação da fila de miniaturas.
const leituraVisual = lib.criarFilaVisual(2);
let lendoVisual = 0, picoVisual = 0;
let liberarVisual;
const bloqueioVisual = new Promise(resolve => { liberarVisual = resolve; });
const visuais = fotos.map((foto, i) => leituraVisual(async () => {
    lendoVisual++;
    picoVisual = Math.max(picoVisual, lendoVisual);
    try {
        await bloqueioVisual;
        return await lib.lerArquivoEvidencia(escopo, foto);
    } finally { lendoVisual--; }
}, () => i < 3));
await new Promise(r => setImmediate(r));
assert.equal(lendoVisual, 2);
assert.equal((await ler()).evidencias.length, 50);
assert.equal(lendoVisual, 2, "Leitura dos metadados não depende da fila visual");
const outraVisual = { ...escopo, auditoriaId: "visual" };
await lib.guardarSnapshotOffline(outraVisual, snapshot);
const fotoVisual = await lib.registrarEvidenciaPendente(outraVisual, {itemId:"i0",tipo:"adicionar",arquivo:new Blob(["visual"],{type:"image/jpeg"})});
await lib.confirmarEvidenciaSincronizada(outraVisual, fotoVisual.operacaoId, {id:fotoVisual.operacaoId,respostaId:"r0",ordem:1});
const confirmadoVisual = await lib.lerRegistroOffline(outraVisual);
assert.equal(confirmadoVisual.evidencias.length,0);
assert.equal(lib.itemSnapshot(confirmadoVisual,"i0").resposta.evidencias[0].id,fotoVisual.operacaoId);
assert.equal(lendoVisual,2, "Confirmação e atualização do snapshot independem de miniaturas");
liberarVisual();
const carregadas = await Promise.all(visuais);
assert.equal(picoVisual, 2);
assert.equal(carregadas.filter(v => v !== undefined).length, 3);
const filaFalha = lib.criarFilaVisual(1);
await assert.rejects(filaFalha(async () => { throw new Error("falha visual"); }, () => true), /falha visual/);
assert.equal(await filaFalha(async () => "recuperou", () => true), "recuperou");
console.log("PASS: leitura de 50 metadados e confirmação independente enquanto a fila visual está ocupada; limite de 2, cancelamento fora da tela e recuperação após erro.");
// Novo contexto de módulos, mantendo a simulação do armazenamento.
lib=await carregar();
for(let i=0;i<50;i++){
    const e=(await ler()).evidencias[i];
    const blob=await lib.lerArquivoEvidencia(escopo,e);
    assert.deepEqual(new Uint8Array(await blob.arrayBuffer()),new Uint8Array(8192).fill(i+1));
}
console.log("PASS: recuperação e integridade dos 50 registros após reinicialização dos módulos (simulada).");
corromperProximaGravacao=true;
await assert.rejects(lib.registrarEvidenciaPendente(escopo,{itemId:"i25",tipo:"adicionar",arquivo:new Blob(["nova"],{type:"image/jpeg"})}),/verificação/);
assert.equal((await ler()).evidencias.length,50);
assert.equal(v2.stores.get("fotografias").size,50);
console.log("PASS: bytes divergentes na gravação anulam a transação inteira.");
const primeira=record.evidencias[0];
await assert.rejects(lib.atualizarRegistroOffline(escopo,r=>({...r,evidencias:r.evidencias.slice(1)})),/não autorizado/);
assert.throws(()=>lib.validarConfirmacaoEvidencia({success:true,evidencia:{id:"outra",respostaId:"r0",ordem:1}},primeira,"r0"),/preservada/);
const conf=lib.validarConfirmacaoEvidencia({success:true,evidencia:{id:primeira.operacaoId,respostaId:"r0",ordem:1}},primeira,"r0");
await assert.rejects(lib.confirmarEvidenciaSincronizada(escopo,primeira.operacaoId,{...conf,respostaId:"outra"}),/registro local/);
assert.equal((await ler()).evidencias.length,50);
await lib.confirmarEvidenciaSincronizada(escopo,primeira.operacaoId,conf);
assert.equal((await ler()).evidencias.length,49);
assert.equal(v2.stores.get("fotografias").size,49);
assert.equal((await ler()).snapshot.setores[0].secoes[0].itens[0].resposta.evidencias[0].id,primeira.operacaoId);
await assert.rejects(lib.registrarEvidenciaPendente(escopo,{itemId:"i0",tipo:"adicionar",arquivo:new Blob(["a"],{type:"image/jpeg"})}),/Limite/);
console.log("PASS: confirmação incompatível preserva foto; confirmação válida atualiza snapshot e remove bytes atomicamente.");
const segunda=record.evidencias[1];
await assert.rejects(lib.registrarRespostaPendente(escopo,{itemId:"i0",auditoriaSetorId:"s",resultado:"CONFORME",observacao:""}),/não autorizadas/);
assert.equal((await ler()).evidencias.length,49);
await lib.registrarRespostaPendente(escopo,{itemId:"i0",auditoriaSetorId:"s",resultado:"CONFORME",observacao:""},new Set([segunda.operacaoId]));
assert.equal((await ler()).evidencias.length,48);
const reenviar=(await ler()).evidencias[0];
assert.equal(await lib.reenfileirarEvidenciaPendente(escopo,reenviar.operacaoId),true);
assert.equal((await ler()).evidencias.at(-1).operacaoId,reenviar.operacaoId);
const corruptaKey=chave(["u","a","v",reenviar.operacaoId]);
new Uint8Array(v2.stores.get("fotografias").get(corruptaKey).bytes)[0]^=255;
await assert.rejects(lib.lerArquivoEvidencia(escopo,reenviar),/Integridade/);
assert.equal((await ler()).evidencias.length,48);
console.log("PASS: descarte exige autorização; reenvio preserva ID; corrupção posterior não descarta a pendência.");
// Formato antigo com Blob: conversão individual, sem alterar os demais registros.
const legado={operacaoId:crypto.randomUUID(),itemId:"i25",tipo:"adicionar",arquivo:new Blob(["legado"],{type:"image/jpeg"})};
await lib.atualizarRegistroOffline(escopo,r=>({...r,evidencias:[...r.evidencias,legado]}));
assert.equal(await (await lib.lerArquivoEvidencia(escopo,legado)).text(),"legado");
assert((await ler()).evidencias.find(e=>e.operacaoId===legado.operacaoId).arquivoLocal);
assert.equal((await ler()).evidencias.find(e=>e.operacaoId===legado.operacaoId).arquivo,undefined);
console.log("PASS: conversão verificada do formato anterior sem apagar a pendência.");
assert.equal(await lib.solicitarPersistenciaOffline(),"nao-concedida");
assert.equal((await lib.consultarPendenciasMotor("v1","u","a")).evidencias,0);
assert(!bancos.has("quality-auditorias-offline"));
await assert.rejects(lib.reservarExecucao("v1","u","a"),/dados não sincronizados/);
const reserva=await lib.reservarExecucao("v2","u","a");
await assert.rejects(lib.reservarExecucao("v2","u","a"),/outra aba/);
reserva.liberar();
await new Promise(r=>setImmediate(r));
console.log("PASS: guarda simulada de troca de motor; bloqueio entre abas participantes; consulta não cria banco V1.");
// Compactação V2: bytes simulados, armazenamento/contadores/ciclo real.
const escopoCompactar={...escopo,auditoriaId:"compactar"};
await lib.guardarSnapshotOffline(escopoCompactar,snapshot);
const originalGrande=new Blob([new Uint8Array(5_200_000).fill(71)],{type:"image/png"});
const jpegMenor=new Blob([new Uint8Array(3_400_000).fill(42)],{type:"image/jpeg"});
const fotoGrande=await lib.registrarEvidenciaPendente(escopoCompactar,{itemId:"i0",tipo:"adicionar",arquivo:originalGrande,nomeArquivo:"grande.png"});
assert(lib.podeCompactarFotoV2(fotoGrande,true));
assert(!lib.podeCompactarFotoV2(fotoGrande,false));
await lib.iniciarEnvioFoto(escopoCompactar,fotoGrande.operacaoId);
await lib.adiarFotoComFalha(escopoCompactar,fotoGrande.operacaoId,"Muito grande",{status:413});
const outraFoto=await lib.registrarEvidenciaPendente(escopoCompactar,{itemId:"i1",tipo:"adicionar",arquivo:new Blob(["outra"],{type:"image/jpeg"})});
const originalBytes=await lib.prepararBytesFotografia(originalGrande);
const compactados=await lib.prepararBytesFotografia(jpegMenor);
const originalKey=chave(["u","compactar","v",fotoGrande.operacaoId,"original"]);
const fotoKey=chave(["u","compactar","v",fotoGrande.operacaoId]);
const antesCompactar=await lib.lerRegistroOffline(escopoCompactar);
corromperProximaGravacao=true;
await assert.rejects(lib.guardarFotoCompactada(escopoCompactar,fotoGrande.operacaoId,originalBytes,compactados),/verificação/);
assert.deepEqual((await lib.lerRegistroOffline(escopoCompactar)).evidencias,antesCompactar.evidencias);
assert(!v2.stores.get("fotografias").has(originalKey));
assert.equal(v2.stores.get("fotografias").get(fotoKey).sha256,originalBytes.sha256);
await lib.comFilaDeEnvio(escopoCompactar,()=>lib.guardarFotoCompactada(escopoCompactar,fotoGrande.operacaoId,originalBytes,compactados));
lib=await carregar();
let filaCompactada=(await lib.lerRegistroOffline(escopoCompactar)).evidencias;
assert.deepEqual(filaCompactada.map(e=>e.operacaoId),[outraFoto.operacaoId,fotoGrande.operacaoId]);
const compactada=filaCompactada.at(-1);
assert.equal(compactada.tentativas,1);
assert.equal(compactada.falhas,1);
assert.equal(compactada.bloqueioEnvio,undefined);
assert.equal(compactada.ultimaFalhaHttp,undefined);
assert.equal(compactada.nomeArquivo,"grande-compactada.jpg");
assert.equal(compactada.nomeArquivoOriginal,"grande.png");
assert(!lib.podeCompactarFotoV2(compactada,true));
assert.equal((await lib.prepararBytesFotografia(await lib.lerArquivoOriginalEvidencia(escopoCompactar,compactada))).sha256,originalBytes.sha256);
assert.equal((await lib.prepararBytesFotografia(await lib.lerArquivoEvidencia(escopoCompactar,compactada))).sha256,compactados.sha256);
await assert.rejects(lib.guardarFotoCompactada(escopoCompactar,fotoGrande.operacaoId,originalBytes,compactados),/mudou|compactada/);
await assert.rejects(lib.confirmarEvidenciaSincronizada(escopoCompactar,compactada.operacaoId,{id:compactada.operacaoId,respostaId:"errada",ordem:1}),/registro local/);
assert(v2.stores.get("fotografias").has(originalKey));
await lib.confirmarEvidenciaSincronizada(escopoCompactar,compactada.operacaoId,{id:compactada.operacaoId,respostaId:"r0",ordem:1});
assert(!v2.stores.get("fotografias").has(originalKey));
assert(!v2.stores.get("fotografias").has(fotoKey));
await assert.rejects(lib.guardarFotoCompactada(escopoCompactar,fotoGrande.operacaoId,originalBytes,compactados),/confirmada ou cancelada/);
const paraCancelar=await lib.registrarEvidenciaPendente(escopoCompactar,{itemId:"i2",tipo:"adicionar",arquivo:originalGrande});
await lib.guardarFotoCompactada(escopoCompactar,paraCancelar.operacaoId,originalBytes,compactados);
await lib.descartarEvidenciaPendente(escopoCompactar,paraCancelar.operacaoId);
assert(!v2.stores.get("fotografias").has(chave(["u","compactar","v",paraCancelar.operacaoId,"original"])));
const paraLogout=await lib.registrarEvidenciaPendente(escopoCompactar,{itemId:"i3",tipo:"adicionar",arquivo:originalGrande});
await lib.guardarFotoCompactada(escopoCompactar,paraLogout.operacaoId,originalBytes,compactados);
console.log("PASS: compactação atômica, rollback de corrupção, recuperação das duas cópias, ID/T/F e fim da fila, confirmação e cancelamento sem arquivos órfãos.");
const outro={usuarioId:"outro",auditoriaId:"o",versaoId:"v"};
ls.set("quality:offline:usuario","outro");
await lib.guardarSnapshotOffline(outro,snapshot);
await lib.registrarEvidenciaPendente(outro,{itemId:"i0",tipo:"adicionar",arquivo:new Blob(["outra foto"],{type:"image/jpeg"})});
ls.set("quality:offline:usuario","u");
await lib.registrosDoUsuarioOffline("u",true);
assert.equal(await ler(),null);
assert.equal(v2.stores.get("fotografias").size,1);
assert.equal((await lib.lerRegistroOffline(outro)).evidencias.length,1);
console.log("PASS: descarte explícito no logout preserva registros de outro usuário.");


// Testes de fila V2: código real, IndexedDB/Web Locks/fetch simulados.
assert.deepEqual([1,2,3,4,50].map(lib.timeoutFotografia),[40000,50000,90000,90000,90000]);
assert.deepEqual([1,2,3,4,5,20].map(lib.esperaProgressiva),[1000,2000,4000,8000,10000,10000]);
const fila={usuarioId:"u",auditoriaId:"fila",versaoId:"v"};
const server={...structuredClone(snapshot),id:"fila",usuario_id:"u",versao:{id:"v",status:"ABERTA"},pode_responder:true};
await lib.guardarSnapshotOffline(fila,server);
const f1=await lib.registrarEvidenciaPendente(fila,{itemId:"i0",tipo:"adicionar",arquivo:new Blob(["1"],{type:"image/jpeg"})});
const f2=await lib.registrarEvidenciaPendente(fila,{itemId:"i1",tipo:"adicionar",arquivo:new Blob(["2"],{type:"image/jpeg"})});
const f3=await lib.registrarEvidenciaPendente(fila,{itemId:"i2",tipo:"adicionar",arquivo:new Blob(["3"],{type:"image/jpeg"})});
const registroFila=()=>lib.lerRegistroOffline(fila);
assert.equal(lib.fotoPronta(await registroFila(),Date.now()).operacaoId,f1.operacaoId);
const tentativa1=await lib.iniciarEnvioFoto(fila,f1.operacaoId);
assert.equal(tentativa1.timeout,40000);
await lib.adiarFotoComFalha(fila,f1.operacaoId,"timeout");
let reg=await registroFila();
assert.equal(reg.evidencias.at(-1).operacaoId,f1.operacaoId);
assert.equal(reg.evidencias.at(-1).tentativas,1);
assert.equal(reg.evidencias.at(-1).falhas,1);
assert(reg.evidencias.at(-1).proximaTentativaEm>Date.now());
assert.equal(lib.fotoPronta(reg,Date.now()).operacaoId,f2.operacaoId);
await lib.reenfileirarEvidenciaPendente(fila,f1.operacaoId);
assert.equal((await lib.iniciarEnvioFoto(fila,f1.operacaoId)).timeout,50000);
await lib.adiarFotoComFalha(fila,f1.operacaoId,"timeout");
await lib.reenfileirarEvidenciaPendente(fila,f1.operacaoId);
assert.equal((await lib.iniciarEnvioFoto(fila,f1.operacaoId)).timeout,90000);
await lib.adiarFotoComFalha(fila,f1.operacaoId,"timeout");
lib=await carregar();
reg=await registroFila();
assert.equal(reg.evidencias.at(-1).tentativas,3);
assert.equal(reg.evidencias.at(-1).falhas,3);
assert.equal(await(await lib.lerArquivoEvidencia(fila,reg.evidencias.at(-1))).text(),"1");
console.log("PASS: 40/50/90 s; backoff individual até 10 s; timeout vai ao fim, preserva ID, bytes e contadores após reinicialização simulada.");
// Uma resposta bloqueia somente fotografias do próprio item.
await lib.registrarRespostaPendente(fila,{itemId:"i1",auditoriaSetorId:"s",resultado:"NAO_CONFORME",observacao:"nova"});
reg=await registroFila();
assert.equal(lib.fotoPronta(reg,Date.now()).operacaoId,f3.operacaoId);
await lib.registrarRespostaPendente(fila,{itemId:"i4",auditoriaSetorId:"s",resultado:"NAO_CONFORME",observacao:"atual"});
globalThis.document={hidden:false};
let ordem=[];
globalThis.fetch=async(url,op={})=>{
    if(!op.method || op.method==="GET") return Response.json({success:true,auditoria:structuredClone(server)});
    if(url.endsWith("/respostas")){
        const r=JSON.parse(op.body);
        ordem.push("resposta:"+r.checklistItemId);
        // Uma falha de resposta não deve travar outra resposta ou foto.
        if(r.checklistItemId==="i1")return Response.json({success:false,message:"simulação"}, {status:500});
        const item=server.setores[0].secoes[0].itens.find(i=>i.id===r.checklistItemId);
        item.resposta={...item.resposta,resultado:r.resultado,observacao:r.observacao};
        return Response.json({success:true,resposta:{id:item.resposta.id,...r}});
    }
    if(url.endsWith("/evidencias")){
        const id=op.body.get("operacaoId");
        ordem.push("foto:"+id);
        const item=server.setores[0].secoes[0].itens.find(i=>i.resposta.id===op.body.get("respostaId"));
        // Servidor confirmou, mas a primeira resposta da rede foi perdida.
        const existente=item.resposta.evidencias.find(e=>e.id===id);
        if(!existente) item.resposta.evidencias.push({id,ordem:1});
        if(id===f3.operacaoId && !existente) throw new TypeError("Load failed");
        return Response.json({success:true,evidencia:{id,respostaId:item.resposta.id,ordem:1}});
    }
    throw Error("Requisição não prevista");
};
await lib.sincronizarRespostas(fila,()=>{});
assert.deepEqual(ordem,["resposta:i1","resposta:i4","foto:"+f3.operacaoId]);
reg=await registroFila();
assert(Object.values(reg.respostas).some(r=>r.itemId==="i1"));
assert(!Object.values(reg.respostas).some(r=>r.itemId==="i4"));
assert(reg.evidencias.some(e=>e.operacaoId===f3.operacaoId&&e.falhas===1&&e.tentativas===1));
assert.equal(server.setores[0].secoes[0].itens[2].resposta.evidencias.length,1);
await lib.reenfileirarEvidenciaPendente(fila,f3.operacaoId);
ordem=[];
await lib.sincronizarRespostas(fila,()=>{});
assert.deepEqual(ordem,["foto:"+f3.operacaoId]);
reg=await registroFila();
assert(!reg.evidencias.some(e=>e.operacaoId===f3.operacaoId));
assert.equal(reg.snapshot.setores[0].secoes[0].itens[2].resposta.evidencias.length,1);
assert.equal(server.setores[0].secoes[0].itens[2].resposta.evidencias.length,1);
console.log("PASS: resposta com falha bloqueia somente seu item; outra resposta e foto avançam; confirmação perdida reenvia o mesmo ID sem duplicar.");
// Relógio curto real para testar abort durante cabeçalhos e corpo.
globalThis.fetch=async(_url,op)=>new Promise((_resolve,reject)=>{
    op.signal.addEventListener("abort",()=>reject(new DOMException("aborted","AbortError")),{once:true});
});
await assert.rejects(lib.fetchOffline("/teste",{},12),err=>err instanceof lib.TimeoutEnvioV2&&err.limiteMs===12);
globalThis.fetch=async(_url,op)=>new Response(new ReadableStream({start(c){
    c.enqueue(new Uint8Array([1]));
    op.signal.addEventListener("abort",()=>c.error(new DOMException("aborted","AbortError")),{once:true});
}}));
await assert.rejects(lib.fetchOffline("/teste",{},12),err=>err instanceof lib.TimeoutEnvioV2);
console.log("PASS: prazo de requisição inclui cabeçalhos e leitura do corpo; AbortController cancela nos dois casos (fetch simulado).");


// 413 sem JSON (gateway): pausa só a foto problemática; a seguinte é enviada.
// A cópia e os contadores sobrevivem a uma nova instância dos módulos.
const grandeEscopo={usuarioId:"u",auditoriaId:"grande",versaoId:"v"};
const servidorGrande={...structuredClone(snapshot),id:"grande",usuario_id:"u",versao:{id:"v",status:"ABERTA"},pode_responder:true};
await lib.guardarSnapshotOffline(grandeEscopo,servidorGrande);
const grande=await lib.registrarEvidenciaPendente(grandeEscopo,{itemId:"i0",tipo:"adicionar",arquivo:new Blob(["grande"],{type:"image/jpeg"})});
const normal=await lib.registrarEvidenciaPendente(grandeEscopo,{itemId:"i1",tipo:"adicionar",arquivo:new Blob(["normal"],{type:"image/jpeg"})});
const envios=[];
globalThis.fetch=async(url,op={})=>{
    if(!op.method||op.method==="GET")return Response.json({success:true,auditoria:structuredClone(servidorGrande)});
    const id=op.body.get("operacaoId");envios.push(id);
    if(id===grande.operacaoId)return new Response("FUNCTION_PAYLOAD_TOO_LARGE",{status:413});
    const item=servidorGrande.setores[0].secoes[0].itens[1];
    item.resposta.evidencias.push({id,ordem:1});
    return Response.json({success:true,evidencia:{id,respostaId:"r1",ordem:1}});
};
await lib.sincronizarRespostas(grandeEscopo,()=>{});
let rGrande=await lib.lerRegistroOffline(grandeEscopo);
assert.equal(rGrande.evidencias.find(e=>e.operacaoId===grande.operacaoId).tentativas,1);
assert.match(rGrande.evidencias.find(e=>e.operacaoId===grande.operacaoId).bloqueioEnvio,/413/);
await lib.sincronizarRespostas(grandeEscopo,()=>{});
assert.deepEqual(envios,[grande.operacaoId,normal.operacaoId]);
lib=await carregar();rGrande=await lib.lerRegistroOffline(grandeEscopo);
assert.equal(rGrande.evidencias.length,1);
assert.equal(lib.proximaAcaoEm(rGrande,Date.now()),null);
assert.equal(await(await lib.lerArquivoEvidencia(grandeEscopo,rGrande.evidencias[0])).text(),"grande");
await lib.reenfileirarEvidenciaPendente(grandeEscopo,grande.operacaoId);
assert.equal((await lib.lerRegistroOffline(grandeEscopo)).evidencias[0].falhas,1);
assert.equal(lib.fotoPronta(await lib.lerRegistroOffline(grandeEscopo),Date.now()).operacaoId,grande.operacaoId);
await lib.sincronizarRespostas(grandeEscopo,()=>{});
assert.equal((await lib.lerRegistroOffline(grandeEscopo)).evidencias[0].tentativas,2);
console.log("PASS: HTTP 413 sem JSON pausa só aquela fotografia; a seguinte sincroniza; dados e contadores preservados ao reabrir e reenviar manualmente.");
// Conflito pode ser temporário. Pausa apenas após três respostas iguais,
// enquanto 5xx comuns continuam com backoff e sem descarte.
await lib.reenfileirarEvidenciaPendente(grandeEscopo,grande.operacaoId);
let status=409;
globalThis.fetch=async(url,op={})=>!op.method||op.method==="GET"
    ? Response.json({success:true,auditoria:servidorGrande})
    : Response.json({success:false,message:"Conflito simulado"},{status});
for(let i=1;i<=3;i++){
    await lib.sincronizarRespostas(grandeEscopo,()=>{});
    const e=(await lib.lerRegistroOffline(grandeEscopo)).evidencias[0];
    assert.equal(e.repeticoesHttp,i);assert.equal(!!e.bloqueioEnvio,i===3);
    if(i<3)await lib.atualizarRegistroOffline(grandeEscopo,r=>({...r,evidencias:r.evidencias.map(f=>({...f,proximaTentativaEm:0}))}));
}
await lib.reenfileirarEvidenciaPendente(grandeEscopo,grande.operacaoId);
status=500;
for(let i=0;i<4;i++){
    await lib.sincronizarRespostas(grandeEscopo,()=>{});
    assert.equal((await lib.lerRegistroOffline(grandeEscopo)).evidencias[0].bloqueioEnvio,undefined);
    await lib.atualizarRegistroOffline(grandeEscopo,r=>({...r,evidencias:r.evidencias.map(f=>({...f,proximaTentativaEm:0}))}));
}
console.log("PASS: 409 repetido três vezes exige ação; HTTP 500 continua tentativas progressivas sem perder o arquivo.");

// Antes de confirmar a transação, a captura não entra nos contadores da fila.
const escopoCaptura={usuarioId:"u",auditoriaId:"captura",versaoId:"v"};
await lib.guardarSnapshotOffline(escopoCaptura,snapshot);
const original=new Blob(["foto original"],{type:"image/jpeg"});
const bytesOriginais=await original.arrayBuffer();
let leituraFalha=true, liberarSeletor=0, copias=0;
original.arrayBuffer=async()=>{if(leituraFalha)throw Error("Simulação: seletor indisponível");return bytesOriginais.slice(0);};
const idCaptura=lib.reservarCapturaTemporaria(escopoCaptura,{itemId:"i0",tipo:"adicionar",arquivo:original,nomeArquivo:"foto.jpg"},{liberarSeletor:()=>liberarSeletor++,solicitarCopia:()=>{copias++;throw Error("Download simulado indisponível");}});
assert.equal(lib.capturasDoEscopo(escopoCaptura).length,1);
assert(lib.possuiCapturaTemporaria("u"));
assert(!lib.possuiCapturaTemporaria("outro"));
assert.equal((await lib.lerRegistroOffline(escopoCaptura)).evidencias.length,0);
const saida=new Event("beforeunload",{cancelable:true});
window.dispatchEvent(saida);
assert(saida.defaultPrevented);
const tentativa=lib.gravarCapturaTemporaria(idCaptura);
assert.equal(lib.descartarCapturaTemporaria(idCaptura),false);
assert.equal(await lib.gravarCapturaTemporaria(idCaptura),false);
assert.equal(await tentativa,false);
assert.equal(liberarSeletor,0);
assert.equal(lib.capturasDoEscopo(escopoCaptura)[0].arquivo,original);
assert.equal(lib.capturasDoEscopo(escopoCaptura)[0].estado,"falha");
leituraFalha=false;
corromperProximaGravacao=true;
assert.equal(await lib.gravarCapturaTemporaria(idCaptura),false);
const recuperavel=lib.capturasDoEscopo(escopoCaptura)[0];
assert(recuperavel.copiaIndependente);
assert.notEqual(recuperavel.arquivo,original);
assert.deepEqual(await recuperavel.arquivo.arrayBuffer(),bytesOriginais);
assert.equal(liberarSeletor,1);
assert.equal((await lib.lerRegistroOffline(escopoCaptura)).evidencias.length,0);
assert.equal(await lib.gravarCapturaTemporaria(idCaptura),true);
assert.equal(lib.capturasDoEscopo(escopoCaptura).length,0);
assert.equal(liberarSeletor,1);
assert.equal(copias,2);
const persisted=(await lib.lerRegistroOffline(escopoCaptura)).evidencias[0];
assert.equal(persisted.operacaoId,idCaptura);
assert.equal(persisted.tentativas??0,0);
assert.deepEqual(await (await lib.lerArquivoEvidencia(escopoCaptura,persisted)).arrayBuffer(),bytesOriginais);
await lib.registrarEvidenciaPendente(escopoCaptura,{itemId:"i0",tipo:"adicionar",arquivo:recuperavel.arquivo,nomeArquivo:"foto.jpg"},[],idCaptura);
assert.equal((await lib.lerRegistroOffline(escopoCaptura)).evidencias.length,1);
await assert.rejects(lib.registrarEvidenciaPendente(escopoCaptura,{itemId:"i0",tipo:"adicionar",arquivo:new Blob(["diferente"],{type:"image/jpeg"}),nomeArquivo:"foto.jpg"},[],idCaptura));
const invalida=lib.reservarCapturaTemporaria(escopoCaptura,{itemId:"i0",tipo:"adicionar",arquivo:new Blob(["x"],{type:"text/plain"}),nomeArquivo:"x.txt"},{liberarSeletor:()=>liberarSeletor++});
assert.equal(await lib.gravarCapturaTemporaria(invalida),false);
assert.equal(lib.capturasDoEscopo(escopoCaptura).length,1);
assert.equal(lib.descartarCapturaTemporaria(invalida),true);
assert.equal(liberarSeletor,2);
const saidaDepois=new Event("beforeunload",{cancelable:true});
window.dispatchEvent(saidaDepois);
assert(!saidaDepois.defaultPrevented);
console.log("PASS: falha do seletor e gravação corrompida preservam captura em memória; repetição usa o mesmo ID; descarte explícito e proteção de saída.");

// Simula o relógio avançando enquanto timers e callbacks estão suspensos.
const doc=new EventTarget();
doc.hidden=false; doc.visibilityState="visible";
globalThis.document=doc;
const agoraReal=Date.now;
let salto=0;
Date.now=()=>agoraReal()+salto;
const esperarAte=async teste=>{
    for(let t=0;t<100&&!teste();t++)await new Promise(resolve=>setImmediate(resolve));
    assert(teste(),"O evento simulado não foi alcançado");
};
try {
    let retomadas=0;
    const remover=lib.observarRetomadaV2(()=>retomadas++);
    doc.hidden=true;doc.visibilityState="hidden";
    window.dispatchEvent(new Event("focus"));
    doc.dispatchEvent(new Event("visibilitychange"));
    assert.equal(retomadas,0);
    doc.hidden=false;doc.visibilityState="visible";
    window.dispatchEvent(new Event("pageshow"));
    window.dispatchEvent(new Event("focus"));
    doc.dispatchEvent(new Event("visibilitychange"));
    assert.equal(retomadas,3);
    remover();
    window.dispatchEvent(new Event("focus"));
    assert.equal(retomadas,3);

    // Fetch que não respeita abort: a espera local deve terminar de qualquer forma.
    let sinal, resolverFetch, chamadas=0;
    globalThis.fetch=(_url,op)=>{sinal=op.signal;chamadas++;return new Promise(resolve=>resolverFetch=resolve);};
    const envio=lib.fetchOffline("/teste-retorno",{},40000);
    const verificacaoEnvio=assert.rejects(envio,e=>e instanceof lib.TimeoutEnvioV2&&e.limiteMs===40000);
    await esperarAte(()=>!!sinal);
    salto+=20000;
    window.dispatchEvent(new Event("focus"));
    assert(!sinal.aborted);
    doc.hidden=true;doc.visibilityState="hidden";
    salto+=22000;
    window.dispatchEvent(new Event("focus"));
    assert(!sinal.aborted);
    doc.hidden=false;doc.visibilityState="visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    await verificacaoEnvio;
    assert(sinal.aborted);
    resolverFetch(Response.json({success:true}));
    assert.equal(chamadas,1);

    // Leitura interrompida não perde dados; permite nova leitura válida.
    segurarProximaRequisicao=true;requisicaoSuspensa=false;
    const leitura=lib.lerRegistroOffline(escopoCaptura);
    const verificarLeitura=assert.rejects(leitura,/Tempo limite de leitura/);
    await esperarAte(()=>requisicaoSuspensa);
    salto+=16000;
    window.dispatchEvent(new Event("pageshow"));
    await verificarLeitura;
    assert.equal((await lib.lerRegistroOffline(escopoCaptura)).evidencias[0].operacaoId,idCaptura);

    // Uma transação de escrita sem término é abortada de verdade,
    // e a falha é devolvida somente depois do evento de rollback.
    segurarProximaRequisicao=true;requisicaoSuspensa=false;
    const gravacao=lib.atualizarRegistroOffline(escopoCaptura,r=>({...r,snapshot:{teste:"não deve gravar"}}));
    const verificarGravacao=assert.rejects(gravacao,/Gravação local demorada/);
    await esperarAte(()=>requisicaoSuspensa);
    salto+=16000;
    window.dispatchEvent(new Event("focus"));
    await verificarGravacao;
    assert.equal((await lib.lerRegistroOffline(escopoCaptura)).evidencias[0].operacaoId,idCaptura);

    // O commit já ocorreu, mas o callback oncomplete ficou suspenso.
    // Nem timeout nem retorno à página podem declarar falha ou duplicar.
    liberarNotificacao=undefined;segurarProximaNotificacao=true;
    let terminou=false;
    const confirmacao=lib.atualizarRegistroOffline(escopoCaptura,r=>({...r,snapshot})).then(r=>{terminou=true;return r;});
    await esperarAte(()=>!!liberarNotificacao);
    salto+=16000;
    window.dispatchEvent(new Event("focus"));
    await Promise.resolve();
    assert(!terminou);
    liberarNotificacao();
    await confirmacao;
    assert(terminou);
    assert.equal((await lib.lerRegistroOffline(escopoCaptura)).evidencias[0].operacaoId,idCaptura);

    // Se outra aba segura o lock V1/V2, um ciclo automático não fica
    // aguardando indefinidamente nem entra no bloco protegido.
    const lock="quality:envio:"+JSON.stringify([escopoCaptura.usuarioId,escopoCaptura.auditoriaId,escopoCaptura.versaoId]);
    locks.add(lock);
    await assert.rejects(lib.sincronizarRespostas(escopoCaptura,()=>{}),/Fila de envio ocupada/);
    assert(locks.has(lock));
    assert.equal(chamadas,1);
    locks.delete(lock);
} finally { Date.now=agoraReal; }
console.log("PASS: retomada após suspensão; prazo original sem reinício; fetch que ignora abort; leitura recuperada; rollback real e confirmação tardia; lock de outra aba respeitado.");

// Resultado escolhido antes da observação: é durável, mas não é enviável.
const escopoRascunho={usuarioId:"u",auditoriaId:"rascunho",versaoId:"v"};
const servidorRascunho={...structuredClone(snapshot),id:"rascunho",usuario_id:"u",versao:{id:"v",status:"ABERTA"},pode_responder:true};
servidorRascunho.setores[0].secoes[0].itens[0].resposta=null;
await lib.guardarSnapshotOffline(escopoRascunho,servidorRascunho);
await lib.registrarRespostaPendente(escopoRascunho,{itemId:"i0",auditoriaSetorId:"s",resultado:"NAO_CONFORME",observacao:""});
const fotoRascunho=await lib.registrarEvidenciaPendente(escopoRascunho,{itemId:"i0",tipo:"adicionar",arquivo:new Blob(["rascunho"],{type:"image/jpeg"})});
lib=await carregar();
let registroRascunho=await lib.lerRegistroOffline(escopoRascunho);
assert.equal(Object.values(registroRascunho.respostas)[0].resultado,"NAO_CONFORME");
assert.equal(Object.values(registroRascunho.respostas)[0].observacao,"");
assert.deepEqual(lib.respostasProntas(registroRascunho,Date.now()),[]);
assert.equal(lib.fotoPronta(registroRascunho,Date.now()),undefined);
assert.equal(lib.proximaAcaoEm(registroRascunho,Date.now()),null);
assert.equal(await (await lib.lerArquivoEvidencia(escopoRascunho,registroRascunho.evidencias[0])).text(),"rascunho");
let enviadasRascunho=[];
globalThis.fetch=async(url,op={})=>{
    if(!op.method||op.method==="GET")return Response.json({success:true,auditoria:structuredClone(servidorRascunho)});
    if(url.endsWith("/respostas")){
        const r=JSON.parse(op.body);
        enviadasRascunho.push(r.checklistItemId);
        if(r.resultado==="CONFORME"&&r.checklistItemId==="i0"&&!r.evidenciasAutorizadas.includes("outra-foto")){
            return Response.json({success:false,codigo:"EVIDENCIAS_NAO_AUTORIZADAS"},{status:409});
        }
        const it=servidorRascunho.setores[0].secoes[0].itens.find(i=>i.id===r.checklistItemId);
        it.resposta={id:"r"+r.checklistItemId.slice(1),resultado:r.resultado,observacao:r.observacao,evidencias:it.resposta?.evidencias??[]};
        return Response.json({success:true,resposta:{id:it.resposta.id,...r}});
    }
    const id=op.body.get("operacaoId"),respostaId=op.body.get("respostaId");
    enviadasRascunho.push("foto:"+id);
    const it=servidorRascunho.setores[0].secoes[0].itens.find(i=>i.resposta?.id===respostaId);
    it.resposta.evidencias.push({id,ordem:1});
    return Response.json({success:true,evidencia:{id,respostaId,ordem:1}});
};
await lib.registrarRespostaPendente(escopoRascunho,{itemId:"i1",auditoriaSetorId:"s",resultado:"CONFORME",observacao:""});
await lib.sincronizarRespostas(escopoRascunho,()=>{});
assert.deepEqual(enviadasRascunho,["i1"]);
await lib.registrarRespostaPendente(escopoRascunho,{itemId:"i0",auditoriaSetorId:"s",resultado:"NAO_CONFORME",observacao:"Observação preenchida"});
await lib.sincronizarRespostas(escopoRascunho,()=>{});
assert.deepEqual(enviadasRascunho,["i1","i0","foto:"+fotoRascunho.operacaoId]);
assert.equal((await lib.lerRegistroOffline(escopoRascunho)).evidencias.length,0);
console.log("PASS: rascunho e fotografia sobrevivem à reinicialização simulada; outro item avança; preencher observação libera resposta e foto.");

// Conflito de descarte fica pausado até nova confirmação, sem insistência.
await lib.registrarRespostaPendente(escopoRascunho,{itemId:"i0",auditoriaSetorId:"s",resultado:"CONFORME",observacao:""},new Set([fotoRascunho.operacaoId]));
await lib.sincronizarRespostas(escopoRascunho,()=>{});
registroRascunho=await lib.lerRegistroOffline(escopoRascunho);
assert(Object.values(registroRascunho.respostas)[0].bloqueioEnvio);
assert.equal(lib.proximaAcaoEm(registroRascunho,Date.now()),null);
assert.deepEqual(Object.values(registroRascunho.respostas)[0].evidenciasAutorizadas,[fotoRascunho.operacaoId]);
await lib.registrarRespostaPendente(escopoRascunho,{itemId:"i0",auditoriaSetorId:"s",resultado:"CONFORME",observacao:""},new Set([fotoRascunho.operacaoId,"outra-foto"]));
assert.equal(lib.respostasProntas(await lib.lerRegistroOffline(escopoRascunho),Date.now()).length,1);
await lib.sincronizarRespostas(escopoRascunho,()=>{});
assert.equal(Object.keys((await lib.lerRegistroOffline(escopoRascunho)).respostas).length,0);
console.log("PASS: conflito de descarte pausa apenas a resposta; nova confirmação inclui IDs e permite prosseguir.");

// Simula o codec do navegador: tenta qualidade alta primeiro, reduz
// dimensões apenas se necessário e rejeita cópias que não decodificam.
const ImageAnterior=globalThis.Image;
const documentAnterior=globalThis.document;
const criarURLAnterior=URL.createObjectURL;
const revogarURLAnterior=URL.revokeObjectURL;
const urlsSimuladas=new Map();
let sequenciaURL=0;
let chamadasCodec=[];
let rejeitarDecodificacao=false;
let falharCodec=false;
URL.createObjectURL=blob=>{const url="blob:simulado-"+ ++sequenciaURL;urlsSimuladas.set(url,blob);return url;};
URL.revokeObjectURL=url=>urlsSimuladas.delete(url);
globalThis.Image=class{
    naturalWidth=4000;
    naturalHeight=3000;
    set src(url){queueMicrotask(()=>{if(rejeitarDecodificacao||!urlsSimuladas.has(url))this.onerror?.();else this.onload?.();});}
    removeAttribute(){}
};
globalThis.document={createElement:()=>({
    width:0,height:0,getContext:()=>({fillRect(){},drawImage(){}}),
    toBlob(callback,tipo,qualidade){
        chamadasCodec.push({w:this.width,h:this.height,qualidade});
        const tamanho=this.width===4000?4_500_000:3_500_000;
        queueMicrotask(()=>callback(falharCodec?null:new Blob([new Uint8Array(tamanho)],{type:tipo})));
    }
})};
try {
    const resultado=await lib.compactarFotoV2(originalGrande);
    assert.equal(resultado.size,3_500_000);
    assert.equal(resultado.type,"image/jpeg");
    assert.deepEqual(chamadasCodec.slice(0,5).map(c=>c.qualidade),[0.94,0.88,0.80,0.72,0.64]);
    assert.equal(chamadasCodec[5].qualidade,0.94);
    assert(chamadasCodec[5].w<chamadasCodec[0].w);
    assert.equal(urlsSimuladas.size,0);
    rejeitarDecodificacao=true;
    await assert.rejects(lib.compactarFotoV2(originalGrande),/decodificar/);
    rejeitarDecodificacao=false;falharCodec=true;
    await assert.rejects(lib.compactarFotoV2(originalGrande),/compactar/);
    assert.equal(urlsSimuladas.size,0);
    console.log("PASS: política de compactação sem rede (codec simulado), qualidade prioritária, redução de resolução, falha de decodificação/codec e liberação dos URLs.");
} finally {
    globalThis.Image=ImageAnterior;
    globalThis.document=documentAnterior;
    URL.createObjectURL=criarURLAnterior;
    URL.revokeObjectURL=revogarURLAnterior;
}

// Revisão dirigida: confirmação é persistida no registro V2, sem mudar
// identificadores, contadores ou o fluxo de envio. Nova alteração revoga apenas
// a confirmação do item alterado.
const escopoRevisao={usuarioId:"u",auditoriaId:"revisao-direcionada",versaoId:"v"};
ls.set("quality:offline:usuario","u");
const itemRev0={auditoriaSetorId:"s",checklistItemId:"i0"};
const itemRev1={auditoriaSetorId:"s",checklistItemId:"i1"};
const rev={id:"rodada-a",itens:[itemRev0,itemRev1]};
await lib.guardarSnapshotOffline(escopoRevisao,{...structuredClone(snapshot),versao:{id:"v",status:"EM_CORRECAO",revisao_direcionada:rev}});
await lib.atualizarRegistroOffline(escopoRevisao,r=>({...r,confirmacoesRevisao:rev}));
lib=await carregar();
assert.deepEqual((await lib.lerRegistroOffline(escopoRevisao)).confirmacoesRevisao,rev);
await lib.registrarRespostaPendente(escopoRevisao,{itemId:"i0",auditoriaSetorId:"s",resultado:"NAO_CONFORME",observacao:"Nova revisão"});
assert.deepEqual((await lib.lerRegistroOffline(escopoRevisao)).confirmacoesRevisao,{id:rev.id,itens:[itemRev1]});
await lib.registrarEvidenciaPendente(escopoRevisao,{itemId:"i1",tipo:"adicionar",arquivo:new Blob(["foto da revisão"],{type:"image/jpeg"})});
assert.deepEqual((await lib.lerRegistroOffline(escopoRevisao)).confirmacoesRevisao,{id:rev.id,itens:[]});
assert.equal((await lib.lerRegistroOffline(escopoRevisao)).evidencias.length,1);
console.log("PASS: confirmações de revisão persistem após reabertura simulada, resposta e fotografia revogam apenas o item alterado.");
const v1bundle=await build({stdin:{contents:`
    export * from './src/lib/offline/registro-auditoria';
    export * from './src/lib/offline/respostas-pendentes';
    export * from './src/lib/offline/evidencias-pendentes';`,
    resolveDir:process.cwd(),sourcefile:"test-revisao-v1.ts"},tsconfig:"tsconfig.json",bundle:true,platform:"node",format:"cjs",write:false});
const carregarV1=()=>{const m={exports:{}};new Function("module","exports","require",v1bundle.outputFiles[0].text)(m,m.exports,require);return m.exports;};
let libV1=carregarV1();
await libV1.guardarSnapshotOffline(escopoRevisao,{...structuredClone(snapshot),versao:{id:"v",status:"EM_CORRECAO",revisao_direcionada:rev}});
await libV1.atualizarRegistroOffline(escopoRevisao,r=>({...r,confirmacoesRevisao:rev}));
libV1=carregarV1();
assert.deepEqual((await libV1.lerRegistroOffline(escopoRevisao)).confirmacoesRevisao,rev);
await libV1.registrarRespostaPendente(escopoRevisao,{itemId:"i0",auditoriaSetorId:"s",resultado:"NAO_CONFORME",observacao:"Nova revisão V1"});
assert.deepEqual((await libV1.lerRegistroOffline(escopoRevisao)).confirmacoesRevisao,{id:rev.id,itens:[itemRev1]});
await libV1.registrarEvidenciaPendente(escopoRevisao,{itemId:"i1",tipo:"adicionar",arquivo:new Blob(["foto V1"],{type:"image/jpeg"})});
assert.deepEqual((await libV1.lerRegistroOffline(escopoRevisao)).confirmacoesRevisao,{id:rev.id,itens:[]});
assert.equal((await lib.lerRegistroOffline(escopoRevisao)).evidencias.length,1);
console.log("PASS: confirmação e invalidação também persistem na V1, sem mesclar as filas dos motores.");
