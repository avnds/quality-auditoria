"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark" | "system";
const KEY = "quality-theme";
const EVENT = "quality-theme-change";
let preference: Theme = "system";

function readTheme(): Theme {
    try {
        const value = localStorage.getItem(KEY);
        return value === "light" || value === "dark" ? value : "system";
    } catch {
        return preference;
    }
}

function applyTheme(value: Theme) {
    preference = value;
    const resolved = value === "system"
        ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
        : value;
    const root = document.documentElement;
    root.dataset.themePreference = value;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
}

export function ThemeController() {
    useEffect(() => {
        const media = window.matchMedia("(prefers-color-scheme: dark)");
        const onMedia = () => { if (preference === "system") applyTheme("system"); };
        const onStorage = (event: StorageEvent) => {
            if (event.key === KEY || event.key === null) {
                applyTheme(readTheme());
                window.dispatchEvent(new Event(EVENT));
            }
        };
        applyTheme(readTheme());
        media.addEventListener("change", onMedia);
        window.addEventListener("storage", onStorage);
        return () => {
            media.removeEventListener("change", onMedia);
            window.removeEventListener("storage", onStorage);
        };
    }, []);
    return null;
}

export default function ThemeSelector() {
    const [theme, setTheme] = useState<Theme>("system");
    useEffect(() => {
        const sync = () => setTheme(preference);
        setTheme(readTheme());
        window.addEventListener(EVENT, sync);
        return () => window.removeEventListener(EVENT, sync);
    }, []);

    function changeTheme(value: Theme) {
        applyTheme(value);
        setTheme(value);
        try { localStorage.setItem(KEY, value); } catch { /* active for this session */ }
        window.dispatchEvent(new Event(EVENT));
    }

    return (
        <label className="flex items-center gap-2 text-xs sm:text-sm">
            <span className="hidden sm:inline">Aparência</span>
            <select aria-label="Aparência do Quality" value={theme}
                onChange={(event) => changeTheme(event.target.value as Theme)}
                className="max-w-[110px] rounded-md border border-ui-border px-1.5 py-1 text-xs sm:max-w-none sm:text-sm">
                <option value="light">Claro</option>
                <option value="dark">Escuro</option>
                <option value="system">Automático</option>
            </select>
        </label>
    );
}
