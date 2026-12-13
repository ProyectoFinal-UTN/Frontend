import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";
import DetalleDeKpi from "./DetalleDeKpi";
import { ID_PERSONALIZADO, rango } from "../services/periodos";

vi.mock("../services/kpis", async (original) => ({
  ...(await original()),
  obtenerDetalleDeKpi: vi.fn(),
}));

// `AvisoDeError` relee los permisos al ver un 403; sin el mock saldría a
// buscar `/api/configuracion` de verdad.
vi.mock("../services/permisos", async (original) => ({
  ...(await original()),
  refrescarPermisos: vi.fn(),
}));

const { obtenerDetalleDeKpi } = await import("../services/kpis");

/* =========================================================================
 * Fixtures
 *
 * Con n = 1 donde alcanza y con la forma EXACTA de
 * `Backend/tests/kpis.detalle.test.js`, para que los dos lados hablen de los
 * mismos números. Un fixture de tres filas esconde los bugs de índice.
 * ======================================================================= */

const PERIODO_RESPUESTA = {
  dias: 30,
  desde: "2026-10-24T03:00:00.000Z",
  hasta: "2026-11-22T13:06:00.000Z",
  zonaHoraria: "America/Argentina/Buenos_Aires",
};

/** El panel se dibujó un minuto antes que cualquier detalle. */
const PANEL = {
  generadoEn: "2026-11-22T13:05:00.000Z",
  porUbicacion: [
    { id: "u2", nombre: "Depósito", unidades: 20, productos: 1 },
    { id: "u1", nombre: "Principal", unidades: 88, productos: 3 },
  ],
};

const producto = (overrides = {}) => ({
  id: "p1",
  nombre: "Yerba 1kg",
  categoria: "Almacén",
  unidadMedida: "unidad",
  activo: true,
  ...overrides,
});

function stock(overrides = {}) {
  return {
    indicador: "stock",
    generadoEn: "2026-11-22T13:06:00.000Z",
    periodo: PERIODO_RESPUESTA,
    alcance: "actual",
    total: {
      productos: 4,
      unidades: 108,
      sinStock: 1,
      bajoUmbral: 1,
      normal: 2,
      productosSinVentas: 1,
    },
    items: [{ producto: producto(), cantidad: 0, umbral: 10, estado: "sinStock" }],
    paginacion: { pagina: 1, limite: 50, total: 1, totalPaginas: 1 },
    ...overrides,
  };
}

function rotacion(overrides = {}) {
  return {
    indicador: "rotacion",
    generadoEn: "2026-11-22T13:06:00.000Z",
    periodo: PERIODO_RESPUESTA,
    alcance: "periodo",
    total: { ventas: 5, unidadesVendidas: 15, productos: 1, montos: null },
    items: [
      {
        producto: producto(),
        ventas: 5,
        unidadesVendidas: 15,
        stockActual: 30,
        diasDeCobertura: 60,
      },
    ],
    paginacion: { pagina: 1, limite: 50, total: 1, totalPaginas: 1 },
    ...overrides,
  };
}

function compras(overrides = {}) {
  return {
    indicador: "comprasPorProveedor",
    generadoEn: "2026-11-22T13:06:00.000Z",
    periodo: PERIODO_RESPUESTA,
    alcance: "periodo",
    total: {
      compras: 3,
      unidades: 90,
      proveedoresConCompras: 1,
      sinProveedor: null,
      montos: null,
    },
    items: [
      {
        proveedor: { id: "pr1", nombre: "Molinos SA", activo: true },
        compras: 3,
        unidades: 90,
        ultimaCompra: "2026-11-20T15:00:00.000Z",
      },
    ],
    paginacion: { pagina: 1, limite: 50, total: 1, totalPaginas: 1 },
    ...overrides,
  };
}

function fallo(status, mensaje) {
  return Object.assign(new Error(mensaje), { status });
}

/* =========================================================================
 * Helpers de render
 * ======================================================================= */

const PERIODO_MOVIL = { id: "30" };

function renderizar(props = {}) {
  return render(
    <MemoryRouter>
      <DetalleDeKpi
        indicador="stock"
        periodo={PERIODO_MOVIL}
        panel={PANEL}
        alVolver={() => {}}
        alRefrescarPanel={() => {}}
        {...props}
      />
    </MemoryRouter>,
  );
}

const detalle = () => screen.getByTestId("kpi-detalle");
const valor = (testId) => screen.getByTestId(`${testId}-valor`);
const filas = () => screen.queryAllByTestId("kpi-detalle-fila");
const ultimaLlamada = () => obtenerDetalleDeKpi.mock.calls.at(-1);

/** Espera a que el contenedor deje de anunciarse ocupado. */
const esperarCarga = () =>
  waitFor(() => expect(detalle()).toHaveAttribute("aria-busy", "false"));

beforeEach(() => {
  obtenerDetalleDeKpi.mockReset();
  obtenerDetalleDeKpi.mockResolvedValue(stock());

  // jsdom no implementa `scrollIntoView`.
  Element.prototype.scrollIntoView = vi.fn();
});

/* =========================================================================
 * 1. Carga, aria-busy y feedback
 * ======================================================================= */

describe("carga", () => {
  test("se anuncia ocupado y deja de estarlo al terminar", async () => {
    renderizar();

    expect(detalle()).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("kpi-detalle-cargando")).toBeInTheDocument();

    await esperarCarga();

    expect(screen.queryByTestId("kpi-detalle-cargando")).not.toBeInTheDocument();
  });

  test("al recargar NO reaparece el cartel de carga, sino el de actualizando", async () => {
    // Es la trampa del E2E: esperar a que desaparezca «Cargando…» no espera
    // nada en una recarga, porque ese cartel sólo existe la primera vez. Lo
    // que hay que esperar es `aria-busy`.
    const usuario = userEvent.setup();
    renderizar({ indicador: "stock" });
    await esperarCarga();

    let resolver;
    obtenerDetalleDeKpi.mockReturnValue(
      new Promise((cumplir) => {
        resolver = cumplir;
      }),
    );

    await usuario.click(screen.getByTestId("kpi-detalle-estado-sin-stock"));

    expect(detalle()).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByTestId("kpi-detalle-cargando")).not.toBeInTheDocument();
    expect(screen.getByTestId("kpi-detalle-actualizando")).toBeInTheDocument();

    resolver(stock());
    await esperarCarga();
  });

  test("con el período a medio escribir no pide nada y no queda ocupado", async () => {
    renderizar({
      periodo: { id: ID_PERSONALIZADO, desde: "2026-03-01", hasta: "" },
    });

    await waitFor(() =>
      expect(detalle()).toHaveAttribute("aria-busy", "false"),
    );
    expect(obtenerDetalleDeKpi).not.toHaveBeenCalled();
  });
});

