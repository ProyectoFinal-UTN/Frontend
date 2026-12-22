import { beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import OperacionVariosProductos from "./OperacionVariosProductos";

vi.mock("../services/productos", async (original) => ({
  ...(await original()),
  obtenerProductos: vi.fn(),
}));

vi.mock("../services/configuracion", async (original) => ({
  ...(await original()),
  obtenerUbicaciones: vi.fn(),
}));

vi.mock("../services/proveedores", async (original) => ({
  ...(await original()),
  obtenerProveedores: vi.fn(),
}));

vi.mock("../services/movimientos", async (original) => ({
  ...(await original()),
  registrarOperacion: vi.fn(),
}));

const { obtenerProductos } = await import("../services/productos");
const { obtenerUbicaciones } = await import("../services/configuracion");
const { obtenerProveedores } = await import("../services/proveedores");
const { registrarOperacion } = await import("../services/movimientos");

const PRODUCTOS = [
  { id: "p1", nombre: "Yerba Playadito 1kg" },
  { id: "p2", nombre: "Coca-Cola 500ml" },
  { id: "p3", nombre: "Galletitas Oreo" },
];

const UNA_UBICACION = [{ id: "u1", nombre: "Local" }];
const DOS_UBICACIONES = [
  { id: "u1", nombre: "Local" },
  { id: "u2", nombre: "Depósito" },
];

const PROVEEDORES = [{ id: "prov1", nombre: "Distribuidora Sur" }];

/** Muestra el `state` de la navegación, para ver que la precarga se borra. */
function EspiaDeState() {
  const { state } = useLocation();
  return <output data-testid="state">{JSON.stringify(state)}</output>;
}

function renderizar({ state } = {}) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/movimientos/varios", state }]}>
      <Routes>
        <Route
          path="/movimientos/varios"
          element={
            <>
              <OperacionVariosProductos />
              <EspiaDeState />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

/** Espera a que el formulario esté dibujado. */
async function listo() {
  await screen.findByRole("form", { name: "Operación de varios productos" });
}

async function agregar(usuario, productoId, cantidad, ubicacionId) {
  await usuario.selectOptions(screen.getByLabelText("Producto"), productoId);
  await usuario.type(screen.getByLabelText("Cantidad"), cantidad);
  if (ubicacionId) {
    await usuario.selectOptions(screen.getByLabelText("Ubicación"), ubicacionId);
  }
  await usuario.click(screen.getByRole("button", { name: "+ Agregar" }));
}

function renglones() {
  return screen.queryAllByTestId("operacion-renglon");
}

/** El campo de cantidad del renglón N (contando desde 1). */
function cantidadDel(numero) {
  return screen.getByLabelText(new RegExp(`^Cantidad, renglón ${numero},`));
}

function botonConfirmar(texto = /^confirmar/i) {
  return screen.getByRole("button", { name: texto });
}

function ultimoEnvio() {
  return registrarOperacion.mock.calls.at(-1)[0];
}

/** Un error como el que lanza `apiFetch`. */
function errorDeApi(mensaje, status, renglon) {
  const error = new Error(mensaje);
  error.status = status;
  if (renglon !== undefined) error.renglon = renglon;
  return error;
}

beforeEach(() => {
  vi.clearAllMocks();
  obtenerProductos.mockResolvedValue(PRODUCTOS);
  obtenerUbicaciones.mockResolvedValue(UNA_UBICACION);
  obtenerProveedores.mockResolvedValue(PROVEEDORES);
  registrarOperacion.mockResolvedValue({
    renglones: [
      { movimiento: { id: "m1" }, stock: { id: "s1", ubicacionId: "u1", cantidad: 18 } },
      { movimiento: { id: "m2" }, stock: { id: "s2", ubicacionId: "u1", cantidad: 7 } },
    ],
  });
});

describe("Carga de la pantalla", () => {
  test("avisa mientras trae los datos", () => {
    obtenerProductos.mockReturnValue(new Promise(() => {}));
    renderizar();

    expect(screen.getByText(/cargando datos/i)).toBeInTheDocument();
  });

  test("si falla la carga muestra el mensaje y deja reintentar", async () => {
    const usuario = userEvent.setup();
    obtenerProductos.mockRejectedValueOnce(new Error("No hay sesion activa"));
    renderizar();

    expect(await screen.findByRole("alert")).toHaveTextContent(/no hay sesion activa/i);

    await usuario.click(screen.getByRole("button", { name: "Reintentar" }));

    await listo();
  });

  test("sin productos lleva al catálogo", async () => {
    obtenerProductos.mockResolvedValue([]);
    renderizar();

    expect(
      await screen.findByRole("link", { name: /ir a productos/i }),
    ).toHaveAttribute("href", "/productos");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  test("sin ubicaciones lleva a configuración", async () => {
    obtenerUbicaciones.mockResolvedValue([]);
    renderizar();

    expect(
      await screen.findByRole("link", { name: /ir a configuración/i }),
    ).toHaveAttribute("href", "/configuracion?seccion=ubicaciones");
  });

  test("si fallan los proveedores la pantalla carga igual: son opcionales", async () => {
    obtenerProveedores.mockRejectedValue(new Error("sin red"));
    renderizar();

    await listo();
  });

  test("tiene un camino de vuelta al movimiento suelto", async () => {
    renderizar();

    expect(
      await screen.findByRole("link", { name: /volver a registrar un movimiento/i }),
    ).toHaveAttribute("href", "/movimientos/nuevo");
  });
});

describe("Agregar, quitar y editar renglones (punto 1)", () => {
  test("agrega productos a la lista y deja la barra lista para el siguiente", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();

    expect(screen.getByText(/todavía no agregaste productos/i)).toBeInTheDocument();

    await agregar(usuario, "p1", "2");
    await agregar(usuario, "p2", "3");

    expect(renglones()).toHaveLength(2);
    expect(renglones()[0]).toHaveTextContent("Yerba Playadito 1kg");
    expect(renglones()[1]).toHaveTextContent("Coca-Cola 500ml");
    expect(cantidadDel(1)).toHaveValue(2);
    expect(cantidadDel(2)).toHaveValue(3);

    expect(screen.getByLabelText("Producto")).toHaveValue("");
    expect(screen.getByLabelText("Cantidad")).toHaveValue(null);
    expect(screen.getByLabelText("Producto")).toHaveFocus();
  });

  test("agregar un producto que ya está suma la cantidad y lo avisa", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();

    await agregar(usuario, "p1", "2");
    await agregar(usuario, "p1", "3");

    expect(renglones()).toHaveLength(1);
    expect(cantidadDel(1)).toHaveValue(5);
    expect(screen.getByTestId("operacion-anuncio")).toHaveTextContent(
      "Sumamos 3 a Yerba Playadito 1kg: ahora son 5.",
    );
  });

  test("Enter en la cantidad de la barra agrega el producto", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();

    await usuario.selectOptions(screen.getByLabelText("Producto"), "p1");
    await usuario.type(screen.getByLabelText("Cantidad"), "4{Enter}");

    expect(renglones()).toHaveLength(1);
    expect(registrarOperacion).not.toHaveBeenCalled();
  });

  test("no agrega sin producto ni con una cantidad inválida", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();

    await usuario.click(screen.getByRole("button", { name: "+ Agregar" }));

    expect(screen.getByText("Elegí el producto.")).toBeInTheDocument();
    expect(screen.getByLabelText("Producto")).toHaveFocus();

    await usuario.selectOptions(screen.getByLabelText("Producto"), "p1");
    await usuario.type(screen.getByLabelText("Cantidad"), "0");
    await usuario.click(screen.getByRole("button", { name: "+ Agregar" }));

    expect(screen.getByText("Tiene que ser al menos 1.")).toBeInTheDocument();
    expect(renglones()).toHaveLength(0);
  });

  test("editar la cantidad de un renglón actualiza el total", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await agregar(usuario, "p1", "2");

    await usuario.clear(cantidadDel(1));
    await usuario.type(cantidadDel(1), "7");

    expect(screen.getByTestId("operacion-total")).toHaveTextContent(
      "1 producto · 7 unidades",
    );
  });

  test("quitar el del medio no mezcla las cantidades ni los errores de los otros", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));

    await agregar(usuario, "p1", "1");
    await agregar(usuario, "p2", "2");
    await agregar(usuario, "p3", "3");

    // El tercero queda con un error, para ver que lo sigue teniendo después.
    await usuario.clear(cantidadDel(3));
    await usuario.click(botonConfirmar());
    expect(within(renglones()[2]).getByText("Ingresá cuántas unidades.")).toBeInTheDocument();

    await usuario.click(
      screen.getByRole("button", { name: "Quitar Coca-Cola 500ml (renglón 2)" }),
    );

    expect(renglones()).toHaveLength(2);
    expect(renglones()[0]).toHaveTextContent("Yerba Playadito 1kg");
    expect(cantidadDel(1)).toHaveValue(1);
    expect(renglones()[1]).toHaveTextContent("Galletitas Oreo");
    expect(cantidadDel(2)).toHaveValue(null);
    expect(within(renglones()[1]).getByText("Ingresá cuántas unidades.")).toBeInTheDocument();
    // El foco pasa al renglón que ocupó su lugar.
    expect(cantidadDel(2)).toHaveFocus();
  });

  test("quitar el último lleva el foco a la barra de agregar", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await agregar(usuario, "p1", "1");

    await usuario.click(screen.getByRole("button", { name: /^quitar/i }));

    expect(renglones()).toHaveLength(0);
    expect(screen.getByLabelText("Producto")).toHaveFocus();
  });
});

