// Party-name matching: case-insensitive and ignoring extra spaces.
// "  Asian  Paints Ltd " and "asian paints ltd" both become "asian paints ltd".
export function normalizeParty(name) {
  return String(name ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}
