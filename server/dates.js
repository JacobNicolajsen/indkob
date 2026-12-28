// Datoer regnes altid i dansk tid, uanset hvilken tidszone serveren kører i.
const TIME_ZONE = 'Europe/Copenhagen';

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** Date → { date: 'YYYY-MM-DD', time: 'HH:MM' } i dansk tid */
function localParts(d) {
  const p = Object.fromEntries(formatter.formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const today = () => localParts(new Date()).date;

/** Lægger dage til en 'YYYY-MM-DD'-dato */
function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

module.exports = { localParts, today, addDays };