/* =========================================================================
 * 2. Qué le pide al backend
 * ======================================================================= */

describe("lo que pide", () => {
  test("manda el indicador y los parámetros del período elegido", async () => {
    renderizar({ indicador: "rotacion" });
    obtenerDetalleDeKpi.mockResolvedValue(rotacion());
    await esperarCarga();

    expect(ultimaLlamada()[0]).toBe("rotacion");
    expect(ultimaLlamada()[1]).toMatchObject({ dias: 30, pagina: 1 });
  });

  test("siembra `estado` desde el panel", async () => {
    renderizar({ estado: "bajoUmbral" });
    await esperarCarga();
    expect(ultimaLlamada()[1]).toMatchObject({ estado: "bajoUmbral" });
  });

  test("siembra `sinVentas` desde el panel", async () => {
    renderizar({ sinVentas: true });
    await esperarCarga();
    expect(ultimaLlamada()[1]).toMatchObject({ sinVentas: true });
  });

  test("NO reenvía el `periodo` de la respuesta como rango", async () => {
    // La trampa más cara del contrato. Con `dias`, `periodo.hasta` es el
    // INSTANTE DEL PEDIDO: tomar los extremos de la respuesta y reenviarlos
    // convertiría la ventana móvil en un rango fijo, cambiaría la clave de
    // caché del backend y daría una ventana distinta en cada pedido.
    const usuario = userEvent.setup();
    renderizar();
    await esperarCarga();

    await usuario.click(screen.getByTestId("kpi-detalle-estado-normal"));
    await esperarCarga();

    expect(ultimaLlamada()[1].dias).toBe(30);
    expect(ultimaLlamada()[1].desde).toBeUndefined();
    expect(ultimaLlamada()[1].hasta).toBeUndefined();
  });

  test("en la vía del rango manda los dos extremos y ningún `dias`", async () => {
    const periodo = {
      id: ID_PERSONALIZADO,
      desde: "2026-03-01",
      hasta: "2026-03-31",
    };
    const esperados = rango(periodo.desde, periodo.hasta);

    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        periodo: {
          ...PERIODO_RESPUESTA,
          desde: new Date(esperados.desde).toISOString(),
          hasta: new Date(esperados.hasta).toISOString(),
        },
      }),
    );
    renderizar({ periodo });
    await esperarCarga();

    expect(ultimaLlamada()[1]).toMatchObject(esperados);
    expect(ultimaLlamada()[1].dias).toBeUndefined();
  });
});

/* =========================================================================
 * 3. El alcance: qué sigue al período y qué no
 * ======================================================================= */

describe("alcance", () => {
  test("stock se rotula como el estado de hoy", async () => {
    renderizar({ indicador: "stock" });
    await esperarCarga();

    const badge = screen.getByTestId("kpi-detalle-alcance");
    expect(badge).toHaveAttribute("data-alcance", "actual");
    expect(badge).toHaveTextContent("Siempre el stock de hoy");
    expect(screen.getByTestId("kpi-detalle-alcance-nota")).toHaveTextContent(
      /no se mueven con el período/i,
    );
  });

  test("el título de stock NO nombra el período", async () => {
    renderizar({ indicador: "stock" });
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-titulo")).toHaveTextContent(
      "Detalle del stock",
    );
    expect(screen.getByTestId("kpi-detalle-titulo").textContent).not.toMatch(
      /días/,
    );
  });

  test("rotación sí sigue al período y lo dice en el badge y en el título", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(rotacion());
    renderizar({ indicador: "rotacion" });
    await esperarCarga();

    const badge = screen.getByTestId("kpi-detalle-alcance");
    expect(badge).toHaveAttribute("data-alcance", "periodo");
    expect(badge).toHaveTextContent("Del período elegido");
    expect(screen.getByTestId("kpi-detalle-titulo")).toHaveTextContent(
      /últimos 30 días/,
    );
    expect(
      screen.queryByTestId("kpi-detalle-alcance-nota"),
    ).not.toBeInTheDocument();
  });

  test("con `sinVentas` se aclara que ESE filtro sí mira el período", async () => {
    // Es la excepción del contrato: el alcance sigue siendo "actual", pero
    // `sinVentas` es el único eje de stock que responde al período. Sin
    // decirlo, cambiar el período y ver que algunos números se mueven y otros
    // no se lee como un bug.
    renderizar({ sinVentas: true });
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-alcance-nota")).toHaveTextContent(
      /«Sin ventas» sí mira el período elegido/i,
    );
  });
});

/* =========================================================================
 * 4. Totales y reconciliación contra el panel
 * ======================================================================= */

