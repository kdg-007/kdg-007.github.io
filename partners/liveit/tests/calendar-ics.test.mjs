import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readIcs, writeIcs} from '../thinkit/connected-w18e-c15396/calendar-ics.mjs';

// Tests run in Manila time so local dates and times are predictable.
process.env.TZ = 'Asia/Manila';

test('reads events exported by iCloud, Google and Outlook into LiveIt events (local time on this device)', () => {
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VTIMEZONE', 'TZID:America/New_York', 'BEGIN:STANDARD', 'DTSTART:19701101T020000', 'END:STANDARD', 'END:VTIMEZONE',
    // iCloud style: a named time zone, a folded long summary with escaped commas
    'BEGIN:VEVENT', 'UID:a1', 'DTSTART;TZID=America/New_York:20261215T090000', 'DTEND;TZID=America/New_York:20261215T103000',
    'SUMMARY:Board review\\, quarter 4 numbers and the long agenda that wraps', '  onto a second line', 'END:VEVENT',
    // Google style: all-day, end date exclusive
    'BEGIN:VEVENT', 'UID:g1', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261226', 'SUMMARY:Christmas break', 'END:VEVENT',
    // Outlook style: UTC times, a weekly series, and a cancelled one
    'BEGIN:VEVENT', 'UID:o1', 'DTSTART:20261216T010000Z', 'DTEND:20261216T020000Z', 'RRULE:FREQ=WEEKLY;BYDAY=WE', 'SUMMARY:Team sync', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:o2', 'DTSTART:20261217T010000Z', 'DURATION:PT30M', 'SUMMARY:Gone', 'STATUS:CANCELLED', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:b1', 'DTSTART;VALUE=DATE:19800312', 'RRULE:FREQ=YEARLY', 'SUMMARY:Birthday', 'END:VEVENT',
    'END:VCALENDAR'].join('\r\n');
  const {events, skipped, notes} = readIcs(ics);
  assert.equal(events.length, 4);assert.equal(skipped, 1, 'cancelled event skipped');
  const [board, xmas, sync, bday] = events;
  assert.equal(board.body, 'Board review, quarter 4 numbers and the long agenda that wraps onto a second line');
  assert.deepEqual([board.date, board.time, board.endTime], ['2026-12-15', '22:00', '23:30'], '9:00 New York is 22:00 in Manila');
  assert.deepEqual([xmas.allDay, xmas.date, xmas.endDate], [true, '2026-12-24', '2026-12-25'], 'all-day end kept as the last day');
  assert.deepEqual([sync.date, sync.time, sync.endTime, sync.repeat, sync.sourceRepeat], ['2026-12-16', '09:00', '10:00', 'none', 'weekly']);
  assert.equal(bday.repeat, 'yearly');assert.equal(notes.length, 1, 'tells the person about the weekly series');
});

test('writes LiveIt events as a calendar file that reads back the same', () => {
  const mine = [
    {id: 'e1', body: 'Site visit; bring hard hat', date: '2027-01-08', time: '08:30', endDate: '2027-01-08', endTime: '11:00', allDay: false, repeat: 'none', categories: ['Work']},
    {id: 'e2', body: 'Family trip', date: '2027-02-10', time: '', endDate: '2027-02-12', endTime: '', allDay: true, repeat: 'none', categories: []},
    {id: 'e3', body: 'Anniversary', date: '2027-03-05', time: '', endDate: '2027-03-05', endTime: '', allDay: true, repeat: 'yearly', categories: []},
  ];
  const text = writeIcs(mine, {now: new Date('2027-01-01T00:00:00Z'), timeZone: 'Asia/Manila'});
  assert.match(text, /^BEGIN:VCALENDAR\r\n/);assert.ok(text.split('\r\n').every(l => l.length <= 75), 'lines folded');
  const back = readIcs(text).events;
  assert.deepEqual(back.map(e => [e.body, e.date, e.time, e.endDate, e.endTime, e.allDay, e.repeat]), mine.map(e => [e.body, e.date, e.time, e.endDate, e.endTime, e.allDay, e.repeat]));
});
