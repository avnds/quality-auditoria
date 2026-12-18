/* Cache exclusivo de recursos estáticos da aplicação. */
const CACHE = "quality-auditoria-v2-static-v4";
const PREFIXO = "quality-auditoria-v2-static-";

self.addEventListener("install", event => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        const nomes = await caches.keys();
        await Promise.all(nomes.filter(nome => nome.startsWith(PREFIXO) && nome !== CACHE)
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
        // Recursos de desenvolvimento podem reutilizar a mesma URL.
        // Em produção, os nomes com hash continuam aproveitando o cache.
        const url = new URL(request.url);
        const mutavel = url.pathname.includes("/development/") ||
            url.pathname.includes("/dev/") ||
            !/[a-f0-9]{8,}/i.test(url.pathname.split("/").pop() || "");
        const salvo = await cache.match(request);
        if (salvo && !mutavel) return salvo;
        try {
            const resposta = await fetch(request, mutavel ? { cache: "no-cache" } : {});
            if (resposta.ok && resposta.type === "basic") {
                try { await cache.put(request, resposta.clone()); } catch {}
            }
            return resposta;
        } catch (erro) {
            if (salvo) return salvo;
            throw erro;
        }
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

/* Não armazenar HTML autenticado: pode conter dados de sessão.
 * A execução aberta continua usando IndexedDB e recursos estáticos.
 */
self.addEventListener("message", event => {
    if (event.data?.tipo !== "PREPARAR_PAGINA" || !event.source?.url) return;
    event.source.postMessage({
        tipo: "PAGINA_OFFLINE_PREPARADA",
        url: event.source.url,
        confirmado: false,
    });
});
