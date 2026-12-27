import { Storage } from "./storage.js";
import { ModelManager, MODELS } from "./model-manager.js";
import { ChatManager } from "./chat.js";
import { UI } from "./ui.js";

const ui = new UI();

const modelManager = new ModelManager(progress => {
  ui.setProgress(progress);

  if (progress.state === "ready") {
    Storage.setInstalledModel(modelManager.key);
    updateModelDialog();
  }
});

const chat = new ChatManager(Storage, () => render());

let busy = false;
let pendingPrompt = "";

function updateModelDialog() {
  const e = ui.elements, ready = modelManager.isReady, loading = modelManager.isLoading;
  e.modalTitle.textContent = ready ? "Your model is ready." : "Choose a model.";
  e.modalDescription.textContent = "It downloads once, then runs on this device. Sizes are GPU memory. You can close this while it loads.";
  e.installButton.textContent = ready ? "Model installed" : loading ? "Installing..." : "Install model";
  e.installButton.disabled = ready || loading;
  e.retryButton.hidden = modelManager.state !== "error";
  ui.$("modelSelect").disabled = ui.$("removeButton").disabled = loading || busy;
}

function render() {
  ui.renderConversations(
    chat.conversations,
    chat.activeId,
    id => {
      chat.selectConversation(id);
      ui.elements.sidebar.classList.remove("open");
    },
    id => {
      chat.deleteConversation(id);
      if (chat.messages.length === 0) {
        ui.elements.welcomeScreen.hidden = false;
        ui.elements.messages.hidden = true;
      }
    }
  );

  ui.renderMessages(chat.messages);
}

function openModelSetup(prompt = "") {
  pendingPrompt = prompt;
  updateModelDialog();
  ui.showModal();
}

async function installModel() {
  if (modelManager.isReady) {
    ui.closeModal();
    return;
  }

  ui.clearError();
  ui.showModal();
  updateModelDialog();

  try {
    await modelManager.load();
    ui.toast("Model installed and ready.");
    ui.closeModal();
    updateModelDialog();
    const input = ui.elements.messageInput;
    if (pendingPrompt && input.value.trim() === pendingPrompt) submit();
    pendingPrompt = "";
  } catch (error) {
    console.error("O5 model initialization failed:", error);

    ui.showError(error);
    ui.elements.progressMessage.textContent =
      "Model setup failed. Review the error above, then retry.";
    ui.elements.progressDetail.textContent =
      "Check internet access, browser compatibility, available storage, and GPU support.";
    ui.toast("Model initialization failed.");
  }
}

function submit() {
  if (busy) return modelManager.stop();
  const input = ui.elements.messageInput, text = input.value.trim();
  if (!text) return;
  if (modelManager.isLoading) return ui.toast("The model is still loading.");
  if (!modelManager.isReady) return openModelSetup(text);
  input.value = "";
  ui.resizeInput();
  chat.addMessage("user", text);
  reply();
}

async function reply() {
  busy = true;
  ui.setBusy(true);
  const answer = chat.addMessage("assistant", "");
  const history = [];
  let size = 0;
  const past = chat.messages.filter(m => m.content && !m.error);
  for (let i = past.length - 1; i >= 0; i--) {
    size += past[i].content.length;
    if (history.length && size > 6000) break;
    history.unshift({ role: past[i].role, content: past[i].content });
  }
  while (history[0]?.role === "assistant") history.shift();
  try {
    const text = await modelManager.generate(history, partial => {
      answer.content = partial;
      ui.updateMessageText(answer.id, partial);
    });
    chat.updateMessage(answer.id, text || "(No response)");
  } catch (error) {
    console.error(error);
    answer.error = true;
    chat.updateMessage(answer.id, answer.content || `Generation failed: ${error.message || error}`);
  } finally {
    busy = false;
    ui.setBusy(false);
    render();
  }
}

function regenerate() {
  if (busy) return;
  if (!modelManager.isReady) return openModelSetup();
  if (chat.messages.at(-1)?.role !== "assistant") return;
  chat.messages.pop();
  chat.save();
  reply();
}

function newConversation() {
  if (busy) return;

  chat.newConversation();
  ui.elements.messageInput.value = "";
  ui.resizeInput();
  ui.elements.sidebar.classList.remove("open");
  render();
  ui.elements.messageInput.focus();
}

