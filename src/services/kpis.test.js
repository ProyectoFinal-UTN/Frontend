import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  ESTADOS_DE_STOCK,
  INDICADORES,
  LIMITE_DETALLE,
  VENTANA_POR_DEFECTO,
  VENTANAS,
  obtenerDetalleDeKpi,
  obtenerKpis,
} from "./kpis";

vi.mock("./api", () => ({ apiFetch: vi.fn() }));

const { apiFetch } = await import("./api");

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue({});
});

describe("obtenerKpis (HU-22)", () => {
  test("pide la ruta de KPIs sin parámetros para la ventana por defecto", async () => {
    await obtenerKpis();
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis");

    await obtenerKpis({ dias: VENTANA_POR_DEFECTO });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis");
  });

  test("manda `dias` cuando es otra ventana", async () => {
    await obtenerKpis({ dias: 7 });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis?dias=7");
  });

  test.each([0, -1, 2.5, Number.NaN, "7"])(
    "un %p que no es entero positivo no viaja, en vez de provocar un 400",
    async (dias) => {
      await obtenerKpis({ dias });
      expect(apiFetch).toHaveBeenLastCalledWith("/kpis");
    },
  );

  test("las ventanas del selector entran en lo que acepta el backend (1 a 90)", () => {
    expect(VENTANAS).toContain(VENTANA_POR_DEFECTO);
    for (const dias of VENTANAS) {
      expect(dias).toBeGreaterThanOrEqual(1);
      expect(dias).toBeLessThanOrEqual(90);
    }
  });

  test("devuelve lo que contesta la API", async () => {
    apiFetch.mockResolvedValueOnce({ stock: { productos: 3 } });
    await expect(obtenerKpis()).resolves.toEqual({ stock: { productos: 3 } });
  });
});

describe("obtenerKpis con un rango (HU-23)", () => {
  const DESDE = "2026-03-01T00:00:00.000-03:00";
  const HASTA = "2026-03-31T23:59:59.000-03:00";

  test("manda los dos extremos, encodeados", async () => {
    await obtenerKpis({ desde: DESDE, hasta: HASTA });

    // El `+` de un offset positivo y los `:` tienen que viajar encodeados: un
    // `+` crudo en la query string se lee como un espacio y la fecha deja de
    // ser ISO 8601 del otro lado.
    expect(apiFetch).toHaveBeenLastCalledWith(
      `/kpis?desde=${encodeURIComponent(DESDE)}&hasta=${encodeURIComponent(HASTA)}`,
    );
  });

  test("un offset positivo no se rompe al encodearse", async () => {
    await obtenerKpis({
      desde: "2026-03-01T00:00:00.000+09:00",
      hasta: "2026-03-31T23:59:59.000+09:00",
    });

    const url = apiFetch.mock.calls.at(-1)[0];
    expect(url).toContain("%2B09%3A00");
    expect(new URLSearchParams(url.split("?")[1]).get("desde")).toBe(
      "2026-03-01T00:00:00.000+09:00",
    );
  });

  test.each([
    ["solo `desde`", { desde: DESDE }],
    ["solo `hasta`", { hasta: HASTA }],
  ])("%s no viaja: van los dos o ninguno", async (_nombre, periodo) => {
    // Mandar uno solo es un 400 del backend ("el período necesita un rango de
    // fechas"), así que no se gasta el viaje.
    await obtenerKpis(periodo);
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis");
  });

  test("NUNCA manda `dias` junto con el rango: mandar los dos es un 400", async () => {
    await obtenerKpis({ dias: 7, desde: DESDE, hasta: HASTA });

    const url = apiFetch.mock.calls.at(-1)[0];
    const parametros = new URLSearchParams(url.split("?")[1]);
    expect(parametros.has("dias")).not.toBe(parametros.has("desde"));
    expect(url).toBe("/kpis?dias=7");
  });

  test("el default de 30 días no bloquea un rango", async () => {
    // `dias: 30` no viaja (es el default), pero tampoco tiene que tapar el
    // rango: si lo hiciera, un período de calendario se pediría como 30 días.
    await obtenerKpis({ dias: 30, desde: DESDE, hasta: HASTA });

    expect(apiFetch).toHaveBeenLastCalledWith(
      `/kpis?desde=${encodeURIComponent(DESDE)}&hasta=${encodeURIComponent(HASTA)}`,
    );
  });

  test("un rango de un solo día viaja igual", async () => {
    await obtenerKpis({
      desde: "2026-11-27T00:00:00.000-03:00",
      hasta: "2026-11-27T23:59:59.000-03:00",
    });
    expect(apiFetch.mock.calls.at(-1)[0]).toContain("desde=2026-11-27T00");
  });
});

