/** Glosario de meteorología de Nubento, escrito a mano para explicar sin tecnicismos. Los enlaces son a fuentes oficiales. */
import { norm } from './entender.ts';
import { KT_MS, consensusDay, type ModelDay } from '../../shared/modelos.ts';
import { n0, n1 } from '../inicio/texto.ts';

export interface Termino {
  t: string;
  /** Otras formas de nombrarlo, sin acentos. */
  a: string[];
  d: string;
  url?: string;
  /** Cuánto vale hoy en el lugar, si Nubento lo tiene. */
  hoy?: (c: ModelDay) => string | null;
}
const SPC = 'https://www.spc.noaa.gov/exper/mesoanalysis/help/';
const v = (x: number | null, f: (x: number) => string) => (x === null ? null : f(x));

export const GLOSARIO: Termino[] = [
  { t: 'CAPE', a: ['cape', 'energia convectiva', 'inestabilidad', 'inestable'], d: 'Es la energía que tiene disponible el aire para subir, como el combustible de una tormenta. Se mide en J/kg: menos de 1.000 es baja; de 1.000 a 2.500, moderada; más de 2.500, fuerte. Con mucho CAPE puede no pasar nada si falta algo que dispare la tormenta.', hoy: (c) => v(c.cape, (x) => `${n0(x)} J/kg`) },
  { t: 'Tapa o CIN', a: ['cin', 'tapa', 'inhibicion', 'inversion', 'inversion termica'], d: 'Es una capa de aire más cálido en altura que frena al aire que quiere subir. Puede evitar las tormentas o demorarlas. Si se rompe con mucho CAPE abajo, pueden crecer de golpe.' },
  { t: 'Cortante del viento', a: ['cortante', 'cizalladura', 'shear', 'cortante 0 6', 'cortante del viento'], d: 'Es cuánto cambia el viento, en velocidad y dirección, entre el suelo y la altura. Organiza a las tormentas y hace que duren más. Entre el suelo y 6 km, desde unos 35 a 40 nudos pueden formarse superceldas, si además hay tormentas.', url: `${SPC}help_shr6.html`, hoy: (c) => v(c.shear, (x) => `${n0(x / KT_MS)} nudos entre 0 y 6 km`) },
  { t: 'SHIP', a: ['ship', 'indice de granizo'], d: 'Es un índice del SPC de Estados Unidos que resume si el ambiente favorece granizo de 5 cm o más. Por encima de 1 ya es favorable; por encima de 4, muy favorable. No dice que vaya a caer: hace falta que se forme la tormenta.', hoy: (c) => v(c.ship, n1) },
  { t: 'SCP', a: ['scp', 'indice de superceldas'], d: 'Es un índice del SPC que combina energía (CAPE), cortante y rotación del ambiente para ver si favorece superceldas. Los valores más altos indican un ambiente más favorable.', url: `${SPC}help_scp.html` },
  { t: 'Helicidad (SRH)', a: ['helicidad', 'srh', 'helicity'], d: 'Mide cuánto puede hacer girar a una tormenta el viento de los primeros kilómetros. Con valores altos, la corriente que sube rota con más facilidad, algo que favorece superceldas.', url: `${SPC}help_srh3.html` },
  { t: 'WINDEX', a: ['windex'], d: 'Es una estimación de la ráfaga más fuerte que podría dar una tormenta cuando el aire frío cae y se abre contra el suelo. Es un potencial: vale solo donde pase una tormenta.', hoy: (c) => (c.windex ? `hasta ${n0(c.windex * KT_MS * 3.6)} km/h` : null) },
  { t: 'Gradiente térmico', a: ['gradiente', 'gradiente termico', 'lapse rate'], d: 'Es cuánto se enfría el aire a medida que se sube. Si se enfría rápido, el aire cálido de abajo sube con más fuerza. Entre 700 y 500 hPa, más de 7 °C por kilómetro ya ayuda a tormentas fuertes y granizo.', url: `${SPC}help_laps.html`, hoy: (c) => v(c.lr75, (x) => `${n1(x)} °C/km`) },
  { t: 'Agua precipitable', a: ['agua precipitable', 'pwat'], d: 'Es cuánta agua habría en el suelo si todo el vapor de la columna de aire cayera como lluvia. Con valores altos, las tormentas pueden dejar mucha agua en poco tiempo.', hoy: (c) => v(c.pwat, (x) => `${n0(x)} mm`) },
  { t: 'Supercelda', a: ['supercelda', 'superceldas'], d: 'Es una tormenta con una corriente ascendente que rota (el mesociclón). Dura más que una tormenta común y es la que más granizo grande, ráfagas destructivas y tornados fuertes puede dar. La mayoría de las superceldas no produce tornados.', url: 'https://www.spc.noaa.gov/faq/' },
  { t: 'Celda simple', a: ['celda simple', 'unicelda', 'celda unica', 'tormenta aislada'], d: 'Es una tormenta de una sola corriente que sube. Crece, llueve y se apaga, en general en menos de una hora. Aparece cuando el viento cambia poco con la altura.' },
  { t: 'Multicelda', a: ['multicelda', 'multiceldas', 'multicelular'], d: 'Es un grupo de celdas en distintas etapas: mientras una se apaga, nace otra al lado. Por eso dura más que una celda simple y puede dejar mucha lluvia en el mismo lugar.' },
  { t: 'Supercelda clásica y HP', a: ['supercelda hp', 'supercelda clasica', 'hp'], d: 'Es cuánta lluvia cae cerca de la corriente que sube. En la clásica es intermedia, y en la HP llueve tanto que tapa casi todo. Desde el satélite no se ve: solo se estima hacia cuál tendería.' },
  { t: 'Mesociclón', a: ['mesociclon', 'mesociclones'], d: 'Es la zona que rota dentro de una supercelda, de unos kilómetros de ancho. Puede durar horas. El satélite no lo ve: solo muestra señales de que la corriente que sube es muy fuerte.' },
  { t: 'Tornado', a: ['tornado', 'tornados'], d: 'Es una columna de aire que gira con violencia y toca el suelo, unida a la base de una nube de tormenta. Si no llega al suelo es una nube embudo. Se clasifica por el daño que deja, con la escala EF, de 0 a 5.', url: 'https://www.spc.noaa.gov/faq/' },
  { t: 'Escala EF', a: ['escala ef', 'ef', 'fujita', 'escala fujita', 'fujita mejorada'], d: 'Clasifica los tornados de EF0 a EF5 según el daño que dejaron. El viento se estima a partir de ese daño: casi nunca se mide adentro del tornado.', url: 'https://www.spc.noaa.gov/faq/' },
  { t: 'Granizo', a: ['granizo', 'piedra', 'piedras'], d: 'Son bolas de hielo que crecen dentro de la tormenta: la corriente que sube las sostiene en zonas muy frías, donde se les congela agua encima. Cuanto más fuerte la corriente, más grandes pueden ser. El SPC considera severo al de 2,5 cm o más.', url: 'https://www.spc.noaa.gov/faq/' },
  { t: 'Tormenta severa', a: ['tormenta severa', 'tormentas severas', 'severo', 'severa', 'severidad'], d: 'Es la que trae granizo grande, ráfagas destructivas o tornados. En Estados Unidos el corte es granizo de 2,5 cm o ráfagas de unos 93 km/h. El SMN usa sus propios criterios para sus avisos.', url: 'https://www.spc.noaa.gov/faq/' },
  { t: 'Tormenta', a: ['tormenta', 'tormentas', 'cumulonimbo', 'cumulonimbus', 'cb'], d: 'Es una nube de gran altura, el cumulonimbo, que produce rayos y truenos. Necesita tres cosas: humedad, aire inestable y algo que lo haga subir, como un frente o el calor de la tarde.' },
  { t: 'Reventón o downburst', a: ['reventon', 'reventones', 'downburst', 'microburst', 'microrrafaga', 'macroburst'], d: 'Es aire frío que cae de golpe desde una tormenta y se abre en todas direcciones al tocar el suelo. Puede hacer tanto daño como un tornado, pero los restos quedan tirados hacia afuera y no girando.' },
  { t: 'Línea de turbonada', a: ['linea de turbonada', 'turbonada', 'linea de inestabilidad', 'squall line', 'qlcs'], d: 'Son tormentas alineadas, a veces por cientos de kilómetros. El mayor peligro suele ser el viento, justo cuando llega el frente de la línea.' },
  { t: 'Eco en arco', a: ['eco en arco', 'bow echo', 'arco'], d: 'Es una línea de tormentas curvada como un arco. Se dobla porque atrás empuja viento fuerte: las ráfagas más dañinas suelen estar en la punta del arco.' },
  { t: 'Sistema convectivo de mesoescala', a: ['mcs', 'scm', 'ccm', 'mcc', 'sistema convectivo', 'complejo convectivo'], d: 'Es un grupo grande de tormentas que funcionan juntas durante horas. Son comunes de noche en el centro y norte argentino, y dejan mucha lluvia, viento y rayos.' },
  { t: 'Eco en gancho', a: ['gancho', 'eco en gancho', 'hook echo'], d: 'Es la lluvia con forma de anzuelo en un borde de la supercelda. Es lluvia que envuelve a la zona que rota. Es una señal de alerta, pero no confirma un tornado.' },
  { t: 'Nube de pared', a: ['nube de pared', 'wall cloud'], d: 'Es una parte de la base de la tormenta que baja, sin lluvia, debajo de donde el aire sube. Si rota y persiste, puede ser la antesala de un tornado. Desde lejos se confunde con otras nubes bajas.' },
  { t: 'Nube cornisa', a: ['nube cornisa', 'cornisa', 'shelf cloud', 'arcus', 'nube de repisa'], d: 'Es una nube baja y larga, como una repisa, al frente de una tormenta. La forma el aire frío que sale y levanta al cálido. Impresiona, pero no es un tornado; anuncia ráfagas en minutos.' },
  { t: 'Mammatus', a: ['mammatus', 'mamatus'], d: 'Son bultos que cuelgan, por lo general, debajo del yunque de una tormenta. No producen tornados ni granizo por sí solos, aunque suelen verse cerca de tormentas fuertes.' },
  { t: 'Yunque y tope que sobresale', a: ['yunque', 'tope que sobresale', 'overshooting', 'overshooting top', 'tope penetrante'], d: 'El yunque es la parte alta y chata de la tormenta, donde la nube choca con el techo de la atmósfera y se extiende. Si una burbuja lo atraviesa, la corriente que sube es muy fuerte.' },
  { t: 'Rayo', a: ['rayo', 'rayos', 'relampago', 'relampagos', 'trueno', 'truenos', 'truena'], d: 'Es una descarga eléctrica dentro de la nube, entre nubes o hasta el suelo. El trueno es el aire que se expande por el calor. Contá los segundos entre la luz y el sonido y dividí por tres: esos son los kilómetros. Si escuchás el trueno, ya te puede alcanzar un rayo.' },
  { t: 'Salto de rayos', a: ['salto de rayos', 'lightning jump'], d: 'Es un aumento brusco de los rayos de una tormenta. Indica que la corriente que sube se intensificó, y a veces ocurre minutos antes de granizo, ráfagas o un tornado.' },
  { t: 'Radiosondeo', a: ['sondeo', 'sondeos', 'radiosondeo', 'skew t', 'diagrama skew t'], d: 'Es la medición de temperatura, humedad y viento desde el suelo hasta gran altura con un globo. En el gráfico, si la línea del punto de rocío va pegada a la de temperatura, esa capa está húmeda. Con él se calculan el CAPE, la tapa y la cortante.' },
  { t: 'Hodógrafa', a: ['hodografa', 'hodografas', 'hodograma'], d: 'Es el viento visto desde arriba, altura por altura. Cada punto de la línea dice hacia dónde va el viento a esa altura, y cuanto más lejos del centro, más fuerte sopla. Una línea larga es mucha cortante: las tormentas se organizan mejor. Si se curva en sentido contrario a las agujas del reloj al subir, en el hemisferio sur ayuda a que giren.' },
  { t: 'Punto de rocío', a: ['punto de rocio', 'td', 'rocio'], d: 'Es la temperatura a la que habría que enfriar el aire para que se condense. Muestra mejor que la humedad cuánto vapor hay: con más de 20° se siente pesado y hay combustible para tormentas.' },
  { t: 'Humedad relativa', a: ['humedad', 'humedad relativa'], d: 'Es cuánto vapor tiene el aire comparado con el máximo que puede tener a esa temperatura. Por eso sube de noche, cuando refresca, aunque el vapor sea el mismo.' },
  { t: 'Sensación térmica', a: ['sensacion termica', 'sensacion', 'indice de calor'], d: 'Es la temperatura que siente el cuerpo. Con calor, la humedad la sube porque el sudor no se evapora. Con frío, el viento la baja porque se lleva el calor de la piel.' },
  { t: 'Presión atmosférica', a: ['presion', 'presion atmosferica', 'hpa', 'hectopascal'], d: 'Es el peso del aire que hay encima. Cuando baja rápido suele acercarse un frente o una zona de mal tiempo; cuando sube, suele mejorar. Lo que importa es el cambio, más que el valor.' },
  { t: 'Frente frío', a: ['frente frio', 'frente', 'frentes'], d: 'Es el borde de una masa de aire frío que avanza y empuja hacia arriba al aire cálido. Suele traer tormentas, cambio de viento al sur y después baja la temperatura.' },
  { t: 'Frente caliente', a: ['frente caliente', 'frente calido'], d: 'Es aire cálido que avanza por encima del frío. Suele dar cielo cubierto y lluvia más pareja y prolongada que un frente frío, a veces con tormentas.' },
  { t: 'Pampero', a: ['pampero'], d: 'Es viento del sudoeste, frío y fuerte, que entra a la llanura detrás de un frente frío. Puede llegar con tormentas o tierra, y después deja aire seco y cielo despejado.' },
  { t: 'Sudestada', a: ['sudestada', 'sudestadas'], d: 'Es viento persistente del sudeste sobre el Río de la Plata. Empuja el agua hacia la costa, sube el nivel del río y frena el desagüe de los arroyos: por eso inunda aun con poca lluvia.' },
  { t: 'Viento Zonda', a: ['zonda', 'viento zonda'], d: 'Es viento seco y muy cálido que baja de la cordillera, sobre todo en Cuyo y el noroeste. El aire deja su humedad del lado chileno y se calienta al bajar. Trae ráfagas fuertes y riesgo de incendios.' },
  { t: 'Corriente en chorro de capas bajas', a: ['llj', 'capas bajas', 'chorro de bajo nivel'], d: 'Es una franja de viento norte fuerte a uno o dos kilómetros de altura. De noche trae humedad y calor desde el Amazonas al centro del país, y alimenta tormentas que duran hasta la madrugada.' },
  { t: 'Helada', a: ['helada', 'heladas'], d: 'Es cuando el suelo o las plantas bajan de 0°. Puede pasar aunque la estación marque 2° o 3°, porque mide a un metro y medio de altura. Es más común con cielo despejado y sin viento.' },
  { t: 'Niebla', a: ['niebla', 'neblina', 'bruma'], d: 'Es una nube pegada al suelo que deja ver a menos de un kilómetro; si se ve más lejos, es neblina. Se forma de noche con aire húmedo, cielo despejado y poco viento.' },
  { t: 'Ola de calor', a: ['ola de calor'], d: 'Son varios días seguidos de temperaturas máximas y mínimas muy altas para ese lugar. Que la noche no refresque es lo más peligroso, porque el cuerpo no se recupera.' },
  { t: 'El Niño y La Niña', a: ['el nino', 'la nina', 'enso', 'nino', 'nina'], d: 'Son el calentamiento (Niño) o enfriamiento (Niña) del Pacífico ecuatorial. En el centro y noreste argentino, El Niño suele dar más lluvia en primavera y verano, y La Niña, menos. Cambian las chances de una temporada, no el tiempo de un día.' },
  { t: 'Humedad del suelo', a: ['humedad del suelo', 'agua en el campo', 'sequia', 'suelo seco'], d: 'Es cuánta agua guarda la tierra. Con el suelo lleno, una lluvia fuerte se junta o corre enseguida; con el suelo seco, sufren las plantas y el fuego avanza más fácil. El mapa contra lo normal está en Inicio → Climatología.' },
  { t: 'Focos de calor', a: ['focos de calor', 'foco de calor', 'incendios', 'puntos calientes'], d: 'Son puntos muy calientes que ve el satélite cuando pasa. Casi siempre es fuego, pero también puede ser una quema controlada, un volcán o el gas de un pozo. Las nubes los tapan. El mapa está en Inicio → Climatología.' },
  { t: 'Seguimiento de incendios', a: ['seguimiento de incendios', 'incendios activos', 'incendios ahora', 'seguimiento de incendio'], d: 'El satélite GOES-19 busca calor cada 10 minutos. Con eso se sigue cada incendio: cuándo se vio por primera vez, si larga más o menos calor, y si se corrió. Puede ser también una quema controlada, y los más chicos o los que están bajo nubes no se ven. Está en la pestaña Incendios y sequía. No es información oficial.' },
  { t: 'Peligro de incendio', a: ['peligro de incendio', 'riesgo de incendio', 'fwi', 'indice de incendio'], d: 'Dice qué tan fácil prendería y avanzaría un fuego por lo seco que está todo, el calor, la humedad y el viento. No dice que vaya a haber uno. Está en la pestaña Incendios y sequía.' },
  { t: 'Regla 30-30-30', a: ['30 30 30', 'regla 30', 'regla del 30'], d: 'Más de 30 grados, menos de 30 % de humedad y viento de más de 30 km/h. Con las tres juntas, un fuego es muy difícil de frenar.' },
  { t: 'Delta T', a: ['delta t', 'pulverizar', 'fumigar'], d: 'Compara la temperatura del aire con la del bulbo húmedo. Entre 2 y 8 la gota llega bien a la planta: con más se seca en el camino y con menos queda flotando. Las horas están en la pestaña Agro.' },
  { t: 'Oscilación antártica', a: ['oscilacion antartica', 'aao', 'modo anular del sur'], d: 'Mide si el cinturón de vientos que rodea la Antártida está cerrado o abierto. Positiva: cerrado, los frentes fríos pasan más al sur. Negativa: abierto, les cuesta menos subir al norte. Está el valor de cada día en Inicio → Climatología.' },
  { t: 'Oscilación de Madden-Julian', a: ['madden julian', 'oscilacion de madden julian', 'madden', 'mjo'], d: 'Es una zona grande de lluvias tropicales que da la vuelta al mundo hacia el este en uno o dos meses. Cuando está fuerte, mueve las chances de lluvia de las semanas que siguen, sobre todo en verano. Se ve por dónde anda en Inicio → Climatología.' },
  { t: 'ACP', a: ['acp', 'aviso a muy corto plazo', 'aviso a corto plazo'], d: 'Es el aviso a muy corto plazo del SMN: sale cuando la tormenta ya se detectó y vale por unas pocas horas. Pide actuar en ese momento.' },
  { t: 'Alerta amarilla, naranja y roja', a: ['alerta', 'alertas', 'alerta amarilla', 'alerta naranja', 'alerta roja'], d: 'Son los niveles del SMN según el impacto posible. Amarilla: puede haber daños e interrumpir actividades. Naranja: fenómenos peligrosos para la gente y los bienes. Roja: excepcionales, con potencial de emergencia o desastre.' },
  { t: 'Modelos del tiempo', a: ['modelo', 'modelos', 'gfs', 'ecmwf', 'icon', 'europeo', 'modelo numerico'], d: 'Son programas que calculan cómo va a cambiar la atmósfera. ECMWF es el europeo, GFS el de Estados Unidos e ICON el alemán. Si los tres coinciden, hay más confianza; a más días, más error.' },
  { t: 'Isoterma de 0°', a: ['isoterma', 'isoterma de 0', 'nivel de congelacion'], d: 'Es la altura donde la temperatura llega a 0°. Si está baja, el granizo tiene menos camino para derretirse antes de caer.', hoy: (c) => v(c.fzl, (x) => `${n0(x)} m sobre el suelo`) },
  { t: 'Satélite GOES-19', a: ['goes', 'goes 19', 'satelite'], d: 'Es un satélite de Estados Unidos que gira a la misma velocidad que la Tierra, así que siempre mira la misma cara. Ve la temperatura del tope de las nubes, de día y de noche, y detecta rayos. No ve directamente la lluvia ni el viento en el suelo.' },
  { t: 'Virga', a: ['virga', 'virgas'], d: 'Es lluvia o nieve que cae de la nube y se evapora antes de llegar al suelo. Se ve como flecos colgando. Al evaporarse enfría el aire, que puede bajar de golpe y dar ráfagas aunque no llueva.' },
  { t: 'Huracán', a: ['huracan', 'huracanes', 'ciclon tropical', 'tifon'], d: 'Es un ciclón tropical con vientos sostenidos de unos 119 km/h o más. Se alimenta del calor del mar, por eso se debilita al tocar tierra. En el Atlántico sur son muy raros: el caso conocido es Catarina, en Brasil, en 2004.' },
  { t: 'Ciclogénesis', a: ['ciclogenesis', 'ciclon extratropical', 'ciclon', 'centro de baja presion'], d: 'Es el nacimiento o refuerzo de un centro de baja presión. Cerca del Río de la Plata y el Litoral puede traer lluvia abundante, viento fuerte y sudestada. No es un huracán: se alimenta del choque de aire frío y cálido.' },
  { t: 'Vórtice polar', a: ['vortice polar'], d: 'Es una circulación de aire muy frío que gira alrededor de cada polo, en altura. Existe todos los inviernos. Que haga mucho frío un día en la ciudad no quiere decir que haya llegado: suele ser una masa de aire polar común.' },
  { t: 'Baja segregada o DANA', a: ['dana', 'gota fria', 'baja segregada'], d: 'Es una bolsa de aire frío en altura que se separó de la circulación general y se mueve poco. Si abajo hay aire húmedo, puede dar lluvias o tormentas durante varios días en la misma zona.' },
  { t: 'Zona de convergencia intertropical', a: ['zona de convergencia intertropical', 'convergencia intertropical', 'zcit', 'itcz'], d: 'Es una franja de nubes y tormentas cerca del ecuador, donde se juntan los vientos alisios de los dos hemisferios. Se corre hacia el norte o el sur según la época del año.' },
  { t: 'Derecho', a: ['derecho', 'derechos'], d: 'Es una tormenta de viento muy larga y duradera, producida por una línea de tormentas que avanza rápido. Deja daños en línea recta a lo largo de cientos de kilómetros, y no girando como un tornado.' },
  { t: 'Nube lenticular', a: ['lenticular', 'lenticulares', 'nube lenticular'], d: 'Es una nube con forma de lente o plato que se queda quieta cerca de las montañas. Se forma cuando el viento sube y baja en ondas al cruzarlas. Avisa que hay viento fuerte en altura.' },
  { t: 'Lluvia', a: ['llueve', 'lluvia', 'lluvias'], d: 'El aire que sube se enfría y su vapor se convierte en gotitas o cristales de hielo: eso es la nube. Cuando se juntan y pesan demasiado para que el aire las sostenga, caen.' },
  { t: 'Milímetros de lluvia', a: ['milimetro', 'milimetros', 'mm'], d: 'Un milímetro es un litro de agua por metro cuadrado. 10 mm es una lluvia normal; 50 mm en una hora puede inundar calles.' },
];

