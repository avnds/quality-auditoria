import Link from "next/link";
import ThemeSelector from "@/app/components/ThemeSelector";
import type { getCurrentUser } from "@/lib/auth/current-user";
import { temPermissao } from "@/lib/auth/authorization";
import LogoutButton from "./LogoutButtonV2";
import GlobalMenuLinks from "@/app/components/GlobalMenuLinks";
import GlobalMenuMobile from "./GlobalMenuMobileV2";

type ItemMenu = {
    nome: string;
    href: string;
    permissao?: string;
    perfisPermitidos?: string[];
};

const itensMenu: ItemMenu[] = [
    {
        nome: "Início",
        href: "/",
    },
    {
        nome: "Auditorias",
        href: "/auditorias",
        permissao: "auditorias.visualizar",
    },
    {
        nome: "Auditar",
        href: "/auditorias-alternativo",
        permissao: "auditorias.visualizar",
    },
    {
        nome: "Clientes",
        href: "/clientes",
        permissao: "clientes.visualizar",
    },
    {
        nome: "Catálogo de Seções",
        href: "/catalogo-secoes",
        perfisPermitidos: ["MASTER", "SUPERVISORA"],
    },
    {
        nome: "Catálogo de Itens",
        href: "/catalogo-itens",
        perfisPermitidos: ["MASTER", "SUPERVISORA"],
    },

    {
        nome: "Checklists",
        href: "/checklists",
        permissao: "checklists.visualizar",
    },
    {
        nome: "Treinamentos",
        href: "/treinamentos",
        permissao: "treinamentos.visualizar",
    },
    {
        nome: "Certificados",
        href: "/certificados",
        permissao: "certificados.visualizar",
    },
    {
        nome: "Documentos",
        href: "/documentos",
        permissao: "documentos.visualizar",
    },
    {
        nome: "Relatórios",
        href: "/relatorios",
        permissao: "relatorios.visualizar",
    },
    {
        nome: "Setores",
        href: "/setores",
        permissao: "setores.visualizar",
    },
    {
        nome: "Quality Desktop",
        href: "/desktop",
        perfisPermitidos: ["MASTER", "SUPERVISORA"],
    },
    {
        nome: "Usuários",
        href: "/usuarios",
        permissao: "usuarios.visualizar",
    },
];

export default async function GlobalMenuV2({ usuario }: { usuario: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>> }) {

    const itensVisiveis: ItemMenu[] = [];

    for (const item of itensMenu) {
        if (item.perfisPermitidos) {
            if (!item.perfisPermitidos.includes(usuario.perfil)) {
                continue;
            }

            itensVisiveis.push(item);
            continue;
        }

        if (!item.permissao) {
            itensVisiveis.push(item);
            continue;
        }

        const permitido = await temPermissao(
            usuario.id,
            item.permissao
        );

        if (permitido) {
            itensVisiveis.push(item);
        }
    }

    const podeConfigurarCopiaFoto = await temPermissao(usuario.id, "auditorias.adicionar_evidencia");

    return (
        <header className="quality-global-header sticky top-0 z-50 border-b border-ui-border bg-surface shadow-sm">
            <div className="mx-auto flex min-h-20 max-w-7xl items-center gap-x-2 px-2 sm:gap-x-6 sm:px-6 lg:px-8">
                <div className="flex min-w-0 items-center gap-2 sm:gap-8">
                    <GlobalMenuMobile itens={itensVisiveis} usuarioCopiaFotoId={podeConfigurarCopiaFoto ? usuario.id : undefined} />
                    <Link
                        href="/"
                        className="shrink-0"
                        aria-label="Quality Consultoria"
                    >
                        <img
                            src="/icone1.png"
                            alt="Quality Consultoria"
                            className="h-10 w-auto object-contain sm:h-12"
                        />
                    </Link>

                    <div className="hidden lg:block">
                        <GlobalMenuLinks itens={itensVisiveis} />
                    </div>
                </div>

                <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-6">
                    <div className="w-[76px] min-w-0 text-center sm:w-[160px] lg:w-[200px]">
                        <p className="break-words text-xs font-semibold leading-tight text-heading sm:text-sm">
                            {usuario.nome}
                        </p>

                        <p className="text-xs font-medium text-muted-text">
                            {usuario.perfil}
                        </p>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1 py-2">
                        <ThemeSelector />
                        <LogoutButton usuarioId={usuario.id} />
                    </div>
                </div>
            </div>
        </header>
    );
}