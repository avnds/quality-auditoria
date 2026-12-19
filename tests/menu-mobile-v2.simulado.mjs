// Menu real com hooks e área visual simulados, sem acesso ao banco ou à rede.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const stubs = {
    "react": "export const useState=v=>[v===false?globalThis.menuAberto:v,()=>{}]; export const useRef=()=>({current:globalThis.menuPainel}); export const useLayoutEffect=fn=>{globalThis.menuLimpar=fn()};",
    "react/jsx-runtime": "export const jsx=(type,props)=>({type,props}); export const jsxs=jsx;",
    "next/link": "export default function Link(){}",
    "next/navigation": "export const usePathname=()=>'/auditorias-alternativo';",
    "@/lib/auditorias/copia-foto-camera": "export const lerPreferenciaCopiaFoto=()=>null; export const guardarPreferenciaCopiaFoto=()=>{};",
    "@/lib/auditorias-v2/copia-foto-camera": "export const lerPreferenciaCopiaFoto=()=>null; export const guardarPreferenciaCopiaFoto=()=>{};",
};
const plugin = { name: "menu-mobile", setup(b) {
    b.onResolve({filter:/.*/}, a => Object.hasOwn(stubs,a.path) ? {path:a.path,namespace:"stub"} : null);
    b.onLoad({filter:/.*/,namespace:"stub"}, a => ({contents:stubs[a.path],loader:"js"}));
}};
const bundle = await build({
    entryPoints:["src/app/auditorias-alternativo/_motor/menu/GlobalMenuMobileV2.tsx"],
    bundle:true, write:false, platform:"node", format:"cjs", jsx:"automatic", plugins:[plugin],
});
const mod = {exports:{}};
new Function("module","exports","require",bundle.outputFiles[0].text)(mod,mod.exports,require);
const viewport = Object.assign(new EventTarget(),{height:667,offsetTop:0});
globalThis.window = Object.assign(new EventTarget(),{visualViewport:viewport,innerHeight:667});
const cabecalho = {};
let topo=92, redimensionarCabecalho, desconexoes=0;
globalThis.ResizeObserver = class {
    constructor(fn){redimensionarCabecalho=fn;}
    observe(el){assert.equal(el,cabecalho);}
    disconnect(){desconexoes++;}
};
globalThis.menuPainel = {
    style:{},
    closest:seletor=>seletor==="header"?cabecalho:null,
    getBoundingClientRect:()=>({top:topo}),
};
const props={itens:[{nome:"Usuários",href:"/usuarios"}],usuarioCopiaFotoId:"u"};
globalThis.menuAberto=false;
mod.exports.default(props);
assert.equal(menuPainel.style.maxHeight,undefined);
assert.equal(menuLimpar,undefined);
globalThis.menuAberto=true;
const render=mod.exports.default(props);
const painel=render.props.children[1];
assert.match(painel.props.className,/\boverflow-y-auto\b/);
assert.match(painel.props.className,/\boverscroll-y-contain\b/);
assert.match(painel.props.className,/\btouch-pan-y\b/);
assert.equal(menuPainel.style.maxHeight,"575px");
viewport.height=500;
viewport.dispatchEvent(new Event("resize"));
assert.equal(menuPainel.style.maxHeight,"408px");
viewport.offsetTop=20;
viewport.dispatchEvent(new Event("scroll"));
assert.equal(menuPainel.style.maxHeight,"428px");
topo=140;
redimensionarCabecalho();
assert.equal(menuPainel.style.maxHeight,"380px");
viewport.height=355;
window.dispatchEvent(new Event("resize"));
assert.equal(menuPainel.style.maxHeight,"235px");
topo=400;
window.dispatchEvent(new Event("scroll"));
assert.equal(menuPainel.style.maxHeight,"0px");
menuLimpar();
assert.equal(desconexoes,1);
viewport.height=800;
viewport.dispatchEvent(new Event("resize"));
window.dispatchEvent(new Event("resize"));
assert.equal(menuPainel.style.maxHeight,"0px");
window.visualViewport=undefined;
window.innerHeight=375;
topo=80;
mod.exports.default(props);
assert.equal(menuPainel.style.maxHeight,"295px");
menuLimpar();
console.log("PASS: rolagem interna, altura visual variável, cabeçalho redimensionado, rotação, fallback sem visualViewport e remoção dos listeners simulados.");
