// Two ways in: a private link for hackathon judges, and Google for everyone else. Asked for only when something costs
// money; reading text PDFs and hearing the sample story never need it.
import { request, send } from "./shelf.js";

const $ = (id) => document.getElementById(id);
const GOOGLE = "https://accounts.google.com/gsi/client";
const dialog = $("entry");
let session = { needed: false, kind: "", google: "", judges: false };
let askedForScan = false;

async function look() {
  session = await (await request("/api/session")).json().catch(() => session);
  for (const button of document.querySelectorAll(".account")) {
    button.hidden = !session.kind && !session.google && !session.judges;
    button.textContent = session.kind ? "Sign out" : "Sign in";
  }
}

let loading;
function google() {
  loading ??= new Promise((done, fail) => {
    const script = document.createElement("script");
    script.src = GOOGLE;
    script.onload = () => done(window.google.accounts.id);
    script.onerror = () => {
      loading = undefined;
      script.remove();
      fail(new Error("Google’s sign-in could not be loaded. Check your connection, or try without an ad blocker."));
    };
    document.head.append(script);
  });
  return loading;
}

let started = false;
async function showGoogle() {
  $("entry-google").hidden = !session.google;
  if (!session.google) return;
  try {
    const id = await google();
    if (!started) id.initialize({ client_id: session.google, callback: ({ credential }) => enter({ credential }) });
    started = true;
    const width = Math.min(320, $("google-button").clientWidth || 280);
    id.renderButton($("google-button"), { theme: "outline", size: "large", shape: "pill", text: "continue_with", width: String(width) });
  } catch (error) {
    $("entry-error").textContent = error.message;
  }
}

function open() {
  $("entry-error").textContent = "";
  $("entry-choose").hidden = false;
  $("entry-done").hidden = true;
  $("entry-judge").hidden = !session.judges;
  $("entry-closed").hidden = session.google || session.judges;
  if (!dialog.open) dialog.showModal();
  showGoogle();
}

/** Returns whether it worked. Any problem is shown in the window. */
async function enter(proof) {
  $("entry-error").textContent = "";
  try {
    await send("/api/session", proof);
    await look();
  } catch (error) {
    $("entry-error").textContent = error.message;
    return false;
  }
  $("judge-code").value = "";
  $("entry-choose").hidden = true;
  $("entry-done").hidden = false;
  $("entry-done-text").textContent = session.kind === "judge"
    ? "You are in as a judge. Everything is open: add any book, or start with the sample story."
    : "You are signed in. You can go on with your book.";
  $("entry-continue").focus();
  dispatchEvent(new Event("rebound-signed-in"));
  return true;
}

/** A judge opened their private link. The code is taken out of the address first, so it is not shown or shared. */
export async function judgeLink(code) {
  history.replaceState(null, "", "#");
  await look().catch(() => {});
  open();
  await enter({ code });
}

$("judge-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = $("judge-code").value.trim();
  if (!code) $("entry-error").textContent = "Please type the judge code first.";
  else if (await enter({ code })) return;
  $("judge-code").focus();
});
for (const button of document.querySelectorAll(".entry-close")) button.addEventListener("click", () => dialog.close());

for (const button of document.querySelectorAll(".account")) {
  button.addEventListener("click", async () => {
    if (!session.kind) return open();
    try {
      await request("/api/session", { method: "DELETE" });
      window.google?.accounts.id.disableAutoSelect();
      await look();
      $("announce").textContent = "Signed out";
    } catch (error) {
      $("announce").textContent = error.message;
    }
  });
}

// A paid request was refused because nobody is signed in.
addEventListener("rebound-sign-in", ({ detail }) => {
  // Scans are read by themselves, so ask for them once and not on every page.
  if (detail === "/api/pages") {
    if (askedForScan) return;
    askedForScan = true;
  }
  look().catch(() => {}).then(open);
});

look().catch(() => {});
