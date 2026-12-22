// Testa a projeção de progresso real e as interações do painel, sem rede.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const entradaBase = {
    idsConfirmados: Array.from({length:17},(_,i)=>"e"+i),
    fotosLocais: ["a","b","c"].map(operacaoId=>({operacaoId,tipo:"adicionar"})),
    capturas:[], disponivel:true, verificando:false, online:true,
    respostasPendentes:0, operacoesFotoPendentes:3,
    respostasNaoGravadasAdicionais:0, atencao:false, enviando:true,
};
const stubs = {
    "react": "export const useState=v=>globalThis.menuEstado(v); export const useRef=()=>({current:globalThis.regiao}); export const useId=()=> 'painel-teste'; export const useEffect=(fn)=>globalThis.efeitos.push(fn);",
    "react/jsx-runtime":"export const jsx=(type,props)=>({type,props}); export const jsxs=jsx;",
};
const plugin = {name:"painel",setup(b){
    b.onResolve({filter:/.*/},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:"stub"}:null);
    b.onLoad({filter:/.*/,namespace:"stub"},a=>({contents:stubs[a.path],loader:"js"}));
}};
const bundle=await build({
    stdin:{contents:`export {resumirSincronizacaoV2} from "./src/app/auditorias-alternativo/_motor/resumo-sincronizacao-v2";
    export {default as Painel} from "./src/app/auditorias-alternativo/_motor/PainelSincronizacaoFlutuanteV2";`,resolveDir:process.cwd(),loader:"tsx"},
    bundle:true,write:false,platform:"node",format:"cjs",jsx:"automatic",plugins:[plugin],
});
const mod={exports:{}};
new Function("module","exports","require",bundle.outputFiles[0].text)(mod,mod.exports,require);
const {resumirSincronizacaoV2:resumir,Painel}=mod.exports;
const r=resumir(entradaBase);
assert.deepEqual(r,{estado:"pendente",rotulo:"Enviando fotos",pendencias:3,confirmadas:17,totalFotos:20,percentual:85});
const confirmado=resumir({...entradaBase,idsConfirmados:[...entradaBase.idsConfirmados,"nova"],fotosLocais:entradaBase.fotosLocais.slice(1),operacoesFotoPendentes:2});
assert.equal(confirmado.confirmadas,18);
assert.equal(confirmado.totalFotos,20);
assert.equal(confirmado.percentual,90);
assert.equal(confirmado.pendencias,2);
const confirmacaoPerdida=resumir({...entradaBase,idsConfirmados:[...entradaBase.idsConfirmados,"a"]});
assert.equal(confirmacaoPerdida.confirmadas,17);
assert.equal(confirmacaoPerdida.totalFotos,20);
assert.equal(confirmacaoPerdida.pendencias,3);
const substituicao=resumir({...entradaBase,fotosLocais:[{operacaoId:"x",tipo:"substituir",evidenciaId:"e0"}],operacoesFotoPendentes:1});
assert.equal(substituicao.confirmadas,16);
assert.equal(substituicao.totalFotos,17);
assert.equal(substituicao.pendencias,1);
const cancelada=resumir({...entradaBase,fotosLocais:[],operacoesFotoPendentes:0});
assert.equal(cancelada.totalFotos,17);
assert.equal(cancelada.percentual,100);
assert.equal(cancelada.estado,"concluido");
const captura={operacaoId:"d",tipo:"adicionar"};
const nova=resumir({...entradaBase,capturas:[captura]});
assert.equal(nova.totalFotos,21);
assert.equal(nova.pendencias,4);
assert.equal(nova.rotulo,"Gravando no celular");
const duplicada=resumir({...entradaBase,capturas:[entradaBase.fotosLocais[0]]});
assert.equal(duplicada.totalFotos,20);
assert.equal(duplicada.pendencias,3);
const semFotos=resumir({...entradaBase,idsConfirmados:[],fotosLocais:[],operacoesFotoPendentes:0});
assert.equal(semFotos.percentual,0);
assert.equal(semFotos.totalFotos,0);
assert.equal(semFotos.estado,"concluido");
const desconhecido=resumir({...entradaBase,disponivel:false,verificando:true});
assert.equal(desconhecido.pendencias,null);
assert.equal(desconhecido.percentual,null);
assert.equal(desconhecido.estado,"conferindo");
assert.equal(resumir({...entradaBase,disponivel:false}).estado,"atencao");
assert.equal(resumir({...entradaBase,online:false}).estado,"offline");
assert.equal(resumir({...entradaBase,online:false,atencao:true}).estado,"atencao");
assert.equal(resumir({...entradaBase,respostasPendentes:2,respostasNaoGravadasAdicionais:1}).pendencias,6);
console.log("PASS: progresso confirmado, substituição sem dupla contagem, cancelamento, novas capturas, deduplicação, estados de rede e fila desconhecida.");

