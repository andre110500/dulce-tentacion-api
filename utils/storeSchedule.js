// Horario comercial y feriados para el estado público del local.
//
// Es la misma regla que usa el bot de WhatsApp (config/schedule.js), pero
// calculada en la zona horaria de Argentina porque el servidor de la API
// puede correr en UTC (Koyeb). Si cambiás el horario o los feriados, hay que
// actualizarlos también en el bot.
const holidays = require("../config/holidays-2026.json");

const TIMEZONE = "America/Argentina/Buenos_Aires";

// Día 0 = domingo. `end` mayor a 24*60 indica que la sesión cruza medianoche.
const SCHEDULE = {
  1: { start: 20 * 60, end: 24 * 60 + 30 },
  2: { start: 20 * 60, end: 24 * 60 + 30 },
  3: { start: 20 * 60, end: 24 * 60 + 30 },
  4: { start: 20 * 60, end: 24 * 60 + 30 },
  5: { start: 20 * 60, end: 25 * 60 },
  6: { start: 13 * 60, end: 25 * 60 },
  0: { start: 13 * 60, end: 24 * 60 + 30 },
};

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function getZonedParts(date) {
  const values = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  const weekday = new Date(
    Date.UTC(values.year, values.month - 1, values.day)
  ).getUTCDay();
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour % 24,
    minute: values.minute,
    second: values.second,
    weekday,
  };
}

function shiftDateParts(parts, days) {
  const shifted = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day + days)
  );
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
  };
}

function formatDateKey(parts) {
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(
    parts.day
  ).padStart(2, "0")}`;
}

function isHoliday(parts) {
  const dateKey = formatDateKey(parts);
  return holidays.some((holiday) => holiday.date === dateKey);
}

function isWeekendDay(dayNumber) {
  return dayNumber === 0 || dayNumber === 6;
}

function getScheduleForDate(parts) {
  if (isHoliday(parts)) {
    const tomorrow = shiftDateParts(parts, 1);
    return isHoliday(tomorrow) || isWeekendDay(tomorrow.weekday)
      ? SCHEDULE[6]
      : SCHEDULE[0];
  }
  return SCHEDULE[parts.weekday];
}

// Convierte una fecha/hora local de Buenos Aires a epoch ms UTC.
function zonedDateTimeToUtcMs(year, month, day, hour, minute) {
  const target = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const guess = new Date(target);
  const guessParts = getZonedParts(guess);
  const observed = Date.UTC(
    guessParts.year,
    guessParts.month - 1,
    guessParts.day,
    guessParts.hour,
    guessParts.minute,
    guessParts.second
  );
  const offset = observed - guess.getTime();
  let result = target - offset;
  const resultParts = getZonedParts(new Date(result));
  const observedResult = Date.UTC(
    resultParts.year,
    resultParts.month - 1,
    resultParts.day,
    resultParts.hour,
    resultParts.minute,
    resultParts.second
  );
  const offset2 = observedResult - result;
  if (offset2 !== offset) result = target - offset2;
  return result;
}

function localDayStartMs(parts) {
  return zonedDateTimeToUtcMs(parts.year, parts.month, parts.day, 0, 0);
}

function isScheduledOpenAt(date) {
  const parts = getZonedParts(date);
  const currentMinutes = parts.hour * 60 + parts.minute;
  const today = getScheduleForDate(parts);
  const yesterday = getScheduleForDate(shiftDateParts(parts, -1));

  const isOpenToday = currentMinutes >= today.start;
  const isOpenFromYesterday = currentMinutes < yesterday.end - 24 * 60;

  return isOpenToday || isOpenFromYesterday;
}

// Próximo cambio del horario normal (apertura o cierre).
function getNextScheduleChange(date) {
  const parts = getZonedParts(date);
  const currentMinutes = parts.hour * 60 + parts.minute;
  const today = getScheduleForDate(parts);
  const yesterday = getScheduleForDate(shiftDateParts(parts, -1));
  const todayStartMs = localDayStartMs(parts);
  const endsAfterMidnight = yesterday.end - 24 * 60;

  if (isScheduledOpenAt(date)) {
    const endMs =
      currentMinutes < endsAfterMidnight
        ? todayStartMs + endsAfterMidnight * 60 * 1000
        : todayStartMs + today.end * 60 * 1000;
    return { at: endMs, open: false };
  }

  if (currentMinutes < today.start) {
    return {
      at: todayStartMs + today.start * 60 * 1000,
      open: true,
    };
  }

  const tomorrow = shiftDateParts(parts, 1);
  const tomorrowSchedule = getScheduleForDate(tomorrow);
  return {
    at: localDayStartMs(tomorrow) + tomorrowSchedule.start * 60 * 1000,
    open: true,
  };
}

// Combina el override manual persistido con el horario normal.
function computeStoreStatus(override, now = new Date()) {
  const nowMs = now.getTime();
  const rawMode =
    override && (override.mode === "open" || override.mode === "closed")
      ? override.mode
      : "auto";
  const rawExpiresAt =
    override && typeof override.expiresAt === "number"
      ? override.expiresAt
      : null;

  let mode = rawMode;
  if (
    mode !== "auto" &&
    rawExpiresAt !== null &&
    nowMs >= rawExpiresAt
  ) {
    mode = "auto";
  }

  const scheduledOpen = isScheduledOpenAt(now);
  const isOpen =
    mode === "open" ? true : mode === "closed" ? false : scheduledOpen;

  let nextOpenAt = null;
  let closesAt = null;
  const nextChange = getNextScheduleChange(now);

  if (isOpen) {
    if (mode === "open" && rawExpiresAt !== null) {
      closesAt = rawExpiresAt;
    } else if (!nextChange.open) {
      closesAt = nextChange.at;
    }
  } else if (mode !== "closed" && nextChange.open) {
    nextOpenAt = nextChange.at;
  }

  return {
    isOpen,
    mode,
    expiresAt: mode === "auto" ? null : rawExpiresAt,
    updatedAt:
      override && typeof override.updatedAt === "number"
        ? override.updatedAt
        : null,
    source: (override && override.source) || null,
    nextOpenAt,
    closesAt,
    timezone: TIMEZONE,
  };
}

module.exports = {
  TIMEZONE,
  getZonedParts,
  getScheduleForDate,
  isHoliday,
  isScheduledOpenAt,
  getNextScheduleChange,
  computeStoreStatus,
};
