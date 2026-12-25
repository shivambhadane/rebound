// The "Watch a PDF become a book" steps on the landing page.

const NOTES = [
  "A plain PDF: small text, bright white and tiring to read.",
  "Sarvam finds every line and puts them in reading order.",
  "The text is set in a clear book face, on warm paper.",
  "The storyteller reads, and the line being spoken lights up.",
];
const steps = [...document.querySelectorAll(".flow button")];
const follow = document.getElementById("follow");
let timer;

function showStep(step, following = false) {
  clearTimeout(timer);
  steps.forEach((button, index) => button.setAttribute("aria-pressed", index === step));
  document.getElementById("preview").dataset.step = step;
  document.getElementById("preview-note").textContent = NOTES[step];
  const more = following && step < steps.length - 1;
  follow.textContent = more ? "Following…" : "Follow a page";
  if (more) timer = setTimeout(() => showStep(step + 1, true), 1700);
}

steps.forEach((button, index) => button.addEventListener("click", () => showStep(index)));
follow.addEventListener("click", () => {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  showStep(calm ? steps.length - 1 : 0, !calm);
});
showStep(steps.length - 1);
