// A small right-click menu for the library window. It replaces the WebView's own menu,
// which only offers to copy the app's internal image links.

export interface MenuItem {
  label: string;
  /** Runs when the item is chosen. Return `'keep-open'` to leave the menu showing. */
  run: (item: HTMLButtonElement) => void | 'keep-open';
  danger?: boolean;
}

let openMenu: HTMLElement | null = null;

export function closeContextMenu() {
  openMenu?.remove();
  openMenu = null;
}

/** Shows the menu at the given window position, kept inside the window. */
export function showContextMenu(x: number, y: number, items: MenuItem[]) {
  closeContextMenu();
  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.setAttribute('role', 'menu');
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.textContent = item.label;
    button.classList.toggle('danger', item.danger === true);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (item.run(button) !== 'keep-open') closeContextMenu();
    });
    menu.append(button);
  }
  document.body.append(menu);
  openMenu = menu;

  // Measure first, then move the menu left or up if it would leave the window.
  const { width, height } = menu.getBoundingClientRect();
  const left = Math.max(4, Math.min(x, window.innerWidth - width - 4));
  const top = Math.max(4, Math.min(y, window.innerHeight - height - 4));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.querySelector('button')?.focus();
}

// Close on a click or right-click elsewhere, on Esc, on scrolling, and when the window loses focus.
// `capture: true` sees the event before the card under the pointer does.
document.addEventListener(
  'pointerdown',
  (event) => {
    if (openMenu && !openMenu.contains(event.target as Node)) closeContextMenu();
  },
  { capture: true },
);
document.addEventListener('keydown', (event) => {
  if (!openMenu) return;
  if (event.key === 'Escape') {
    closeContextMenu();
    return;
  }
  // Up and Down move between items, like a native menu.
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const buttons = [...openMenu.querySelectorAll('button')];
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    buttons[(current + step + buttons.length) % buttons.length]?.focus();
  }
});
window.addEventListener('blur', closeContextMenu);
window.addEventListener('scroll', closeContextMenu, true);
window.addEventListener('resize', closeContextMenu);
