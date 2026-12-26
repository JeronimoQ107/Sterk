import { fromPounds, shownStep, shownVolume, shownWeight, weightUnit } from "./units.js";

// TECH-03: un solo sitio para escapar HTML y dar formato a números y fechas (es-CO, separador de miles en todas partes).
export const escapeHtml = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
// Pesos: se conservan todos los decimales que se hayan escrito.
export const formatNumber = (value) => Number(value).toLocaleString("es-CO", { maximumFractionDigits: 10 });
// Totales, conteos y métricas: hasta dos decimales.
export const formatTotal = (value) => Number(value).toLocaleString("es-CO", { maximumFractionDigits: 2 });
// LOAD-02: reciben libras, que es como se guardan, y escriben la unidad elegida.
export const formatWeight = (pounds) => formatNumber(shownWeight(fromPounds(pounds)));
export const weightText = (pounds) => `${formatWeight(pounds)} ${weightUnit()}`;
export const stepText = (pounds) => `${formatNumber(shownStep(pounds))} ${weightUnit()}`;
export const formatVolume = (pounds) => formatTotal(shownVolume(pounds));
export const volumeText = (pounds) => `${formatVolume(pounds)} ${weightUnit()}`;
// LOAD-01: una serie en texto. Con el peso del cuerpo solo se escribe el añadido: «× 12» o «+25 × 8».
export const loadText = (weight, reps, bodyweight = false) => (bodyweight ? `${weight > 0 ? `+${formatWeight(weight)} ` : ""}× ${reps}` : `${formatWeight(weight)} × ${reps}`);
export const formatDayMonth = (value) => new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short" }).format(new Date(value));
