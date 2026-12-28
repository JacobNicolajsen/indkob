const ICAL = require('ical.js');
const { localParts, addDays } = require('./dates');

/** ICAL.Time → { date, time } i dansk tid. Tider uden kendt tidszone bruges, som de står. */
function toLocal(t) {
  if (!t.isDate && t.zone && t.zone !== ICAL.Timezone.localTimezone) return localParts(t.toJSDate());
  const pad = n => String(n).padStart(2, '0');
  return {
    date: `${t.year}-${pad(t.month)}-${pad(t.day)}`,
    time: t.isDate ? null : `${pad(t.hour)}:${pad(t.minute)}`,
  };
}

/** Læser et iCal-feed. Returnerer { eventsOn(date) } med [{ summary, time }] */
function parseCalendar(text) {
  const events = [];
  const moved  = new Map(); // uid → tidspunkter der er flyttet/ændret enkeltvis

  const parsed = ICAL.parse(text);
  // Ét kalenderobjekt giver ['vcalendar', …]; flere giver en liste af dem
  const roots  = typeof parsed[0] === 'string' ? [parsed] : parsed;

  for (const root of roots) {
    for (const comp of new ICAL.Component(root).getAllSubcomponents('vevent')) {
      const event = new ICAL.Event(comp, { exceptions: [] });
      if (!event.startDate || !event.summary) continue;
      const recurrenceId = comp.getFirstPropertyValue('recurrence-id');
      if (recurrenceId) {
        if (!moved.has(event.uid)) moved.set(event.uid, new Set());
        moved.get(event.uid).add(recurrenceId.toUnixTime());
      }
      if (String(comp.getFirstPropertyValue('status')).toUpperCase() === 'CANCELLED') continue;
      events.push({ event, single: !!recurrenceId || !event.isRecurring() });
    }
  }

  const months = new Map(); // 'YYYY-MM' → Map(date → begivenheder)

  function buildMonth(month) {
    const first = `${month}-01`;
    const last  = addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1);
    const days  = new Map();

    const add = (event, startTime) => {
      const start = toLocal(startTime);
      const endTime = startTime.clone();
      endTime.addDuration(event.duration);
      const end = toLocal(endTime);
      // Sluttidspunktet er eksklusivt: slut ved midnat (eller heldags) tæller ikke næste dag med
      let lastDay = end.date;
      if (lastDay > start.date && (!end.time || end.time === '00:00')) lastDay = addDays(lastDay, -1);

      for (let d = start.date < first ? first : start.date; d <= lastDay && d <= last; d = addDays(d, 1)) {
        if (!days.has(d)) days.set(d, []);
        days.get(d).push({ summary: event.summary, time: d === start.date ? start.time : null });
      }
      return start.date;
    };

    for (const { event, single } of events) {
      if (single) { add(event, event.startDate); continue; }
      const skip = moved.get(event.uid);
      const iterator = event.iterator();
      for (let t = iterator.next(); t; t = iterator.next()) {
        if (toLocal(t).date > last) break;
        if (!skip?.has(t.toUnixTime())) add(event, t);
      }
    }
    for (const list of days.values()) list.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    return days;
  }

  return {
    eventsOn(date) {
      const month = date.slice(0, 7);
      if (!months.has(month)) months.set(month, buildMonth(month));
      return months.get(month).get(date) || [];
    },
  };
}

module.exports = { parseCalendar };
