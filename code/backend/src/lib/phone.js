// Jordanian mobile numbers (D5): accepted as 07XXXXXXXX, 9627XXXXXXXX, 009627XXXXXXXX or +9627XXXXXXXX,
// stored as +9627XXXXXXXX (the format chk_user_phone enforces). Returns null for anything else.
function normalizeJordanMobile(input) {
  if (typeof input !== 'string') return null;
  const s = input.replace(/[\s\-()]/g, '');
  const m = s.match(/^07([789]\d{7})$/) || s.match(/^9627([789]\d{7})$/) || s.match(/^009627([789]\d{7})$/) || s.match(/^\+9627([789]\d{7})$/);
  return m ? `+9627${m[1]}` : null;
}

module.exports = { normalizeJordanMobile };
