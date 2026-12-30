import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { ROOT } from "./paths.js";

/**
 * Proceso Python persistente que atiende peticiones JSON por línea, en orden.
 * El primer mensaje del proceso es {"ready": true, ...}; cada respuesta lleva "ok".
 */
export class PyWorker<Reply extends { ok: boolean; error?: string }> {
  private proc?: ChildProcessWithoutNullStreams;
  private queue: ((r: Reply) => void)[] = [];
  private ready?: Promise<Record<string, unknown>>;
  private chain: Promise<unknown> = Promise.resolve();
  private stderr = "";

  constructor(
    private opts: { label: string; python: string; script: string; env?: Record<string, string>; installHint: string },
  ) {
    process.once("exit", () => this.proc?.kill());
  }

  private start(): Promise<Record<string, unknown>> {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const proc = spawn(this.opts.python, ["-I", join(ROOT, "scripts", this.opts.script)], {
        env: { ...process.env, ...this.opts.env },
      });
      this.proc = proc;
      proc.stderr.on("data", (d) => (this.stderr = (this.stderr + d).slice(-4000)));
      proc.on("exit", (code) => {
        // Si el proceso muere (p. ej. por falta de memoria), la siguiente petición lo vuelve a arrancar.
        if (this.proc === proc) {
          this.proc = undefined;
          this.ready = undefined;
        }
        const err = new Error(`${this.opts.label} terminó (código ${code}). ${this.opts.installHint}\n${this.stderr.slice(-1200)}`);
        reject(err);
        for (const q of this.queue.splice(0)) q({ ok: false, error: err.message } as Reply);
      });
      let first = true;
      createInterface({ input: proc.stdout }).on("line", (line) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(line);
        } catch {
          return; // líneas de log de librerías
        }
        if (first) {
          first = false;
          resolve(msg);
          return;
        }
        this.queue.shift()?.(msg as Reply);
      });
    });
    return this.ready;
  }

  request(payload: Record<string, unknown>): Promise<Reply> {
    const once = async () => {
      await this.start();
      const reply = new Promise<Reply>((res) => this.queue.push(res));
      this.proc!.stdin.write(JSON.stringify(payload) + "\n");
      return reply;
    };
    const run = async () => {
      let r: Reply;
      try {
        r = await once();
      } catch (e) {
        r = { ok: false, error: (e as Error).message } as Reply;
      }
      // Un único reintento con un proceso nuevo si el anterior murió durante la petición.
      if (!r.ok && !this.proc) {
        this.stderr = "";
        try {
          r = await once();
        } catch (e) {
          r = { ok: false, error: (e as Error).message } as Reply;
        }
      }
      if (!r.ok) throw new Error(`${this.opts.label}: ${r.error}`);
      return r;
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }
}
