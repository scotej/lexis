/**
 * Dropdowns that look like the game.
 *
 * The system draws the list of a <select> itself and ignores the page's styles.
 * So the closed field stays a real <select>, which keeps the label, the value and
 * its change event, and only the list is drawn here, as a px-menu in a px-box.
 *
 * The cursor in a menu follows the focus, and the focus follows the mouse.
 */

let menu = null; // the open list
let anchor = null; // the field it belongs to
let onClose = null;
let typed = "";
let typedTimer = null;

const choices = () => [...(menu?.querySelectorAll('[role="option"]') ?? [])];

function place() {
  const gap = 4;
  const field = anchor.getBoundingClientRect();
  const below = innerHeight - field.bottom - 2 * gap;
  const above = field.top - 2 * gap;
  menu.style.minWidth = `${field.width}px`;
  const upward = menu.offsetHeight > below && above > below;
  menu.style.maxHeight = `${upward ? above : below}px`;
  menu.style.top = `${upward ? Math.max(gap, field.top - gap - menu.offsetHeight) : field.bottom + gap}px`;
  menu.style.left = `${Math.max(gap, Math.min(field.left, innerWidth - menu.offsetWidth - gap))}px`;
}

function focusChoice(choice, block = "nearest") {
  if (!choice) return;
  choice.focus({ preventScroll: true });
  choice.scrollIntoView?.({ block });
}

export function closeMenu(refocus = false) {
  if (!menu) return;
  const [closing, field, done] = [menu, anchor, onClose];
  menu = anchor = onClose = null; // removing the list moves the focus, which must not close it again
  typed = "";
  closing.remove();
  field.setAttribute("aria-expanded", "false");
  if (refocus) field.focus({ preventScroll: true });
  done?.();
}

/**
 * Opens a list under a field.
 *
 * `options` are { value, label, selected }. With `multiple` the list stays open
 * and each choice is a switch of its own.
 */
export function openMenu(field, options, { multiple = false, label = "", onPick, onClose: done } = {}) {
  closeMenu();
  anchor = field;
  onClose = done;
  menu = document.createElement("div");
  menu.className = "px-box px-menu drop-menu";
  menu.setAttribute("role", "listbox");
  if (label) menu.setAttribute("aria-label", label);
  if (multiple) menu.setAttribute("aria-multiselectable", "true");
  for (const option of options) {
    const choice = document.createElement("button");
    choice.type = "button";
    choice.tabIndex = -1;
    choice.setAttribute("role", "option");
    choice.setAttribute("aria-selected", String(Boolean(option.selected)));
    choice.textContent = option.label;
    if (option.help) choice.dataset.help = option.help;
    choice.pick = () => {
      if (!multiple) {
        closeMenu(true);
        onPick(option.value);
        return;
      }
      const chosen = onPick(option.value) ?? [];
      choices().forEach((other, i) =>
        other.setAttribute("aria-selected", String(chosen.includes(options[i].value)))
      );
    };
    menu.append(choice);
  }
  field.setAttribute("aria-expanded", "true");
  // In a pop-up the list has to stay in the pop-up, or the page behind it owns it.
  (field.closest("dialog, .pop-up-layer") ?? document.body).append(menu);
  place();
  focusChoice(menu.querySelector('[aria-selected="true"]') ?? choices()[0], "center");
}

function openSelect(select) {
  openMenu(
    select,
    [...select.options].map((option) => ({
      value: option.value,
      label: option.text,
      selected: option.selected,
      help: option.dataset.help,
    })),
    {
      label: select.getAttribute("aria-label") || select.labels?.[0]?.textContent.trim() || "",
      onPick(value) {
        if (!select.isConnected || select.value === value) return;
        select.value = value;
        for (const type of ["input", "change"]) select.dispatchEvent(new Event(type, { bubbles: true }));
      },
    }
  );
}

/**
 * A closed dropdown that is a button, for a list that isn't one value.
 *
 * `label` names it for screen readers and `text` is what it shows.
 */
export function menuButton({ label, text, options, multiple = false, onPick }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "px-field px-select stop";
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", `${label}: ${text}`);
  const shown = document.createElement("span");
  shown.textContent = text;
  button.append(shown);
  button.addEventListener("click", () => {
    if (anchor === button) closeMenu(true);
    else openMenu(button, options, { multiple, label, onPick });
  });
  return button;
}

function find(letter) {
  clearTimeout(typedTimer);
  typedTimer = setTimeout(() => { typed = ""; }, 700);
  const again = typed === letter; // the same letter again goes to the next match
  typed = again ? letter : typed + letter;
  const list = choices();
  const from = list.indexOf(document.activeElement) + (again || typed.length === 1 ? 1 : 0);
  focusChoice([...list.slice(from), ...list.slice(0, from)].find((choice) =>
    choice.textContent.trim().toLowerCase().startsWith(typed)
  ));
}

function onMenuKey(event) {
  const list = choices();
  const index = list.indexOf(document.activeElement);
  const last = list.length - 1;
  const moves = {
    ArrowDown: index + 1, ArrowUp: index - 1, PageDown: index + 8, PageUp: index - 8, Home: 0, End: last,
  };
  if (event.key in moves) focusChoice(list[Math.max(0, Math.min(last, moves[event.key]))]);
  else if (event.key === "Escape") closeMenu(true);
  else if (event.key === "Enter" || (event.key === " " && !typed)) document.activeElement?.pick?.();
  else if (event.key === "Tab") {
    closeMenu(true); // and let Tab go on from the field
    return;
  } else if (event.key.length === 1) find(event.key.toLowerCase());
  event.preventDefault();
  event.stopImmediatePropagation();
}

