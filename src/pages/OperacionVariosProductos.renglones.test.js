import { describe, expect, test } from "vitest";
import {
  agregarOSumar,
  crearRenglon,
  leerPrecarga,
  totalUnidades,
} from "./OperacionVariosProductos.renglones";

const UNA_UBICACION = [{ id: "u1", nombre: "Local" }];
const DOS_UBICACIONES = [
  { id: "u1", nombre: "Local" },
  { id: "u2", nombre: "Depósito" },
];
const PROVEEDORES = [{ id: "prov1", nombre: "Distribuidora Sur" }];

const LISTAS = { ubicaciones: UNA_UBICACION, proveedores: PROVEEDORES };
const LISTAS_VARIAS = { ubicaciones: DOS_UBICACIONES, proveedores: PROVEEDORES };

/** Los renglones sin el id, que cambia en cada corrida. */
function sinId(renglones) {
  return renglones.map(({ productoId, cantidad, ubicacionId }) => ({
    productoId,
    cantidad,
    ubicacionId,
  }));
}

describe("crearRenglon", () => {
  test("cada renglón tiene un id propio, aunque sea el mismo producto", () => {
    const a = crearRenglon({ productoId: "p1", cantidad: "1" });
    const b = crearRenglon({ productoId: "p1", cantidad: "1" });

    expect(a.id).not.toBe(b.id);
  });

  test("la cantidad queda como texto, que es lo que maneja un input", () => {
    expect(crearRenglon({ productoId: "p1", cantidad: 3 }).cantidad).toBe("3");
  });
});

describe("agregarOSumar", () => {
  test("un producto nuevo se agrega al final", () => {
    const inicial = [crearRenglon({ productoId: "p1", cantidad: "2" })];

    const { renglones, sumadoA, lleno } = agregarOSumar(inicial, {
      productoId: "p2",
      cantidad: "1",
      ubicacionId: "",
    });

    expect(sinId(renglones)).toEqual([
      { productoId: "p1", cantidad: "2", ubicacionId: "" },
      { productoId: "p2", cantidad: "1", ubicacionId: "" },
    ]);
    expect(sumadoA).toBeNull();
    expect(lleno).toBe(false);
  });

  test("el mismo producto en la misma ubicación suma la cantidad", () => {
    const existente = crearRenglon({ productoId: "p1", cantidad: "2", ubicacionId: "u1" });

    const { renglones, sumadoA } = agregarOSumar([existente], {
      productoId: "p1",
      cantidad: "3",
      ubicacionId: "u1",
    });

    expect(renglones).toHaveLength(1);
    expect(renglones[0]).toMatchObject({ id: existente.id, cantidad: "5" });
    expect(sumadoA).toMatchObject({ id: existente.id, cantidad: "5" });
  });

  test("el mismo producto en otra ubicación es otro renglón", () => {
    const inicial = [crearRenglon({ productoId: "p1", cantidad: "2", ubicacionId: "u1" })];

    const { renglones } = agregarOSumar(inicial, {
      productoId: "p1",
      cantidad: "3",
      ubicacionId: "u2",
    });

    expect(renglones).toHaveLength(2);
  });

  test("si la cantidad que estaba es inválida, no suma: agrega aparte", () => {
    const inicial = [crearRenglon({ productoId: "p1", cantidad: "abc" })];

    const { renglones, sumadoA } = agregarOSumar(inicial, {
      productoId: "p1",
      cantidad: "3",
      ubicacionId: "",
    });

    expect(sinId(renglones)).toEqual([
      { productoId: "p1", cantidad: "abc", ubicacionId: "" },
      { productoId: "p1", cantidad: "3", ubicacionId: "" },
    ]);
    expect(sumadoA).toBeNull();
  });

  test("con 100 renglones no agrega uno nuevo y avisa", () => {
    const inicial = Array.from({ length: 100 }, (_, i) =>
      crearRenglon({ productoId: `p${i}`, cantidad: "1" }),
    );

    const resultado = agregarOSumar(inicial, {
      productoId: "otro",
      cantidad: "1",
      ubicacionId: "",
    });

    expect(resultado.lleno).toBe(true);
    expect(resultado.renglones).toBe(inicial);
  });

  test("con 100 renglones sí suma a uno que ya está", () => {
    const inicial = Array.from({ length: 100 }, (_, i) =>
      crearRenglon({ productoId: `p${i}`, cantidad: "1" }),
    );

    const resultado = agregarOSumar(inicial, {
      productoId: "p0",
      cantidad: "4",
      ubicacionId: "",
    });

    expect(resultado.lleno).toBe(false);
    expect(resultado.renglones[0].cantidad).toBe("5");
  });
});

describe("totalUnidades", () => {
  test("suma las cantidades válidas", () => {
    expect(
      totalUnidades([
        crearRenglon({ productoId: "p1", cantidad: "3" }),
        crearRenglon({ productoId: "p2", cantidad: "12" }),
      ]),
    ).toBe(15);
  });

  test("las cantidades vacías o inválidas no suman", () => {
    expect(
      totalUnidades([
        crearRenglon({ productoId: "p1", cantidad: "3" }),
        crearRenglon({ productoId: "p2", cantidad: "" }),
        crearRenglon({ productoId: "p3", cantidad: "1.5" }),
        crearRenglon({ productoId: "p4", cantidad: "0" }),
      ]),
    ).toBe(3);
  });

  test("una lista vacía suma 0", () => {
    expect(totalUnidades([])).toBe(0);
  });
});

