export function registerRecordDate(headers, cells) {
  const candidates = [
    "sale date",
    "usage date",
    "purchase date",
    "production date",
    "expense date",
    "transport date",
    "date",
    "added date",
  ];
  const normalized = (value) => String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  for (const candidate of candidates) {
    const index = headers.findIndex((header) => normalized(header) === normalized(candidate));
    if (index >= 0) {
      const date = normalizedIsoDate(cells?.[index]);
      if (date) return date;
    }
  }
  return "";
}

export function normalizedIsoDate(value) {
  const text = String(value ?? "").trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  const parts = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dmy
      ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])]
      : null;
  if (!parts) return "";
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isRegisterRowFrozen({ isOwner = false, freezeDate = "", recordDate = "" } = {}) {
  if (isOwner) return false;
  const cutoff = normalizedIsoDate(freezeDate);
  if (!cutoff) return false;
  const date = normalizedIsoDate(recordDate);
  return !date || date <= cutoff;
}
