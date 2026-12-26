// The small menu that opens beside a word, a line or a bookmark.

const $ = (id) => document.getElementById(id);

/** The reader's highlighters. Each has a name, a meaning and a sign, so colour is never the only clue. */
export const PENS = {
  yellow: { name: "Yellow", means: "important", sign: "!" },
  green: { name: "Green", means: "I like this", sign: "♥\ufe0e" },
  blue: { name: "Blue", means: "a question", sign: "?" },
  pink: { name: "Pink", means: "remember", sign: "★\ufe0e" },
};
export const RIBBONS = { red: "Red", blue: "Blue", green: "Green", gold: "Gold" };

let from = null; // What had the keyboard before.

export function closeMenu(back = false) {
  if ($("menu").hidden) return false;
  $("menu").hidden = true;
  if (back && from?.isConnected) from.focus({ preventScroll: true });
  from = null;
  return true;
}

/** A row of choices, drawn as colours with a sign or a name on each. */
export function swatches(label, choices, chosen, pick) {
  const row = document.createElement("div");
  row.className = "swatches";
  row.role = "group";
  row.ariaLabel = label;
  row.append(...Object.entries(choices).map(([id, { name, means, sign }]) => {
    const button = document.createElement("button");
    button.className = "swatch";
    button.dataset.colour = id;
    button.title = button.ariaLabel = means ? `${name}: ${means}` : name;
    button.setAttribute("aria-pressed", id === chosen);
    button.textContent = sign || "";
    button.addEventListener("click", () => pick(id));
    return button;
  }));
  return row;
}

/** Open the menu near a point on the screen. focus: move the keyboard into it, as after a click made without a mouse. */
export function openMenu(label, parts, { x, y, focus }) {
  const menu = $("menu");
  closeMenu();
  from = document.activeElement;
  menu.ariaLabel = label;
  menu.replaceChildren(...parts.filter(Boolean));
  menu.hidden = false;
  const { width, height } = menu.getBoundingClientRect();
  const above = y - height - 26;
  menu.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, x - width / 2))}px`;
  menu.style.top = `${above > 8 ? above : Math.min(innerHeight - height - 8, y + 26)}px`;
  if (focus) menu.querySelector("button").focus();
}

addEventListener("pointerdown", (event) => {
  if (!$("menu").contains(event.target)) closeMenu();
}, true);
addEventListener("resize", () => closeMenu());
$("menu").addEventListener("keydown", (event) => {
  const buttons = [...$("menu").querySelectorAll("button")];
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (step) buttons.at((buttons.indexOf(document.activeElement) + step) % buttons.length).focus();
  else if (event.key === "Escape") closeMenu(true);
  else return;
  event.preventDefault();
  event.stopPropagation();
});
$("menu").addEventListener("focusout", ({ relatedTarget }) => {
  if (relatedTarget && !$("menu").contains(relatedTarget)) closeMenu();
});
