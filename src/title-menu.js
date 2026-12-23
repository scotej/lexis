/**
 * The title menu: every place, two across, over the dimmed page.
 *
 * It opens from the title in the top left, as on every Ankimon screen. In a wide
 * window the sidebar already lists the same places, so there the title is only a
 * title. In a narrow one the sidebar folds away and this is how to get around.
 *
 * The places are read from the sidebar when the menu opens, so a view that
 * installs itself is in both.
 */

const NARROW = "(max-width: 760px)";

export function installTitleMenu({ onOpenPlace }) {
  const switcher = document.getElementById("nav-switcher");
  const trigger = document.getElementById("nav-trigger");
  const menu = document.getElementById("nav-menu");
  if (!switcher || !trigger || !menu) return;

  const items = () => [...menu.querySelectorAll(".px-nav")];

  function moveTo(item) {
    if (!item) return;
    items().forEach((other) => other.classList.toggle("current", other === item));
    item.focus({ preventScroll: true });
  }

  function open() {
    menu.replaceChildren(
      ...[...document.querySelectorAll(".sidebar-nav .px-nav")].map((link) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "nav-menu-item px-nav";
        item.setAttribute("role", "menuitem");
        item.tabIndex = -1;
        if (link.getAttribute("aria-current")) item.setAttribute("aria-current", "true");
        item.append(...[...link.childNodes].map((node) => {
          const copy = node.cloneNode(true);
          copy.removeAttribute?.("id");
          return copy;
        }));
        item.addEventListener("click", () => {
          close();
          onOpenPlace(link.dataset.view);
        });
        item.addEventListener("pointermove", (event) => {
          if (event.pointerType === "mouse" && !item.classList.contains("current")) moveTo(item);
        });
        return item;
      })
    );
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    moveTo(items().find((item) => item.getAttribute("aria-current")) ?? items()[0]);
  }

  function close() {
    if (menu.hidden) return;
    const lost = document.activeElement === document.body || menu.contains(document.activeElement);
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (lost) trigger.focus({ preventScroll: true });
  }

  trigger.addEventListener("click", () => (menu.hidden ? open() : close()));
  switcher.addEventListener("keydown", (event) => {
    if (menu.hidden || event.metaKey || event.ctrlKey || event.altKey) return;
    const list = items();
    const index = list.indexOf(document.activeElement);
    // Left and right visit every place, up and down stay in the column.
    const columns = list.filter((item) => item.offsetTop === list[0].offsetTop).length || 1;
    const next = {
      ArrowRight: index + 1, ArrowLeft: index - 1, ArrowDown: index + columns, ArrowUp: index - columns,
      Home: 0, End: -1,
    }[event.key];
    if (next !== undefined) moveTo(list[(next + list.length) % list.length]);
    else if (event.key === "Escape" || event.key === "Tab") close();
    event.stopPropagation(); // the page's own keys wait until the menu closes
    if (next !== undefined || event.key === "Escape") event.preventDefault();
  });
  document.addEventListener("click", (event) => {
    // The dimmed page belongs to the menu element, around its places.
    if (!menu.hidden && (event.target === menu || !switcher.contains(event.target))) close();
  }, true);
  menu.addEventListener("mousedown", (event) => event.preventDefault());

  const narrow = document.defaultView?.matchMedia?.(NARROW);
  const fold = () => {
    trigger.disabled = Boolean(narrow) && !narrow.matches;
    if (trigger.disabled) close();
  };
  narrow?.addEventListener?.("change", fold);
  fold();
}
