const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  TIMEZONE,
  isHoliday,
  isScheduledOpenAt,
  getNextScheduleChange,
  computeStoreStatus,
} = require("../utils/storeSchedule");

// Helper: fecha/hora local de Buenos Aires (UTC-3) a Date.
const local = (iso) => new Date(`${iso}-03:00`);

test("TIMEZONE es la zona horaria de Argentina", () => {
  assert.equal(TIMEZONE, "America/Argentina/Buenos_Aires");
});

test("detecta feriados de config/holidays-2026.json", () => {
  assert.equal(isHoliday({ year: 2026, month: 1, day: 1 }), true);
  assert.equal(isHoliday({ year: 2026, month: 12, day: 25 }), true);
  assert.equal(isHoliday({ year: 2026, month: 12, day: 15 }), false);
});

test("horario de día de semana: abre 20:00 y cierra 00:30", () => {
  assert.equal(isScheduledOpenAt(local("2026-12-15T19:59:00")), false);
  assert.equal(isScheduledOpenAt(local("2026-12-15T20:00:00")), true);
  // Madrugada del miércoles: sigue abierto por la sesión del martes.
  assert.equal(isScheduledOpenAt(local("2026-12-16T00:15:00")), true);
  assert.equal(isScheduledOpenAt(local("2026-12-16T00:31:00")), false);
});

test("horario de fin de semana: sábado 13:00 a 01:00 del domingo", () => {
  assert.equal(isScheduledOpenAt(local("2026-12-19T12:59:00")), false);
  assert.equal(isScheduledOpenAt(local("2026-12-19T13:00:00")), true);
  assert.equal(isScheduledOpenAt(local("2026-12-20T00:45:00")), true);
  assert.equal(isScheduledOpenAt(local("2026-12-20T01:01:00")), false);
  assert.equal(isScheduledOpenAt(local("2026-12-20T13:00:00")), true);
});

test("feriado usa horario especial de domingo", () => {
  // 2026-01-01 es jueves feriado y el viernes no es feriado/fin de semana.
  assert.equal(isScheduledOpenAt(local("2026-01-01T12:00:00")), false);
  assert.equal(isScheduledOpenAt(local("2026-01-01T13:00:00")), true);
});

test("getNextScheduleChange devuelve próximo cierre y próxima apertura", () => {
  const close = getNextScheduleChange(local("2026-12-15T20:30:00"));
  assert.equal(close.open, false);
  assert.equal(close.at, local("2026-12-16T00:30:00").getTime());

  const open = getNextScheduleChange(local("2026-12-15T19:00:00"));
  assert.equal(open.open, true);
  assert.equal(open.at, local("2026-12-15T20:00:00").getTime());
});

test("computeStoreStatus en modo auto sigue el horario", () => {
  const openStatus = computeStoreStatus(null, local("2026-12-15T20:30:00"));
  assert.equal(openStatus.isOpen, true);
  assert.equal(openStatus.mode, "auto");
  assert.equal(openStatus.expiresAt, null);
  assert.equal(openStatus.updatedAt, null);
  assert.equal(openStatus.source, null);
  assert.equal(openStatus.closesAt, local("2026-12-16T00:30:00").getTime());
  assert.equal(openStatus.nextOpenAt, null);

  const closedStatus = computeStoreStatus(null, local("2026-12-15T19:00:00"));
  assert.equal(closedStatus.isOpen, false);
  assert.equal(closedStatus.nextOpenAt, local("2026-12-15T20:00:00").getTime());
  assert.equal(closedStatus.closesAt, null);
});

test("computeStoreStatus respeta override open/closed con vencimiento", () => {
  const now = local("2026-12-15T19:00:00");
  const expiresAt = local("2026-12-15T21:00:00").getTime();

  const forcedOpen = computeStoreStatus(
    { mode: "open", expiresAt, updatedAt: now.getTime(), source: "telegram" },
    now
  );
  assert.equal(forcedOpen.isOpen, true);
  assert.equal(forcedOpen.mode, "open");
  assert.equal(forcedOpen.closesAt, expiresAt);
  assert.equal(forcedOpen.nextOpenAt, null);
  assert.equal(forcedOpen.source, "telegram");

  const forcedClosed = computeStoreStatus(
    { mode: "closed", expiresAt, updatedAt: now.getTime(), source: "telegram" },
    local("2026-12-15T20:30:00")
  );
  assert.equal(forcedClosed.isOpen, false);
  assert.equal(forcedClosed.mode, "closed");
  assert.equal(forcedClosed.nextOpenAt, null);
  assert.equal(forcedClosed.closesAt, null);
});

test("computeStoreStatus ignora overrides vencidos y modos inválidos", () => {
  const now = local("2026-12-15T20:30:00");
  const expired = computeStoreStatus(
    { mode: "closed", expiresAt: now.getTime() - 1 },
    now
  );
  assert.equal(expired.mode, "auto");
  assert.equal(expired.expiresAt, null);
  assert.equal(expired.isOpen, true);

  const invalid = computeStoreStatus({ mode: "otro" }, now);
  assert.equal(invalid.mode, "auto");
  assert.equal(invalid.isOpen, true);
});
