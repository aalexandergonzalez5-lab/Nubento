/**
 * «Cómo se calcula»: el único lugar de la pestaña Severo con números. El mapa, las zonas y las fichas dicen el lugar, el
 * peligro y qué tan probable es; acá está de dónde sale cada cosa, con los mismos valores que usa la cuenta.
 */
import { FUERZA, GUST_SEVERE_MS, KT_MS, SHIP_CINCO_CM, SHIP_CON_SUP, SHIP_FAVORABLE, STORM_MM, SUP_CAPE, SUP_SHEAR_MS, SUP_SUR, WET_CAPE } from '../../shared/modelos.ts';
import { LLUVIA_FUERTE_MM } from '../../shared/riesgo.ts';
import { AYUDA_TEXT, FRENTE_KM, FRIO_C, GIRO, NORTE_MS, ROTA } from '../../shared/potencial.ts';
import { AMBIENTE, LLUVIA_MMH, MEDIDA_KMH as RAFAGA_KMH, RAYOS_MIN, TAMANO, TOPE_CLARO } from '../../shared/peligros.ts';
import { iconoSvg, type Icono } from '../warnings/iconos.ts';
import { n0, n1 } from './texto.ts';

const t = (ico: Icono | null, titulo: string, ps: string[]) => `<details><summary>${ico ? iconoSvg(ico) : ''}${titulo}</summary>${ps.map((p) => `<p>${p}</p>`).join('')}</details>`;