const selectAt = (target) => target.closest?.("select.px-field:not(:disabled)");

/**
 * Suggestions under a text field. The field keeps the focus and the text, so this
 * only ever offers: whatever is typed can still be used as it stands.
 */
export function suggest(input, getOptions, limit = 7) {
  let list = null;
  let options = [];
  let at = -1;

  const close = () => {
    list?.remove();
    list = null;
    at = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };
  const mark = (next) => {
    at = next;
    [...list.children].forEach((node, i) => node.classList.toggle("current", i === at));
    const current = list.children[at];
    current?.scrollIntoView?.({ block: "nearest" });
    if (current) input.setAttribute("aria-activedescendant", current.id);
  };
  const take = (value) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    close();
  };
  const open = () => {
    const query = input.value.trim().toLowerCase();
    options = getOptions()
      .filter(({ value, label }) => `${value} ${label ?? ""}`.toLowerCase().includes(query))
      .slice(0, limit);
    if (!options.length || (options.length === 1 && options[0].value === input.value)) return close();
    list?.remove();
    list = document.createElement("div");
    list.className = "px-box px-menu drop-menu";
    list.id = `${input.id}-suggestions`;
    list.setAttribute("role", "listbox");
    options.forEach((option, i) => {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.tabIndex = -1;
      choice.id = `${list.id}-${i}`;
      choice.setAttribute("role", "option");
      choice.setAttribute("aria-selected", "false");
      choice.textContent = option.value;
      choice.addEventListener("mousedown", (event) => event.preventDefault()); // keep the focus
      choice.addEventListener("click", () => take(option.value));
      choice.addEventListener("mousemove", () => mark(i));
      list.append(choice);
    });
    document.body.append(list);
    input.setAttribute("aria-expanded", "true");
    const field = input.getBoundingClientRect();
    list.style.minWidth = `${field.width}px`;
    const above = innerHeight - field.bottom < list.offsetHeight + 8 && field.top > list.offsetHeight + 8;
    list.style.top = `${above ? field.top - list.offsetHeight - 4 : field.bottom + 4}px`;
    list.style.left = `${Math.max(4, Math.min(field.left, innerWidth - list.offsetWidth - 4))}px`;
    at = -1;
  };

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", `${input.id}-suggestions`);
  input.addEventListener("input", () => { if (document.activeElement === input) open(); });
  input.addEventListener("focus", open);
  input.addEventListener("blur", close);
  document.addEventListener("scroll", (event) => { if (list && event.target !== list) close(); }, true);
  document.defaultView?.addEventListener("resize", close);
  input.addEventListener("keydown", (event) => {
    if (!list) {
      if (event.key === "ArrowDown") {
        open();
        if (!list) return;
      } else return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) mark((at + step + options.length + (at < 0 && step < 0 ? 1 : 0)) % options.length);
    else if (event.key === "Enter" && at >= 0) take(options[at].value);
    else if (event.key === "Escape") close();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
}

export function installDropdowns() {
  // On the document and before everybody else's handlers, so that a key meant for
  // the list doesn't also move the page's cursor or close the pop-up behind it.
  document.addEventListener("keydown", (event) => {
    if (event.isComposing || event.metaKey || event.ctrlKey) return;
    if (menu) {
      onMenuKey(event);
      return;
    }
    const select = selectAt(event.target);
    if (!select || !["Enter", " "].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openSelect(select);
  }, true);

  document.addEventListener("mousedown", (event) => {
    if (menu?.contains(event.target)) {
      event.preventDefault();
      return;
    }
    const select = event.button ? null : selectAt(event.target);
    if (select) event.preventDefault(); // keeps the system's list away
    const wasOpen = anchor;
    if (wasOpen && !wasOpen.contains(event.target)) closeMenu();
    else if (wasOpen && select) {
      closeMenu(true);
      return;
    }
    if (select) openSelect(select);
  }, true);
  document.addEventListener("open-menu", (event) => {
    const select = selectAt(event.target);
    if (select) openSelect(select);
  });
  document.addEventListener("click", (event) => {
    if (!menu?.contains(event.target)) return;
    event.stopPropagation();
    event.target.closest('[role="option"]')?.pick();
  }, true);
  document.addEventListener("mousemove", (event) => {
    const choice = menu?.contains(event.target) && event.target.closest('[role="option"]');
    if (choice && choice !== document.activeElement) choice.focus({ preventScroll: true });
  }, true);
  document.addEventListener("focusout", (event) => {
    const to = event.relatedTarget;
    // Its own field closes it by itself. Closing it here would open it again.
    if (menu?.contains(event.target) && to && to !== anchor && !menu.contains(to)) closeMenu();
  });
  document.addEventListener("scroll", (event) => {
    if (menu && event.target !== menu && event.target.contains?.(anchor)) closeMenu(true);
  }, true);
  document.defaultView?.addEventListener("resize", () => closeMenu());
}
