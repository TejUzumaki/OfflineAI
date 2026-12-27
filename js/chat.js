export class ChatManager {
  constructor(storage, onChange = () => {}) {
    this.storage = storage;
    this.onChange = onChange;
    this.conversations = storage.getConversations();
    this.activeId = storage.getActiveId();

    if (!this.conversations.some(c => c.id === this.activeId)) {
      this.activeId = this.conversations[0]?.id || null;
    }

    if (this.activeId) {
      this.storage.setActiveId(this.activeId);
    }
  }

  get activeConversation() {
    return this.conversations.find(c => c.id === this.activeId) || null;
  }

  get messages() {
    return this.activeConversation?.messages || [];
  }

  save() {
    const success = this.storage.saveConversations(this.conversations);
    this.storage.setActiveId(this.activeId);
    this.onChange();
    return success;
  }

  newConversation() {
    const empty = this.conversations.find(c => !c.messages.length);
    if (empty) { this.activeId = empty.id; this.save(); return empty; }
    const conversation = this.storage.createConversation();
    this.conversations.unshift(conversation);
    this.activeId = conversation.id;
    this.save();
    return conversation;
  }

  selectConversation(id) {
    if (!this.conversations.some(c => c.id === id)) return;
    this.activeId = id;
    this.save();
  }

  ensureConversation() {
    return this.activeConversation || this.newConversation();
  }

  addMessage(role, content) {
    const conversation = this.ensureConversation();

    const message = this.storage.createMessage(role, content);
    conversation.messages.push(message);
    conversation.updatedAt = Date.now();

    if (role === "user" && conversation.title === "New conversation") {
      const firstLine = content.split("\n")[0].trim();
      conversation.title = firstLine.slice(0, 46) || "New conversation";
      if (firstLine.length > 46) conversation.title += "…";
    }

    this.conversations.sort((a, b) => b.updatedAt - a.updatedAt);
    this.save();

    return message;
  }

  updateMessage(id, content) {
    // Search every chat, so a reply survives switching chats.
    for (const conversation of this.conversations) {
      const message = conversation.messages.find(m => m.id === id);
      if (!message) continue;
      message.content = content;
      conversation.updatedAt = Date.now();
      this.save();
      return;
    }
  }

  importJSON(text) {
    const list = JSON.parse(text).conversations;
    if (!Array.isArray(list)) throw new Error("Not an O5 export");
    const have = new Set(this.conversations.map(c => c.id));
    const fresh = list.filter(c => c?.id && !have.has(c.id) && Array.isArray(c.messages) && c.messages.every(m => typeof m.content === "string"));
    this.conversations.push(...fresh);
    this.save();
    return fresh.length;
  }

  deleteConversation(id) {
    this.conversations = this.conversations.filter(c => c.id !== id);

    if (this.activeId === id) {
      this.activeId = this.conversations[0]?.id || null;
    }

    this.save();
  }

  clearAll() {
    this.conversations = [];
    this.activeId = null;
    this.save();
  }

  exportJSON() {
    return JSON.stringify({
      application: "O5",
      version: 2,
      exportedAt: new Date().toISOString(),
      conversations: this.conversations
    }, null, 2);
  }
}