describe("Total de unidades (punto 3)", () => {
  test("muestra cuántos productos y cuántas unidades se van a registrar", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();

    expect(screen.getByTestId("operacion-total")).toHaveTextContent(
      "0 productos · 0 unidades",
    );

    await agregar(usuario, "p1", "2");
    await agregar(usuario, "p2", "3");

    expect(screen.getByTestId("operacion-total")).toHaveTextContent(
      "2 productos · 5 unidades",
    );
  });

  test("una cantidad borrada no suma", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await agregar(usuario, "p1", "2");
    await agregar(usuario, "p2", "3");

    await usuario.clear(cantidadDel(1));

    expect(screen.getByTestId("operacion-total")).toHaveTextContent(
      "2 productos · 3 unidades",
    );
  });
});

describe("Proveedor único en las compras (punto 2)", () => {
  test("solo aparece en una compra", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();

    expect(screen.queryByLabelText("Proveedor (opcional)")).not.toBeInTheDocument();

    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    expect(screen.queryByLabelText("Proveedor (opcional)")).not.toBeInTheDocument();

    await usuario.click(screen.getByRole("radio", { name: /compra/i }));
    expect(screen.getByLabelText("Proveedor (opcional)")).toBeInTheDocument();
  });

  test("no aparece si el comercio no tiene proveedores", async () => {
    const usuario = userEvent.setup();
    obtenerProveedores.mockResolvedValue([]);
    renderizar();
    await listo();

    await usuario.click(screen.getByRole("radio", { name: /compra/i }));

    expect(screen.queryByLabelText("Proveedor (opcional)")).not.toBeInTheDocument();
  });

  test("una compra viaja con el proveedor elegido", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();

    await usuario.click(screen.getByRole("radio", { name: /compra/i }));
    await usuario.selectOptions(screen.getByLabelText("Proveedor (opcional)"), "prov1");
    await agregar(usuario, "p1", "2");
    await usuario.click(botonConfirmar("Confirmar compra"));

    expect(ultimoEnvio()).toMatchObject({ tipo: "compra", proveedorId: "prov1" });
  });

  test("pasar de compra a venta borra el proveedor y conserva los renglones", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();

    await usuario.click(screen.getByRole("radio", { name: /compra/i }));
    await usuario.selectOptions(screen.getByLabelText("Proveedor (opcional)"), "prov1");
    await agregar(usuario, "p1", "2");
    await agregar(usuario, "p2", "1");

    await usuario.click(screen.getByRole("radio", { name: /venta/i }));

    expect(renglones()).toHaveLength(2);
    expect(screen.queryByLabelText("Proveedor (opcional)")).not.toBeInTheDocument();

    await usuario.click(botonConfirmar("Confirmar venta"));
    expect(ultimoEnvio()).toMatchObject({ tipo: "venta", proveedorId: "" });

    // Y si vuelven a compra, el proveedor no reaparece elegido solo.
    await usuario.click(screen.getByRole("radio", { name: /compra/i }));
    expect(screen.getByLabelText("Proveedor (opcional)")).toHaveValue("");
  });
});

