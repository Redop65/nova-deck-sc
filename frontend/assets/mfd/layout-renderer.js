// Geometry only. Does not mutate JSON or create/execute widget instances.
export function planLayout(widgets, grid, availableWidth = 1) {
  const columns = grid?.columns;
  const ids = new Set(widgets.map((widget) => widget.id));
  const items = grid?.items || [];
  let reason = "", occupied = [];
  if (!Number.isInteger(columns) || columns < 1 || columns > 120 || !Number.isInteger(grid?.rows) || grid.rows < 1 || grid.rows > 120) reason = "Layout ausente o inválido";
  if (ids.size !== widgets.length || items.length !== widgets.length) reason ||= "Faltan posiciones o existen IDs duplicados";
  const byId = new Map();
  for (const item of items) {
    const widget = widgets.find((entry) => entry.id === item.widgetId), minimum = widget?.minimum;
    if (!widget || byId.has(item.widgetId) || ![item.x, item.y, item.width, item.height].every(Number.isInteger) || item.x < 0 || item.y < 0 || item.width < 1 || item.height < 1 || item.x + item.width > columns || item.y + item.height > grid?.rows) {
      reason ||= "Posición fuera de grilla o duplicada"; continue;
    }
    if (item.width < (minimum?.columns || 1) || item.height < (minimum?.rows || 1)) reason ||= "No se respetan los tamaños mínimos";
    const pixelWidth = (availableWidth - Math.max(0, columns - 1) * 12) / columns * item.width + (item.width - 1) * 12;
    if (pixelWidth < Math.min(minimum?.width || 240, availableWidth)) reason ||= "Espacio insuficiente para el layout elegido";
    if (occupied.some((other) => item.x < other.x + other.width && other.x < item.x + item.width && item.y < other.y + other.height && other.y < item.y + item.height)) reason ||= "Superposición en la grilla";
    occupied.push(item); byId.set(item.widgetId, item);
  }
  if (reason) return { columns: 1, fallback: true, reason, items: widgets.map((widget, index) => ({ widgetId: widget.id, x: 0, y: index, width: 1, height: 1 })) };
  return { columns, fallback: false, reason: "", items: widgets.map((widget) => byId.get(widget.id)) };
}

// Align neighbouring bridge instruments by their natural block heights.
// Only margins change, so measuring a block never includes its own correction.
function alignBridge(plan, cards) {
  if (plan.fallback || typeof ResizeObserver === "undefined") return;
  const rows = new Map();
  for (const item of plan.items) {
    const card = cards.get(item.widgetId);
    if (!["flight", "ship", "quantum"].includes(card?.dataset?.instrument)) continue;
    if (!rows.has(item.y)) rows.set(item.y, []);
    rows.get(item.y).push(card);
  }
  const groups = [];
  for (const row of rows.values()) {
    if (row.length < 2) continue;
    for (const selector of [".mfd-widget-header", ".instrument-source", ".fd-toolbar", ".fd-hud"]) {
      const elements = row.map(card => card.querySelector(selector)).filter(Boolean);
      if (elements.length > 1) groups.push(elements);
    }
  }
  if (!groups.length) return;
  function align() {
    const sizes = groups.map(group => group.map(el => el.offsetHeight));
    groups.forEach((group, i) => {
      const height = Math.max(...sizes[i]);
      group.forEach((el, j) => {
        el.style.marginBottom = sizes[i][j] ? (height - sizes[i][j]) + "px" : "";
      });
    });
  }
  const observer = new ResizeObserver(align);
  const blocks = groups.flat();
  for (const el of blocks) observer.observe(el);
  align();
  return () => {
    observer.disconnect();
    for (const el of blocks) el.style.removeProperty("margin-bottom");
  };
}

export function createLayoutRenderer({ root, getWidth = () => root.clientWidth || 1 }) {
  let release;
  return {
    clear() { release?.(); release = null; },
    render(widgets, grid, cards) {
      release?.();
      const plan = planLayout(widgets, grid, getWidth());
      root.style.gridTemplateColumns = `repeat(${plan.columns}, minmax(0, 1fr))`;
      root.dataset.fallback = String(plan.fallback);
      for (const item of plan.items) {
        const card = cards.get(item.widgetId), widget = widgets.find((entry) => entry.id === item.widgetId);
        if (!card) continue;
        card.style.gridColumn = `${item.x + 1} / span ${item.width}`;
        card.style.gridRow = `${item.y + 1} / span ${item.height}`;
        card.style.minHeight = `${widget.minimum?.height || 180}px`;
      }
      release = alignBridge(plan, cards);
      return plan;
    },
  };
}
