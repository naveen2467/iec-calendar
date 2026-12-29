export function isPrimaryProcessType(processType) {
  const normalized = String(processType || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return ['pri', 'primary', 'type_a'].includes(normalized);
}
