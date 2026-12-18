# Pasa el barrido más bajo de un volumen NEXRAD (Level II, AWS) a teselas de zoom 7 de 256 px, como las de WebMet
# (~1 km, ±30 m/s en 256 escalones, hasta 117 km), y toma MRMS MergedAzShear 0-2 km en los mismos píxeles.
# Uso: python prep.py VOLUMEN MRMS.grib2 SALIDA [raw|dealias]   (necesita arm_pyart, cfgrib, eccodes, xarray)
import sys, json, math, numpy as np, pyart, xarray as xr
vol, mrmsf, out = sys.argv[1], sys.argv[2], sys.argv[3]
mode = sys.argv[4] if len(sys.argv) > 4 else 'raw'
import os
Z = int(os.environ.get('ZOOM', '7')); W = 256; N = W * 2**Z
r = pyart.io.read_nexrad_archive(vol)
# el primer barrido con velocidad de Nyquist alta (el corte "Doppler" del split cut)
sv = next(s for s in range(r.nsweeps) if r.get_nyquist_vel(s) > 20)
sz = sv - 1  # el de reflectividad (superficie) del mismo ángulo
rlat, rlon = float(r.latitude['data'][0]), float(r.longitude['data'][0])
def sweep(s, field):
    a = r.get_azimuth(s); d = r.get_field(s, field)
    o = np.argsort(a); return a[o], np.ma.filled(d[o].astype('f4'), np.nan)
if mode != 'raw':
    s1 = r.extract_sweeps([sv])
    dv = pyart.correct.dealias_region_based(s1, vel_field='velocity')
    s1.add_field('dv', dv); a = s1.azimuth['data']; o = np.argsort(a)
    azv, V = a[o], np.ma.filled(s1.fields['dv']['data'][o].astype('f4'), np.nan)
else:
    azv, V = sweep(sv, 'velocity')
azz, R = sweep(sz, 'reflectivity')
gate0, dg = float(r.range['data'][0]), float(r.range['data'][1] - r.range['data'][0])
t0 = str(r.time['units']).split()[-1]
tsec = float(np.median(r.time['data'][r.get_slice(sv)]))
def tile_of(lon, lat):
    x = (lon + 180) / 360 * 2**Z; y = (1 - math.log(math.tan(math.radians(lat)) + 1/math.cos(math.radians(lat))) / math.pi) / 2 * 2**Z
    return int(x), int(y)
E = float(os.environ.get('SPAN', '1.4')); x0, y0 = tile_of(rlon - E, rlat + E*0.86); x1, y1 = tile_of(rlon + E, rlat - E*0.86)
ds = xr.open_dataset(mrmsf, engine='cfgrib', indexpath='')
M = ds[list(ds.data_vars)[0]]
mlat = M.latitude.values; mlon = M.longitude.values - 360
tiles = []
def nearest(az, Fd, azp, rng):
    i = np.searchsorted(az, azp) % len(az); j = (i - 1) % len(az)
    dj = np.abs(((azp - az[j]) + 180) % 360 - 180); di = np.abs(((az[i] - azp) + 180) % 360 - 180)
    k = np.where(dj < di, j, i)
    g = np.round((rng - gate0) / dg).astype(int)
    ok = (g >= 0) & (g < Fd.shape[1])
    v = np.full(azp.shape, np.nan, 'f4'); v[ok] = Fd[k[ok], g[ok]]; return v
for ty in range(y0, y1 + 1):
    for tx in range(x0, x1 + 1):
        px = np.arange(W) + 0.5
        lon = (tx * W + px) / N * 360 - 180
        lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (ty * W + px) / N))))
        LON, LAT = np.meshgrid(lon, lat)
        # distancia y azimut desde el radar (esfera)
        p1, p2 = math.radians(rlat), np.radians(LAT); dl = np.radians(LON - rlon)
        rng = 6371000 * np.arccos(np.clip(math.sin(p1)*np.sin(p2) + math.cos(p1)*np.cos(p2)*np.cos(dl), -1, 1))
        azp = (np.degrees(np.arctan2(np.sin(dl)*np.cos(p2), math.cos(p1)*np.sin(p2) - math.sin(p1)*np.cos(p2)*np.cos(dl))) + 360) % 360
        v = nearest(azv, V, azp, rng); z = nearest(azz, R, azp, rng)
        # como WebMet: solo hasta ~117 km, escala ±30 m/s en 256 escalones
        v[rng > 117000] = np.nan
        if mode != 'dealias':
            v = np.clip(v, -30, 30)
        step = 60 / 255; v = np.where(np.isnan(v), np.nan, np.round((v + 30) / step) * step - 30).astype('f4')
        iy = np.clip(np.round((mlat[0] - LAT) / (mlat[0] - mlat[1])).astype(int), 0, len(mlat) - 1)
        ix = np.clip(np.round((LON - mlon[0]) / (mlon[1] - mlon[0])).astype(int), 0, len(mlon) - 1)
        m = M.values[iy, ix].astype('f4')
        if np.all(np.isnan(v)): continue
        tiles.append({'x': tx, 'y': ty}); 
        np.concatenate([v.ravel(), z.ravel(), m.ravel()]).astype('<f4').tofile(f'{out}_{tx}_{ty}.bin')
json.dump({'lat': rlat, 'lon': rlon, 'z': Z, 'w': W, 'tiles': tiles, 'sweepVel': sv, 'elev': float(r.fixed_angle['data'][sv]), 'nyquist': float(r.get_nyquist_vel(sv)), 'time': t0, 'tsec': tsec, 'mrms': mrmsf}, open(out + '.json', 'w'))
print(out, 'sweep', sv, 'elev', r.fixed_angle['data'][sv], 'tiles', len(tiles), 'Nyquist', r.get_nyquist_vel(sv), 't+', tsec)