describe("Ubicación por renglón (punto 6: no pedir lo que no tiene alternativa)", () => {
  test("con una sola ubicación no se pide en ningún lado", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await agregar(usuario, "p1", "2");

    expect(screen.queryByLabelText("Ubicación")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Ubicación, renglón/)).not.toBeInTheDocument();
  });

  test("con varias se pide al agregar y se puede cambiar en cada renglón", async () => {
    const usuario = userEvent.setup();
    obtenerUbicaciones.mockResolvedValue(DOS_UBICACIONES);
    renderizar();
    await listo();

    await usuario.selectOptions(screen.getByLabelText("Producto"), "p1");
    await usuario.type(screen.getByLabelText("Cantidad"), "2");
    await usuario.click(screen.getByRole("button", { name: "+ Agregar" }));
    expect(screen.getByText("Elegí la ubicación.")).toBeInTheDocument();

    await usuario.selectOptions(screen.getByLabelText("Ubicación"), "u2");
    await usuario.click(screen.getByRole("button", { name: "+ Agregar" }));

    const ubicacionDelRenglon = screen.getByLabelText(/^Ubicación, renglón 1,/);
    expect(ubicacionDelRenglon).toHaveValue("u2");

    await usuario.selectOptions(ubicacionDelRenglon, "u1");
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await usuario.click(botonConfirmar());

    expect(ultimoEnvio().renglones[0]).toMatchObject({
      productoId: "p1",
      cantidad: "2",
      ubicacionId: "u1",
    });
  });

  test("la ubicación queda elegida para el próximo producto", async () => {
    const usuario = userEvent.setup();
    obtenerUbicaciones.mockResolvedValue(DOS_UBICACIONES);
    renderizar();
    await listo();

    await agregar(usuario, "p1", "2", "u2");

    expect(screen.getByLabelText("Ubicación")).toHaveValue("u2");
  });
});

