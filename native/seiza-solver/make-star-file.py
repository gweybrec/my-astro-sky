"""Makes the solver's star file from ESA's Gaia DR3. Credit: ESA/Gaia/DPAC. Licence: CC BY-NC 3.0 IGO. Needs numpy and curl.

    python make-star-file.py fetch FOLDER       the areas of the sky missing in FOLDER, one file each: about 1 GB in all, for
                                                hours (it can be stopped and restarted)
    python make-star-file.py pack FOLDER OUT    all the areas, as one file: OUT

The sky is cut in 3072 equal areas (HEALPix level 4, nested). Each gives its 6714 brightest stars: 500 per square degree.
File: "GAIASET1", then for each area a u32 count, then the areas one after the other. An area is its stars from the
brightest, as u32 places inside the area (HEALPix level 20: 0.2 arcsec), then one byte per 32 stars: the magnitude of the
first one, (magnitude + 2) * 10.
"""
import csv, io, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np

AREAS, STARS, STEP = 3072, 6714, 32
COLUMNS = 'ra, dec, pmra, pmdec, phot_g_mean_mag, phot_bp_mean_mag'


def file(area):
    return f'{FOLDER}/{area}.npy'


def missing():
    return [a for a in range(AREAS) if not os.path.exists(file(a))]


def save(area, rows):
    data = np.array([[float(v) if v else np.nan for v in r] for r in rows])
    with open(file(area) + '.part', 'wb') as out:
        np.save(out, data)
    os.replace(file(area) + '.part', file(area))


def fetch(area):
    """ESA's server sometimes cuts an answer short without saying so: only a full count is kept."""
    limit, why = 17.0, ''
    for attempt in range(8):
        size = 1 << 51  # source_id / 2^51 is the area
        query = (f'SELECT TOP {STARS} {COLUMNS} FROM gaiadr3.gaia_source WHERE source_id BETWEEN {area * size} '
                 f'AND {(area + 1) * size - 1} AND phot_g_mean_mag < {limit} ORDER BY phot_g_mean_mag')
        answer = subprocess.run(
            ['curl', '-s', '-m', '120', '-A', 'generic-build-client', '-w', '\n%{http_code}',
             'https://gea.esac.esa.int/tap-server/tap/sync', '--data-urlencode', 'REQUEST=doQuery', '--data-urlencode',
             'LANG=ADQL', '--data-urlencode', 'FORMAT=csv', '--data-urlencode', 'QUERY=' + query],
            capture_output=True, text=True).stdout
        body, _, code = answer.rpartition('\n')
        rows = list(csv.reader(io.StringIO(body)))[1:] if code == '200' else []
        if len(rows) == STARS and all(len(r) == 6 for r in rows):
            save(area, rows)
            return True
        why = f'{code}, {len(rows)} stars under {limit}'
        if code == '200':
            limit += 1
        time.sleep(3 + 5 * attempt)
    print(f'area {area} failed: {why}', flush=True)
    return False


def healpix(level, ra, dec):
    """The nested HEALPix number of each position (Gorski et al. 2005)."""
    n = 1 << level
    z, tt = np.sin(np.radians(dec)), (ra % 360) / 90
    a, b = n * (0.5 + tt), n * z * 0.75
    jp, jm = (a - b).astype(np.int64), (a + b).astype(np.int64)
    fp, fm = jp // n, jm // n
    face = np.where(fp == fm, (fp & 3) | 4, np.where(fp < fm, fp & 3, (fm & 3) + 8))
    ix, iy = jm % n, n - jp % n - 1
    polar = np.abs(z) > 2 / 3
    nt = np.minimum(tt.astype(np.int64), 3)
    tp = tt - nt
    # 1 - |sin dec|, written so that it stays exact near the poles
    t = n * np.sqrt(6) * np.sin(np.radians(90 - np.abs(dec)) / 2)
    jp, jm = np.minimum((tp * t).astype(np.int64), n - 1), np.minimum(((1 - tp) * t).astype(np.int64), n - 1)
    north = z >= 0
    face = np.where(polar, np.where(north, nt, nt + 8), face)
    ix = np.where(polar, np.where(north, n - jm - 1, jp), ix)
    iy = np.where(polar, np.where(north, n - jp - 1, jm), iy)
    out = face << (2 * level)
    for i in range(level):
        out |= ((ix >> i) & 1) << (2 * i) | ((iy >> i) & 1) << (2 * i + 1)
    return out


def pack(output):
    if missing():
        sys.exit(f'{len(missing())} areas of the sky are missing: run fetch again')
    places, mags = [], []
    for area in range(AREAS):
        ra, dec, pmra, pmdec, g, bp = np.load(file(area)).T
        year = 9 / 3.6e6  # from 2016 to 2025, in degrees per mas/yr
        dec2 = dec + np.nan_to_num(pmdec) * year
        places.append(healpix(20, ra + np.nan_to_num(pmra) * year / np.cos(np.radians(dec)), dec2))
        mags.append(np.where(np.isnan(bp), g, bp))
    place, mag = np.concatenate(places), np.concatenate(mags)
    area = place >> 32
    order = np.lexsort((mag, area))
    place, mag, area = place[order], mag[order], area[order]
    counts = np.bincount(area, minlength=AREAS)
    with open(output, 'wb') as out:
        out.write(b'GAIASET1' + counts.astype('<u4').tobytes())
        at = 0
        for n in counts:
            out.write((place[at:at + n] & 0xFFFFFFFF).astype('<u4').tobytes())
            out.write(np.clip(np.round((mag[at:at + n:STEP] + 2) * 10), 0, 255).astype('u1').tobytes())
            at += n
    print(f'{AREAS} areas, {len(place)} stars, {os.path.getsize(output) / 1e6:.1f} MB')


if __name__ == '__main__':
    if [len(sys.argv), *sys.argv[1:2]] not in ([3, 'fetch'], [4, 'pack']):
        sys.exit(__doc__)
    FOLDER = sys.argv[2]
    if sys.argv[1] == 'fetch':
        os.makedirs(FOLDER, exist_ok=True)
        todo = missing()
        print(len(todo), 'areas to fetch', flush=True)
        start = time.time()
        with ThreadPoolExecutor(3) as pool:
            for i, _ in enumerate(pool.map(fetch, todo), 1):
                if i % 50 == 0:
                    print(f'{i} of {len(todo)} areas, {(time.time() - start) / 60:.0f} min', flush=True)
        print(f'done, {len(missing())} areas missing', flush=True)
    else:
        pack(sys.argv[3])