describe("totales", () => {
  test("los seis números de stock, con el número solo en el textContent", async () => {
    renderizar();
    await esperarCarga();

    expect(valor("kpi-detalle-total-productos").textContent).toBe("4");
    expect(valor("kpi-detalle-total-unidades").textContent).toBe("108");
    expect(valor("kpi-detalle-total-sin-stock").textContent).toBe("1");
    expect(valor("kpi-detalle-total-bajo-umbral").textContent).toBe("1");
    expect(valor("kpi-detalle-total-normal").textContent).toBe("2");
    expect(valor("kpi-detalle-total-sin-ventas").textContent).toBe("1");

    // La etiqueta va en `aria-label`, porque el textContent del conjunto sale
    // pegado y no se puede leer.
    expect(valor("kpi-detalle-total-sin-stock")).toHaveAttribute(
      "aria-label",
      "Sin stock: 1",
    );
  });

  test("`paginacion.total` se muestra aparte, como las filas del recorte", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 1, limite: 50, total: 1, totalPaginas: 1 } }),
    );
    renderizar({ estado: "sinStock" });
    await esperarCarga();

    expect(valor("kpi-detalle-filas").textContent).toBe("1");
  });

  test("avisa cuando las filas coinciden con el número que se tocó", async () => {
    renderizar({ estado: "sinStock", esperado: { campo: "sinStock", valor: 1 } });
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-coincide")).toBeInTheDocument();
  });

  test("no avisa coincidencia cuando el recorte no es un conteo de filas", async () => {
    // `unidades` es una suma, no una cantidad de filas: decir que "coincide"
    // sería mentira.
    renderizar({ esperado: { campo: "unidades", valor: 108 } });
    await esperarCarga();

    expect(screen.queryByTestId("kpi-detalle-coincide")).not.toBeInTheDocument();
  });

  test("el grupo sin proveedor se informa como una fila más", async () => {
    // `paginacion.total` es `proveedoresConCompras + 1` cuando hay compras sin
    // proveedor. Se dice, para que el +1 no se descubra contando filas.
    obtenerDetalleDeKpi.mockResolvedValue(
      compras({
        total: {
          compras: 4,
          unidades: 100,
          proveedoresConCompras: 1,
          sinProveedor: { compras: 1, unidades: 10 },
          montos: null,
        },
        paginacion: { pagina: 1, limite: 50, total: 2, totalPaginas: 1 },
      }),
    );
    renderizar({ indicador: "comprasPorProveedor" });
    await esperarCarga();

    expect(valor("kpi-detalle-total-sin-proveedor").textContent).toBe("1");
    expect(
      screen.getByTestId("kpi-detalle-total-sin-proveedor"),
    ).toHaveTextContent(/suma una fila más a la tabla/i);
  });

  test("sin compras sin proveedor, ese número no se dibuja", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(compras());
    renderizar({ indicador: "comprasPorProveedor" });
    await esperarCarga();

    expect(
      screen.queryByTestId("kpi-detalle-total-sin-proveedor"),
    ).not.toBeInTheDocument();
  });

  test("los tres números de rotación, con sus testids", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(rotacion());
    renderizar({ indicador: "rotacion" });
    await esperarCarga();

    expect(valor("kpi-detalle-total-ventas").textContent).toBe("5");
    expect(valor("kpi-detalle-total-unidades-vendidas").textContent).toBe("15");
    expect(valor("kpi-detalle-total-productos").textContent).toBe("1");
    expect(valor("kpi-detalle-total-ventas")).toHaveAttribute(
      "aria-label",
      "Ventas: 5",
    );
  });

  test("los tres números de compras, con sus testids", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(compras());
    renderizar({ indicador: "comprasPorProveedor" });
    await esperarCarga();

    expect(valor("kpi-detalle-total-compras").textContent).toBe("3");
    expect(valor("kpi-detalle-total-unidades").textContent).toBe("90");
    expect(valor("kpi-detalle-total-proveedores").textContent).toBe("1");
  });

  test("no hay ni un signo de pesos en toda la pantalla", async () => {
    renderizar();
    await esperarCarga();

    expect(detalle().textContent).not.toContain("$");
    expect(screen.getByTestId("kpi-detalle-sin-montos")).toBeInTheDocument();
  });
});

/* =========================================================================
 * 5. Los TRES estados de `total.ubicacion`
 * ======================================================================= */

describe("los tres estados de total.ubicacion", () => {
  test("sin filtro de ubicación el campo no viene y no se dibuja nada suyo", async () => {
    renderizar();
    await esperarCarga();

    expect(
      screen.queryByTestId("kpi-detalle-total-ubicacion-unidades"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("kpi-detalle-ubicacion-ajena"),
    ).not.toBeInTheDocument();
  });

  test("con una ubicación propia se muestran sus dos números", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await esperarCarga();

    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        total: {
          ...stock().total,
          ubicacion: { id: "u2", nombre: "Depósito", unidades: 20, productos: 1 },
        },
      }),
    );
    await usuario.selectOptions(
      screen.getByTestId("kpi-detalle-ubicacion"),
      "u2",
    );
    await esperarCarga();

    expect(valor("kpi-detalle-total-ubicacion-unidades").textContent).toBe("20");
    expect(valor("kpi-detalle-total-ubicacion-productos").textContent).toBe("1");
  });

  test("una ubicación de otro comercio es 200 vacío, no un error", async () => {
    // Deliberado en el backend: un 403 confirmaría que esa ubicación existe.
    // Acá se distingue de los otros dos vacíos con su propio testid, y NO
    // lleva `role="alert"`.
    const usuario = userEvent.setup();
    renderizar();
    await esperarCarga();

    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        total: { ...stock().total, ubicacion: null },
        items: [],
        paginacion: { pagina: 1, limite: 50, total: 0, totalPaginas: 0 },
      }),
    );
    await usuario.selectOptions(
      screen.getByTestId("kpi-detalle-ubicacion"),
      "u1",
    );
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-ubicacion-ajena")).toBeInTheDocument();
    // Y NO los otros dos vacíos: son tres cosas distintas.
    expect(screen.queryByTestId("kpi-detalle-vacio")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("kpi-detalle-pagina-vacia"),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("mientras el pedido con ubicación está en vuelo NO dice «ubicación ajena»", async () => {
    // El hueco que encontró la prueba de mutación: en ese instante
    // `filtros.ubicacionId` ya está puesto pero el `resultado` todavía es el
    // anterior, que NO trae la clave `ubicacion`. Un chequeo de truthiness
    // (`!total.ubicacion`) aplasta "ausente" con "null" y acusa de ajena a una
    // ubicación propia mientras carga. Hay que distinguir los TRES estados:
    // ausente, objeto y null.
    const usuario = userEvent.setup();
    renderizar();
    await esperarCarga();

    let resolver;
    obtenerDetalleDeKpi.mockReturnValue(
      new Promise((cumplir) => {
        resolver = cumplir;
      }),
    );
    await usuario.selectOptions(
      screen.getByTestId("kpi-detalle-ubicacion"),
      "u2",
    );

    // En vuelo: la tabla anterior sigue, atenuada, y no hay ningún cartel.
    expect(
      screen.queryByTestId("kpi-detalle-ubicacion-ajena"),
    ).not.toBeInTheDocument();
    expect(filas()).toHaveLength(1);

    resolver(
      stock({
        total: {
          ...stock().total,
          ubicacion: { id: "u2", nombre: "Depósito", unidades: 20, productos: 1 },
        },
      }),
    );
    await esperarCarga();

    expect(
      screen.queryByTestId("kpi-detalle-ubicacion-ajena"),
    ).not.toBeInTheDocument();
  });
});

