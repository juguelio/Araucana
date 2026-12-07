"use client";

import { createContext, useContext, type ReactNode } from "react";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";

const Context = createContext<Locale>(DEFAULT_LOCALE);

export function TemporalLocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <Context.Provider value={locale}>{children}</Context.Provider>;
}

const copy = {
  es: {
    tag: "es-AR", date: "Fecha", time: "Hora", hours: "Hora", minutes: "Minutos", "datetime-local": "Fecha y hora", month: "Mes",
    open: "Abrir selector", today: "Hoy", tomorrow: "Mañana", apply: "Aplicar", cancel: "Cancelar", clear: "Borrar",
    previous: "Anterior", next: "Siguiente", year: "Año", invalid: "Revisá el formato.", unavailable: "Ese valor no está disponible.",
    dateHint: "DD/MM/AAAA", monthHint: "MM/AAAA"
  },
  en: {
    tag: "en-GB", date: "Date", time: "Time", hours: "Hour", minutes: "Minutes", "datetime-local": "Date and time", month: "Month",
    open: "Open picker", today: "Today", tomorrow: "Tomorrow", apply: "Apply", cancel: "Cancel", clear: "Clear",
    previous: "Previous", next: "Next", year: "Year", invalid: "Check the format.", unavailable: "This value is unavailable.",
    dateHint: "DD/MM/YYYY", monthHint: "MM/YYYY"
  },
  pt: {
    tag: "pt-BR", date: "Data", time: "Hora", hours: "Hora", minutes: "Minutos", "datetime-local": "Data e hora", month: "Mês",
    open: "Abrir seletor", today: "Hoje", tomorrow: "Amanhã", apply: "Aplicar", cancel: "Cancelar", clear: "Limpar",
    previous: "Anterior", next: "Próximo", year: "Ano", invalid: "Confira o formato.", unavailable: "Esse valor não está disponível.",
    dateHint: "DD/MM/AAAA", monthHint: "MM/AAAA"
  }
};

export function useTemporalCopy() {
  return copy[useContext(Context)];
}