export const comoHtml = (): string => `<h2>Cómo se calcula</h2><p class="ini-sub">Qué quieren decir los colores y qué se mira para cada peligro.</p><div class="sv-como">${[
  t(null, 'Los seis niveles', [
    'Cada color junta dos cosas: <b>cuántos modelos coinciden</b> y <b>qué tan fuerte</b> es lo que muestran. Nubento mira tres: <b>ECMWF</b> (europeo), <b>GFS</b> (de Estados Unidos) e <b>ICON</b> (alemán). El granizo y las ráfagas de tormenta salen solo de ECMWF y GFS, porque el ICON no da todos los datos.',
    'Si lo muestra uno solo, no pasa de medio. Si lo muestra la mayoría, no pasa de alto. Si coinciden todos, empieza en medio y sube según la fuerza: <b>muy alto</b> pide valores muy grandes y <b>extremo</b>, enormes. Por eso extremo sale muy pocas veces.',
    `La fuerza sale del valor de acuerdo entre los modelos. Sube un escalón cada vez que pasa uno de estos: granizo, SHIP de ${FUERZA.granizo.map((x) => n1(x)).join(', ')}; ráfagas, ${FUERZA.rafagas.join(', ')} km/h; superceldas, índice de ${FUERZA.supercelda.join(', ')}; lluvia, ${FUERZA.lluvia.join(', ')} mm en el día. Donde las superceldas son claras, las ráfagas cuentan al menos un escalón.`,
    'Una tormenta que ya está también suma: por lo que muestran el satélite, los rayos y las estaciones. Solo llega a extremo si además es severa.',
    'No es un porcentaje: «alto» no quiere decir que vaya a pasar en tu casa. Una tormenta severa afecta una parte chica de la zona pintada. Los cortes son un criterio de Nubento.',
  ]),
  t(null, 'Primero, que haya tormenta', [
    `Ningún peligro se pinta si el modelo no da tormenta. Se cuenta como tormenta si en el mismo rato da ${n1(STORM_MM)} mm de lluvia o más y hay energía en el aire (CAPE de ${WET_CAPE} J/kg o más). Donde eso pasa sin nada severo, el mapa va en azul: tormentas comunes.`,
    'Los índices se miran a la hora de la tormenta, no en el peor momento del día. Así no suma un ambiente fuerte que nunca se junta con una tormenta.',
  ]),
  t(null, 'Cuándo dice «tormentas fuertes»', [
    'Tienen que pasar dos cosas: que más de la mitad de los modelos dé tormentas, y que además coincidan en granizo grande o en ráfagas de tormenta. Si no, dice «tormentas posibles», o «pocas chances» cuando las da uno solo de tres.',
    'El viento en altura solo no alcanza: en verano hay casi todos los días. Se ve aparte, en la fila de superceldas.',
  ]),
  t(null, 'Qué horas muestra', [
    'El mapa de hoy se abre en la parte del día en que estás y cambia solo cuando empieza la siguiente. Así un riesgo de la noche no parece de ahora. Con los botones podés ver las otras horas o lo que queda del día; lo que ya pasó no cuenta.',
    'En cada parte del día, ningún peligro puede ser más probable que la tormenta en esas horas.',
  ]),
  t('potencial', 'El aire de cada zona', [
    'No se dibuja: ajusta el riesgo de granizo y superceldas. Mira qué tan fuerte dejaría ser el aire a una tormenta <b>si se forma</b> ahí. Sale de los mapas de la sinóptica (ECMWF, cada 3 horas).',
    'La base usa los mismos datos que se miran en Estados Unidos (energía y cambio del viento con la altura), pero con cortes sacados de tormentas de Sudamérica. Acá pesa más el viento en altura, y puede haber tormentas severas con menos energía, sobre todo en primavera.',
    `Llega a medio con la fórmula de dos Santos, Nascimento y Allen (2023), hecha con granizo grande y ráfagas del centro-sur de Brasil y usada para toda la región. A alto y más, si además el viento cambia ${n0(SUP_SHEAR_MS * 3.6)} km/h o más entre el suelo y 500 hPa, como en muchas tormentas con granizo de Córdoba (Elkins y Hence, 2024), y sobra energía. Si la energía y el viento son extremos, alcanza con eso.`,
    'Esas fórmulas usan otra medida de la energía que la de los mapas. La equivalencia la medimos con más de 3600 globos de 2026, de diez observatorios de Argentina y el sur de Brasil.',
    `Después se mira qué ayuda: ${AYUDA_TEXT.frente} (${FRENTE_KM} km o menos), ${AYUDA_TEXT.norte} (${n0(NORTE_MS * 3.6)} km/h o más entre 750 y 1500 m), ${AYUDA_TEXT.giro} (${GIRO} × 10⁻⁵ por segundo o más), ${AYUDA_TEXT.rota} (helicidad de ${ROTA} m²/s² o más) y ${AYUDA_TEXT.frio} (${FRIO_C} °C o más entre 850 y 500 hPa). Para pasar de «alto» hacen falta dos. Sin un frente, una vaguada o la corriente del norte, baja un escalón. Estos cortes son de Nubento.`,
    'En el granizo y las superceldas, si el aire casi no ayuda, la probabilidad baja un escalón. Si ayuda mucho, sube uno, sin pasar de media, si algún modelo ya mostraba ese peligro o si todos dan tormenta. Lo que no se sabe no cambia nada, y las tormentas que ya están nunca bajan.',
  ]),
  t(null, 'Las tormentas de ahora también cuentan', [
    'Los modelos a veces no ven una tormenta que ya está. Por eso, para hoy se suman las que muestran el satélite y los rayos: si una ya está en un lugar o es probable que llegue en la próxima hora y media, vale lo más probable de las dos cosas. Si no es seguro que llegue o falta más de 45 minutos, cuenta un escalón menos.',
    'Una tormenta común no pinta el mapa más que «bajo», y una fuerte, «medio».',
    '«Viene» quiere decir que en las pruebas llegaron 7 de cada 10; «podría llegar», la mitad. Cuenta cuántos rayos tiene, si van en aumento, si viene de frente y a qué velocidad. La hora va con «más o menos»: de las que llegaron, la mitad lo hizo en ese rato y 8 de cada 10, a 10 minutos o menos de él. Si falta más de una hora no la damos, porque erra demasiado.',
    `Cuenta qué tan fuerte es: topes que sobresalen de la nube, forma de U o V fría, si los rayos aumentan de golpe y cuántos caen (desde ${RAYOS_MIN[0]} por minuto suma, desde ${RAYOS_MIN[1]} suma más). Los rayos solos no alcanzan para pasar de «fuerte».`,
    'Con eso se la llama tormenta, fuerte, muy fuerte o severa. «Severa» pide al menos dos de esas señales con muchos rayos, o probabilidad alta de granizo grande, ráfagas severas o supercelda. Es una estimación: el satélite no ve el granizo ni el viento en el suelo.',
  ]),
  t(null, 'Las estaciones y todo lo demás', [
    `A cada tormenta se le suma lo que miden las estaciones oficiales por donde pasa: ráfagas (fuertes desde ${RAFAGA_KMH[0]} km/h, muy fuertes desde ${RAFAGA_KMH[1]}), granizo que informa un observador, mucha lluvia o un bajón de temperatura de 7 °C o más en poco más de una hora.`,
    'También se mira si las estaciones de alrededor o el último globo miden un aire con más energía que el de los modelos. Si el SMN tiene un aviso a corto plazo ahí, la ficha lo dice de referencia: no cambia ninguna probabilidad.',
    '<b>Todo esto solo suma.</b> Si no hay una estación cerca, no informa o está tranquila, la tormenta no baja: el granizo puede caer a pocos kilómetros sin que ninguna lo mida.',
  ]),
  t(null, 'Lo propio de cada tormenta', [
    'A cada núcleo se le mira además hacia dónde va. En este hemisferio las superceldas se corren a la izquierda del viento que las empuja: si una lo hace y sus vecinas no, la ficha lo dice.',
    `Una tormenta sola no alcanza: el aire también tiene que acompañar a esa hora. Si no coinciden los modelos en un SHIP de ${n1(AMBIENTE.ship[1])} o más, el granizo y la supercelda quedan en «baja», aunque la tormenta tenga muchos rayos. Lo que ya se midió abajo sí lo sube.`,
    'Granizo y superceldas: pesan qué tan alta es la nube respecto de la tropopausa, cuántos rayos tiene, cuánto se enfría el aire con la altura, el SHIP y, en las superceldas, cómo gira el viento. «Alta» pide además un tope que sobresalga de la nube, y «media», eso o al menos 5 rayos por minuto: un aire muy bueno solo no alcanza.',
    `Lluvia intensa: cuánto llueve según el satélite (fuerte desde ${LLUVIA_MMH[0]} mm por hora), qué tan ancha es esa zona, qué tan lento va, qué tan alta es la nube y cuántos rayos tiene. También cuenta lo que ya midió una estación o sumó en la última hora.`,
    'Las cuentas de granizo, superceldas y lluvia intensa se ajustaron con 6346 núcleos de tormenta vistos a la vez por satélite y por radar. Son de Estados Unidos, porque acá no hay un radar público para comparar: de cada 10 que decían «alta», entre 5 y 7 lo tuvieron.',
    'En el granizo cuenta también a qué altura el aire llega a 0 °C: con el mismo tope, si es más abajo, hay más nube donde crece la piedra. Se comprobó con 182 tormentas con granizo informado por estaciones argentinas. Para llamarlo grande, lo que más pesa es la altura del tope.',
    `Si el tope sobresale de la nube y el SHIP llega a ${n1(TOPE_CLARO.ship)}, tener pocos rayos no le baja el granizo: en las tormentas muy fuertes el satélite no los ve a todos.`,
  ]),
  t('granizo', 'Granizo', [
    'La probabilidad es de granizo de 2,5 cm o más, el que rompe cosas. El chico puede caer con cualquier tormenta.',
    'Se usa el índice SHIP. Junta la energía, la humedad cerca del suelo, qué tan rápido se enfría el aire con la altura, el frío a unos 5 km y cómo cambia el viento con la altura.',
    `Un modelo cuenta si el SHIP llega a ${n1(SHIP_FAVORABLE)}, o a ${n1(SHIP_CON_SUP)} si además hay ambiente de supercelda.`,
    `El tamaño sale del mismo índice: desde ${n1(SHIP_CON_SUP)}, de ${TAMANO[2].cm}; desde ${n1(SHIP_CINCO_CM)}, ${TAMANO[3].cm}. Es lo que podría caer en la peor tormenta, no lo que va a caer en todos lados.`,
  ]),
  t('viento', 'Ráfagas', [
    `Se mira la ráfaga más fuerte que podría bajar de una tormenta (índice WINDEX) y la que da el propio modelo. Un modelo cuenta si llega a ${n0(GUST_SEVERE_MS * 3.6)} km/h.`,
    'Las superceldas también dan ráfagas destructivas y estos modelos no las ven venir: donde son probables, las ráfagas cuentan un escalón menos que ellas. Lo sumamos después del 21 de diciembre de 2026, cuando una supercelda dejó más de 120 km/h en el sur de Córdoba.',
    'En las tormentas que ya están, la ráfaga se estima una por una: qué tan alta es la nube respecto de la tropopausa, cuántos rayos tiene, cuánto puede caer el aire (WINDEX) y el viento de altura. La forma viene de métodos publicados (Nakamura, 1996; Holleman, 2001) y los pesos, de 527 tormentas medidas en aeropuertos argentinos. Si una estación mide más, vale lo medido.',
    'El WINDEX es un máximo posible: sin viento en altura que organice la tormenta, la probabilidad no pasa de media.',
  ]),
  t('tormenta', 'Supercelda', [
    'Son tormentas que rotan y duran horas. Para que una rote hacen falta tres cosas a la vez, a la hora de la tormenta: energía, viento que gire con la altura en los primeros 3 km y mucho cambio de viento hasta los 6 km.',
    `Se multiplican las tres en un índice: energía (CAPE, cada 1000 J/kg), giro (helicidad 0–3 km, cada 100 m²/s², calculada para el hemisferio sur) y cambio del viento (cada 20 m/s). Un modelo cuenta desde ${n1(SUP_SUR)}. Son los ingredientes del índice de superceldas de Estados Unidos (SCP), con cuentas y cortes nuestros.`,
    'Antes alcanzaba con energía y viento en altura, sin mirar el giro. Lo comparamos con 76 tornados registrados entre 1992 y 2020, porque la mayoría de los fuertes sale de tormentas que rotan. Pintando la misma superficie, el índice nuevo reconoce 50 de cada 100 lugares; el anterior, 38. La mitad sigue sin aparecer.',
    `El ICON no da los niveles bajos y no se le puede calcular el giro: ahí cuenta si hay ${n0(SUP_CAPE)} J/kg o más y el viento cambia ${n0(SUP_SHEAR_MS / KT_MS)} nudos o más. Lo que falta no baja nada.`,
    'Cada parte del día usa el índice de esas horas. Una supercelda puede traer granizo grande, ráfagas y, pocas veces, un tornado: eso no lo pronosticamos.',
  ]),
  t('lluvia', 'Lluvia fuerte', [`Un modelo cuenta si da ${LLUVIA_FUERTE_MM} mm o más en el día en ese lugar. Que se inunde depende además de lo rápido que caiga y de cada barrio.`]),
  t(null, 'Lo que el mapa no puede saber', [
    'Los modelos ven cuadros de unos 25 km y las tormentas son más chicas: pueden errar el lugar por decenas de kilómetros y la hora por un par de horas.',
    'Los límites para cada nivel son un criterio de Nubento y todavía no se compararon con daños denunciados. Es información no oficial: las alertas y los avisos los da el SMN, y son los que valen.',
  ]),
].join('')}</div>`;
