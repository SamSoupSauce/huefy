export const normalizeHexStrict = (input: string): string | null => {
  const value = input.trim();
  const raw = value.startsWith("#") ? value.slice(1) : value;

  if (/^[\da-fA-F]{6}$/.test(raw)) {
    return `#${raw.toLowerCase()}`;
  }

  if (/^[\da-fA-F]{3}$/.test(raw)) {
    const expanded = raw
      .split("")
      .map((char) => char + char)
      .join("")
      .toLowerCase();
    return `#${expanded}`;
  }

  return null;
};

export const isSameHexColor = (a: string, b: string): boolean =>
  (normalizeHexStrict(a) ?? a.trim().toLowerCase()) ===
  (normalizeHexStrict(b) ?? b.trim().toLowerCase());
