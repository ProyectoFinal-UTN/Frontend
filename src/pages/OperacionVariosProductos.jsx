import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Bloqueado from "../components/Bloqueado";
import Campo from "../components/Campo";
import CampoSelect from "../components/CampoSelect";
import { obtenerUbicaciones } from "../services/configuracion";
import { clasificar, mensajeDe } from "../services/errores";
import {
  RENGLONES_MAXIMOS,
  TIPOS_OPERACION,
  registrarOperacion,
} from "../services/movimientos";
import { obtenerProductos } from "../services/productos";
import { obtenerProveedores } from "../services/proveedores";
import {
  agregarOSumar,
  leerPrecarga,
  totalUnidades,
} from "./OperacionVariosProductos.renglones";
import { formatearCantidad } from "./Transferencias.validacion";
import {
  MENSAJES,
  tieneErrores,
  validarOperacion,
  validarRenglon,
  validarRenglones,
} from "./OperacionVariosProductos.validacion";

/**
 * Venta o compra de varios productos en una sola operación (HU-34).
 *
 * Es la hermana de `RegistrarMovimiento` (HU-13) para cuando el cliente se
 * lleva diez cosas: en vez de diez registros, una lista y una confirmación.
 * El backend registra todos los renglones o ninguno, y si uno falla dice cuál.
 *
 * Tres cosas que esta pantalla cuida y no son obvias:
 *
 * 1. **El POST no es idempotente**: mandarlo dos veces son dos ventas. El
 *    freno es `enVuelo`, el mismo de `Transferencias`.
 * 2. **Los renglones tienen un id propio**, no su posición, para que al
 *    quitar uno no se mezclen las cantidades ni los errores de los otros.
 * 3. **Puede llegar precargada** desde otra pantalla (HU-35, HU-36) por el
 *    `state` de React Router. Eso solo arma la lista: registrar siempre pide
 *    confirmar. Ver `OperacionVariosProductos` más abajo.
 */

const CLASES_BOTON_PRIMARIO =
  "rounded-(--radius) bg-(--color-primario) px-5 py-3 font-bold " +
  "text-(--color-primario-texto) transition hover:opacity-90 " +
  "focus:outline-none focus:ring-4 focus:ring-(--color-primario-suave) " +
  "disabled:opacity-60";

const CLASES_BOTON_SECUNDARIO =
  "rounded-(--radius) border-2 border-(--color-primario) px-4 py-3 font-bold " +
  "text-(--color-primario) transition hover:bg-(--color-primario-suave) " +
  "focus:outline-none focus:ring-4 focus:ring-(--color-primario-suave) " +
  "disabled:opacity-60";

const CLASES_BOTON_PELIGRO =
  "mt-2 rounded-(--radius) bg-(--color-peligro) px-3 py-2 text-sm font-bold " +
  "text-(--color-peligro-texto) transition focus:outline-none focus:ring-4 " +
  "focus:ring-(--color-primario-suave) disabled:opacity-60";

const CLASES_LINK = "font-bold text-(--color-primario) underline";

/** Un corte de red no es lo mismo que "no se hizo". Ver `mostrarFallo`. */
const MENSAJE_SIN_CONFIRMAR =
  "No pudimos confirmar si la operación se registró. Revisá el historial antes de volver a intentar.";

const NUEVO_VACIO = { productoId: "", cantidad: "", ubicacionId: "" };

/** Nombre de un producto o de una ubicación por id, o `null` si no está. */
function nombreDe(lista, id) {
  return lista.find((item) => item.id === id)?.nombre ?? null;
}

/** El id si sigue existiendo en la lista, o "" si desapareció. */
function idVigente(lista, id) {
  return lista.some((item) => item.id === id) ? id : "";
}

/** "1 unidad", "3 unidades". */
function cuenta(numero, singular, plural) {
  return `${numero} ${numero === 1 ? singular : plural}`;
}

/** "el renglón 2", "los renglones 2 y 5", "los renglones 1, 3 y 4". */
function nombrarRenglones(numeros) {
  if (numeros.length === 1) return `el renglón ${numeros[0]}`;
  const ultimos = numeros.slice(-1);
  return `los renglones ${numeros.slice(0, -1).join(", ")} y ${ultimos}`;
}

function textoConfirmar(tipo, sinConfirmar) {
  // Después de un corte no se sabe si la operación quedó registrada. El botón
  // sigue andando, pero dice qué se está por hacer: reenviar sin mirar el
  // historial puede duplicar la venta.
  if (sinConfirmar) return "Ya revisé el historial: confirmar de nuevo";
  if (tipo === "venta") return "Confirmar venta";
  if (tipo === "compra") return "Confirmar compra";
  return "Confirmar operación";
}

