'use strict';

// isValidNip(value) -> boolean. Rules: README "NIP".
function isValidNip(value) {
  if (typeof value !== 'string') return false;
  let nip = value.replace(/[\s-]/g, '');
  if (nip.toUpperCase().startsWith('PL')) nip = nip.slice(2);
  if (!/^\d{10}$/.test(nip)) return false;
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(nip[i]) * weights[i];
  const check = sum % 11;
  if (check === 10) return false;
  return check === Number(nip[9]);
}

module.exports = { isValidNip };
