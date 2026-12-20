import { onUnmounted, type Ref } from 'vue';

const AUTO_SCROLL_EDGE_PX = 28;
const AUTO_SCROLL_MAX_STEP = 18;

/**
 * Reordering the rows of a list by dragging their handle ("Ordre d'affichage", "Observatoires"): the row follows the
 * mouse, a dashed box keeps its place, and the list scrolls near its edges. `list`: the element holding the rows;
 * `item`: the selector of a row, a direct child of it; `dragging`: the classes of the row while it is dragged; `ids`:
 * the rows' ids as shown. `onReorder` gets those ids in their new order, only when it changed.
 */
export function useListDrag({
  list,
  item,
  dragging,
  ids,
  onReorder,
}: {
  list: Ref<HTMLElement | null>;
  item: string;
  dragging: string;
  ids: () => string[];
  onReorder: (ids: string[]) => void;
}) {
  const draggingClasses = dragging.split(' ');
  let drag: {
    id: string;
    row: HTMLElement;
    placeholder: HTMLElement;
    /** What followed the row in the list: it goes back there before the new order is drawn. */
    next: Node | null;
    offsetY: number;
    clientY: number;
  } | null = null;
  let scrollRaf: number | null = null;

  /** Starts on a mouse press on a row's handle (`mousedown`). */
  function startDrag(e: MouseEvent, id: string) {
    const row = (e.currentTarget as HTMLElement).closest<HTMLElement>(item);
    if (!list.value || !row || drag) return;
    const rect = row.getBoundingClientRect();
    const placeholder = document.createElement('div');
    placeholder.className = 'zorder-placeholder';
    placeholder.style.height = `${rect.height}px`;
    drag = {
      id,
      row,
      placeholder,
      next: row.nextSibling,
      offsetY: e.clientY - rect.top,
      clientY: e.clientY,
    };
    row.before(placeholder);
    row.classList.add(...draggingClasses);
    Object.assign(row.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
    });
    document.body.appendChild(row);
    scrollRaf = requestAnimationFrame(autoScroll);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }

  const rows = () => [...(list.value?.querySelectorAll<HTMLElement>(`:scope > ${item}`) ?? [])];

  function movePlaceholder() {
    if (!drag) return;
    const { clientY, placeholder } = drag;
    const others = rows();
    const under = others.find((r) => {
      const rect = r.getBoundingClientRect();
      return clientY < rect.top + rect.height / 2;
    });
    if (under) under.before(placeholder);
    else others.at(-1)?.after(placeholder);
  }

  function onMouseMove(e: MouseEvent) {
    if (!drag) return;
    e.preventDefault();
    drag.clientY = e.clientY;
    drag.row.style.top = `${e.clientY - drag.offsetY}px`;
    movePlaceholder();
  }

  function stop() {
    if (scrollRaf !== null) cancelAnimationFrame(scrollRaf);
    scrollRaf = null;
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    if (!drag) return;
    drag.row.classList.remove(...draggingClasses);
    Object.assign(drag.row.style, { position: '', left: '', top: '', width: '' });
    drag.placeholder.remove();
    drag = null;
  }

  function onMouseUp() {
    if (!drag || !list.value) return;
    const { id, row, placeholder, next } = drag;
    const before = ids();
    const to = rows().filter(
      (r) => r.compareDocumentPosition(placeholder) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).length;
    // The row is put back where it was: the new order is drawn by the list itself.
    list.value.insertBefore(row, next?.parentNode === list.value ? next : null);
    stop();
    const from = before.indexOf(id);
    if (from < 0 || from === to) return;
    const after = before.filter((other) => other !== id);
    after.splice(to, 0, id);
    onReorder(after);
  }

  function autoScroll() {
    const el = list.value;
    if (!drag || !el) {
      scrollRaf = null;
      return;
    }
    const rect = el.getBoundingClientRect();
    const above = rect.top + AUTO_SCROLL_EDGE_PX - drag.clientY;
    const below = drag.clientY - (rect.bottom - AUTO_SCROLL_EDGE_PX);
    const step = (past: number) =>
      Math.ceil(AUTO_SCROLL_MAX_STEP * Math.min(1, past / AUTO_SCROLL_EDGE_PX));
    const delta = above > 0 ? -step(above) : below > 0 ? step(below) : 0;
    if (delta !== 0) {
      const was = el.scrollTop;
      el.scrollTop = was + delta;
      if (el.scrollTop !== was) movePlaceholder();
    }
    scrollRaf = requestAnimationFrame(autoScroll);
  }

  onUnmounted(() => {
    // Closed in the middle of a drag: the dragged row is out of the window, in the page.
    const row = drag?.row;
    stop();
    row?.remove();
  });

  return { startDrag };
}