describe("leerPrecarga (HU-35, HU-36)", () => {
  test("sin precarga arranca vacía", () => {
    for (const estado of [null, undefined, "venta", 42, ["p1"]]) {
      expect(leerPrecarga(estado, LISTAS)).toEqual({
        tipo: "",
        proveedorId: "",
        renglones: [],
        hayPrecarga: false,
        descartados: 0,
        recortados: 0,
      });
    }
  });

  test("una precarga válida arma los renglones, el tipo y el proveedor", () => {
    const resultado = leerPrecarga(
      {
        tipo: "compra",
        proveedorId: "prov1",
        renglones: [
          { productoId: "p1", cantidad: 2, ubicacionId: "u2" },
          { productoId: "p2", cantidad: "5", ubicacionId: "u1" },
        ],
      },
      LISTAS_VARIAS,
    );

    expect(resultado).toMatchObject({
      tipo: "compra",
      proveedorId: "prov1",
      hayPrecarga: true,
      descartados: 0,
      recortados: 0,
    });
    expect(sinId(resultado.renglones)).toEqual([
      { productoId: "p1", cantidad: "2", ubicacionId: "u2" },
      { productoId: "p2", cantidad: "5", ubicacionId: "u1" },
    ]);
  });

  test("un tipo que no es venta ni compra se ignora", () => {
    expect(leerPrecarga({ tipo: "merma" }, LISTAS).tipo).toBe("");
  });

  test("el proveedor se descarta en una venta", () => {
    expect(
      leerPrecarga({ tipo: "venta", proveedorId: "prov1" }, LISTAS).proveedorId,
    ).toBe("");
  });

  test("un proveedor que no existe se descarta", () => {
    expect(
      leerPrecarga({ tipo: "compra", proveedorId: "fantasma" }, LISTAS).proveedorId,
    ).toBe("");
  });

  test("un producto que no está en el catálogo se conserva para marcarlo", () => {
    const { renglones } = leerPrecarga(
      { renglones: [{ productoId: "dado-de-baja", cantidad: 1 }] },
      LISTAS,
    );

    expect(sinId(renglones)).toEqual([
      { productoId: "dado-de-baja", cantidad: "1", ubicacionId: "" },
    ]);
  });

  test("una cantidad inválida se conserva tal cual para corregirla", () => {
    const { renglones } = leerPrecarga(
      {
        renglones: [
          { productoId: "p1", cantidad: -3 },
          { productoId: "p2", cantidad: "dos" },
          { productoId: "p3" },
        ],
      },
      LISTAS,
    );

    expect(renglones.map((r) => r.cantidad)).toEqual(["-3", "dos", ""]);
  });

  test("una ubicación de otro comercio queda vacía", () => {
    const { renglones } = leerPrecarga(
      { renglones: [{ productoId: "p1", cantidad: 1, ubicacionId: "ajena" }] },
      LISTAS_VARIAS,
    );

    expect(renglones[0].ubicacionId).toBe("");
  });

  test("con una sola ubicación no se guarda ninguna: la resuelve el backend", () => {
    const { renglones } = leerPrecarga(
      { renglones: [{ productoId: "p1", cantidad: 1, ubicacionId: "u1" }] },
      LISTAS,
    );

    expect(renglones[0].ubicacionId).toBe("");
  });

  test("los renglones que no se pueden leer se descartan y se cuentan", () => {
    const resultado = leerPrecarga(
      {
        renglones: [
          "p1",
          null,
          { cantidad: 2 },
          { productoId: "", cantidad: 1 },
          { productoId: "p1", cantidad: 1 },
        ],
      },
      LISTAS,
    );

    expect(resultado.descartados).toBe(4);
    expect(resultado.renglones).toHaveLength(1);
  });

  test("los repetidos se suman, igual que al agregar a mano", () => {
    const { renglones } = leerPrecarga(
      {
        renglones: [
          { productoId: "p1", cantidad: 1 },
          { productoId: "p2", cantidad: 1 },
          { productoId: "p1", cantidad: 2 },
        ],
      },
      LISTAS,
    );

    expect(sinId(renglones)).toEqual([
      { productoId: "p1", cantidad: "3", ubicacionId: "" },
      { productoId: "p2", cantidad: "1", ubicacionId: "" },
    ]);
  });

  test("más de 100 productos distintos: entran 100 y se cuentan los demás", () => {
    const renglones = Array.from({ length: 103 }, (_, i) => ({
      productoId: `p${i}`,
      cantidad: 1,
    }));

    const resultado = leerPrecarga({ renglones }, LISTAS);

    expect(resultado.renglones).toHaveLength(100);
    expect(resultado.recortados).toBe(3);
  });

  test("solo con tipo, sin renglones, no cuenta como precarga de productos", () => {
    const resultado = leerPrecarga({ tipo: "venta" }, LISTAS);

    expect(resultado.tipo).toBe("venta");
    expect(resultado.hayPrecarga).toBe(false);
  });
});
