import PDFDocument from 'pdfkit';

const CSV_HEADERS = [
  'Section',
  'Position',
  'Display Name',
  'Guest (+1)',
  'Party Size',
  'Email',
  'Note',
  'Status',
];

export function sanitizeFilename(title) {
  const stem = String(title ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 60);
  return stem || 'listsync-export';
}

function formatLine(entry, number, sep = '—') {
  const guest = entry.guestName ? ` (+1: ${entry.guestName})` : '';
  const note = entry.note ? ` ${sep} ${entry.note}` : '';
  return `${number}. ${entry.displayName}${guest}${note}`;
}

export function formatWhatsAppText({ list, confirmed, waitlisted }, joinUrl) {
  const cap = list.capacity ?? '∞';
  const lines = [`*${list.title}*`, `Confirmed: ${list.confirmedCount}/${cap}`];

  if (confirmed.length > 0) {
    lines.push('', ...confirmed.map((e, i) => formatLine(e, i + 1)));
  }
  if (waitlisted.length > 0) {
    lines.push('', '*Waitlist*', ...waitlisted.map((e, i) => formatLine(e, e.waitlistPosition ?? i + 1)));
  }
  if (joinUrl) lines.push('', joinUrl);
  return lines.join('\n');
}

function escapeCsvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text) || text.startsWith("'")) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsv({ confirmed, waitlisted, pending = [] }) {
  const rows = [CSV_HEADERS.map(escapeCsvCell).join(',')];
  const pushSection = (label, entries, useWaitlistPos = false) => {
    entries.forEach((e, i) => {
      const pos = useWaitlistPos ? (e.waitlistPosition ?? i + 1) : i + 1;
      rows.push(
        [label, pos, e.displayName, e.guestName ?? '', e.partySize, e.email ?? '', e.note ?? '', e.status]
          .map(escapeCsvCell)
          .join(',')
      );
    });
  };
  pushSection('Confirmed', confirmed);
  pushSection('Waitlist', waitlisted, true);
  pushSection('Pending', pending);
  return rows.join('\r\n');
}

function toPdfSafe(value, allowNewlines = false) {
  if (value === null || value === undefined) return '';
  let text = String(value)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u221E/g, 'unlimited')
    .replace(/\u00A0/g, ' ');

  if (allowNewlines) {
    return text
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, ' ')
      .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
      .split('\n')
      .map((line) => line.replace(/ +/g, ' ').trim())
      .join('\n')
      .trim();
  }
  return text.replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\x7E\xA0-\xFF]/g, '').replace(/ +/g, ' ').trim();
}

export function streamPdf({ list, confirmed, waitlisted, pending = [] }, res, joinUrl) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(list.title)}.pdf"`);

  const doc = new PDFDocument({ margin: 50, size: 'A4' });
  doc.pipe(res);

  doc.font('Helvetica-Bold').fontSize(18).text(toPdfSafe(list.title) || 'ListSync Export');
  doc.moveDown(0.3);

  const summary = [`Confirmed: ${list.confirmedCount}/${list.capacity ?? 'unlimited'}`];
  if (waitlisted.length > 0) summary.push(`Waitlist: ${waitlisted.length}`);
  if (pending.length > 0) summary.push(`Pending: ${pending.length}`);
  doc.font('Helvetica').fontSize(11).fillColor('#444444').text(summary.join('  |  '));

  const safeDesc = list.description ? toPdfSafe(list.description, true) : '';
  if (safeDesc) doc.moveDown(0.4).fontSize(10).fillColor('#333333').text(safeDesc);

  const safeUrl = joinUrl ? toPdfSafe(joinUrl) : '';
  if (safeUrl) doc.moveDown(0.3).fontSize(9).fillColor('#555555').text(`Join link: ${safeUrl}`);

  doc.fillColor('#000000');

  const renderSection = (heading, entries, { useWaitlistPos = false, emptyText = null } = {}) => {
    doc.moveDown(1).font('Helvetica-Bold').fontSize(13).text(heading).moveDown(0.3);
    if (entries.length === 0) {
      if (emptyText) doc.font('Helvetica').fontSize(10).fillColor('#666666').text(emptyText).fillColor('#000000');
      return;
    }
    doc.font('Helvetica').fontSize(11);
    entries.forEach((entry, i) => {
      const pos = useWaitlistPos ? (entry.waitlistPosition ?? i + 1) : i + 1;
      const guest = entry.guestName && toPdfSafe(entry.guestName);
      const note = entry.note && toPdfSafe(entry.note);
      const email = entry.email && toPdfSafe(entry.email);
      let line = `${pos}. ${toPdfSafe(entry.displayName) || '(unnamed)'}`;
      if (guest) line += ` (+1: ${guest})`;
      if (note) line += ` - ${note}`;
      if (email) line += ` (${email})`;
      doc.text(line);
    });
  };

  renderSection('Confirmed', confirmed, { emptyText: 'No confirmed entries yet.' });
  if (waitlisted.length > 0) renderSection('Waitlist', waitlisted, { useWaitlistPos: true });
  if (pending.length > 0) renderSection('Pending Approval', pending);
  doc.end();
}