/** Los términos que nombra el texto; si uno está dentro de otro más largo, gana el largo. */
export function definiciones(pregunta: string, max = 2): Termino[] {
  let s = ` ${norm(pregunta)} `;
  const out: { t: Termino; i: number }[] = [];
  const alias = GLOSARIO.flatMap((t) => t.a.map((a) => ({ t, a }))).sort((x, y) => y.a.length - x.a.length);
  for (const { t, a } of alias) {
    const i = s.indexOf(` ${a} `);
    if (i < 0) continue;
    s = s.replace(` ${a} `, ` ${'_'.repeat(a.length)} `);
    if (!out.some((o) => o.t === t)) out.push({ t, i });
  }
  return out.sort((x, y) => x.i - y.i).slice(0, max).map((o) => o.t);
}

export function explicar(ts: Termino[], hoy: ModelDay[]) {
  const c = hoy.length ? consensusDay(hoy) : null;
  const h = ts.map((t) => ({ t, x: c && t.hoy ? t.hoy(c) : null })).filter((x) => x.x);
  return {
    titulo: ts.map((t) => t.t).join(' y '),
    texto: ts.length === 1 ? ts[0].d : undefined,
    puntos: [...(ts.length > 1 ? ts.map((t) => `${t.t}: ${t.d}`) : []), ...h.map((x) => `Hoy en tu zona, según los modelos: ${x.x}${ts.length > 1 ? ` (${x.t.t})` : ''}.`)],
    fuente: 'Glosario de Nubento.',
    links: [...new Set(ts.map((t) => t.url).filter((u): u is string => !!u))].map((url) => ({ texto: 'Más en el SPC (en inglés)', url })),
  };
}
