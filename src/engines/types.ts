export type AskOptions = {
  signal?: AbortSignal;
  /** JSON Schema object when the engine supports structured output. */
  outputSchema?: Record<string, unknown>;
};

export type Engine = {
  ask(prompt: string, options?: AskOptions): Promise<string>;
  close(): Promise<void>;
};

export type EngineFactory = (opts: { model?: string }) => Engine;