describe("Validación al confirmar", () => {
  test("sin tipo no envía y lleva el foco a elegirlo", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await agregar(usuario, "p1", "2");

    await usuario.click(botonConfirmar("Confirmar operación"));

    expect(screen.getByText("Elegí si es una venta o una compra.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /venta/i })).toHaveFocus();
    expect(registrarOperacion).not.toHaveBeenCalled();
  });

  test("sin productos no envía", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));

    await usuario.click(botonConfirmar());

    expect(screen.getByText("Agregá al menos un producto.")).toBeInTheDocument();
    expect(registrarOperacion).not.toHaveBeenCalled();
  });

  test("un renglón inválido se marca y se nombra arriba", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await agregar(usuario, "p1", "2");
    await agregar(usuario, "p2", "3");

    await usuario.clear(cantidadDel(2));
    await usuario.click(botonConfirmar());

    expect(screen.getByText(/revisá el renglón 2 antes de confirmar/i)).toBeInTheDocument();
    expect(cantidadDel(2)).toHaveAttribute("aria-invalid", "true");
    expect(cantidadDel(2)).toHaveFocus();
    expect(registrarOperacion).not.toHaveBeenCalled();
  });

  test("Enter en un renglón no confirma la operación", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await agregar(usuario, "p1", "2");

    await usuario.type(cantidadDel(1), "{Enter}");

    expect(registrarOperacion).not.toHaveBeenCalled();
  });
});

