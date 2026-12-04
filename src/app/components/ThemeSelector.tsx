"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark" | "system";
const KEY = "quality-theme";

function readTheme(): Theme {
    try {
        const value = localStorage.getItem(KEY);
        return value === "light" || value === "dark" ? value : "system";
    } catch {
        return "system";
    }
}

export default function ThemeSelector() {
    const [theme, setTheme] = useState<Theme>("system");

    useEffect(() => {
        const media = window.matchMedia("(prefers-color-scheme: dark)");
        const apply = () => {
            const preference = readTheme();
            setTheme(preference);
            document.documentElement.dataset.theme = preference === "system"
                ? (media.matches ? "dark" : "light") : preference;
        };
        apply();
        media.addEventListener("change", apply);
        window.addEventListener("storage", apply);
        return () => {
            media.removeEventListener("change", apply);
            window.removeEventListener("storage", apply);
        };
    }, []);

    function changeTheme(value: Theme) {
        setTheme(value);
        try { localStorage.setItem(KEY, value); } catch { /* preference remains active in this page */ }
        document.documentElement.dataset.theme = value === "system"
            ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
            : value;
    }

    return (
        <label className="flex items-center gap-2 text-sm">
            <span>Aparência</span>
            <select aria-label="Aparência do Quality" value={theme}
                onChange={(event) => changeTheme(event.target.value as Theme)}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm">
                <option value="light">Claro</option>
                <option value="dark">Escuro</option>
                <option value="system">Automático</option>
            </select>
        </label>
    );
}
