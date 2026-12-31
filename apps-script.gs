/**
 * RSVP — Cynthia a 40 ans
 * À coller dans Extensions > Apps Script, lié au Google Sheet.
 *
 * Déploiement : Déployer > Nouveau déploiement > Application Web.
 * Exécuter en tant que : moi.
 * Accès : ceux qui ont le lien (nécessaire pour le formulaire statique).
 */

const ALLOWED_ORIGIN = 'https://40-ans-cynthia.vercel.app';

function doPost(e) {
  try {
    const data = readBody_(e);

    // This is a basic origin filter, not a replacement for authentication.
    const origin = String(data.origin || '');
    if (origin && origin !== ALLOWED_ORIGIN) {
      return jsonResponse_({ ok: false, error: 'Origine non autorisée.' });
    }

    const name = String(data.name || '').trim();
    const adults = Number(data.adults);
    const children = Number(data.children);
    const attendance = data.attendance;

    if (!name) throw new Error('Le nom est requis.');
    if (data.adults === '' || !Number.isInteger(adults) || adults < 1) {
      throw new Error('Le nombre d’adultes doit être un entier supérieur ou égal à 1.');
    }
    if (data.children === '' || !Number.isInteger(children) || children < 0) {
      throw new Error('Le nombre d’enfants doit être un entier supérieur ou égal à 0.');
    }
    if (attendance !== 'yes' && attendance !== 'no') {
      throw new Error('La présence est requise.');
    }

    const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();

    // Create a header row only when the sheet is empty.
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, 5).setValues([[
        'Nom',
        'Adultes',
        'Enfants',
        'Présence',
        'Date',
      ]]);
    }

    sheet.appendRow([
      name,
      adults,
      children,
      attendance === 'yes' ? 'Oui' : 'Non',
      new Date(),
    ]);

    return jsonResponse_({ ok: true });
  } catch (error) {
    return jsonResponse_({ ok: false, error: error.message });
  }
}

function readBody_(e) {
  if (e && e.postData && e.postData.contents) {
    try {
      return JSON.parse(e.postData.contents);
    } catch (error) {
      return (e && e.parameter) || {};
    }
  }
  return (e && e.parameter) || {};
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse_({ ok: true, message: 'Endpoint RSVP actif.' });
}