describe("Si un renglón falla no se registra nada y se ve cuál (punto 4)", () => {
  /** Venta con dos renglones lista para confirmar. */
  async function ventaDeDos(usuario) {
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await agregar(usuario, "p1", "2");
    await agregar(usuario, "p2", "12");
  }

  test("un 409 en el renglón 1 (el segundo) marca ese y no pierde lo cargado", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(
      errorDeApi(
        "Stock insuficiente: hay 10 unidades disponibles y se intentan descontar 12",
        409,
        1,
      ),
    );
    await ventaDeDos(usuario);

    await usuario.click(botonConfirmar());

    const resumen = await screen.findByTestId("operacion-error-renglon");
    expect(resumen).toHaveTextContent("No se registró nada.");
    expect(resumen).toHaveTextContent("Revisá el renglón 2 (Coca-Cola 500ml)");

    // El mensaje del backend, tal cual, en el renglón que corresponde.
    expect(
      within(renglones()[1]).getByText(/hay 10 unidades disponibles/),
    ).toBeInTheDocument();
    expect(
      within(renglones()[0]).queryByText(/hay 10 unidades disponibles/),
    ).not.toBeInTheDocument();
    expect(cantidadDel(2)).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(cantidadDel(2)).toHaveFocus());

    // Lo cargado sigue ahí.
    expect(renglones()).toHaveLength(2);
    expect(cantidadDel(1)).toHaveValue(2);
    expect(cantidadDel(2)).toHaveValue(12);
    expect(screen.getByRole("radio", { name: /venta/i })).toBeChecked();
  });

  test("un 409 en el renglón 0 marca el primero: el 0 es un renglón válido", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(
      errorDeApi("Stock insuficiente: hay 1 unidad disponible y se intentan descontar 2", 409, 0),
    );
    await ventaDeDos(usuario);

    await usuario.click(botonConfirmar());

    expect(await screen.findByTestId("operacion-error-renglon")).toHaveTextContent(
      "Revisá el renglón 1 (Yerba Playadito 1kg)",
    );
    expect(within(renglones()[0]).getByText(/hay 1 unidad disponible/)).toBeInTheDocument();
  });

  test("un 404 de producto marca el renglón entero y le da el foco", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(errorDeApi("El producto no existe", 404, 0));
    await ventaDeDos(usuario);

    await usuario.click(botonConfirmar());

    expect(
      await within(renglones()[0]).findByText("El producto no existe"),
    ).toBeInTheDocument();
    await waitFor(() => expect(renglones()[0]).toHaveFocus());
  });

  test("corregir el renglón marcado saca la marca y deja reenviar todo", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(
      errorDeApi("Stock insuficiente: hay 10 unidades disponibles", 409, 1),
    );
    await ventaDeDos(usuario);
    await usuario.click(botonConfirmar());
    await screen.findByTestId("operacion-error-renglon");

    await usuario.clear(cantidadDel(2));
    await usuario.type(cantidadDel(2), "10");

    expect(screen.queryByTestId("operacion-error-renglon")).not.toBeInTheDocument();
    expect(screen.queryByText(/hay 10 unidades disponibles/)).not.toBeInTheDocument();

    await usuario.click(botonConfirmar());

    expect(registrarOperacion).toHaveBeenCalledTimes(2);
    expect(ultimoEnvio().renglones.map((r) => r.cantidad)).toEqual(["2", "10"]);
  });

  test("«Ir al renglón» lleva al renglón que falló", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(
      errorDeApi("Stock insuficiente", 409, 1),
    );
    await ventaDeDos(usuario);
    await usuario.click(botonConfirmar());
    await screen.findByTestId("operacion-error-renglon");
    await usuario.click(screen.getByLabelText("Producto"));

    await usuario.click(screen.getByRole("button", { name: "Ir al renglón 2" }));

    expect(cantidadDel(2)).toHaveFocus();
  });

  test("un error de la operación entera se muestra arriba con su salida", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(errorDeApi("El proveedor no existe", 404));
    await ventaDeDos(usuario);

    await usuario.click(botonConfirmar());

    const error = await screen.findByTestId("operacion-error");
    expect(error).toHaveTextContent("El proveedor no existe");
    expect(within(error).getByRole("button", { name: "Actualizar datos" })).toBeInTheDocument();
    expect(renglones()).toHaveLength(2);
  });

  test("si se corta la red no dice que falló: manda a revisar el historial", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await ventaDeDos(usuario);

    await usuario.click(botonConfirmar());

    const error = await screen.findByTestId("operacion-error");
    expect(error).toHaveTextContent(
      "No pudimos confirmar si la operación se registró. Revisá el historial antes de volver a intentar.",
    );
    expect(
      within(error).getByRole("link", { name: /ver ventas en el historial/i }),
    ).toHaveAttribute("href", "/movimientos?tipo=venta");
    expect(renglones()).toHaveLength(2);
  });

  test("el aviso de corte no se borra al editar, y el botón pide haber revisado", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await ventaDeDos(usuario);
    await usuario.click(botonConfirmar());
    await screen.findByTestId("operacion-error");

    // Corregir algo no saca el aviso: es justo lo que dice que antes de
    // reenviar hay que mirar el historial.
    await usuario.clear(cantidadDel(1));
    await usuario.type(cantidadDel(1), "3");
    await agregar(usuario, "p3", "1");

    expect(screen.getByTestId("operacion-error")).toHaveTextContent(
      /no pudimos confirmar si la operación se registró/i,
    );
    expect(
      screen.getByRole("button", { name: "Ya revisé el historial: confirmar de nuevo" }),
    ).toBeInTheDocument();
    expect(registrarOperacion).toHaveBeenCalledTimes(1);

    // Reenviar es una decisión explícita, y si sale bien el aviso se va.
    await usuario.click(
      screen.getByRole("button", { name: "Ya revisé el historial: confirmar de nuevo" }),
    );

    await screen.findByTestId("operacion-confirmacion");
    expect(registrarOperacion).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("operacion-error")).not.toBeInTheDocument();
    expect(botonConfirmar("Confirmar venta")).toBeInTheDocument();
  });

  test("«Actualizar datos» recarga las listas sin perder lo cargado", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(errorDeApi("El proveedor no existe", 404));
    await ventaDeDos(usuario);
    await usuario.click(botonConfirmar());
    const error = await screen.findByTestId("operacion-error");
    expect(obtenerProductos).toHaveBeenCalledTimes(1);

    await usuario.click(within(error).getByRole("button", { name: "Actualizar datos" }));

    await waitFor(() =>
      expect(screen.queryByTestId("operacion-error")).not.toBeInTheDocument(),
    );
    expect(obtenerProductos).toHaveBeenCalledTimes(2);
    expect(renglones()).toHaveLength(2);
    expect(cantidadDel(2)).toHaveValue(12);
  });

  test("si «Actualizar datos» falla, lo dice y no tira la lista", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(errorDeApi("El proveedor no existe", 404));
    await ventaDeDos(usuario);
    await usuario.click(botonConfirmar());
    const error = await screen.findByTestId("operacion-error");
    obtenerProductos.mockRejectedValueOnce(new Error("Error interno del servidor"));

    await usuario.click(within(error).getByRole("button", { name: "Actualizar datos" }));

    expect(
      await screen.findByText("Error interno del servidor"),
    ).toBeInTheDocument();
    expect(renglones()).toHaveLength(2);
  });

  test("un 5xx se trata igual que un corte: puede haberse registrado", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(errorDeApi("Bad Gateway", 502));
    await ventaDeDos(usuario);

    await usuario.click(botonConfirmar());

    expect(await screen.findByTestId("operacion-error")).toHaveTextContent(
      /no pudimos confirmar si la operación se registró/i,
    );
  });

  test("con la sesión vencida ofrece volver a entrar", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockRejectedValueOnce(errorDeApi("No hay sesion activa", 401));
    await ventaDeDos(usuario);

    await usuario.click(botonConfirmar());

    expect(
      await screen.findByRole("link", { name: "Volver a iniciar sesión" }),
    ).toHaveAttribute("href", "/login");
  });
});