function exportConversations() {
  const blob = new Blob([chat.exportJSON()], {
    type: "application/json"
  });

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = `o5-conversations-${new Date()
    .toISOString()
    .slice(0, 10)}.json`;

  document.body.append(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
  ui.toast("Conversations exported.");
}

function bindEvents() {
  ui.$("installButton").addEventListener("click", installModel);
  ui.$("retryButton").addEventListener("click", installModel);

  ui.$("openSettingsButton").addEventListener("click", () => {
    openModelSetup();
  });

  ui.$("topModelButton").addEventListener("click", () => {
    openModelSetup();
  });

  ui.$("closeModalButton").addEventListener("click", () => {
    ui.closeModal();
  });

  ui.$("modelModal").addEventListener("click", event => {
    if (
      event.target === ui.$("modelModal")
    ) {
      ui.closeModal();
    }
  });

  ui.$("newChatButton").addEventListener("click", newConversation);
  ui.$("clearChatButton").addEventListener("click", newConversation);

  ui.$("exportButton").addEventListener("click", exportConversations);

  ui.$("menuButton").addEventListener("click", () => {
    ui.elements.sidebar.classList.toggle("open");
  });

  const input = ui.elements.messageInput;
  ui.elements.sendButton.addEventListener("click", submit);
  input.addEventListener("input", () => ui.resizeInput());
  input.addEventListener("keydown", event => {
    // On touch keyboards Enter makes a new line.
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    if (!busy) submit();
  });
  document.querySelectorAll("[data-prompt]").forEach(button =>
    button.addEventListener("click", () => {
      input.value = button.dataset.prompt;
      submit();
    }));

  ui.elements.messages.addEventListener("click", event => {
    const button = event.target.closest("[data-act]");
    if (button?.dataset.act === "regen") regenerate();
    if (button?.dataset.act === "copy") {
      navigator.clipboard.writeText(button.nextElementSibling.textContent)
        .then(() => ui.toast("Code copied."), () => ui.toast("Could not copy."));
    }
  });

  const select = ui.$("modelSelect");
  for (const [key, model] of Object.entries(MODELS)) select.add(new Option(model.name, key));
  select.value = modelManager.key;
  select.addEventListener("change", async () => {
    await modelManager.unload();
    modelManager.key = select.value;
    ui.clearError();
    updateModelDialog();
  });
  ui.$("removeButton").addEventListener("click", async () => {
    try {
      await modelManager.remove();
      Storage.clearInstalledModel();
      ui.toast("Model deleted.");
    } catch (error) {
      ui.showError(error);
    }
    updateModelDialog();
  });

  ui.$("importButton").addEventListener("click", () => ui.$("importFile").click());
  ui.$("importFile").addEventListener("change", async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file || busy) return;
    try {
      ui.toast(`Imported ${chat.importJSON(await file.text())} chats.`);
    } catch {
      ui.toast("That file is not an O5 export.");
    }
  });
  document.querySelector(".main-panel").addEventListener("click", event => {
    if (!event.target.closest("#menuButton")) ui.elements.sidebar.classList.remove("open");
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      ui.closeModal();
      ui.elements.sidebar.classList.remove("open");
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      newConversation();
    }
  });
}

async function restoreModel() {
  const saved = Storage.getInstalledModel();
  if (!MODELS[saved]) return ui.setProgress({ text: "Choose a model and install it.", state: "idle" });
  modelManager.key = ui.$("modelSelect").value = saved;
  try {
    await modelManager.load();
    ui.toast("Your model is ready.");
  } catch (error) {
    ui.showError(error);
    ui.toast("Could not restore the model.");
  }
  updateModelDialog();
}

async function initializeApp() {
  bindEvents();
  render();

  ui.elements.messageInput.disabled = false;
  ui.elements.messageInput.placeholder = "Message O5...";

  // Request persistent storage permission when the browser supports it.
  Storage.requestPersistentStorage().catch(() => false);

  // Inform the user how much browser storage is available.
  const estimate = await Storage.getStorageEstimate();

  if (estimate?.quota) {
    const usedMB = (estimate.usage / (1024 * 1024)).toFixed(0);
    const quotaMB = (estimate.quota / (1024 * 1024)).toFixed(0);

    ui.elements.progressDetail.textContent =
      `Browser storage: approximately ${usedMB} MB used of ${quotaMB} MB available.`;
  }

  // Attempt restoration only when the previous model metadata exists.
  await restoreModel();
}

initializeApp().catch(error => {
  console.error("O5 startup error:", error);
  ui.toast("O5 started with an initialization issue. Open Model & engine.");
});

console.info("O5 modular application initialized.", {
  engine: "WebLLM",
  cacheBackend: "IndexedDB"
});

import "./register-sw.js";