/* =========================================================================
 * 6. Los vacíos, que no son errores
 * ======================================================================= */

describe("vacíos", () => {
  test("sin filas en el período, un cartel informativo SIN role=alert", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        items: [],
        paginacion: { pagina: 1, limite: 50, total: 0, totalPaginas: 0 },
      }),
    );
    renderizar();
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-vacio")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByTestId("kpi-detalle-error")).not.toBeInTheDocument();
  });

  test("una página pasada del final es otro estado, no «no hay datos»", async () => {
    // 200 con `items: []` pero `paginacion.total > 0`. Se ve igual que el
    // vacío si no se distingue, y la salida es otra: volver a la primera.
    //
    // Cómo se llega, ya que un cambio de filtro o de período resetea a la
    // página 1: se pide la página 2 y, entre el clic y la respuesta, alguien
    // borra filas. El backend contesta la página 2 —así que el cinturón la
    // acepta— pero ya no hay nada ahí.
    const usuario = userEvent.setup();
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 1, limite: 50, total: 120, totalPaginas: 3 } }),
    );
    renderizar();
    await esperarCarga();

    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        items: [],
        paginacion: { pagina: 2, limite: 50, total: 30, totalPaginas: 1 },
      }),
    );
    await usuario.click(screen.getByTestId("kpi-detalle-pagina-siguiente"));
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-pagina-vacia")).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-detalle-vacio")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Y la salida funciona: vuelve a pedir la página 1.
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 1, limite: 50, total: 30, totalPaginas: 1 } }),
    );
    await usuario.click(screen.getByTestId("kpi-detalle-volver-primera"));
    await esperarCarga();

    expect(ultimaLlamada()[1]).toMatchObject({ pagina: 1 });
    expect(filas()).toHaveLength(1);
  });
});

/* =========================================================================
 * 7. Paginación
 * ======================================================================= */

describe("paginación", () => {
  test("con 0 filas `totalPaginas` es 0 y no se dibuja «Página 1 de 0»", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        items: [],
        paginacion: { pagina: 1, limite: 50, total: 0, totalPaginas: 0 },
      }),
    );
    renderizar();
    await esperarCarga();

    expect(
      screen.queryByTestId("kpi-detalle-paginacion"),
    ).not.toBeInTheDocument();
    expect(detalle().textContent).not.toMatch(/de 0/);
  });

  test("con una sola página tampoco hay controles", async () => {
    renderizar();
    await esperarCarga();

    expect(
      screen.queryByTestId("kpi-detalle-paginacion"),
    ).not.toBeInTheDocument();
  });

  test("con varias páginas aparecen los controles y el indicador", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 1, limite: 50, total: 120, totalPaginas: 3 } }),
    );
    renderizar();
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-paginacion")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-detalle-pagina-actual")).toHaveTextContent(
      "Página 1 de 3",
    );
    expect(screen.getByTestId("kpi-detalle-pagina-anterior")).toBeDisabled();
    expect(screen.getByTestId("kpi-detalle-pagina-siguiente")).toBeEnabled();
  });

  test("«Mostrando X–Y de Z» sale del `limite` de la RESPUESTA, no del pedido", async () => {
    // El backend recorta en silencio cualquier límite por encima de 200 y
    // responde 200. La pantalla pide siempre el default (50) y no manda
    // `limite`, así que el 200 de acá sólo puede venir de la respuesta: si el
    // conteo se armara con lo pedido, diría «Mostrando 51–51» y mentiría.
    const usuario = userEvent.setup();
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 1, limite: 200, total: 437, totalPaginas: 3 } }),
    );
    renderizar();
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-mostrando")).toHaveTextContent(
      "Mostrando 1–1 de 437",
    );

    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 2, limite: 200, total: 437, totalPaginas: 3 } }),
    );
    await usuario.click(screen.getByTestId("kpi-detalle-pagina-siguiente"));
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-mostrando")).toHaveTextContent(
      "Mostrando 201–201 de 437",
    );
    // Y nunca se pidió un `limite`: el default del backend ya es el que sirve.
    expect(ultimaLlamada()[1].limite).toBeUndefined();
  });

  test("pasar de página pide la página nueva", async () => {
    const usuario = userEvent.setup();
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 1, limite: 50, total: 120, totalPaginas: 3 } }),
    );
    renderizar();
    await esperarCarga();

    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 2, limite: 50, total: 120, totalPaginas: 3 } }),
    );
    await usuario.click(screen.getByTestId("kpi-detalle-pagina-siguiente"));
    await esperarCarga();

    expect(ultimaLlamada()[1]).toMatchObject({ pagina: 2 });
    expect(screen.getByTestId("kpi-detalle-pagina-actual")).toHaveTextContent(
      "Página 2 de 3",
    );
  });

  test("los controles se mueven con la página PEDIDA, no con la que volvió", async () => {
    // Mientras el pedido está en vuelo, las dos difieren. Con la que volvió,
    // «Siguiente» vuelve a pedir la página que ya se está pidiendo.
    const usuario = userEvent.setup();
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 1, limite: 50, total: 120, totalPaginas: 3 } }),
    );
    renderizar();
    await esperarCarga();

    let resolver;
    obtenerDetalleDeKpi.mockReturnValue(
      new Promise((cumplir) => {
        resolver = cumplir;
      }),
    );
    await usuario.click(screen.getByTestId("kpi-detalle-pagina-siguiente"));

    // En vuelo: el indicador ya dice 2, aunque la respuesta siga diciendo 1.
    expect(screen.getByTestId("kpi-detalle-pagina-actual")).toHaveTextContent(
      "Página 2 de 3",
    );
    expect(screen.getByTestId("kpi-detalle-pagina-anterior")).toBeEnabled();

    resolver(
      stock({ paginacion: { pagina: 2, limite: 50, total: 120, totalPaginas: 3 } }),
    );
    await esperarCarga();
  });

  test("en la última página «Siguiente» queda deshabilitado", async () => {
    const usuario = userEvent.setup();
    const enPagina = (pagina) =>
      stock({ paginacion: { pagina, limite: 50, total: 120, totalPaginas: 3 } });

    obtenerDetalleDeKpi.mockResolvedValue(enPagina(1));
    renderizar();
    await esperarCarga();

    obtenerDetalleDeKpi.mockResolvedValue(enPagina(2));
    await usuario.click(screen.getByTestId("kpi-detalle-pagina-siguiente"));
    await esperarCarga();

    obtenerDetalleDeKpi.mockResolvedValue(enPagina(3));
    await usuario.click(screen.getByTestId("kpi-detalle-pagina-siguiente"));
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-pagina-actual")).toHaveTextContent(
      "Página 3 de 3",
    );
    expect(screen.getByTestId("kpi-detalle-pagina-siguiente")).toBeDisabled();
    expect(screen.getByTestId("kpi-detalle-pagina-anterior")).toBeEnabled();
  });
});

