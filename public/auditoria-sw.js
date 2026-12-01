/* Cache exclusivo de recursos estáticos da aplicação. */
const CACHE = "quality-auditoria-static-v2";
const PREFIXO = "quality-auditoria-static-";

self.addEventListener("install", event => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        const nomes = await caches.keys();
        await Promise.all(nomes.filter(nome => nome.startsWith(PREFIXO) && nome !== CACHE && nome !== CACHE + "-paginas")
            .map(nome => caches.delete(nome)));
        await self.clients.claim();
    })());
});

function recursoPermitido(url) {
    return url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");
}

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET" || !recursoPermitido(new URL(request.url))) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE);
        const salvo = await cache.match(request);
        if (salvo) return salvo;
        const resposta = await fetch(request);
        if (resposta.ok && resposta.type === "basic") {
            try { await cache.put(request, resposta.clone()); } catch {}
        }
        return resposta;
    })());
});

self.addEventListener("message", event => {
    if (event.data?.tipo !== "PREPARAR_RECURSOS" || !Array.isArray(event.data.urls)) return;
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        const urls = [...new Set(event.data.urls)].slice(0, 250);
        await Promise.allSettled(urls.map(async valor => {
            if (typeof valor !== "string") return;
            const url = new URL(valor, self.location.origin);
            if (!recursoPermitido(url)) return;
            if (await cache.match(url.href)) return;
            const resposta = await fetch(url.href, { credentials: "same-origin" });
            if (resposta.ok && resposta.type === "basic") await cache.put(url.href, resposta);
        }));
    })());
});

/* Recuperação de navegação: somente documentos explicitamente preparados. */
const PAGINAS = CACHE + "-paginas";
function paginaAuditoria(url) {
    return url.origin === self.location.origin &&
        /^\/auditorias\/[0-9a-f-]{36}\/?$/i.test(url.pathname) && !url.search;
}
self.addEventListener("message", event => {
    if (event.data?.tipo !== "PREPARAR_PAGINA" || !event.source?.url) return;
    const url = new URL(event.source.url);
    if (!paginaAuditoria(url)) return;
    event.waitUntil((async () => {
        const resposta = await fetch(url.href, { credentials: "same-origin", cache: "no-store" });
        if (!resposta.ok || resposta.redirected || !resposta.headers.get("content-type")?.includes("text/html")) return;
        const cache = await caches.open(PAGINAS);
        await cache.put(url.href, resposta);
        const confirmado = !!(await cache.match(url.href));
        event.source?.postMessage({ tipo: "PAGINA_OFFLINE_PREPARADA", url: url.href, confirmado });
    })().catch(() => {
        event.source?.postMessage({ tipo: "PAGINA_OFFLINE_PREPARADA", url: url.href, confirmado: false });
    }));
});
self.addEventListener("fetch", event => {
    if (event.request.mode !== "navigate" || event.request.method !== "GET" ||
        !paginaAuditoria(new URL(event.request.url))) return;
    event.respondWith((async () => {
        try { return await fetch(event.request); }
        catch (erro) {
            const cache = await caches.open(PAGINAS);
            const salvo = await cache.match(event.request.url);
            if (salvo) return salvo;
            throw erro;
        }
    })());
});
