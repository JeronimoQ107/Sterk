// LOAD-02: los pesos se guardan siempre en libras, como en todas las versiones, y se convierten al mostrarlos y al escribirlos.
// Así cambiar de unidad no toca ningún dato y se puede volver atrás sin perder nada.
import { DEFAULT_ENTRY } from "./data.js";

const KG = 0.45359237; // kilogramos en una libra, valor exacto
export const WEIGHT_UNITS = Object.freeze({ lb: "libras", kg: "kilogramos" });

let current = "lb";
// Cualquier valor que no se conozca (también una preferencia ausente) deja las libras.
export function setWeightUnit(unit) { current = Object.hasOwn(WEIGHT_UNITS, String(unit)) ? unit : "lb"; }
export const weightUnit = () => current;
export const unitName = () => WEIGHT_UNITS[current];

const round = (value, decimals) => Math.round(value * 10 ** decimals) / 10 ** decimals;
// Un número con tres decimales o menos se escribió en esta unidad; con más, viene de convertir la otra.
export const isExact = (value) => Math.abs(value - round(value, 3)) < 1e-8;
// Los nueve decimales al guardar permiten recuperar justo lo escrito: 60 kg vuelve como 60, y 135 lb vistas en kg, como 135.
export const toPounds = (value, unit = current) => (unit === "kg" ? round(value / KG, 9) : value);
export function fromPounds(pounds, unit = current) {
  if (unit !== "kg") return pounds;
  const value = pounds * KG, short = round(value, 3);
  return toPounds(short, unit) === pounds ? short : value;
}

// El número que se ve: lo escrito, completo; lo convertido, con dos decimales.
export const shownWeight = (value) => (isExact(value) ? round(value, 3) : round(value, 2));
// El volumen convertido se muestra entero: sus decimales no dicen nada.
export function shownVolume(pounds) {
  const value = fromPounds(pounds);
  return Math.abs(value - round(value, 3)) < 1e-5 ? round(value, 2) : Math.round(value);
}
// Un peso escrito como se veía (61,23 kg por 135 lb) es el mismo peso.
export const sameWeight = (a, b) => Math.abs(a - b) < 0.02;

// Lo que sube una rutina es un salto entre discos: 5 lb son 2,5 kg, no 2,27.
const grid = () => (current === "kg" ? 1.25 : 2.5);
export function shownStep(pounds) {
  const value = fromPounds(pounds);
  return isExact(value) ? value : Math.max(grid(), Math.round(value / grid()) * grid());
}
export function raiseWeight(weight, step) {
  const start = fromPounds(weight), up = shownStep(step), next = start + up;
  if (isExact(start)) return toPounds(next);
  return toPounds(up >= grid() ? Math.round(next / grid()) * grid() : round(next, 2));
}

// Peso con el que empieza un ejercicio que nunca se ha hecho.
export const startingWeight = () => (current === "kg" ? toPounds(10) : DEFAULT_ENTRY.weight);
