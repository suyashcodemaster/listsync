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

function formatPersonLine(entry, number, separator = '—') {
  let line = `${number}. ${entry.displayName}`;
  if (entry.guestName) {
    line += ` (+1: ${entry.guestName})`;
  }
  if (entry.note) {
    line += ` ${separator} ${entry.note}`;
  }
  return line;
}

export function formatWhatsAppText(exportData, joinUrl) {
  const { list, confirmed, waitlisted } = exportData;
  const capacityLabel =
    list.capacity === null || list.capacity === undefined ? '∞' : list.capacity;
  const lines = [
    `*${list.title}*`,
    `Confirmed: ${list.confirmedCount}/${capacityLabel}`,
  ];

  if (confirmed.length > 0) {
    lines.push('');
    confirmed.forEach((entry, index) => {
      lines.push(formatPersonLine(entry, index + 1));
    });
  }

  if (waitlisted.length > 0) {
    lines.push('');
    lines.push('*Waitlist*');
    waitlisted.forEach((entry, index) => {
      lines.push(formatPersonLine(entry, entry.waitlistPosition ?? index + 1));
    });
  }

  if (joinUrl) {
    lines.push('');
    lines.push(joinUrl);
  }

  return lines.join('\n');
}

function escapeCsvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text) || text.startsWith("'")) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsv(exportData) {
  const { confirmed, waitlisted, pending = [] } = exportData;
  const rows = [CSV_HEADERS.map(escapeCsvCell).join(',')];

  const appendSection = (sectionName, entries, useWaitlistPosition = false) => {
    entries.forEach((entry, index) => {
      const position = useWaitlistPosition
        ? (entry.waitlistPosition ?? index + 1)
        : index + 1;
      const cells = [
        sectionName,
        position,
        entry.displayName,
        entry.guestName ?? '',
        entry.partySize,
        entry.email ?? '',
        entry.note ?? '',
        entry.status,
      ];
      rows.push(cells.map(escapeCsvCell).join(','));
    });
  };

  appendSection('Confirmed', confirmed);
  appendSection('Waitlist', waitlisted, true);
  appendSection('Pending', pending);

  return rows.join('\r\n');
}

function toPdfSafeText(value, { allowNewlines = false } = {}) {
  if (value === null || value === undefined) return '';
  let text = String(value)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u221E/g, 'unlimited')
    .replace(/\u00A0/g, ' ');

  if (allowNewlines) {
    text = text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
    text = text.replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '');
    return text
      .split('\n')
      .map((line) => line.replace(/ +/g, ' ').trim())
      .join('\n')
      .trim();
  }

  text = text.replace(/[\r\n\t]+/g, ' ');
  text = text.replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
  return text.replace(/ +/g, ' ').trim();
}

export function streamPdf(exportData, res, joinUrl) {
  const { list, confirmed, waitlisted, pending = [] } = exportData;
  const filename = sanitizeFilename(list.title);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);

  const doc = new PDFDocument({ margin: 50, size: 'A4' });
  doc.pipe(res);

  const safeTitle = toPdfSafeText(list.title) || 'ListSync Export';
  doc.font('Helvetica-Bold').fontSize(18).text(safeTitle);
  doc.moveDown(0.3);

  const capacityLabel =
    list.capacity === null || list.capacity === undefined
      ? 'unlimited'
      : String(list.capacity);
  const summaryParts = [`Confirmed: ${list.confirmedCount}/${capacityLabel}`];
  if (waitlisted.length > 0) summaryParts.push(`Waitlist: ${waitlisted.length}`);
  if (pending.length > 0) summaryParts.push(`Pending: ${pending.length}`);

  doc.font('Helvetica').fontSize(11).fillColor('#444444').text(summaryParts.join('  |  '));

  if (list.description) {
    const safeDescription = toPdfSafeText(list.description, { allowNewlines: true });
    if (safeDescription) {
      doc.moveDown(0.4);
      doc.fontSize(10).fillColor('#333333').text(safeDescription);
    }
  }

  if (joinUrl) {
    const safeUrl = toPdfSafeText(joinUrl);
    if (safeUrl) {
      doc.moveDown(0.3);
      doc.fontSize(9).fillColor('#555555').text(`Join link: ${safeUrl}`);
    }
  }

  doc.fillColor('#000000');

  const renderSection = (heading, entries, { useWaitlistPosition = false, emptyText = null } = {}) => {
    doc.moveDown(1);
    doc.font('Helvetica-Bold').fontSize(13).text(heading);
    doc.moveDown(0.3);

    if (entries.length === 0) {
      if (emptyText) {
        doc.font('Helvetica').fontSize(10).fillColor('#666666').text(emptyText);
        doc.fillColor('#000000');
      }
      return;
    }

    doc.font('Helvetica').fontSize(11);
    entries.forEach((entry, index) => {
      const position = useWaitlistPosition
        ? (entry.waitlistPosition ?? index + 1)
        : index + 1;
      const safeName = toPdfSafeText(entry.displayName) || '(unnamed)';
      let line = `${position}. ${safeName}`;

      if (entry.guestName) {
        const safeGuest = toPdfSafeText(entry.guestName);
        if (safeGuest) line += ` (+1: ${safeGuest})`;
      }
      if (entry.note) {
        const safeNote = toPdfSafeText(entry.note);
        if (safeNote) line += ` - ${safeNote}`;
      }
      if (entry.email) {
        const safeEmail = toPdfSafeText(entry.email);
        if (safeEmail) line += ` (${safeEmail})`;
      }

      doc.text(line);
    });
  };

  renderSection('Confirmed', confirmed, { emptyText: 'No confirmed entries yet.' });

  if (waitlisted.length > 0) {
    renderSection('Waitlist', waitlisted, { useWaitlistPosition: true });
  }

  if (pending.length > 0) {
    renderSection('Pending Approval', pending);
  }

  doc.end();
}
