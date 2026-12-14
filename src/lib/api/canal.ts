type Suscribir = (enviar: (texto: string) => void) => Promise<() => void>;

export function canalDeAvisos(request: Request, duracion: number, suscribir: Suscribir) {
  const encoder = new TextEncoder();
  let cancelado = false;
  let cerrar = () => {};
  const stream = new ReadableStream({
    async start(controller) {
      let terminado = false;
      let salir: (() => void) | undefined;
      const enviar = (texto: string) => {
        if (!terminado) controller.enqueue(encoder.encode(texto + "\n"));
      };
      const latido = setInterval(() => enviar(""), 20_000);
      const fin = setTimeout(() => cerrar(), duracion);
      cerrar = () => {
        if (terminado) return;
        terminado = true;
        clearInterval(latido);
        clearTimeout(fin);
        request.signal.removeEventListener("abort", cerrar);
        salir?.();
        if (!cancelado) controller.close();
      };
      request.signal.addEventListener("abort", cerrar);
      if (request.signal.aborted) return cerrar();
      try {
        salir = await suscribir(enviar);
        if (terminado) return salir();
        enviar("listo");
      } catch {
        cerrar();
      }
    },
    cancel() { cancelado = true; cerrar(); }
  });
  return new Response(stream, { headers: {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
    "X-Content-Type-Options": "nosniff"
  } });
}