/** El aviso de lo que llegó precargado, o "" si no llegó nada. */
function textoPrecarga({ hayPrecarga, renglones, descartados, recortados }) {
  if (!hayPrecarga) return "";

  const partes = [
    renglones.length > 0
      ? `Cargamos ${cuenta(renglones.length, "producto", "productos")}. Revisalos y confirmá: todavía no se registró nada.`
      : "No pudimos leer ningún producto de lo que llegó. Agregalos a mano.",
  ];

  if (descartados > 0) {
    partes.push(
      `${cuenta(descartados, "renglón no se pudo leer y quedó", "renglones no se pudieron leer y quedaron")} afuera.`,
    );
  }

  if (recortados > 0) {
    partes.push(
      `Una operación admite hasta ${RENGLONES_MAXIMOS} productos: ${cuenta(recortados, "quedó afuera", "quedaron afuera")}.`,
    );
  }

  return partes.join(" ");
}

function FormularioOperacion({
  productos,
  ubicaciones,
  proveedores,
  precarga,
  alRecargar,
}) {
  // Con una sola ubicación no se pregunta: el backend la resuelve. Mismo
  // criterio que HU-13.
  const pideUbicacion = ubicaciones.length > 1;

  // La precarga se lee una sola vez, al montar. Los renglones que traen
  // problemas se marcan desde el principio: quien llega desde una foto tiene
  // que ver qué hay que corregir antes de apretar confirmar.
  const [inicio] = useState(() =>
    leerPrecarga(precarga, { ubicaciones, proveedores }),
  );

  const [tipo, setTipo] = useState(inicio.tipo);
  const [proveedorId, setProveedorId] = useState(inicio.proveedorId);
  const [renglones, setRenglones] = useState(inicio.renglones);
  const [nuevo, setNuevo] = useState(NUEVO_VACIO);
  const [erroresNuevo, setErroresNuevo] = useState({});
  const [errores, setErrores] = useState(() => ({
    porRenglon: inicio.hayPrecarga
      ? validarRenglones(inicio.renglones, { productos, pideUbicacion })
      : {},
  }));
  // El error que devolvió el backend para un renglón:
  // `{ renglonId, mensaje, status }`. Va aparte de `errores` porque no sale de
  // validar lo que hay escrito y no se recalcula: se va cuando tocan ese
  // renglón.
  const [errorServidor, setErrorServidor] = useState(null);
  // `{ tipo, mensaje, operacion }`: el tipo decide qué salida se ofrece.
  const [errorGeneral, setErrorGeneral] = useState(null);
  const [avisoPrecarga, setAvisoPrecarga] = useState(() => textoPrecarga(inicio));
  const [anuncio, setAnuncio] = useState("");
  const [confirmacion, setConfirmacion] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [refrescando, setRefrescando] = useState(false);

  // Candado del envío, igual que en `Transferencias`. Tiene que ser una ref y
  // no el estado `guardando`: el estado recién cambia en el render siguiente,
  // y dos clicks en el mismo instante lo verían los dos en `false`. La ref se
  // escribe y se lee en el acto, así que el segundo la encuentra cerrada.
  const enVuelo = useRef(false);

  // El `id` del elemento que tiene que recibir el foco ("cantidad-r3",
  // "nuevo-producto", "operacion-confirmacion"…). Se pide para después del
  // render y no en el acto: cuando vuelve la respuesta los campos todavía
  // están deshabilitados por el envío, y un elemento recién agregado todavía
  // no existe. Se busca por id y no con una ref por elemento porque los
  // renglones van y vienen, y el id ya lo tienen por `Campo`.
  const focoPendiente = useRef(null);

  useEffect(() => {
    if (focoPendiente.current && !guardando) {
      const id = focoPendiente.current;
      focoPendiente.current = null;
      document.getElementById(id)?.focus();
    }
  });

  function enfocar(id) {
    focoPendiente.current = id;
  }

  // Un refresco puede traer listas donde ya no está lo elegido. Igual que en
  // HU-13, se descarta derivando en el render: lo que se ve vacío está vacío
  // también para lo que se envía. De acá en adelante se usa `vigentes`.
  const vigentes = renglones.map((renglon) => ({
    ...renglon,
    ubicacionId: pideUbicacion ? idVigente(ubicaciones, renglon.ubicacionId) : "",
  }));
  const nuevoVigente = {
    ...nuevo,
    productoId: idVigente(productos, nuevo.productoId),
    ubicacionId: pideUbicacion ? idVigente(ubicaciones, nuevo.ubicacionId) : "",
  };
  const proveedorVigente = idVigente(proveedores, proveedorId);

  // El proveedor existe solo en una compra, y solo si hay alguno cargado. Es
  // uno para toda la operación (HU-34) y opcional, como en HU-13.
  const pideProveedor = tipo === "compra" && proveedores.length > 0;

  const total = totalUnidades(vigentes);

  // Hubo un corte al confirmar y no se sabe si la operación se registró.
  const sinConfirmar = errorGeneral?.tipo === "red";

  /**
   * Lo que se limpia apenas se toca cualquier cosa.
   *
   * Menos el aviso de corte de red: ese se queda hasta el próximo envío.
   * Si se fuera al corregir una cantidad, se perdería justo lo que dice que
   * hay que revisar el historial antes de reenviar, y con un endpoint que no
   * es idempotente reenviar a ciegas puede registrar la venta dos veces.
   */
  function limpiarAvisos() {
    setErrorGeneral((previo) => (previo?.tipo === "red" ? previo : null));
    setConfirmacion(null);
  }

  function elegirTipo(valor) {
    setTipo(valor);
    // Una venta no se le atribuye a un proveedor: el backend responde 400.
    // Los renglones quedan, que es lo que costó cargar.
    if (valor !== "compra") setProveedorId("");
    setErrores((previos) => ({ ...previos, tipo: undefined }));
    limpiarAvisos();
  }

  function cambiarNuevo(campo, valor) {
    setNuevo((previo) => ({ ...previo, [campo]: valor }));
    setErroresNuevo((previos) => ({ ...previos, [campo]: undefined }));
    setAnuncio("");
    limpiarAvisos();
  }

  function agregar() {
    const encontrados = validarRenglon(nuevoVigente, { productos, pideUbicacion });

    if (Object.keys(encontrados).length > 0) {
      setErroresNuevo(encontrados);
      enfocar(
        encontrados.productoId
          ? "nuevo-producto"
          : encontrados.cantidad
            ? "nuevo-cantidad"
            : "nuevo-ubicacion",
      );
      // Sin cambio de estado no hay render, y el foco pendiente se aplica
      // después de uno: `setErroresNuevo` lo dispara.
      return;
    }

    const resultado = agregarOSumar(vigentes, nuevoVigente);

    if (resultado.lleno) {
      setErroresNuevo({ productoId: MENSAJES.listaLlena });
      enfocar("nuevo-producto");
      return;
    }

    const nombre = nombreDe(productos, nuevoVigente.productoId);
    setRenglones(resultado.renglones);

    if (resultado.sumadoA) {
      const { id, cantidad } = resultado.sumadoA;
      setAnuncio(
        `Sumamos ${nuevoVigente.cantidad} a ${nombre}: ahora son ${cantidad}.`,
      );
      // La cantidad de ese renglón cambió: su error, si tenía, ya no aplica.
      setErrores((previos) => sinErroresDe(previos, id));
      if (errorServidor?.renglonId === id) setErrorServidor(null);
    } else {
      setAnuncio(`Agregaste ${nombre}.`);
    }

    setErrores((previos) => ({ ...previos, lista: undefined }));
    // La ubicación queda elegida: lo normal es cargar varios productos del
    // mismo lugar seguidos.
    setNuevo((previo) => ({ ...NUEVO_VACIO, ubicacionId: previo.ubicacionId }));
    setErroresNuevo({});
    limpiarAvisos();
    enfocar("nuevo-producto");
  }

  function cambiarRenglon(id, campo, valor) {
    setRenglones((previos) =>
      previos.map((renglon) =>
        renglon.id === id ? { ...renglon, [campo]: valor } : renglon,
      ),
    );
    setErrores((previos) => {
      const delRenglon = previos.porRenglon?.[id];
      if (!delRenglon?.[campo]) return previos;
      return sinErroresDe(previos, id, campo);
    });
    if (errorServidor?.renglonId === id) setErrorServidor(null);
    setAnuncio("");
    limpiarAvisos();
  }

  function quitar(id, indice) {
    const nombre = nombreDe(productos, vigentes[indice].productoId);
    const restantes = vigentes.filter((renglon) => renglon.id !== id);

    setRenglones(restantes);
    setErrores((previos) => sinErroresDe(previos, id));
    if (errorServidor?.renglonId === id) setErrorServidor(null);
    setAnuncio(nombre ? `Quitaste ${nombre}.` : "Quitaste el producto.");
    limpiarAvisos();

    // El botón que tenía el foco desaparece con el renglón. Sin moverlo, el
    // foco cae al principio de la página y quien navega con teclado o lector
    // de pantalla pierde dónde estaba.
    const siguiente = restantes[indice] ?? restantes[indice - 1];
    enfocar(siguiente ? `cantidad-${siguiente.id}` : "nuevo-producto");
  }

  /**
   * Qué mostrar según cómo falló el POST. Nada quedó registrado en ningún
   * caso salvo el de red, donde no se sabe.
   *
   * - Con `renglon`: se marca ese renglón. El índice se traduce al id con la
   *   lista tal como se mandó (`enviados`), no con la de ahora.
   * - Sin status o 5xx: puede ser el proxy de Render cortando con la
   *   operación ya guardada del otro lado. Decir "no se hizo" invita a
   *   reintentar y, con un endpoint que no es idempotente, a registrar dos
   *   veces. Mismo criterio que `Transferencias`.
   * - El resto: un error de la operación entera, con el mensaje del backend.
   */
  function mostrarFallo(fallo, enviados, operacion) {
    const fila = Number.isInteger(fallo.renglon) ? enviados[fallo.renglon] : null;

    if (fila) {
      setErrorServidor({
        renglonId: fila.id,
        mensaje: fallo.message,
        status: fallo.status,
      });
      // En un 409 (stock) lo que hay que corregir es la cantidad; en el resto
      // puede ser el producto o la ubicación, así que se enfoca el renglón
      // entero y el lector de pantalla lee su título y su error.
      enfocar(fallo.status === 409 ? `cantidad-${fila.id}` : `fila-${fila.id}`);
      return;
    }

    if (!fallo.status || fallo.status >= 500) {
      setErrorGeneral({ tipo: "red", mensaje: MENSAJE_SIN_CONFIRMAR, operacion });
      return;
    }

    // El 401 y los 403 los distingue `clasificar` (HU-32), que es el único
    // lugar que conoce los mensajes del backend.
    const tipoFallo = clasificar(fallo);
    setErrorGeneral({
      tipo: tipoFallo,
      mensaje: mensajeDe(tipoFallo, fallo.message),
      operacion,
    });
  }

  async function alEnviar(evento) {
    evento.preventDefault();

    // Primera línea a propósito, antes de validar: ver `enVuelo`.
    if (enVuelo.current) return;

    const encontrados = validarOperacion(
      { tipo, renglones: vigentes },
      { productos, pideUbicacion },
    );
    setErrores(encontrados);
    setErrorServidor(null);
    setAnuncio("");

    if (tieneErrores(encontrados)) {
      enfocar(primerError(encontrados, vigentes));
      return;
    }

    enVuelo.current = true;
    setGuardando(true);
    setErrorGeneral(null);
    setConfirmacion(null);

    // La lista tal como se manda: el `renglon` del error es una posición en
    // esta lista, y los saldos de la respuesta vienen en este mismo orden.
    const enviados = vigentes;
    const operacion = tipo;

    // El `try` envuelve solo el pedido. Lo que sigue corre con la operación
    // ya registrada, y un error ahí no puede mostrarse como si no se hubiera
    // hecho: quien lo lea vuelve a enviar y vende todo dos veces.
    let respuesta;

    try {
      respuesta = await registrarOperacion({
        tipo: operacion,
        proveedorId: pideProveedor ? proveedorVigente : "",
        renglones: enviados,
      });
    } catch (fallo) {
      mostrarFallo(fallo, enviados, operacion);
      return;
    } finally {
      enVuelo.current = false;
      setGuardando(false);
    }

    // Un 2xx con el cuerpo ilegible sigue siendo una operación registrada: se
    // confirma igual, sin el detalle de saldos.
    const resultados = Array.isArray(respuesta?.renglones) ? respuesta.renglones : [];

    setConfirmacion({
      operacion,
      productos: enviados.length,
      unidades: totalUnidades(enviados),
      detalle: enviados
        .map((renglon, indice) => {
          const stock = resultados[indice]?.stock;
          const producto = productos.find((item) => item.id === renglon.productoId);
          return {
            id: renglon.id,
            producto: producto?.nombre ?? null,
            // "quedó con 3 kg" y no "3 unidades": el saldo es en la unidad del
            // producto. Mismo formato que la confirmación de Transferencias.
            unidad: producto?.unidadMedida,
            ubicacion: nombreDe(ubicaciones, stock?.ubicacionId),
            saldo: typeof stock?.cantidad === "number" ? stock.cantidad : null,
          };
        })
        .filter((fila) => fila.producto && fila.saldo !== null),
    });

    // La lista y el proveedor se vacían para la próxima; el tipo queda,
    // porque lo normal es registrar varias ventas seguidas.
    setRenglones([]);
    setProveedorId("");
    setErrores({ porRenglon: {} });
    setAvisoPrecarga("");
    enfocar("operacion-confirmacion");
  }

  /**
   * Enter no confirma la operación. En una lista con muchos campos se aprieta
   * por costumbre —o "Ir" en el teclado del celular— y acá eso registraría una
   * venta. Solo confirma el botón.
   *
   * En la barra de agregar, en cambio, Enter agrega: es lo que se espera
   * después de escribir una cantidad. Los botones quedan como están: Enter
   * sobre un botón es un click.
   */
  function alApretarTecla(evento) {
    if (evento.key !== "Enter") return;

    const destino = evento.target;
    if (destino.tagName !== "INPUT") return;

    evento.preventDefault();

    if (destino.dataset.barra !== undefined) {
      agregar();
    }
  }

  /** Lleva al renglón que falló, desde el resumen de arriba. */
  function irAlRenglon(id) {
    document.getElementById(id)?.focus();
  }

  /**
   * Vuelve a pedir productos, ubicaciones y proveedores sin perder la lista.
   * Es la salida para un 400/404 que salió de datos viejos: un proveedor dado
   * de baja desde otra pantalla, una ubicación nueva.
   */
  async function refrescar() {
    setRefrescando(true);

    const { ok, error } = await alRecargar({ conservarFormulario: true });

    setRefrescando(false);
    setErrorGeneral(
      ok
        ? null
        : {
            tipo: "general",
            mensaje: error || "No pudimos actualizar los datos. Probá de nuevo.",
          },
    );
  }

  // Los renglones con algún problema, en el orden de la lista, para el
  // resumen de arriba.
  const numerosConError = vigentes
    .map((renglon, indice) => ({ renglon, numero: indice + 1 }))
    .filter(({ renglon }) => errores.porRenglon?.[renglon.id]);
  const indiceServidor = errorServidor
    ? vigentes.findIndex((renglon) => renglon.id === errorServidor.renglonId)
    : -1;

  return (
    <form
      onSubmit={alEnviar}
      onKeyDown={alApretarTecla}
      noValidate
      aria-label="Operación de varios productos"
      aria-busy={guardando}
      className="flex flex-col gap-5"
    >
      {/*
        Siempre montado: un lector de pantalla anuncia los cambios de una
        región que ya existía, no la que aparece con el texto adentro.
      */}
      <p role="status" className="sr-only" data-testid="operacion-anuncio">
        {anuncio}
      </p>

      {confirmacion && (
        <div
          id="operacion-confirmacion"
          role="status"
          tabIndex={-1}
          data-testid="operacion-confirmacion"
          className="rounded-(--radius) bg-(--color-exito-suave) px-4 py-3 text-sm
                     text-(--color-exito) focus:outline-none focus:ring-4
                     focus:ring-(--color-primario-suave)"
        >
          <p className="font-bold">
            Listo. Registramos la {confirmacion.operacion}:{" "}
            {cuenta(confirmacion.productos, "producto", "productos")},{" "}
            {cuenta(confirmacion.unidades, "unidad", "unidades")}.
          </p>
          {confirmacion.detalle.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1 font-semibold">
              {confirmacion.detalle.map((fila) => (
                <li key={fila.id}>
                  {fila.producto}: quedó con{" "}
                  {formatearCantidad(fila.saldo, fila.unidad)}
                  {fila.ubicacion ? ` en ${fila.ubicacion}` : ""}.
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {avisoPrecarga && (
        <p
          role="status"
          data-testid="operacion-precarga"
          className="rounded-(--radius) bg-(--color-primario-suave) px-4 py-3
                     text-sm font-semibold text-(--color-texto)"
        >
          {avisoPrecarga}
        </p>
      )}

      {errorServidor && indiceServidor >= 0 && (
        <div
          role="alert"
          data-testid="operacion-error-renglon"
          className={`rounded-(--radius) px-4 py-3 text-sm text-(--color-texto) ${
            errorServidor.status === 409
              ? "bg-(--color-atencion-suave)"
              : "bg-(--color-peligro-suave)"
          }`}
        >
          <p className="font-bold">No se registró nada.</p>
          <p className="mt-1">
            Revisá el renglón {indiceServidor + 1}
            {nombreDe(productos, vigentes[indiceServidor].productoId)
              ? ` (${nombreDe(productos, vigentes[indiceServidor].productoId)})`
              : ""}
            , corregilo o quitalo, y confirmá de nuevo.
          </p>
          <button
            type="button"
            onClick={() =>
              irAlRenglon(
                errorServidor.status === 409
                  ? `cantidad-${errorServidor.renglonId}`
                  : `fila-${errorServidor.renglonId}`,
              )
            }
            className={`mt-2 inline-block text-sm ${CLASES_LINK}`}
          >
            Ir al renglón {indiceServidor + 1}
          </button>
        </div>
      )}

      {errorGeneral && (
        <div
          role="alert"
          data-testid="operacion-error"
          className="rounded-(--radius) bg-(--color-peligro-suave) px-4 py-3
                     text-sm font-semibold text-(--color-peligro)"
        >
          <p>{errorGeneral.mensaje}</p>

          {errorGeneral.tipo === "red" && errorGeneral.operacion && (
            <Link
              to={`/movimientos?tipo=${errorGeneral.operacion}`}
              className={`mt-2 inline-block ${CLASES_LINK}`}
            >
              Ver {errorGeneral.operacion === "venta" ? "ventas" : "compras"} en
              el historial →
            </Link>
          )}

          {errorGeneral.tipo === "sesion" && (
            <Link to="/login" className={`mt-2 inline-block ${CLASES_LINK}`}>
              Volver a iniciar sesión
            </Link>
          )}

          {errorGeneral.tipo === "general" && (
            <button
              type="button"
              disabled={refrescando || guardando}
              onClick={refrescar}
              className={CLASES_BOTON_PELIGRO}
            >
              {refrescando ? "Actualizando…" : "Actualizar datos"}
            </button>
          )}
        </div>
      )}

      {/*
        Todo lo editable queda deshabilitado mientras la operación está en
        vuelo, así la lista no cambia entre el envío y la respuesta. No es esto
        lo que evita el doble envío —eso es `enVuelo`—, pero ayuda.
      */}
      <fieldset
        disabled={guardando}
        className="flex min-w-0 flex-col gap-5 border-0 p-0"
      >
        <fieldset className="flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="text-sm font-bold text-(--color-texto)">
            ¿Qué vas a registrar?
          </legend>
          <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {TIPOS_OPERACION.map(({ valor, etiqueta }) => (
              <label
                key={valor}
                className="flex cursor-pointer items-center gap-3 rounded-(--radius)
                           border-2 border-(--color-borde) bg-(--color-tarjeta) px-4 py-3
                           text-(--color-texto) has-checked:border-(--color-primario)
                           has-checked:bg-(--color-primario-suave)"
              >
                {/*
                  El aria va en cada radio y no en el fieldset, como en HU-13:
                  sobre un fieldset `aria-invalid` no tiene soporte real.
                */}
                <input
                  id={`tipo-${valor}`}
                  type="radio"
                  name="tipo"
                  value={valor}
                  checked={tipo === valor}
                  onChange={() => elegirTipo(valor)}
                  aria-invalid={Boolean(errores.tipo)}
                  aria-describedby={errores.tipo ? "error-tipo" : undefined}
                  className="h-4 w-4 accent-(--color-primario)"
                />
                {etiqueta}
              </label>
            ))}
          </div>
          {errores.tipo && (
            <p id="error-tipo" className="text-sm text-(--color-peligro)">
              {errores.tipo}
            </p>
          )}
        </fieldset>

        {pideProveedor && (
          <CampoSelect
            id="proveedorId"
            etiqueta="Proveedor (opcional)"
            value={proveedorVigente}
            onChange={(evento) => {
              setProveedorId(evento.target.value);
              limpiarAvisos();
            }}
          >
            <option value="">Sin indicar</option>
            {proveedores.map((proveedor) => (
              <option key={proveedor.id} value={proveedor.id}>
                {proveedor.nombre}
              </option>
            ))}
          </CampoSelect>
        )}

        {/*
          La barra para agregar. No es un `<form>` aparte —no se pueden anidar
          formularios—: Enter en la cantidad agrega por `alApretarTecla`, y el
          botón es `type="button"` para no confirmar la operación.
        */}
        <fieldset
          className="flex min-w-0 flex-col gap-3 rounded-(--radius) border-2
                     border-(--color-borde) bg-(--color-tarjeta) p-4"
        >
          <legend className="px-1 text-sm font-bold text-(--color-texto)">
            Agregar producto
          </legend>
          <div
            className={`grid grid-cols-1 gap-3 sm:items-start ${
              pideUbicacion
                ? "sm:grid-cols-[2fr_1fr_1.5fr]"
                : "sm:grid-cols-[2fr_1fr]"
            }`}
          >
            <CampoSelect
              id="nuevo-producto"
              etiqueta="Producto"
              value={nuevoVigente.productoId}
              onChange={(evento) => cambiarNuevo("productoId", evento.target.value)}
              error={erroresNuevo.productoId}
            >
              <option value="">Elegí un producto…</option>
              {productos.map((producto) => (
                <option key={producto.id} value={producto.id}>
                  {producto.nombre}
                </option>
              ))}
            </CampoSelect>

            <Campo
              id="nuevo-cantidad"
              etiqueta="Cantidad"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              autoComplete="off"
              placeholder="1"
              value={nuevoVigente.cantidad}
              onChange={(evento) => cambiarNuevo("cantidad", evento.target.value)}
              error={erroresNuevo.cantidad}
              data-barra=""
            />

            {pideUbicacion && (
              <CampoSelect
                id="nuevo-ubicacion"
                etiqueta="Ubicación"
                value={nuevoVigente.ubicacionId}
                onChange={(evento) => cambiarNuevo("ubicacionId", evento.target.value)}
                error={erroresNuevo.ubicacionId}
              >
                <option value="">Elegí una ubicación…</option>
                {ubicaciones.map((ubicacion) => (
                  <option key={ubicacion.id} value={ubicacion.id}>
                    {ubicacion.nombre}
                  </option>
                ))}
              </CampoSelect>
            )}
          </div>

          <button
            type="button"
            onClick={agregar}
            className={`${CLASES_BOTON_SECUNDARIO} sm:self-start`}
          >
            + Agregar
          </button>

          {anuncio && (
            <p aria-hidden="true" className="text-sm text-(--color-texto-apagado)">
              {anuncio}
            </p>
          )}
        </fieldset>

        <section aria-labelledby="titulo-renglones" className="flex flex-col gap-3">
          <h2
            id="titulo-renglones"
            className="text-lg font-extrabold text-(--color-texto)"
          >
            Productos de la operación
          </h2>

          {numerosConError.length > 0 && !errorServidor && (
            <p className="text-sm font-semibold text-(--color-peligro)">
              Revisá {nombrarRenglones(numerosConError.map(({ numero }) => numero))}{" "}
              antes de confirmar.
            </p>
          )}

          {vigentes.length === 0 ? (
            <p className="rounded-(--radius) bg-(--color-apagado) px-4 py-6 text-center text-sm text-(--color-texto-apagado)">
              Todavía no agregaste productos. Elegí uno arriba.
            </p>
          ) : (
            <ol className="flex flex-col gap-3">
              {vigentes.map((renglon, indice) => (
                <Renglon
                  key={renglon.id}
                  renglon={renglon}
                  numero={indice + 1}
                  nombre={nombreDe(productos, renglon.productoId)}
                  ubicaciones={ubicaciones}
                  pideUbicacion={pideUbicacion}
                  errores={errores.porRenglon?.[renglon.id] ?? {}}
                  errorServidor={
                    errorServidor?.renglonId === renglon.id ? errorServidor : null
                  }
                  alCambiar={(campo, valor) => cambiarRenglon(renglon.id, campo, valor)}
                  alQuitar={() => quitar(renglon.id, indice)}
                />
              ))}
            </ol>
          )}

          {errores.lista && (
            <p id="error-lista" className="text-sm text-(--color-peligro)">
              {errores.lista}
            </p>
          )}
        </section>

        <div className="flex flex-col gap-3 border-t-2 border-(--color-borde) pt-4">
          <p data-testid="operacion-total" className="text-(--color-texto)">
            <strong>{cuenta(vigentes.length, "producto", "productos")}</strong>
            {" · "}
            <strong>{cuenta(total, "unidad", "unidades")}</strong>
          </p>

          <button
            type="submit"
            disabled={guardando || refrescando}
            className={CLASES_BOTON_PRIMARIO}
          >
            {guardando ? "Registrando…" : textoConfirmar(tipo, sinConfirmar)}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

/** El id del elemento con el primer problema, en el orden en que se ven. */
function primerError(errores, renglones) {
  if (errores.tipo) return `tipo-${TIPOS_OPERACION[0].valor}`;
  if (errores.lista) return "nuevo-producto";

  const conError = renglones.find((renglon) => errores.porRenglon[renglon.id]);
  if (!conError) return null;

  const delRenglon = errores.porRenglon[conError.id];
  if (delRenglon.productoId) return `fila-${conError.id}`;
  if (delRenglon.cantidad) return `cantidad-${conError.id}`;
  return `ubicacion-${conError.id}`;
}

/** `errores` sin los de un renglón (o sin uno de sus campos). */
function sinErroresDe(errores, id, campo) {
  const porRenglon = { ...(errores.porRenglon ?? {}) };

  if (campo && porRenglon[id]) {
    const restantes = { ...porRenglon[id], [campo]: undefined };
    const quedan = Object.values(restantes).some(Boolean);
    if (quedan) {
      porRenglon[id] = restantes;
    } else {
      delete porRenglon[id];
    }
  } else {
    delete porRenglon[id];
  }

  return { ...errores, porRenglon };
}

/**
 * Un renglón de la lista.
 *
 * Lo que se ve dice "Cantidad", pero lo que anuncia un lector de pantalla es
 * "Cantidad, renglón 2, Coca-Cola 500ml": con diez renglones, diez campos
 * llamados igual no se distinguen.
 */
function Renglon({
  renglon,
  numero,
  nombre,
  ubicaciones,
  pideUbicacion,
  errores,
  errorServidor,
  alCambiar,
  alQuitar,
}) {
  const titulo = nombre ?? "Producto que no está en el catálogo";
  const contexto = `renglón ${numero}, ${titulo}`;

  // El 409 es de la cantidad (stock); el resto de los errores del backend
  // pueden ser del producto o de la ubicación, y van al renglón entero.
  const errorDeCantidad =
    errores.cantidad ?? (errorServidor?.status === 409 ? errorServidor.mensaje : undefined);
  const errorDeFila =
    errores.productoId ??
    (errorServidor && errorServidor.status !== 409 ? errorServidor.mensaje : undefined);
  const marcado = Boolean(
    errorServidor || errores.productoId || errores.cantidad || errores.ubicacionId,
  );
  const ambar = errorServidor?.status === 409;

  return (
    <li
      id={`fila-${renglon.id}`}
      tabIndex={-1}
      aria-labelledby={`titulo-${renglon.id}`}
      aria-describedby={errorDeFila ? `error-fila-${renglon.id}` : undefined}
      data-testid="operacion-renglon"
      className={`flex flex-col gap-3 rounded-(--radius) border-2 bg-(--color-tarjeta) p-4
                  focus:outline-none focus:ring-4 focus:ring-(--color-primario-suave) ${
                    marcado
                      ? ambar
                        ? "border-(--color-atencion)"
                        : "border-(--color-peligro)"
                      : "border-(--color-borde)"
                  }`}
    >
      <h3
        id={`titulo-${renglon.id}`}
        className="font-bold text-(--color-texto)"
      >
        <span className="text-(--color-texto-apagado)">{numero} · </span>
        {titulo}
        <span className="sr-only"> (renglón {numero})</span>
      </h3>

      {errorDeFila && (
        <p
          id={`error-fila-${renglon.id}`}
          className="text-sm font-semibold text-(--color-peligro)"
        >
          {errorDeFila}
        </p>
      )}

      <div
        className={`grid grid-cols-1 gap-3 sm:items-end ${
          pideUbicacion ? "sm:grid-cols-[1fr_1.5fr_auto]" : "sm:grid-cols-[1fr_auto]"
        }`}
      >
        <Campo
          id={`cantidad-${renglon.id}`}
          etiqueta={
            <>
              Cantidad<span className="sr-only">, {contexto}</span>
            </>
          }
          type="number"
          min="1"
          step="1"
          inputMode="numeric"
          autoComplete="off"
          value={renglon.cantidad}
          onChange={(evento) => alCambiar("cantidad", evento.target.value)}
          error={errorDeCantidad}
        />

        {pideUbicacion && (
          <CampoSelect
            id={`ubicacion-${renglon.id}`}
            etiqueta={
              <>
                Ubicación<span className="sr-only">, {contexto}</span>
              </>
            }
            value={renglon.ubicacionId}
            onChange={(evento) => alCambiar("ubicacionId", evento.target.value)}
            error={errores.ubicacionId}
          >
            <option value="">Elegí una ubicación…</option>
            {ubicaciones.map((ubicacion) => (
              <option key={ubicacion.id} value={ubicacion.id}>
                {ubicacion.nombre}
              </option>
            ))}
          </CampoSelect>
        )}

        <button
          type="button"
          onClick={alQuitar}
          aria-label={`Quitar ${titulo} (renglón ${numero})`}
          className="rounded-(--radius) px-4 py-3 text-sm font-bold text-(--color-peligro)
                     underline transition hover:bg-(--color-peligro-suave)
                     focus:outline-none focus:ring-4 focus:ring-(--color-primario-suave)"
        >
          Quitar
        </button>
      </div>
    </li>
  );
}

export default function OperacionVariosProductos() {
  const ubicacion = useLocation();
  const navegar = useNavigate();

  // La precarga (HU-35, HU-36) llega en el `state` de la navegación. Se lee
  // una sola vez, al montar.
  //
  // Límite conocido: si alguien navega a `/movimientos/varios` con un `state`
  // nuevo **estando ya en esta pantalla**, React no la vuelve a montar y esa
  // precarga no se lee. Hoy no pasa —HU-35 y HU-36 llegan desde su propia
  // pantalla—. Si algún día hace falta, la salida es ponerle a la ruta
  // `key={location.key}` para que cada navegación monte una pantalla nueva.
  const [precarga] = useState(() => ubicacion.state ?? null);

  // Y se borra enseguida del historial. El navegador guarda el `state` junto
  // con la entrada: sin esto, recargar la página —o volver con "atrás"
  // después de registrar— precargaría de nuevo una operación que ya se hizo.
  // `replace` reemplaza la entrada en vez de sumar otra, así "atrás" sigue
  // llevando a donde se venía.
  const llegoConState = ubicacion.state != null;
  useEffect(() => {
    if (llegoConState) {
      navegar(ubicacion.pathname, { replace: true, state: null });
    }
  }, [llegoConState, navegar, ubicacion.pathname]);

  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);

  const montado = useRef(true);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // Mismo contrato que en `RegistrarMovimiento`: con `conservarFormulario` un
  // fallo no reemplaza el formulario por el banner —eso tiraría la lista—, se
  // devuelve a quien llamó. Los proveedores son opcionales y su fallo se
  // traga: sin ellos la compra se registra igual, sin proveedor.
  const cargar = useCallback(
    ({ conservarFormulario = false } = {}) =>
      Promise.all([
        obtenerProductos(),
        obtenerUbicaciones(),
        obtenerProveedores().catch(() => []),
      ])
        .then(([productos, ubicaciones, proveedores]) => {
          if (!montado.current) return { ok: false, error: "" };
          setDatos({ productos, ubicaciones, proveedores });
          setError("");
          return { ok: true, error: "" };
        })
        .catch((fallo) => {
          if (montado.current && !conservarFormulario) setError(fallo.message);
          return { ok: false, error: fallo.message };
        })
        .finally(() => {
          if (montado.current && !conservarFormulario) setCargando(false);
        }),
    [],
  );

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <header className="mb-6">
        <Link to="/movimientos/nuevo" className={`text-sm ${CLASES_LINK}`}>
          ← Volver a registrar un movimiento
        </Link>
        <h1 className="mt-3 text-3xl font-extrabold text-(--color-texto)">
          Vender o comprar varios productos
        </h1>
        <p className="mt-2 text-(--color-texto-apagado)">
          Cargá todos los productos y confirmá una sola vez. Si alguno falla, no
          se registra ninguno.
        </p>
      </header>

      {cargando && <p className="text-(--color-texto-apagado)">Cargando datos…</p>}

      {!cargando && error && (
        <div
          role="alert"
          className="rounded-(--radius) bg-(--color-peligro-suave) px-4 py-3
                     text-sm font-semibold text-(--color-peligro)"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              setCargando(true);
              cargar();
            }}
            className={CLASES_BOTON_PELIGRO}
          >
            Reintentar
          </button>
        </div>
      )}

      {!cargando && !error && datos && (
        <>
          {datos.productos.length === 0 && (
            <Bloqueado
              mensaje="Todavía no hay productos cargados."
              a="/productos"
              accion="Ir a Productos →"
            />
          )}

          {datos.productos.length > 0 && datos.ubicaciones.length === 0 && (
            <Bloqueado
              mensaje="Todavía no hay ninguna ubicación configurada."
              a="/configuracion?seccion=ubicaciones"
              accion="Ir a Configuración →"
            />
          )}

          {datos.productos.length > 0 && datos.ubicaciones.length > 0 && (
            <FormularioOperacion
              productos={datos.productos}
              ubicaciones={datos.ubicaciones}
              proveedores={datos.proveedores}
              precarga={precarga}
              alRecargar={cargar}
            />
          )}
        </>
      )}
    </main>
  );
}
