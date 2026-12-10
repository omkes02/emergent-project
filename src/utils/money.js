/**
 * Convert a decimal number or string (e.g., "149.99" or 149.99) to integer minor units (cents).
 * @param {number|string|{toString(): string}} value
 * @returns {number}
 */
export function toCents(value) {
  const numeric = typeof value === 'number' ? value : Number(value.toString());
  if (!Number.isFinite(numeric)) {
    throw new Error(`Invalid monetary value: ${value}`);
  }
  return Math.round(numeric * 100);
}

/**
 * Convert integer cents back to a fixed 2-decimal string (e.g., 14999 -> "149.99").
 * @param {number} cents
 * @returns {string}
 */
export function centsToDecimalString(cents) {
  return (cents / 100).toFixed(2);
}

/**
 * Sum an array of monetary values safely in integer cents.
 * @param {Array<number|string|{toString(): string}>} values
 * @returns {number} total in cents
 */
export function sumCents(values) {
  return values.reduce((acc, v) => acc + toCents(v), 0);
}
