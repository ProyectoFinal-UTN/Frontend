import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// HTTPS + escuchar en todas las interfaces de red, pero SOLO cuando se pide
// explícitamente (`npm run dev:lan`). El día a día (`npm run dev`) no
// cambia: sigue siendo HTTP en localhost, como siempre. Ver "Probar la
// cámara desde un celular real" en el README para el porqué y el paso a
// paso completo (incluye el firewall de Windows, que bloquea esto por
// defecto).
const lan = process.env.VITE_LAN_HTTPS === "1";

export default defineConfig({
  plugins: [react(), tailwindcss(), ...(lan ? [basicSsl()] : [])],
  server: {
    host: lan || undefined,
    proxy: {
      // El proxy preserva el prefijo: /api/auth/x llega al backend como
      // /api/auth/x, igual que a través de Nginx en el stack de Docker.
      "/api": "http://localhost:4000",
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/tests/setup.js"],
    css: true,
    // Tope de workers, para que `npm test` SIN FLAGS corra la suite entera.
    //
    // El pool por defecto de Vitest 4 es `forks` (un proceso hijo por worker,
    // con `isolate: true`), y sin este tope la cantidad sale de
    // `availableParallelism()`: varía por máquina y varía en el runner del CI.
    // Con 67 archivos levantando jsdom cada uno, esa contención ya hizo caer
    // workers una vez, y el modo en que falla es el peligroso: la corrida
    // reporta archivos "sin fallos" que en realidad nunca corrieron, o sea un
    // VERDE FALSO. Hasta ahora estaba tapado pasando `--maxWorkers=2` a mano,
    // que alcanza para quien se acuerda y no para quien clona el repo — ni
    // para el CI, que corre `npm test` pelado.
    //
    // Va como `maxWorkers`/`minWorkers` top-level y NO como `poolOptions`:
    // `poolOptions` fue REMOVIDO en Vitest 4 y ponerlo sólo emite una
    // deprecación sin hacer nada ("All previous `poolOptions` are now
    // top-level options").
    //
    // El costo en tiempo es nulo en la práctica: la suite completa tarda ~313 s
    // con el tope y ~317 s sin él, y la varianza de corrida a corrida en esta
    // máquina es de ±30 s, así que la diferencia no se distingue del ruido.
    //
    // Que el tope se aplique de verdad sí está medido, variando ESTA config con
    // el CLI constante: los mismos 8 archivos tardan 64 s con `maxWorkers: 2` y
    // 101 s con `maxWorkers: 1`. Comparar valores por CLI no serviría, porque el
    // flag pisa la config y no probaría que la config se lee.
    maxWorkers: 2,
    minWorkers: 1,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{js,jsx}"],
      exclude: ["src/main.jsx", "src/tests/**"],
    },
  },
});