describe("Doble envío", () => {
  test("doble click en confirmar manda un solo pedido", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockReturnValue(new Promise(() => {}));
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await agregar(usuario, "p1", "2");

    await usuario.dblClick(botonConfirmar());

    expect(registrarOperacion).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Registrando…" })).toBeDisabled();
  });

  test("dos envíos seguidos del formulario mandan uno solo (el candado, no el botón)", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockReturnValue(new Promise(() => {}));
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await agregar(usuario, "p1", "2");

    // `submit` directo sobre el form: no pasa por el botón deshabilitado, así
    // que lo único que puede frenar el segundo es `enVuelo`.
    const formulario = screen.getByRole("form", { name: "Operación de varios productos" });
    fireEvent.submit(formulario);
    fireEvent.submit(formulario);

    expect(registrarOperacion).toHaveBeenCalledTimes(1);
  });
});

describe("Renglones precargados desde afuera (punto 5)", () => {
  test("con datos válidos arma la lista y no registra nada solo", async () => {
    renderizar({
      state: {
        tipo: "compra",
        proveedorId: "prov1",
        renglones: [
          { productoId: "p1", cantidad: 2 },
          { productoId: "p2", cantidad: 6 },
        ],
      },
    });
    await listo();

    expect(renglones()).toHaveLength(2);
    expect(cantidadDel(1)).toHaveValue(2);
    expect(cantidadDel(2)).toHaveValue(6);
    expect(screen.getByRole("radio", { name: /compra/i })).toBeChecked();
    expect(screen.getByLabelText("Proveedor (opcional)")).toHaveValue("prov1");
    expect(screen.getByTestId("operacion-precarga")).toHaveTextContent(
      "Cargamos 2 productos. Revisalos y confirmá: todavía no se registró nada.",
    );
    expect(screen.getByTestId("operacion-total")).toHaveTextContent(
      "2 productos · 8 unidades",
    );
    expect(registrarOperacion).not.toHaveBeenCalled();
  });

  test("borra el state apenas lo lee: recargar no vuelve a precargar", async () => {
    renderizar({
      state: { tipo: "venta", renglones: [{ productoId: "p1", cantidad: 2 }] },
    });
    await listo();

    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("null"));
    // La lista que ya se leyó sigue en pantalla.
    expect(renglones()).toHaveLength(1);
  });

  test("un producto que no existe se marca sin romper los demás", async () => {
    const usuario = userEvent.setup();
    renderizar({
      state: {
        tipo: "venta",
        renglones: [
          { productoId: "dado-de-baja", cantidad: 1 },
          { productoId: "p2", cantidad: 3 },
        ],
      },
    });
    await listo();

    expect(renglones()).toHaveLength(2);
    expect(renglones()[0]).toHaveTextContent("Producto que no está en el catálogo");
    expect(
      within(renglones()[0]).getByText(
        "Este producto ya no está en el catálogo. Quitalo para seguir.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/revisá el renglón 1 antes de confirmar/i)).toBeInTheDocument();
    expect(cantidadDel(2)).toHaveValue(3);

    await usuario.click(
      screen.getByRole("button", {
        name: "Quitar Producto que no está en el catálogo (renglón 1)",
      }),
    );
    await usuario.click(botonConfirmar());

    expect(ultimoEnvio().renglones).toEqual([
      expect.objectContaining({ productoId: "p2", cantidad: "3" }),
    ]);
  });

  test("una cantidad inválida llega marcada en su campo", async () => {
    renderizar({
      state: { renglones: [{ productoId: "p1", cantidad: 0 }] },
    });
    await listo();

    expect(cantidadDel(1)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Tiene que ser al menos 1.")).toBeInTheDocument();
  });

  test("avisa lo que no se pudo leer", async () => {
    renderizar({
      state: { renglones: [{ productoId: "p1", cantidad: 1 }, "basura", null] },
    });
    await listo();

    expect(screen.getByTestId("operacion-precarga")).toHaveTextContent(
      "2 renglones no se pudieron leer y quedaron afuera.",
    );
  });

  // `fireEvent` y no `userEvent`: con 100 renglones en jsdom cada tecla
  // simulada redibuja la lista entera y el test pasa del tiempo límite. Acá no
  // importa cómo se escribe, sino qué pasa al agregar el 101.
  test("con 100 renglones no deja agregar otro producto, y lo explica", async () => {
    const cien = Array.from({ length: 100 }, (_, i) => ({
      productoId: `otro-${i}`,
      cantidad: 1,
    }));
    renderizar({ state: { tipo: "venta", renglones: cien } });
    await listo();
    expect(renglones()).toHaveLength(100);

    fireEvent.change(screen.getByLabelText("Producto"), { target: { value: "p1" } });
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "+ Agregar" }));

    expect(
      screen.getByText(
        "Una operación puede tener hasta 100 productos. Registrá el resto en otra.",
      ),
    ).toBeInTheDocument();
    expect(renglones()).toHaveLength(100);
  }, 15000);

  test("sin precarga arranca vacía y sin aviso", async () => {
    renderizar();
    await listo();

    expect(renglones()).toHaveLength(0);
    expect(screen.queryByTestId("operacion-precarga")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /venta/i })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: /compra/i })).not.toBeChecked();
  });
});

