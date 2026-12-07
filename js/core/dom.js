// Общие помощники для безопасной работы с DOM. Без побочных эффектов при импорте.

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

export function $(selector, root = document) {
  return root.querySelector(selector);
}
