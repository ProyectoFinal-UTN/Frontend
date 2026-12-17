import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, ChevronRight, MapPin, Package, Sparkles } from "lucide-react";
import DetalleDeKpi from "../components/DetalleDeKpi";
import SeccionAlertas from "../components/SeccionAlertas";
import SeccionKpis from "../components/SeccionKpis";
import SeccionRecomendaciones from "../components/SeccionRecomendaciones";
import { useAuth } from "../hooks/useAuth";
import { usePermisos } from "../hooks/usePermisos";
import { obtenerHistorial } from "../services/movimientos";
import { obtenerProductos } from "../services/productos";
import { PERIODO_POR_DEFECTO } from "../services/periodos";
import { EVENTO_ABRIR_ASISTENTE } from "../services/asistente";

/**
 * Pantalla de inicio: el resumen del negocio.
 *
 * Los accesos a cada pantalla vivían acá y se mudaron a la navegación
 * (`components/Navegacion.jsx`), que está en todas. Lo que queda es un panel
 * con lo que ya se puede saber del negocio: cuántos productos hay, cuánto se
 * movió hoy y en cuántas ubicaciones. Debajo, para quien gestiona el negocio,
 * los KPIs de HU-22 (estado del stock, rotación y compras por proveedor, de
 * `GET /api/kpis`), y las alertas de reposición de HU-17. Las ventas en pesos
 * siguen sin estar: el modelo no guarda precios, y no se inventan números que
 * todavía no existen.
 *
 * Las tarjetas del resumen NO son links, a propósito: "Productos en el
 * catálogo" sería un segundo link con "Productos" en el nombre, al lado del de
 * la navegación, y cualquier búsqueda del link "Productos" —la de un test, o la
 * de quien usa lector de pantalla— encontraría dos.
 *
 * La regla es esa —ningún link de Inicio puede chocar POR NOMBRE con uno de la
 * navegación— y no "Inicio no tiene links". Las sugerencias de HU-27 traen
 * links "Ver stock de <producto>", que no colisionan con ninguno: lo que no
 * puede aparecer acá es un "Productos", un "Configuración" o un "Historial de
 * movimientos".
 */