let aberto=false, area=null, chamada=0;
globalThis.efeitos=[];
globalThis.regiao={contains:()=>false};
globalThis.menuEstado=()=>chamada++===0?[aberto,v=>{aberto=typeof v==="function"?v(aberto):v;}]:[area,v=>{area=typeof v==="function"?v(area):v;}];
function render(resumo=r){chamada=0;globalThis.efeitos=[];return Painel({resumo,children:"Avisos originais"});}
let arvore=render();
assert.match(arvore.props.className,/\bfixed\b/);
assert.match(arvore.props.className,/\bflex-col\b/);
assert.equal(arvore.props.children[0],false);
const abrir=arvore.props.children[1];
assert.equal(abrir.props["aria-expanded"],false);
assert.match(abrir.props["aria-label"],/3 pendências/);
abrir.props.onClick();
arvore=render();
assert.equal(aberto,true);
assert.equal(arvore.props.children[1].props["aria-expanded"],true);
const painel=arvore.props.children[0];
assert.equal(painel.props.id,"painel-teste");
assert.equal(painel.props.children[0].props.children[1].props["aria-label"],"Fechar painel de sincronização");
function encontrar(no,pred){
    if(!no||typeof no!=="object")return;
    if(pred(no))return no;
    const filhos=no.props?.children;
    for(const f of Array.isArray(filhos)?filhos:[filhos]){const a=encontrar(f,pred);if(a)return a;}
}
const progresso=encontrar(painel,x=>x.props?.role==="progressbar");
assert.equal(progresso.props["aria-valuemax"],20);
assert.equal(progresso.props["aria-valuenow"],17);
assert.equal(progresso.props.children.props.style.width,"85%");
const viewport=Object.assign(new EventTarget(),{height:667,offsetTop:0});
globalThis.window=Object.assign(new EventTarget(),{innerHeight:667,visualViewport:viewport});
globalThis.document=Object.assign(new EventTarget(),{querySelector:()=>({getBoundingClientRect:()=>({bottom:80})})});
const removerArea=efeitos[0]();
const removerFechamento=efeitos[1]();
assert.deepEqual(area,{inferior:0,altura:483,estreita:false});
viewport.height=290;
viewport.dispatchEvent(new Event("resize"));
assert.deepEqual(area,{inferior:377,altura:106,estreita:true});
arvore=render();
assert.match(arvore.props.style.bottom,/377px/);
assert.match(arvore.props.children[1].props.className,/h-12 w-12/);
assert.equal(arvore.props.children[0].props.style.maxHeight,"106px");
arvore.props.children[0].props.children[0].props.children[1].props.onClick();
assert.equal(aberto,false);
assert.equal(render().props.children[0],false);
removerArea();removerFechamento();
viewport.height=667;
viewport.dispatchEvent(new Event("resize"));
assert.equal(area.inferior,377);
console.log("PASS: botão fixo, abre/fecha sem navegar, barra acessível, limite de altura com teclado, limpeza dos listeners.");