/* =========================================================================
 * 8. Filtros de stock
 * ======================================================================= */

describe("filtros de stock", () => {
  test("sólo el indicador stock tiene filtros", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(rotacion());
    renderizar({ indicador: "rotacion" });
    await esperarCarga();

    expect(screen.queryByTestId("kpi-detalle-filtros")).not.toBeInTheDocument();
  });

  test("el estado elegido queda marcado con aria-pressed", async () => {
    renderizar({ estado: "sinStock" });
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-estado-sin-stock")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("kpi-detalle-estado-todos")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  test("cambiar de filtro vuelve a la página 1", async () => {
    // Una página pasada del final es un 200 con `items: []` que se ve igual
    // que «no hay datos»: conservar la página deja mirando un vacío que parece
    // decir que no hay nada cuando sí hay.
    const usuario = userEvent.setup();
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 1, limite: 50, total: 120, totalPaginas: 3 } }),
    );
    renderizar();
    await esperarCarga();

    await usuario.click(screen.getByTestId("kpi-detalle-pagina-siguiente"));
    await esperarCarga();
    expect(ultimaLlamada()[1]).toMatchObject({ pagina: 2 });

    await usuario.click(screen.getByTestId("kpi-detalle-estado-normal"));
    await esperarCarga();

    expect(ultimaLlamada()[1]).toMatchObject({ pagina: 1, estado: "normal" });
  });

  test("`estado` y `sinVentas` se pueden combinar: son ortogonales", async () => {
    const usuario = userEvent.setup();
    renderizar({ estado: "normal" });
    await esperarCarga();

    await usuario.click(screen.getByTestId("kpi-detalle-sin-ventas"));
    await esperarCarga();

    expect(ultimaLlamada()[1]).toMatchObject({
      estado: "normal",
      sinVentas: true,
    });
  });

  test("elegir una ubicación limpia y deshabilita los otros filtros", async () => {
    // Combinados, el conjunto es más angosto que cualquier número del panel y
    // no reconcilia con ninguno. Por eso el eje de ubicación es excluyente, y
    // por eso no existe un cartel de «no reconcilia»: no se puede llegar.
    const usuario = userEvent.setup();
    renderizar({ estado: "normal" });
    await esperarCarga();

    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        total: {
          ...stock().total,
          ubicacion: { id: "u2", nombre: "Depósito", unidades: 20, productos: 1 },
        },
      }),
    );
    await usuario.selectOptions(
      screen.getByTestId("kpi-detalle-ubicacion"),
      "u2",
    );
    await esperarCarga();

    expect(ultimaLlamada()[1]).toMatchObject({ ubicacionId: "u2" });
    expect(ultimaLlamada()[1].estado).toBeUndefined();
    expect(ultimaLlamada()[1].sinVentas).toBe(false);

    expect(screen.getByTestId("kpi-detalle-estado-normal")).toBeDisabled();
    expect(screen.getByTestId("kpi-detalle-sin-ventas")).toBeDisabled();
  });

  test("en la vista por ubicación no se muestra el mínimo, y se explica", async () => {
    // El umbral es del PRODUCTO, no del estante: «40 de un mínimo de 50» al
    // lado de la etiqueta «Bien» parece una contradicción y no lo es.
    const usuario = userEvent.setup();
    renderizar();
    await esperarCarga();

    expect(
      screen.getByRole("columnheader", { name: "Mínimo" }),
    ).toBeInTheDocument();

    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        total: {
          ...stock().total,
          ubicacion: { id: "u2", nombre: "Depósito", unidades: 40, productos: 1 },
        },
        items: [
          { producto: producto({ id: "p10" }), cantidad: 40, umbral: 50, estado: "normal" },
        ],
      }),
    );
    await usuario.selectOptions(
      screen.getByTestId("kpi-detalle-ubicacion"),
      "u2",
    );
    await esperarCarga();

    expect(
      screen.queryByRole("columnheader", { name: "Mínimo" }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("kpi-detalle-umbral-global")).toHaveTextContent(
      /del producto completo/i,
    );
    // El estado global se sigue mostrando, y es "Bien" aunque 40 < 50.
    expect(filas()[0]).toHaveTextContent("Bien");
  });
});

/* =========================================================================
 * 9. Las filas
 * ======================================================================= */