describe("Éxito", () => {
  test("confirma con el stock que quedó y deja la lista vacía para la próxima", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await agregar(usuario, "p1", "2");
    await agregar(usuario, "p2", "3");

    await usuario.click(botonConfirmar("Confirmar venta"));

    expect(registrarOperacion).toHaveBeenCalledTimes(1);
    expect(ultimoEnvio()).toEqual({
      tipo: "venta",
      proveedorId: "",
      renglones: [
        expect.objectContaining({ productoId: "p1", cantidad: "2", ubicacionId: "" }),
        expect.objectContaining({ productoId: "p2", cantidad: "3", ubicacionId: "" }),
      ],
    });

    const confirmacion = await screen.findByTestId("operacion-confirmacion");
    expect(confirmacion).toHaveTextContent(
      "Listo. Registramos la venta: 2 productos, 5 unidades.",
    );
    expect(confirmacion).toHaveTextContent("Yerba Playadito 1kg: quedó con 18 unidades en Local.");
    expect(confirmacion).toHaveTextContent("Coca-Cola 500ml: quedó con 7 unidades en Local.");
    await waitFor(() => expect(confirmacion).toHaveFocus());

    expect(renglones()).toHaveLength(0);
    expect(screen.getByTestId("operacion-total")).toHaveTextContent("0 productos · 0 unidades");
    // El tipo queda: lo normal es registrar varias ventas seguidas.
    expect(screen.getByRole("radio", { name: /venta/i })).toBeChecked();
  });

  test("el saldo se muestra en la unidad del producto (kg, no «unidades»)", async () => {
    const usuario = userEvent.setup();
    obtenerProductos.mockResolvedValue([
      { id: "p1", nombre: "Queso cremoso", unidadMedida: "kg" },
      { id: "p2", nombre: "Coca-Cola 500ml", unidadMedida: "unidad" },
    ]);
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await agregar(usuario, "p1", "2");
    await agregar(usuario, "p2", "3");

    await usuario.click(botonConfirmar());

    const confirmacion = await screen.findByTestId("operacion-confirmacion");
    expect(confirmacion).toHaveTextContent("Queso cremoso: quedó con 18 kg en Local.");
    expect(confirmacion).toHaveTextContent("Coca-Cola 500ml: quedó con 7 unidades en Local.");
  });

  test("después de una compra el proveedor se vacía", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /compra/i }));
    await usuario.selectOptions(screen.getByLabelText("Proveedor (opcional)"), "prov1");
    await agregar(usuario, "p1", "2");

    await usuario.click(botonConfirmar("Confirmar compra"));

    await screen.findByTestId("operacion-confirmacion");
    expect(screen.getByLabelText("Proveedor (opcional)")).toHaveValue("");
  });

  test("con una respuesta ilegible confirma igual, sin el detalle", async () => {
    const usuario = userEvent.setup();
    registrarOperacion.mockResolvedValueOnce(null);
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await agregar(usuario, "p1", "2");

    await usuario.click(botonConfirmar());

    const confirmacion = await screen.findByTestId("operacion-confirmacion");
    expect(confirmacion).toHaveTextContent(
      "Listo. Registramos la venta: 1 producto, 2 unidades.",
    );
    expect(within(confirmacion).queryByRole("listitem")).not.toBeInTheDocument();
  });

  test("la confirmación se va cuando empieza la operación siguiente", async () => {
    const usuario = userEvent.setup();
    renderizar();
    await listo();
    await usuario.click(screen.getByRole("radio", { name: /venta/i }));
    await agregar(usuario, "p1", "2");
    await usuario.click(botonConfirmar());
    await screen.findByTestId("operacion-confirmacion");

    await usuario.selectOptions(screen.getByLabelText("Producto"), "p2");

    expect(screen.queryByTestId("operacion-confirmacion")).not.toBeInTheDocument();
  });
});