/** "Martes, 6 de octubre", con mayúscula: es el principio de la línea. */
function fechaDeHoy() {
  const texto = new Date().toLocaleDateString("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** "2026-10-06": el formato que espera el filtro de fechas del historial. */
function hoyComoDia() {
  return new Date().toLocaleDateString("en-CA");
}

export default function Inicio() {
  const { usuario } = useAuth();
  const { puedeSalvoQueFalle: puede, resuelto, configuracion } = usePermisos();

  // `null` mientras carga; `undefined` si falló. Las dos se muestran como "—",
  // pero se distinguen para no confundir "todavía no" con "no se pudo".
  const [productos, setProductos] = useState(null);
  const [movimientosDeHoy, setMovimientosDeHoy] = useState(null);

  useEffect(() => {
    let vigente = true;

    obtenerProductos()
      .then((lista) => vigente && setProductos(lista.length))
      .catch(() => vigente && setProductos(undefined));

    obtenerHistorial({ desde: hoyComoDia(), hasta: hoyComoDia() })
      .then(({ paginacion }) => vigente && setMovimientosDeHoy(paginacion.total))
      .catch(() => vigente && setMovimientosDeHoy(undefined));

    return () => {
      vigente = false;
    };
  }, []);

  const ubicaciones = configuracion?.ubicaciones?.length;

  /* -----------------------------------------------------------------------
   * El drill-down de los KPIs (HU-24, SCRUM-147)
   *
   * Esta página sostiene tres cosas y nada más: qué indicador está abierto,
   * cuál es el período activo del panel, y qué trajo la última respuesta del
   * panel. El detalle vive como sección hermana, así que `SeccionKpis` no se
   * desmonta y conserva su propio estado de período.
   * --------------------------------------------------------------------- */

  // `null` = el detalle está cerrado.
  const [apertura, setApertura] = useState(null);

  // El espejo del período del panel.
  //
  // Se siembra con `PERIODO_POR_DEFECTO` y NO se espera el callback:
  // `alCambiarPeriodo` avisa cuando el período CAMBIA, no en el montaje, así
  // que sin sembrarlo el primer drill-down pediría con el período equivocado.
  const [periodo, setPeriodo] = useState(PERIODO_POR_DEFECTO);

  // Lo último que trajo el panel: su `generadoEn`, para que el detalle pueda
  // darse cuenta de que está comparando dos fotos distintas, y el catálogo de
  // ubicaciones, para ofrecer ese eje sin un pedido extra.
  const [panel, setPanel] = useState(null);

  // Subirlo vuelve a pedir los KPIs del panel. Es lo que usa el botón
  // «Actualizar el panel» del detalle.
  const [refrescoDelPanel, setRefrescoDelPanel] = useState(0);

  // Estables, para no rearmar los callbacks del panel en cada render.
  const alCargarPanel = useCallback((datos) => setPanel(datos), []);
  const alAbrirDetalle = useCallback((descriptor) => setApertura(descriptor), []);
  const cerrarDetalle = useCallback(() => setApertura(null), []);
  const refrescarPanel = useCallback(
    () => setRefrescoDelPanel((previo) => previo + 1),
    [],
  );

  const alCambiarPeriodo = useCallback((nuevo) => setPeriodo(nuevo), []);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <p className="text-sm font-semibold text-(--color-texto-apagado)">
        {fechaDeHoy()}
      </p>
      <h1 className="mt-1 text-3xl font-extrabold text-(--color-texto) sm:text-4xl">
        Hola, {usuario?.name}
      </h1>

      <section aria-label="Resumen del negocio" className="mt-8">
        <h2 className="mb-4 text-xl font-extrabold text-(--color-texto)">
          Tu resumen
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Tarjeta
            icono={Package}
            tono="primario"
            valor={productos}
            titulo="Productos en el catálogo"
            detalle="activos"
          />
          <Tarjeta
            icono={ArrowLeftRight}
            tono="exito"
            valor={movimientosDeHoy}
            titulo="Movimientos de hoy"
            detalle="entradas y salidas"
          />
          <Tarjeta
            icono={MapPin}
            tono="atencion"
            valor={resuelto ? ubicaciones : null}
            titulo="Ubicaciones de stock"
            detalle="donde guardás mercadería"
          />
        </div>
      </section>

      {/*
        Los KPIs de HU-22, debajo del resumen que ven todos. Mismo gate que el
        resto: por ACCIÓN y no por rol, que es lo que expresan los dos
        argumentos de `puede("kpi", "read")`. Hoy ese permiso lo tienen el
        propietario y el gerente; el empleado no monta la sección y no dispara
        un 403 en cada carga de Inicio.
      */}
      {resuelto && puede("kpi", "read") && (
        <>
          <SeccionKpis
            alCambiarPeriodo={alCambiarPeriodo}
            alAbrirDetalle={alAbrirDetalle}
            alCargar={alCargarPanel}
            refresco={refrescoDelPanel}
          />
          {/*
            El detalle de HU-24, bajo el MISMO gate que el panel: si el rol no
            puede ver los KPIs, tampoco puede ampliarlos.

            La `key` lleva el indicador y los filtros con los que se abre, así
            que tocar otro contador REMONTA el componente y su estado arranca
            limpio. Sin eso habría que sincronizar props con estado dentro de un
            efecto, que es justo lo que el linter de este repo rechaza. Un
            cambio de período NO está en la key a propósito: ahí conviene
            conservar la tabla atenuada mientras llega la nueva.
          */}
          {apertura && (
            <DetalleDeKpi
              key={`${apertura.indicador}|${apertura.estado ?? ""}|${
                apertura.sinVentas ? "sv" : ""
              }`}
              indicador={apertura.indicador}
              estado={apertura.estado}
              sinVentas={apertura.sinVentas}
              esperado={apertura.esperado}
              periodo={periodo}
              panel={panel}
              alVolver={cerrarDetalle}
              alRefrescarPanel={refrescarPanel}
            />
          )}
        </>
      )}

      {/*
        Las alertas de reposición (HU-17) van ANTES de las sugerencias de
        HU-27: son el dato duro del backend —qué alcanzó su umbral— mientras
        las sugerencias las arma el asistente y pueden venir degradadas. Y
        quedando acá, el banner de abajo sigue debajo de todo lo que ya
        contesta "qué repongo hoy".

        Mismo gate que el resto: por ACCIÓN y no por rol. Los tres roles tienen
        `alerta.read`, así que en la práctica el panel se muestra a todos, pero
        la decisión la toma el backend vía `/api/configuracion` y no una
        comparación hardcodeada acá.
      */}
      {resuelto && puede("alerta", "read") && <SeccionAlertas />}

      {/*
        Las sugerencias proactivas (HU-27) van ANTES del banner del asistente.
        El banner dice "preguntale qué reponer hoy": arriba de una sección que
        ya lo contesta se leería como un formulario para preguntar algo que está
        respondido más abajo. Debajo funciona como el "¿y algo más?".

        El gate es el de HU-32: se pregunta por ACCIÓN y no por rol, con
        `resuelto &&` para que no aparezca y desaparezca un instante después, y
        con `puedeSalvoQueFalle` (el alias `puede` de arriba) para que una
        consulta de permisos caída no le saque la sección a quien sí puede
        verla. Mientras no esté resuelto no se monta, así que un empleado no
        dispara un 403 en cada carga de Inicio.
      */}
      {resuelto && puede("asistente", "recomendaciones") && (
        <SeccionRecomendaciones />
      )}

      {resuelto && puede("asistente", "consultar") && (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(EVENTO_ABRIR_ASISTENTE))}
          className="mt-6 flex w-full items-center gap-4 rounded-[2rem]
                     bg-(--color-primario) px-6 py-5 text-left
                     text-(--color-primario-texto) shadow-sm transition
                     hover:opacity-95 focus:outline-none focus:ring-4
                     focus:ring-(--color-primario-suave)"
        >
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-white/15">
            <Sparkles aria-hidden="true" className="size-6" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-extrabold">
              Preguntale al asistente qué reponer hoy
            </span>
            <span className="block text-sm opacity-90">
              Te responde con los datos de tu stock, tus movimientos y tus
              proveedores
            </span>
          </span>
          <ChevronRight aria-hidden="true" className="size-6 shrink-0" />
        </button>
      )}
    </main>
  );
}

const TONOS = {
  primario: "bg-(--color-primario-suave) text-(--color-primario)",
  exito: "bg-(--color-exito-suave) text-(--color-exito)",
  atencion: "bg-(--color-atencion-suave) text-(--color-atencion)",
};

function Tarjeta({ icono: Icono, tono, valor, titulo, detalle }) {
  return (
    <div className="rounded-[2rem] border-2 border-(--color-borde) bg-(--color-tarjeta) p-6 shadow-sm">
      <span className={`grid size-12 place-items-center rounded-full ${TONOS[tono]}`}>
        <Icono aria-hidden="true" className="size-6" />
      </span>
      <p className="mt-4 text-3xl font-extrabold tabular-nums text-(--color-texto)">
        {typeof valor === "number" ? valor.toLocaleString("es-AR") : "—"}
      </p>
      <p className="mt-1 font-bold text-(--color-texto)">{titulo}</p>
      <p className="text-sm text-(--color-texto-apagado)">{detalle}</p>
    </div>
  );
}
