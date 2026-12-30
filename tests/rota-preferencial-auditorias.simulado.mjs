// Testa o direcionamento com autorização real e dados simulados, sem Turso.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { createClient } from "@libsql/client";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const sqlite = createClient({ url: "file::memory:" });
await sqlite.execute("CREATE TABLE usuarios (id TEXT PRIMARY KEY, perfil TEXT, ativo INTEGER, motor_v2_liberado INTEGER)");
await sqlite.execute("CREATE TABLE usuario_permissao (usuario_id TEXT, permissao_id TEXT)");
for (const [id, perfil, ativo, flag] of [
    ["master", "MASTER", 1, 0], ["supervisora", "SUPERVISORA", 1, 0],
    ["liberada", "CONSULTOR", 1, 1], ["original", "CONSULTOR", 1, 0],
    ["semFlag", "CONSULTOR", 1, null], ["inativa", "CONSULTOR", 0, 1],
    ["semPermissao", "CONSULTOR", 1, 1],
]) {
    await sqlite.execute({ sql: "INSERT INTO usuarios VALUES (?,?,?,?)", args: [id, perfil, ativo, flag] });
    if (id !== "semPermissao") await sqlite.execute({ sql: "INSERT INTO usuario_permissao VALUES (?,?)", args: [id, "auditorias.visualizar"] });
}
let usuarioId = null;
let falhaAutorizacao = false;
const status = ["ENVIADA", "EM_CORRECAO", "ABERTA", "FINALIZADA", "DEVOLVIDA"];
globalThis.rotaTesteUsuario = async () => {
    if (!usuarioId) return null;
    const row = (await sqlite.execute({ sql: "SELECT * FROM usuarios WHERE id = ?", args: [usuarioId] })).rows[0];
    return row ? { ...row, nome: usuarioId } : null;
};
globalThis.rotaTestePermissao = async (id, perm) => {
    const usuario = (await sqlite.execute({ sql: "SELECT * FROM usuarios WHERE id = ?", args: [id] })).rows[0];
    if (!usuario || usuario.ativo !== 1) return false;
    if (perm === "auditorias.iniciar") return usuario.perfil === "CONSULTOR" && id !== "semPermissao";
    if (perm !== "auditorias.visualizar") return false;
    return usuario.perfil === "MASTER" || (await sqlite.execute({ sql: "SELECT 1 FROM usuario_permissao WHERE usuario_id = ? AND permissao_id = ?", args: [id, perm] })).rows.length > 0;
};
globalThis.rotaTesteDb = { execute: async (comando) => {
    const sql = typeof comando === "string" ? comando : comando.sql;
    if (sql.includes("motor_v2_liberado")) {
        if (falhaAutorizacao) throw Error("Falha simulada de autorização");
        return sqlite.execute(comando);
    }
    if (sql.includes("GROUP BY av.status")) return { rows: status.map(s => ({ status: s, total: 5 })) };
    if (sql.includes("av.motivo_devolucao")) return { rows: status.map(s => ({
        id: "teste-" + s, status: s, cliente_nome: "Cliente", loja_nome: "Loja", auditor_nome: "Auditor",
        versao_numero: 1, criada_em: "2026-12-29T12:00:00Z", motivo_devolucao: null,
    })) };
    if (sql.includes("COUNT(*)")) return { rows: [{ total: 1 }] };
    throw Error("Consulta não prevista: " + sql);
} };
const stubs = {
    "@/lib/db": "export default globalThis.rotaTesteDb;",
    "@/lib/auth/current-user": "export const getCurrentUser = () => globalThis.rotaTesteUsuario();",
    "@/lib/auth/authorization": "export const temPermissao = (...args) => globalThis.rotaTestePermissao(...args);",
    "@/app/api/documentos/alertas/route": "export async function GET(){throw Error('Consulta não prevista')}",
    "next/navigation": "export function redirect(destino){throw Error('REDIRECT:'+destino)}",
    "next/link": "import {createElement} from 'react'; export default function Link(props){return createElement('a',props)}",
};
const plugin = { name: "rota-preferencial", setup(b) {
    b.onResolve({ filter: /.*/ }, a => Object.hasOwn(stubs, a.path) ? { path: a.path, namespace: "stub" } : null);
    b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: stubs[a.path], loader: "js" }));
} };
async function carregar(entry) {
    const r = await build({ entryPoints: [entry], bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "react/jsx-runtime"], plugins: [plugin] });
    const mod = { exports: {} };
    new Function("module", "exports", "require", r.outputFiles[0].text)(mod, mod.exports, require);
    return mod.exports;
}
const { resolverRotaPreferencialAuditorias: resolver } = await carregar("src/lib/auditorias-v2/rota-preferencial.ts");
const { default: Home } = await carregar("src/app/page.tsx");
const { default: Entrada } = await carregar("src/app/auditorias-preferencial/page.tsx");
const { default: Relatorios } = await carregar("src/app/relatorios/page.tsx");

const v1 = "/auditorias", v2 = "/auditorias-alternativo";
async function verificar(id, rota, quantidade, nova, individual) {
    usuarioId = id;
    assert.equal(await resolver(), rota);
    await assert.rejects(Entrada(), { message: "REDIRECT:" + rota });
    await assert.rejects(Relatorios(), { message: "REDIRECT:" + rota });
    const html = renderToStaticMarkup(await Home());
    const links = [...html.matchAll(/href="(\/auditorias(?:-alternativo)?(?:\/[^"]*)?)"/g)].map(m => m[1]);
    assert.equal(links.length, quantidade, id + ": quantidade de links");
    assert(links.every(link => link === rota || link.startsWith(rota + "/")), id + ": todos os atalhos devem usar o mesmo motor");
    if (nova) assert(links.includes(rota + "/nova"));
    if (individual) assert(links.includes(rota + "/teste-EM_CORRECAO"));
}
await verificar("master", v2, 5, false, false);
await verificar("supervisora", v2, 8, false, true);
await verificar("liberada", v2, 13, true, true);
await verificar("original", v1, 13, true, true);
await verificar("semFlag", v1, 13, true, true);
await sqlite.execute("UPDATE usuarios SET motor_v2_liberado=1 WHERE id='original'");
await verificar("original", v2, 13, true, true);
await sqlite.execute("UPDATE usuarios SET motor_v2_liberado=0 WHERE id='original'");
await verificar("original", v1, 13, true, true);
for (const id of [null, "inativa", "semPermissao"]) {
    usuarioId = id;
    assert.equal(await resolver(), v1);
}
usuarioId = "liberada";
falhaAutorizacao = true;
assert.equal(await resolver(), v1);
falhaAutorizacao = false;
await sqlite.execute("DELETE FROM usuario_permissao WHERE usuario_id='liberada'");
assert.equal(await resolver(), v1);
const relatorio = fs.readFileSync("src/app/relatorios/[id]/page.tsx", "utf8");
assert(relatorio.includes('router.replace("/auditorias-preferencial")'));
assert(relatorio.includes('fetch(`/api/auditorias/${id}/reabrir`'));
sqlite.close();
console.log("PASS: atalhos renderizados por perfil, liberação/revogação sem deploy, autorização e fallback, redirecionamentos dos relatórios.");
