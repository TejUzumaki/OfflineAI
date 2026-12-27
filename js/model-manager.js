const LIB = "https://esm.run/@mlc-ai/web-llm@0.2.89";
export const MODELS = {
  fast: { name: "Fast: SmolLM2 360M (0.4 GB)", base: "SmolLM2-360M-Instruct" },
  code: { name: "Coding: Qwen Coder 0.5B (1 GB)", base: "Qwen2.5-Coder-0.5B-Instruct" },
  smart: { name: "Smarter: Qwen 1.5B (1.6 GB)", base: "Qwen2.5-1.5B-Instruct" }
};

export class ModelManager {
  constructor(onProgress) {
    this.onProgress = onProgress;
    this.key = "fast";
    this.engine = null;
    this.state = "idle";
    this.pending = null;
  }
  get isReady() { return this.state === "ready"; }
  get isLoading() { return this.state === "loading"; }
  get name() { return MODELS[this.key].name; }

  emit(progress, text, detail = "") {
    this.onProgress({ progress, text, detail, state: this.state });
  }

  async modelId() {
    if (!window.isSecureContext) throw new Error("Open the app over HTTPS or localhost.");
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error("WebGPU is unavailable. Use an updated Chrome with GPU acceleration on.");
    const bits = adapter.features.has("shader-f16") ? 16 : 32;
    return `${MODELS[this.key].base}-q4f${bits}_1-MLC`;
  }

  async lib() {
    const lib = await import(LIB);
    return { lib, appConfig: { ...lib.prebuiltAppConfig, cacheBackend: "indexeddb" } };
  }

  load() {
    if (this.isReady) return Promise.resolve();
    this.pending ||= this.start().finally(() => { this.pending = null; });
    return this.pending;
  }

  async start() {
    this.state = "loading";
    this.emit(0, "Checking your device...");
    try {
      const id = await this.modelId();
      const { lib, appConfig } = await this.lib();
      this.engine = await lib.CreateMLCEngine(id, {
        appConfig,
        initProgressCallback: r => this.emit((r.progress || 0) * 100, r.text)
      });
      this.state = "ready";
      this.emit(100, "Model ready.", this.name);
    } catch (error) {
      this.state = "error";
      this.emit(0, "Model setup failed. Check your connection and storage, then retry.");
      throw error;
    }
  }

  async unload() {
    await this.engine?.unload();
    this.engine = null;
    this.state = "idle";
    this.emit(0, "Choose a model and install it.");
  }

  async remove() {
    const id = await this.modelId();
    const { lib, appConfig } = await this.lib();
    await this.unload();
    await lib.deleteModelAllInfoInCache(id, appConfig);
  }

  stop() { this.engine?.interruptGenerate(); }

  async generate(history, onText) {
    const stream = await this.engine.chat.completions.create({
      messages: [{ role: "system", content: "You are O5, a helpful offline assistant. Be clear and concise." }, ...history],
      temperature: 0.7, top_p: 0.9, frequency_penalty: 0.3, max_tokens: 1024, stream: true
    });
    let text = "";
    for await (const chunk of stream) {
      text += chunk.choices[0]?.delta?.content || "";
      onText(text);
    }
    return text;
  }
}
