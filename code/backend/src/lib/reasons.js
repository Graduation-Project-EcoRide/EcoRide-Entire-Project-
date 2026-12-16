// A reason code plus an optional note, stored as one text: "CODE: note" (or just "CODE"), at most 255 characters
// (driver_document.reject_reason and wallet_transaction.note are VARCHAR(255)).
const reasonText = (code, note) => (note ? `${code}: ${note}` : code).slice(0, 255);

module.exports = { reasonText };
