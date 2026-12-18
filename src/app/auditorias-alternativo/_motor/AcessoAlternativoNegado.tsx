import Link from "next/link";

export default function AcessoAlternativoNegado() {
    return (
        <main className="min-h-screen bg-muted-surface p-6">
            <div className="mx-auto max-w-3xl rounded-xl border border-ui-border bg-surface p-6 shadow-sm">
                <h1 className="text-xl font-semibold text-heading">Execução alternativa indisponível</h1>
                <p className="mt-3 text-muted-text">O acesso não está autorizado. As auditorias e os dados locais existentes não foram removidos.</p>
                <Link href="/auditorias" className="mt-5 inline-flex rounded-lg bg-[#22365b] px-4 py-3 font-semibold text-white">Voltar às auditorias</Link>
            </div>
        </main>
    );
}
