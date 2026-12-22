/** Términos del MeteoGlosario Visual de AEMET (número y nombre, como en su dirección). Solo el índice: la definición se pide cuando hace falta. */
export const AEMET = `
107_tiempo-pasado 108_tiempo-presente 120_atmosfera-libre 124_alud-avalancha 125_alud-de-nieve-reciente 126_alud-de-placa
127_alud-de-fusion 128_colada 129_escala-europea-de-peligro-de-aludes 131_nieve 141_taf 144_airmet
145_gamet 149_turbulencia 150_cizalladura-del-viento 151_onda-de-montana 168_ola-de-frio 169_ola-de-calor
171_modelo-numerico 175_fisica-de-un-modelo-parametrizaciones 179_modelo-global 180_modelo-de-area-limitada- 181_modelo-de-mesoescala 183_modelo-determinista
186_modelo-hidrostatico 188_modelo-acoplado-oceano-atmosfera 193_mesoescala 194_escala-sinoptica 196_tormenta 198_reventon
201_tormenta-seca 214_complejo-convectivo-de-mesoescala-ccm 215_supercelula 217_linea-de-turbonada-squall-line 218_tormenta-multicelular 220_corriente-en-chorro
221_onda-de-gravedad 222_frente 223_frente-frio 224_frente-calido 225_frente-ocluido 226_frente-estacionario
227_frente-polar 228_anticiclon 229_borrasca-depresion 230_vaguada 231_dorsal 232_vortice
233_mesociclon 234_frontogenesis 235_frontolisis 237_adveccion 238_niebla 239_niebla-de-irradiacion
240_niebla-de-adveccion 242_nube 243_lluvia 244_llovizna 245_granizo 247_ciclogenesis
248_ciclon-tropical 250_depresion-extratropical 251_ciclon-hibrido 252_rio-atmosferico 254_huracan 255_tifon
256_tormenta-tropical 292_aguanieve 308_celula-de-ferrel 309_celula-de-hadley 310_circulacion-celula-de-walker 315_nieve-granulada
317_chubasco 321_relampago 325_trueno 326_rayo 328_cencellada 329_rocio
333_zona-de-convergencia-intertropical-zcit 336_vientos-alisios 337_vientos-contralisios 338_vientos-del-oeste-westerlies 351_radiacion-ultravioleta-uv 357_modelo-de-transferencia-radiativa
358_modelo-de-transporte-quimico 359_contaminacion-atmosferica 360_calidad-del-aire 366_contaminacion-de-fondo 370_aerosol-atmosferico 373_tormenta-de-polvo-o-arena
377_espesor-optico-de-aerosoles 379_particulas-en-suspension 384_ceilometro-o-nefobasimetro 409_clima 410_tiempo-meteorologico-o-atmosferico 411_climatologia
412_meteorologia 417_variable-meteorologica 418_serie-climatica 425_percentiles 437_forzamiento-radiativo 442_cuenca-hidrografica
443_pluviometria 447_humedad-del-suelo 449_sequia 450_ozono 454_modelo-climatico 456_efecto-invernadero
459_regionalizacion-tecnicas-de 463_nubosidad 465_cirro-cirrus 466_cirrocumulo-cirrocumulus 467_cirroestrato-cirrostratus 468_altocumulo-altocumulus
470_altoestrato-altostratus 471_nimboestrato-nimbostratus 472_estratocumulo-stratocumulus 473_estrato-stratus 474_cumulo-cumulus 475_cumulonimbo-cumulonimbus
480_fenomeno-atmosferico 484_temperatura 485_humedad-relativa 486_termometro-ordinario-seco 489_termometro-de-maxima 490_termometro-de-minima
492_termohigrografo 494_precipitacion 495_pluviometro 496_pluviografo 497_viento 499_anemometro-de-recorrido
500_veleta 501_anemocinemografo 504_presion-atmosferica 505_barometro 509_fotometeoro 510_electrometeoro
511_hidrometeoro 512_synop 535_metar 544_mapa-de-tiempo-significativo-de-bajo-nivel-sigwx-150-sfc 545_mapa-de-altura 550_aviso-de-rayos-detectados
551_aviso-de-tormentas-previstas 552_niebla-baja 553_niebla-en-bancos 554_niebla-parcial 555_niebla-engelante 559_hielo-granulado
564_arena-en-suspension 577_altura-de-la-base-de-las-nubes 578_torrecumulos-towering-cumulus-tcu 588_teledeteccion 589_satelite-meteorologico 596_imagen-infrarroja-ir
601_radar-meteorologico 602_radar-doppler 603_eco-radar 604_reflectividad-radar 605_imagen-del-primer-ppi 606_imagen-de-echotops
607_imagen-de-precipitacion-acumulada-en-6-horas 608_detector-de-descargas-electricas 610_rayo-intranube 611_rayo-internube-nube-nube 612_rayo-tierra-nube 613_rayo-nube-tierra
615_rayo-negativo 616_rayo-positivo 617_radiosondeo 620_globo-sonda 621_radiosonda 622_receptor-gps
623_antena-de-radiofrecuencia 624_perfil-de-temperatura 626_diagrama-termodinamico 627_ozonosondeo 629_ozono-total-en-columna 631_perfil-de-ozono
644_sinobas 645_tornado 657_frente-de-racha 660_viento-descendente-de-ladera 661_granizada-singular 662_gases-de-efecto-invernadero-gei
664_nevada-singular 666_alud-singular 667_sistema-climatico-o-sistema-tierra 670_estratosfera 673_troposfera 674_tropopausa
675_atmosfera 676_criosfera 677_biosfera 678_hidrosfera 680_cambio-climatico 681_variabilidad-climatica
682_calentamiento-global 683_periodo-de-referencia 685_circulacion-general-atmosferica 751_observador-observadora-meteorologico-a 833_clorofluorocarbonos-cfc 838_valores-climatologicos-normales
853_radiacion-uvb 855_vulnerabilidad 856_capa-de-ozono-estratosferico-ozonosfera 861_inundacion 865_aviso-de-fenomeno-meteorologico-adverso 923_descarga-electrica
927_prediccion-de-montana 931_anemometro 934_contaminante-atmosferico 935_contaminante-natural 936_contaminante-antropogenico 941_patron-climatico
942_circulacion-zonal-meridional 948_prediccion-numerica 955_sistema-convectivo-de-mesoescala-scm 956_conveccion-atmosferica 962_forzamiento-externo 966_visibilidad
968_observacion-meteorologica 981_sotavento 984_agujero-de-ozono 987_cellisca 989_escorrentia 1015_estabilidad-atmosferica
1016_inestabilidad-atmosferica 1018_nube-rotor 1020_meteoro 1043_inversion-termica 1045_anafrente 1046_catafrente
1051_arcoiris 1055_calentamiento-subito-estratosferico 1068_vortice-polar 1076_prediccion-probabilistica 1087_humedad-absoluta 1091_masa-de-aire
1097_ciclon-subtropical 1098_tren-convectivo
`.trim().split(/\s+/);
