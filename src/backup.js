// DATA-04: cuándo conviene exportar una copia y cómo entregarla. Los datos solo existen en el dispositivo, así que el aviso
// depende de lo que se perdería: entrenamientos que ninguna copia tiene, no solo días.
const DAY = 864e5;
const timeOf = (value) => new Date(value || 0).getTime() || 0;
const FIRST = 3; // sin ninguna copia, se avisa desde el tercer entrenamiento
const MANY = 12; // con una copia, al acumular tantos entrenamientos nuevos…
const OLD_DAYS = 30; // …o al pasar tantos días si hay alguno nuevo
const SNOOZE_DAYS = 7;

const midnight = (time) => { const date = new Date(time); return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(); };
export const daysSince = (value, now = Date.now()) => Math.max(0, Math.round((midnight(now) - midnight(timeOf(value))) / DAY));
export function agoText(value, now = Date.now()) {
  const days = daysSince(value, now);
  return days === 0 ? "hoy" : days === 1 ? "ayer" : `hace ${days} días`;
}

// `lastBackupAt` es la fecha de la última copia exportada o restaurada en este dispositivo; las versiones anteriores a 1.19.0 no la guardan.
// Se cuenta por la hora en que terminó cada entrenamiento: uno registrado después con fecha antigua no se detecta, y no hace falta más precisión.
export function backupStatus(sessions, { lastBackupAt = null, backupSnoozedAt = null } = {}, now = Date.now()) {
  const last = timeOf(lastBackupAt);
  const pending = last ? sessions.filter((session) => timeOf(session.endedAt || session.startedAt) > last).length : sessions.length;
  const needed = last ? pending >= MANY || (pending > 0 && daysSince(last, now) >= OLD_DAYS) : pending >= FIRST;
  const snoozed = timeOf(backupSnoozedAt) > 0 && now - timeOf(backupSnoozedAt) < SNOOZE_DAYS * DAY;
  return { last: last || null, pending, due: needed && !snoozed };
}

// Con la fecha del dispositivo: en UTC, una copia hecha de noche llevaría la del día siguiente.
export const backupName = (date = new Date()) => `sterk-backup-${[date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-")}.json`;

function download(file) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(file);
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}

// En el teléfono abre el menú Compartir (Archivos, AirDrop, correo); en los demás casos descarga el archivo.
// Devuelve "shared", "downloaded" o "cancelled": cerrar el menú sin elegir nada no cuenta como copia.
export async function deliverBackup(data) {
  const file = new File([JSON.stringify(data, null, 2)], backupName(), { type: "application/json" });
  const touch = globalThis.matchMedia?.("(pointer: coarse)").matches;
  if (!touch || !navigator.canShare?.({ files: [file] })) return download(file);
  try {
    await navigator.share({ files: [file] });
    return "shared";
  } catch (error) {
    return error?.name === "AbortError" ? "cancelled" : download(file);
  }
}