describe("las filas", () => {
  test("stock: producto, cantidad, mínimo y estado", async () => {
    renderizar();
    await esperarCarga();

    const fila = filas()[0];
    expect(fila).toHaveAttribute("data-kpi-producto-id", "p1");
    expect(fila).toHaveTextContent("Yerba 1kg");
    expect(fila).toHaveTextContent("Sin stock");
  });

  test("stock: un umbral en 0 se lee «sin mínimo», no «0»", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        items: [{ producto: producto(), cantidad: 5, umbral: 0, estado: "normal" }],
      }),
    );
    renderizar();
    await esperarCarga();

    expect(filas()[0]).toHaveTextContent("sin mínimo");
  });

  test("stock: NUNCA marca «dado de baja», porque el backend filtra los activos", async () => {
    // El CTE `saldos` del backend filtra `p.activo`, así que `producto.activo`
    // en el detalle de stock es SIEMPRE `true`. Dibujar la marca sería código
    // que no se puede alcanzar.
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        items: [
          {
            producto: producto({ activo: false }),
            cantidad: 0,
            umbral: 10,
            estado: "sinStock",
          },
        ],
      }),
    );
    renderizar();
    await esperarCarga();

    expect(
      screen.queryByTestId("kpi-detalle-producto-dado-de-baja"),
    ).not.toBeInTheDocument();
  });

  test("rotación: `diasDeCobertura: null` NO es cero", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      rotacion({
        items: [
          {
            producto: producto(),
            ventas: 0,
            unidadesVendidas: 0,
            stockActual: 30,
            diasDeCobertura: null,
          },
        ],
      }),
    );
    renderizar({ indicador: "rotacion" });
    await esperarCarga();

    expect(
      screen.getByTestId("kpi-detalle-cobertura-sin-ritmo"),
    ).toHaveTextContent(/sin ventas, no hay ritmo/i);
    expect(
      screen.queryByTestId("kpi-detalle-cobertura-valor"),
    ).not.toBeInTheDocument();
  });

  test("rotación: `diasDeCobertura: 0` sí es un número", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      rotacion({
        items: [
          {
            producto: producto(),
            ventas: 5,
            unidadesVendidas: 15,
            stockActual: 0,
            diasDeCobertura: 0,
          },
        ],
      }),
    );
    renderizar({ indicador: "rotacion" });
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-cobertura-valor")).toHaveTextContent(
      "0 días",
    );
    expect(
      screen.queryByTestId("kpi-detalle-cobertura-sin-ritmo"),
    ).not.toBeInTheDocument();
  });

  test("rotación: un producto dado de baja se muestra, marcado", async () => {
    // Esconderlo haría que la suma de `items` no cerrara contra `total`.
    obtenerDetalleDeKpi.mockResolvedValue(
      rotacion({
        items: [
          {
            producto: producto({ activo: false }),
            ventas: 5,
            unidadesVendidas: 15,
            stockActual: 0,
            diasDeCobertura: null,
          },
        ],
      }),
    );
    renderizar({ indicador: "rotacion" });
    await esperarCarga();

    expect(filas()).toHaveLength(1);
    expect(
      screen.getByTestId("kpi-detalle-producto-dado-de-baja"),
    ).toHaveTextContent("(dado de baja)");
  });

  test("compras: `proveedor: null` es una fila más, no un crash", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      compras({
        total: {
          compras: 4,
          unidades: 100,
          proveedoresConCompras: 1,
          sinProveedor: { compras: 1, unidades: 10 },
          montos: null,
        },
        items: [
          {
            proveedor: { id: "pr1", nombre: "Molinos SA", activo: true },
            compras: 3,
            unidades: 90,
            ultimaCompra: "2026-11-20T15:00:00.000Z",
          },
          {
            proveedor: null,
            compras: 1,
            unidades: 10,
            ultimaCompra: "2026-11-18T15:00:00.000Z",
          },
        ],
        paginacion: { pagina: 1, limite: 50, total: 2, totalPaginas: 1 },
      }),
    );
    renderizar({ indicador: "comprasPorProveedor" });
    await esperarCarga();

    // Las dos son `kpi-detalle-fila`, para que contar filas siga cerrando
    // contra `paginacion.total`.
    expect(filas()).toHaveLength(2);

    const sinProveedor = screen.getByTestId("kpi-detalle-sin-proveedor");
    expect(sinProveedor).toHaveTextContent("Compras sin proveedor cargado");
    expect(filas()[1]).toHaveAttribute("data-sin-proveedor", "true");
    expect(filas()[0]).not.toHaveAttribute("data-sin-proveedor");
  });

  test("compras: un proveedor dado de baja se muestra, marcado", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      compras({
        items: [
          {
            proveedor: { id: "pr1", nombre: "Molinos SA", activo: false },
            compras: 3,
            unidades: 90,
            ultimaCompra: "2026-11-20T15:00:00.000Z",
          },
        ],
      }),
    );
    renderizar({ indicador: "comprasPorProveedor" });
    await esperarCarga();

    expect(
      screen.getByTestId("kpi-detalle-proveedor-dado-de-baja"),
    ).toHaveTextContent("(dado de baja)");
  });

  test("no se reordena nada en el cliente", async () => {
    // El orden ya viene resuelto del backend, y en rotación es EL MISMO del
    // panel a propósito, para poder comparar lado a lado.
    obtenerDetalleDeKpi.mockResolvedValue(
      rotacion({
        items: [
          { producto: producto({ id: "a", nombre: "Alta" }), ventas: 9, unidadesVendidas: 90, stockActual: 1, diasDeCobertura: 1 },
          { producto: producto({ id: "b", nombre: "Media" }), ventas: 5, unidadesVendidas: 50, stockActual: 1, diasDeCobertura: 1 },
          { producto: producto({ id: "c", nombre: "Baja" }), ventas: 1, unidadesVendidas: 10, stockActual: 1, diasDeCobertura: 1 },
        ],
        paginacion: { pagina: 1, limite: 50, total: 3, totalPaginas: 1 },
      }),
    );
    renderizar({ indicador: "rotacion" });
    await esperarCarga();

    expect(filas().map((fila) => fila.dataset.kpiProductoId)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});

/* =========================================================================
 * 10. Cruce de respuestas — el riesgo central
 * ======================================================================= */

describe("una respuesta vieja no pisa a una nueva", () => {
  test("dos cambios de página que vuelven al revés: queda el último pedido", async () => {
    const usuario = userEvent.setup();
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 1, limite: 50, total: 500, totalPaginas: 10 } }),
    );
    renderizar();
    await esperarCarga();

    const pendientes = [];
    obtenerDetalleDeKpi.mockImplementation(
      () => new Promise((cumplir) => pendientes.push(cumplir)),
    );

    await usuario.click(screen.getByTestId("kpi-detalle-pagina-siguiente")); // 2
    await usuario.click(screen.getByTestId("kpi-detalle-pagina-siguiente")); // 3

    const filaDe = (pagina, nombre) =>
      stock({
        items: [
          { producto: producto({ id: `p${pagina}`, nombre }), cantidad: 1, umbral: 2, estado: "bajoUmbral" },
        ],
        paginacion: { pagina, limite: 50, total: 500, totalPaginas: 10 },
      });

    // La de la página 3 vuelve PRIMERO y la de la 2 después: la vieja no
    // puede quedar en pantalla.
    pendientes[1](filaDe(3, "De la tres"));
    pendientes[0](filaDe(2, "De la dos"));

    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-pagina-actual")).toHaveTextContent(
      "Página 3 de 10",
    );
    expect(detalle()).toHaveTextContent("De la tres");
    expect(detalle()).not.toHaveTextContent("De la dos");
  });

  test("dos cambios de filtro que vuelven al revés: queda el último", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await esperarCarga();

    const pendientes = [];
    obtenerDetalleDeKpi.mockImplementation(
      () => new Promise((cumplir) => pendientes.push(cumplir)),
    );

    await usuario.click(screen.getByTestId("kpi-detalle-estado-normal"));
    await usuario.click(screen.getByTestId("kpi-detalle-estado-sin-stock"));

    pendientes[1](
      stock({
        items: [{ producto: producto({ nombre: "Faltante" }), cantidad: 0, umbral: 5, estado: "sinStock" }],
      }),
    );
    pendientes[0](
      stock({
        items: [{ producto: producto({ nombre: "Normalito" }), cantidad: 50, umbral: 5, estado: "normal" }],
      }),
    );

    await esperarCarga();

    expect(detalle()).toHaveTextContent("Faltante");
    expect(detalle()).not.toHaveTextContent("Normalito");
  });

  test("una respuesta de otro indicador se rechaza con un aviso, no en silencio", async () => {
    // Descartándola en silencio, el detalle se quedaba «cargando» para siempre
    // sin decir por qué. Es el bug que HU-23 ya se comió una vez.
    obtenerDetalleDeKpi.mockResolvedValue(rotacion());
    renderizar({ indicador: "stock" });
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-error")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /no es del indicador que pediste/i,
    );
  });

  test("una respuesta de otra página se rechaza con un aviso", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ paginacion: { pagina: 7, limite: 50, total: 500, totalPaginas: 10 } }),
    );
    renderizar();
    await esperarCarga();

    expect(screen.getByRole("alert")).toHaveTextContent(
      /no es de la página que pediste/i,
    );
  });

  test("una respuesta de otro rango se rechaza con un aviso", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({
        periodo: {
          ...PERIODO_RESPUESTA,
          desde: "2026-01-01T03:00:00.000Z",
          hasta: "2026-01-31T03:00:00.000Z",
        },
      }),
    );
    renderizar({
      periodo: { id: ID_PERSONALIZADO, desde: "2026-03-01", hasta: "2026-03-31" },
    });
    await esperarCarga();

    expect(screen.getByRole("alert")).toHaveTextContent(
      /no es del período que pediste/i,
    );
  });

  test("en la vía móvil NO se compara el período: el recorte a 90 es legítimo", async () => {
    // Pedir 90 y que el backend conteste con otros `dias` es lo que pasa
    // cuando recorta. Compararlo acá rechazaría una respuesta correcta.
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ periodo: { ...PERIODO_RESPUESTA, dias: 90 } }),
    );
    renderizar({ periodo: { id: "90" } });
    await esperarCarga();

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(filas()).toHaveLength(1);
  });

  test("un 2xx con otra forma no blanquea la pantalla", async () => {
    obtenerDetalleDeKpi.mockResolvedValue({ indicador: "stock" });
    renderizar();
    await esperarCarga();

    expect(screen.getByRole("alert")).toHaveTextContent(
      /no se pudo leer el detalle/i,
    );
  });
});