describe("obtenerDetalleDeKpi (HU-24)", () => {
  const DESDE = "2026-03-01T00:00:00.000-03:00";
  const HASTA = "2026-03-31T23:59:59.000-03:00";

  const urlDelUltimo = () => apiFetch.mock.calls.at(-1)[0];
  const paramsDelUltimo = () =>
    new URLSearchParams(urlDelUltimo().split("?")[1] ?? "");

  test("los tres indicadores son las claves de los bloques del panel", () => {
    // Que sean el mismo string es lo que deja mapear bloque -> drill-down sin
    // una tabla de traducción. Si alguien renombra uno, este test lo frena.
    expect(INDICADORES).toEqual(["stock", "rotacion", "comprasPorProveedor"]);
    expect(ESTADOS_DE_STOCK).toEqual(["sinStock", "bajoUmbral", "normal"]);
    expect(LIMITE_DETALLE).toBe(50);
  });

  test("el indicador va en la ruta y sin parámetros no hay query", async () => {
    for (const indicador of INDICADORES) {
      await obtenerDetalleDeKpi(indicador);
      expect(apiFetch).toHaveBeenLastCalledWith(`/kpis/${indicador}/detalle`);
    }
  });

  test("la ventana por defecto no viaja", async () => {
    await obtenerDetalleDeKpi("rotacion", { dias: VENTANA_POR_DEFECTO });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis/rotacion/detalle");
  });

  test("una ventana distinta del default sí viaja", async () => {
    await obtenerDetalleDeKpi("rotacion", { dias: 7 });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis/rotacion/detalle?dias=7");
  });

  test.each([0, -1, 2.5, Number.NaN, "7"])(
    "un `dias` inválido (%s) no viaja, en vez de provocar un 400",
    async (dias) => {
      await obtenerDetalleDeKpi("rotacion", { dias });
      expect(apiFetch).toHaveBeenLastCalledWith("/kpis/rotacion/detalle");
    },
  );

  test("el rango viaja con los dos extremos encodeados", async () => {
    await obtenerDetalleDeKpi("rotacion", { desde: DESDE, hasta: HASTA });

    // El `+` y los `:` del offset tienen que ir encodeados o el backend lee
    // otra hora.
    expect(urlDelUltimo()).toBe(
      `/kpis/rotacion/detalle?desde=${encodeURIComponent(DESDE)}` +
        `&hasta=${encodeURIComponent(HASTA)}`,
    );
  });

  test("nunca viajan `dias` y el rango juntos", async () => {
    await obtenerDetalleDeKpi("rotacion", {
      dias: 7,
      desde: DESDE,
      hasta: HASTA,
    });

    const params = paramsDelUltimo();
    // Mandar los dos es un 400 seguro. Uno u otro, nunca ambos.
    expect(params.has("dias")).not.toBe(params.has("desde"));
  });

  test("el default de 30 dias no tapa un rango", async () => {
    await obtenerDetalleDeKpi("rotacion", {
      dias: VENTANA_POR_DEFECTO,
      desde: DESDE,
      hasta: HASTA,
    });

    const params = paramsDelUltimo();
    expect(params.has("dias")).toBe(false);
    expect(params.get("desde")).toBe(DESDE);
  });

  test("un extremo solo no viaja: van los dos o ninguno", async () => {
    await obtenerDetalleDeKpi("rotacion", { desde: DESDE });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis/rotacion/detalle");

    await obtenerDetalleDeKpi("rotacion", { hasta: HASTA });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis/rotacion/detalle");
  });

  test("la página 1 no viaja y la 2 sí", async () => {
    await obtenerDetalleDeKpi("rotacion", { pagina: 1 });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis/rotacion/detalle");

    await obtenerDetalleDeKpi("rotacion", { pagina: 2 });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis/rotacion/detalle?pagina=2");
  });

  test("`limite` no viaja nunca: el default del backend ya es el que queremos", async () => {
    await obtenerDetalleDeKpi("rotacion", { pagina: 3 });
    expect(paramsDelUltimo().has("limite")).toBe(false);
  });

  test.each(ESTADOS_DE_STOCK)("el estado %s viaja tal cual", async (estado) => {
    await obtenerDetalleDeKpi("stock", { estado });
    expect(apiFetch).toHaveBeenLastCalledWith(
      `/kpis/stock/detalle?estado=${estado}`,
    );
  });

  test("`sinVentas` viaja solo como \"true\"", async () => {
    await obtenerDetalleDeKpi("stock", { sinVentas: true });
    expect(apiFetch).toHaveBeenLastCalledWith(
      "/kpis/stock/detalle?sinVentas=true",
    );
  });

  test("`sinVentas: false` NO viaja", async () => {
    // Mandar `sinVentas=false` es un 400 ("solo acepta el valor true"), no
    // "sin filtro". Por eso se omite en vez de serializarse.
    await obtenerDetalleDeKpi("stock", { sinVentas: false });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis/stock/detalle");
  });

  test("`estado` y `sinVentas` son ortogonales y pueden viajar juntos", async () => {
    // Un producto puede ser `normal` y además no haber vendido nada: son dos
    // parámetros, no cuatro cubos.
    await obtenerDetalleDeKpi("stock", { estado: "normal", sinVentas: true });

    const params = paramsDelUltimo();
    expect(params.get("estado")).toBe("normal");
    expect(params.get("sinVentas")).toBe("true");
  });

  test("`ubicacionId` viaja tal cual", async () => {
    const id = "6f1a0c7e-3b2d-4e5f-8a9b-0c1d2e3f4a5b";
    await obtenerDetalleDeKpi("stock", { ubicacionId: id });
    expect(apiFetch).toHaveBeenLastCalledWith(
      `/kpis/stock/detalle?ubicacionId=${id}`,
    );
  });

  test("un filtro vacío no viaja", async () => {
    await obtenerDetalleDeKpi("stock", {
      estado: undefined,
      ubicacionId: "",
      sinVentas: false,
    });
    expect(apiFetch).toHaveBeenLastCalledWith("/kpis/stock/detalle");
  });

  test("período, página y filtros juntos", async () => {
    await obtenerDetalleDeKpi("stock", {
      dias: 7,
      pagina: 2,
      estado: "sinStock",
    });

    const params = paramsDelUltimo();
    expect(params.get("dias")).toBe("7");
    expect(params.get("pagina")).toBe("2");
    expect(params.get("estado")).toBe("sinStock");
  });
});
