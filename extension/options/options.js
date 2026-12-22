import { isPlausibleKey } from "../lib/lookup.js";

const input = document.getElementById("key");
const status = document.getElementById("status");

function say(text) {
  status.textContent = text;
  setTimeout(() => { if (status.textContent === text) status.textContent = ""; }, 3000);
}

browser.storage.local.get("apiKey").then(({ apiKey }) => {
  if (apiKey) input.placeholder = "A key is saved. Paste a new one to replace it.";
});

document.getElementById("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const value = input.value.trim();
  if (!value) { say("Paste a key first."); return; }
  if (!isPlausibleKey(value)) { say("That does not look like an API key. Copy it again from IPWho.org."); return; }
  try {
    await browser.storage.local.set({ apiKey: value });
    await browser.storage.session.clear();
  } catch {
    say("Could not save the key. Try again.");
    return;
  }
  input.value = "";
  input.placeholder = "A key is saved. Paste a new one to replace it.";
  say("Saved.");
});

document.getElementById("clear").addEventListener("click", async () => {
  try {
    await browser.storage.local.remove("apiKey");
    await browser.storage.session.clear();
  } catch {
    say("Could not remove the key. Try again.");
    return;
  }
  input.value = "";
  input.placeholder = "Paste your key";
  say("Key removed.");
});