/* =========================================================================
 * 11. Errores
 * ======================================================================= */

describe("errores", () => {
  test("un 400 se muestra con el texto del backend, al lado y no por AvisoDeError", async () => {
    // Reintentar lo mismo da lo mismo: lo accionable es la fecha, que se
    // cambia en el selector del panel. Y el mensaje es el MISMO que devuelve
    // `GET /api/kpis`, porque los dos endpoints comparten la validación.
    const mensaje =
      "El período no puede abarcar más de 366 días y el pedido abarca 400";
    obtenerDetalleDeKpi.mockRejectedValue(fallo(400, mensaje));
    renderizar();
    await esperarCarga();

    const aviso = screen.getByTestId("kpi-detalle-periodo-error");
    expect(aviso).toHaveTextContent(mensaje);
    expect(aviso).toHaveAttribute("role", "alert");
    expect(screen.queryByTestId("kpi-detalle-error")).not.toBeInTheDocument();
  });

  test("un fallo de red va por AvisoDeError, con reintentar", async () => {
    const usuario = userEvent.setup();
    obtenerDetalleDeKpi.mockRejectedValue(new Error("Sin conexión"));
    renderizar();
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-error")).toBeInTheDocument();
    expect(screen.getByTestId("aviso-general")).toBeInTheDocument();

    obtenerDetalleDeKpi.mockResolvedValue(stock());
    await usuario.click(screen.getByRole("button", { name: /reintentar/i }));
    await esperarCarga();

    expect(filas()).toHaveLength(1);
  });

  test("un 401 se delega a AvisoDeError", async () => {
    obtenerDetalleDeKpi.mockRejectedValue(fallo(401, "Sesión vencida"));
    renderizar();
    await esperarCarga();

    expect(screen.getByTestId("aviso-sesion")).toBeInTheDocument();
  });

  test("un 403 muestra el aviso de permiso y no ofrece reintentar", async () => {
    obtenerDetalleDeKpi.mockRejectedValue(
      fallo(403, "Tu rol no puede ver los indicadores"),
    );
    renderizar();
    await esperarCarga();

    expect(screen.getByTestId("aviso-permiso")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /reintentar/i }),
    ).not.toBeInTheDocument();
  });

  test("un 404 va por el camino general y no rompe", async () => {
    obtenerDetalleDeKpi.mockRejectedValue(fallo(404, "No encontrado"));
    renderizar();
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-error")).toBeInTheDocument();
  });

  test("el error no borra lo que estaba en pantalla", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await esperarCarga();
    expect(filas()).toHaveLength(1);

    obtenerDetalleDeKpi.mockRejectedValue(new Error("Se cayó la red"));
    await usuario.click(screen.getByTestId("kpi-detalle-estado-normal"));
    await esperarCarga();

    expect(screen.getByTestId("kpi-detalle-error")).toBeInTheDocument();
    expect(filas()).toHaveLength(1);
  });
});

