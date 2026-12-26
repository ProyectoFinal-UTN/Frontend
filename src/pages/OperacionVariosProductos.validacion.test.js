import { describe, expect, test } from "vitest";
import {
  MENSAJES,
  tieneErrores,
  validarOperacion,
  validarRenglon,
} from "./OperacionVariosProductos.validacion";

const PRODUCTOS = [
  { id: "p1", nombre: "Yerba" },
  { id: "p2", nombre: "Coca-Cola" },
];

const UNA = { productos: PRODUCTOS, pideUbicacion: false };
const VARIAS = { productos: PRODUCTOS, pideUbicacion: true };

function renglon(datos = {}) {
  return { id: "r1", productoId: "p1", cantidad: "2", ubicacionId: "", ...datos };
}

describe("validarRenglon", () => {
  test("un renglón completo no tiene errores", () => {
    expect(validarRenglon(renglon(), UNA)).toEqual({});
  });

  test("sin producto pide elegirlo", () => {
    expect(validarRenglon(renglon({ productoId: "" }), UNA)).toEqual({
      productoId: MENSAJES.productoFaltante,
    });
  });

  test("un producto que no está en el catálogo pide quitarlo", () => {
    expect(validarRenglon(renglon({ productoId: "dado-de-baja" }), UNA)).toEqual({
      productoId: MENSAJES.productoInexistente,
    });
  });

  test.each([
    ["", "Ingresá cuántas unidades."],
    ["0", "Tiene que ser al menos 1."],
    ["1.5", "Tiene que ser un número entero, sin decimales ni signos."],
    ["-3", "Tiene que ser un número entero, sin decimales ni signos."],
    ["abc", "Tiene que ser un número entero, sin decimales ni signos."],
    ["2147483648", "No puede superar 2147483647."],
  ])("cantidad %j: %s (mismas reglas que HU-13)", (cantidad, mensaje) => {
    expect(validarRenglon(renglon({ cantidad }), UNA).cantidad).toBe(mensaje);
  });

  test("con varias ubicaciones, la ubicación es obligatoria", () => {
    expect(validarRenglon(renglon(), VARIAS)).toEqual({
      ubicacionId: MENSAJES.ubicacionFaltante,
    });
    expect(validarRenglon(renglon({ ubicacionId: "u1" }), VARIAS)).toEqual({});
  });

  test("con una sola ubicación no se pide: la resuelve el backend", () => {
    expect(validarRenglon(renglon({ ubicacionId: "" }), UNA)).toEqual({});
  });
});

describe("validarOperacion", () => {
  test("una operación válida no tiene errores", () => {
    const errores = validarOperacion(
      { tipo: "venta", renglones: [renglon()] },
      UNA,
    );

    expect(errores).toEqual({ porRenglon: {} });
    expect(tieneErrores(errores)).toBe(false);
  });

  test("sin tipo pide elegir venta o compra", () => {
    const errores = validarOperacion({ tipo: "", renglones: [renglon()] }, UNA);

    expect(errores.tipo).toBe(MENSAJES.tipo);
    expect(tieneErrores(errores)).toBe(true);
  });

  test("merma y ajuste no son tipos de esta operación", () => {
    expect(
      validarOperacion({ tipo: "merma", renglones: [renglon()] }, UNA).tipo,
    ).toBe(MENSAJES.tipo);
  });

  test("sin renglones pide agregar al menos un producto", () => {
    const errores = validarOperacion({ tipo: "venta", renglones: [] }, UNA);

    expect(errores.lista).toBe(MENSAJES.listaVacia);
    expect(tieneErrores(errores)).toBe(true);
  });

  test("más de 100 renglones no se acepta", () => {
    const renglones = Array.from({ length: 101 }, (_, i) =>
      renglon({ id: `r${i}` }),
    );

    expect(validarOperacion({ tipo: "venta", renglones }, UNA).lista).toBe(
      MENSAJES.listaLlena,
    );
  });

  test("100 renglones justos sí", () => {
    const renglones = Array.from({ length: 100 }, (_, i) =>
      renglon({ id: `r${i}` }),
    );

    expect(validarOperacion({ tipo: "venta", renglones }, UNA).lista).toBeUndefined();
  });

  test("los errores de cada renglón van por su id, solo los que tienen", () => {
    const errores = validarOperacion(
      {
        tipo: "venta",
        renglones: [
          renglon({ id: "r1" }),
          renglon({ id: "r2", cantidad: "0" }),
          renglon({ id: "r3", productoId: "x" }),
        ],
      },
      UNA,
    );

    expect(errores.porRenglon).toEqual({
      r2: { cantidad: "Tiene que ser al menos 1." },
      r3: { productoId: MENSAJES.productoInexistente },
    });
    expect(tieneErrores(errores)).toBe(true);
  });
});
