// HIST-01: corregir las series de un ejercicio en un entrenamiento ya guardado. Nada cambia hasta tocar «Guardar cambios».
import { isBodyweight } from "./data.js";
import { escapeHtml } from "./format.js";
import { checkMark, icon } from "./icons.js";
import { SIDES } from "./sets.js";
import { ask, openSheet } from "./sheet.js";
import { fromPounds, shownWeight, toPounds, unitName, weightUnit } from "./units.js";

const MAX_REPS = 999;
const MAX_SETS = 30;
const typed = (value) => String(value).replace(".", ",");
const LETTER = { left: "I", right: "D" };
const SIDE_NAME = { left: ", lado izquierdo", right: ", lado derecho" };

// Un peso anotado en la otra unidad se ve redondeado: `exact` guarda el original para no cambiarlo si no se toca (LOAD-02).
function weightField(pounds) {
  const shown = shownWeight(fromPounds(pounds)), weight = typed(shown);
  return toPounds(shown) === pounds ? { weight } : { weight, exact: { text: weight, pounds } };
}
// Cada serie se edita como texto, tal como se escribe, y se convierte al guardar.
export const toDraft = (set) => (set.sides ? SIDES.map((side) => [side, set.sides[side]]) : [["", set]])
  .map(([side, part]) => ({ side, ...weightField(part.weight), reps: typed(part.reps), completed: Boolean(part.completed) }));

// Devuelve las series listas para guardar, o { error, set, part, field } con el primer dato que no vale.
export function readDraft(drafts) {
  const sets = [];
  for (const [set, rows] of drafts.entries()) {
    const read = [];
    for (const [part, row] of rows.entries()) {
      const weight = row.weight.trim() || "0", reps = row.reps.trim() || "0";
      if (!/^\d+(?:[.,]\d+)?$/.test(weight)) return { error: "Escribe un peso válido, igual o mayor que cero.", set, part, field: "weight" };
      if (!/^\d+$/.test(reps) || Number(reps) > MAX_REPS) return { error: `Escribe repeticiones enteras, entre 0 y ${MAX_REPS}.`, set, part, field: "reps" };
      read.push([row.side, { weight: row.exact?.text === weight ? row.exact.pounds : toPounds(Number(weight.replace(",", "."))), reps: Number(reps), completed: row.completed }]);
    }
    sets.push(read[0][0] ? { sides: Object.fromEntries(read), completed: read.every(([, part]) => part.completed) } : read[0][1]);
  }
  return { sets };
}

// `onSave(series)` guarda; `onRemove()` quita el ejercicio, ya confirmado. `last` indica que es el único del entrenamiento.
export function openHistoryEditor({ entry, last = false, onSave, onRemove }) {
  const drafts = entry.sets.map(toDraft);
  const unit = `${isBodyweight(entry) ? "+ " : ""}${weightUnit()}`;
  const row = (part, set, position) => {
    const name = `serie ${set + 1}${SIDE_NAME[part.side] || ""}`;
    const field = (key, label, mode) => `<input data-field="${key}" data-set="${set}" data-part="${position}" type="text" inputmode="${mode}" autocomplete="off" maxlength="8" value="${escapeHtml(part[key])}" aria-label="${label}, ${name}">`;
    const remove = position ? "<span></span>" : `<button type="button" class="edit-remove" data-remove-set="${set}" ${drafts.length === 1 ? "disabled" : ""} aria-label="Quitar serie ${set + 1}">${icon("close")}</button>`;
    return `<div class="edit-row" data-key="edit-${set}-${part.side || "both"}"><span class="ex-n">${position ? "" : set + 1}${part.side ? `<small>${LETTER[part.side]}</small>` : ""}</span>${field("weight", `Peso en ${unitName()}`, "decimal")}${field("reps", "Repeticiones", "numeric")}<button type="button" class="ex-check" data-check-set="${set}" data-part="${position}" aria-pressed="${part.completed}" aria-label="${part.completed ? "Desmarcar" : "Marcar como hecha"}, ${name}">${checkMark()}</button>${remove}</div>`;
  };
  const dialog = openSheet({
    className: "history-editor",
    title: entry.exercise,
    body: `<form class="sheet-form sheet-form-list" novalidate><div class="edit-cols" aria-hidden="true"><span>Serie</span><span>${unit}</span><span>Reps</span><span>Hecha</span><span></span></div><div class="ui-group sheet-scroll" data-scroll data-rows></div><p class="weight-error" role="alert"></p><button class="ui-button" type="submit">Guardar cambios</button></form><button type="button" class="ui-button-plain ui-row-danger" data-remove-exercise-entry>Quitar este ejercicio</button><button type="button" class="ui-button-plain" data-close>Cancelar</button>`,
  });
  const rows = dialog.querySelector("[data-rows]"), message = dialog.querySelector(".weight-error");
  const draw = () => {
    rows.innerHTML = `${drafts.map((parts, set) => parts.map((part, position) => row(part, set, position)).join("")).join("")}${drafts.length < MAX_SETS ? `<button type="button" class="ui-row ui-row-link" data-add-set><span class="ui-row-icon">${icon("add")}</span><span class="ui-row-main">Añadir serie</span></button>` : ""}`;
  };
  draw();

  dialog.addEventListener("input", (event) => {
    const { field, set, part } = event.target.dataset;
    if (!field) return;
    drafts[set][part][field] = event.target.value;
    message.textContent = "";
  });
  dialog.addEventListener("click", (event) => {
    const check = event.target.closest("[data-check-set]"), remove = event.target.closest("[data-remove-set]");
    if (check) {
      const part = drafts[check.dataset.checkSet][check.dataset.part];
      part.completed = !part.completed;
      check.setAttribute("aria-pressed", String(part.completed));
      check.setAttribute("aria-label", check.getAttribute("aria-label").replace(/^[^,]+/, part.completed ? "Desmarcar" : "Marcar como hecha"));
    } else if (remove && drafts.length > 1) {
      drafts.splice(Number(remove.dataset.removeSet), 1);
      draw();
    } else if (event.target.closest("[data-add-set]")) {
      // Se añade para apuntar una serie que se hizo: nace marcada y con los valores de la última.
      drafts.push(drafts.at(-1).map((part) => ({ ...part, completed: true })));
      draw();
      rows.scrollTop = rows.scrollHeight;
    } else if (event.target.closest("[data-remove-exercise-entry]")) {
      ask({
        title: last ? "¿Eliminar este entrenamiento?" : `¿Quitar ${entry.exercise}?`,
        text: last ? "Es su único ejercicio, así que se borra el entrenamiento completo. No se puede deshacer." : "Se borran sus series de este entrenamiento. No se puede deshacer.",
        action: last ? "Eliminar" : "Quitar",
        danger: true,
      }, () => { dialog.close(); onRemove(); });
    }
  });
  dialog.addEventListener("submit", (event) => {
    event.preventDefault();
    const { sets, error, set, part, field } = readDraft(drafts);
    if (error) {
      message.textContent = error;
      rows.querySelector(`[data-field="${field}"][data-set="${set}"][data-part="${part}"]`)?.focus();
      return;
    }
    dialog.close();
    onSave(sets);
  });
  return dialog;
}