/* =========================================================================
 * 12. El desfasaje con el panel
 * ======================================================================= */

describe("desfasaje con el panel", () => {
  test("si los números coinciden, no avisa nada", async () => {
    // LA TRAMPA: el `generadoEn` del detalle es SIEMPRE posterior al del
    // panel, porque es un pedido posterior. Comparar sólo las marcas de tiempo
    // dibujaría el cartel siempre y nadie lo leería.
    renderizar({ esperado: { campo: "sinStock", valor: 1 } });
    await esperarCarga();

    expect(
      screen.queryByTestId("kpi-detalle-desfasaje"),
    ).not.toBeInTheDocument();
  });

  test("si no coinciden y la foto es posterior, avisa y ofrece refrescar", async () => {
    const alRefrescarPanel = vi.fn();
    const usuario = userEvent.setup();

    renderizar({
      esperado: { campo: "sinStock", valor: 5 },
      alRefrescarPanel,
    });
    await esperarCarga();

    const aviso = screen.getByTestId("kpi-detalle-desfasaje");
    expect(aviso).toHaveTextContent("5");
    expect(aviso).toHaveTextContent("1");
    // Los dos fueron 200: no falló nada, hay un dato nuevo.
    expect(aviso).not.toHaveAttribute("role", "alert");

    await usuario.click(screen.getByTestId("kpi-detalle-refrescar-panel"));
    expect(alRefrescarPanel).toHaveBeenCalledOnce();
  });

  test("si no coinciden pero la foto NO es posterior, no avisa", async () => {
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ generadoEn: "2026-11-22T13:00:00.000Z" }),
    );
    renderizar({ esperado: { campo: "sinStock", valor: 5 } });
    await esperarCarga();

    expect(
      screen.queryByTestId("kpi-detalle-desfasaje"),
    ).not.toBeInTheDocument();
  });

  test("sin `esperado` ni panel no se compara nada", async () => {
    renderizar({ esperado: undefined, panel: null });
    await esperarCarga();

    expect(
      screen.queryByTestId("kpi-detalle-desfasaje"),
    ).not.toBeInTheDocument();
  });

  test("al cambiar el período el `esperado` deja de valer y no avisa desfasaje", async () => {
    // El caso que encontró el review: `productosSinVentas` SÍ sigue al
    // período, así que al cambiarlo el detalle trae otro número
    // legítimamente. El panel se recarga solo y también trae el nuevo, pero
    // `esperado` quedó congelado del clic. Comparar contra él decía "el panel
    // dice 1 y acá son 3" cuando el panel también decía 3.
    const { rerender } = render(
      <MemoryRouter>
        <DetalleDeKpi
          indicador="stock"
          sinVentas
          periodo={PERIODO_MOVIL}
          panel={PANEL}
          esperado={{ campo: "productosSinVentas", valor: 1 }}
          alVolver={() => {}}
          alRefrescarPanel={() => {}}
        />
      </MemoryRouter>,
    );
    await esperarCarga();
    expect(
      screen.queryByTestId("kpi-detalle-desfasaje"),
    ).not.toBeInTheDocument();

    // Otro período: el detalle ahora trae 3 donde el panel había mostrado 1.
    obtenerDetalleDeKpi.mockResolvedValue(
      stock({ total: { ...stock().total, productosSinVentas: 3 } }),
    );
    rerender(
      <MemoryRouter>
        <DetalleDeKpi
          indicador="stock"
          sinVentas
          periodo={{ id: "7" }}
          panel={PANEL}
          esperado={{ campo: "productosSinVentas", valor: 1 }}
          alVolver={() => {}}
          alRefrescarPanel={() => {}}
        />
      </MemoryRouter>,
    );
    await esperarCarga();

    expect(ultimaLlamada()[1]).toMatchObject({ dias: 7 });
    expect(
      screen.queryByTestId("kpi-detalle-desfasaje"),
    ).not.toBeInTheDocument();
  });

  test("al cambiar de filtro el `esperado` deja de valer y no dice «coincide»", async () => {
    // El otro caso del review: se abre «Sin stock» (1 fila, esperado 1), se
    // cambia a «Bien» y por casualidad también da 1 fila. Sin invalidar el
    // esperado, la pantalla afirmaba que coincidía con el número que el
    // usuario tocó, que era otro número.
    const usuario = userEvent.setup();
    renderizar({
      estado: "sinStock",
      esperado: { campo: "sinStock", valor: 1 },
    });
    await esperarCarga();
    expect(screen.getByTestId("kpi-detalle-coincide")).toBeInTheDocument();

    await usuario.click(screen.getByTestId("kpi-detalle-estado-normal"));
    await esperarCarga();

    // Sigue habiendo 1 fila, pero ya no es el número que se tocó.
    expect(valor("kpi-detalle-filas").textContent).toBe("1");
    expect(screen.queryByTestId("kpi-detalle-coincide")).not.toBeInTheDocument();
  });
});

/* =========================================================================
 * 13. Volver al dashboard
 * ======================================================================= */

describe("volver", () => {
  test("el botón de volver avisa al consumidor", async () => {
    const alVolver = vi.fn();
    const usuario = userEvent.setup();

    renderizar({ alVolver });
    await esperarCarga();

    await usuario.click(screen.getByTestId("kpi-detalle-volver"));
    expect(alVolver).toHaveBeenCalledOnce();
  });

  test("la tabla tiene un `caption` para lectores de pantalla", async () => {
    renderizar();
    await esperarCarga();

    const tabla = screen.getByTestId("kpi-detalle-tabla");
    expect(within(tabla).getByText(/las filas que componen el indicador/i)).toBeInTheDocument();
  });
});
