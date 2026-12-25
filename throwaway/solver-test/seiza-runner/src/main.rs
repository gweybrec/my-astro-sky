//! THROWAWAY: runs Seiza as a separate program, so the test app starts it exactly as it starts ASTAP.
//!   info FILE                                what the file says about itself (key=value lines)
//!   prepare D05_DIR OUT_DIR                  Seiza's star file and blind index, from ASTAP's D05 database
//!   solve FILE DATA_DIR RA DEC RADIUS SCALE  degrees and arcsec/pixel, "-" when unknown
use seiza::blind::{BlindIndex, BlindParams, solve_blind_with_limits};
use seiza::catalog::{CatalogStar, StarCatalog, TileCatalog, TileSetBuilder};
use seiza::detect::{DetectBackend, DetectConfig, DetectedStar, detect_stars, detect_stars_luma_f32};
use seiza::image_solve::{detect_on_stretch, refine_on_linear_samples};
use seiza::solve::{Solution, SolveHint, SolveLimits, solve_with_limits};
use std::io::Write;
use std::path::Path;
use std::time::{Duration, Instant};

type Res<T> = Result<T, Box<dyn std::error::Error>>;

fn is_astronomy(path: &Path) -> bool {
    seiza_image_io::Format::from_path(path).is_some_and(seiza_image_io::Format::is_astronomy)
}

fn info(path: &Path) -> Res<()> {
    let (width, height, prior);
    if is_astronomy(path) {
        let header = seiza_image_io::read_header(path)?;
        let axis = |key: &str| {
            header.cards.iter().find(|(k, _)| k == key).and_then(|(_, v)| v.as_f64()).map(|v| v as u32)
        };
        (width, height) = match (axis("NAXIS1"), axis("NAXIS2")) {
            (Some(w), Some(h)) => (w, h),
            _ => {
                let image = seiza_image_io::read_astronomy(path)?.image;
                (image.width as u32, image.height as u32)
            }
        };
        prior = seiza_image_io::read_solve_prior(path)?;
        for (name, key) in [("telescope", "TELESCOP"), ("image_type", "IMAGETYP")] {
            if let Some(text) = header.cards.iter().find(|(k, _)| k == key).and_then(|(_, v)| v.as_str()) {
                println!("{name}={}", text.trim());
            }
        }
    } else {
        (width, height) = image::image_dimensions(path)?;
        prior = Default::default();
        let metadata = seiza_image_io::raster::PhotoMetadata::read(path);
        if let Some(hint) = metadata.scale_hint((width, height)) {
            println!("exif_scale={}", hint.nominal_arcsec_per_pixel);
        }
    }
    println!("width={width}\nheight={height}");
    if let Some((ra, dec)) = prior.center {
        println!("ra={ra}\ndec={dec}");
    }
    if let Some(scale) = prior.scale_arcsec_px {
        println!("scale={scale}");
    }
    if let Some(wcs) = prior.wcs {
        let (x, y) = seiza::image_center(width, height);
        let (ra, dec) = wcs.pixel_to_world(x, y);
        println!("own_ra={ra}\nown_dec={dec}\nown_scale={}", wcs.scale_arcsec_per_px());
    }
    Ok(())
}

fn prepare(input: &Path, output: &Path) -> Res<()> {
    let start = Instant::now();
    let mut builder = TileSetBuilder::new(180, 2025.0, "Gaia DR3 via the ASTAP D05 database (ESA Gaia DPAC)");
    let mut areas = 0;
    for entry in std::fs::read_dir(input)? {
        let path = entry?.path();
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        if !(name.starts_with("d05") && name.ends_with(".1476")) {
            continue;
        }
        let bytes = std::fs::read(&path)?;
        if bytes.len() < 110 || bytes[109] != 5 {
            return Err(format!("{name}: not a 5-byte ASTAP file").into());
        }
        areas += 1;
        let (mut dec_high, mut mag) = (0i32, 0f32);
        for r in bytes[110..].chunks_exact(5) {
            if r[..3] == [0xff, 0xff, 0xff] {
                dec_high = r[3] as i32 - 128;
                mag = (r[4] as f32 - 16.0) / 10.0;
                continue;
            }
            let ra = (r[0] as u32 | (r[1] as u32) << 8 | (r[2] as u32) << 16) as f64 * 360.0 / 16_777_215.0;
            let dec = (r[3] as i32 + r[4] as i32 * 256 + dec_high * 65536) as f64 * 90.0 / 8_388_607.0;
            builder.add(ra, dec, mag);
        }
    }
    if areas != 1476 {
        return Err(format!("{areas} D05 files instead of 1476").into());
    }
    std::fs::create_dir_all(output)?;
    let stars = output.join("stars.bin");
    println!("stars={}", builder.star_count());
    builder.write_to(&stars)?;
    println!("stars_ms={}", start.elapsed().as_millis());
    // Building the index of the whole sky at once takes 1.7 GB: too much for a phone. So it is built by bands of
    // declination, then merged into the same index.
    let catalog = TileCatalog::open(&stars)?;
    let parts: Vec<_> = (0..BANDS).map(|i| output.join(format!("band{i}.tmp"))).collect();
    for (i, part) in parts.iter().enumerate() {
        let (from, to) = band(i);
        BlindIndex::build(&Slice { catalog: &catalog, from, to }, &BlindParams::default()).write_compact(part)?;
    }
    merge(&parts, &output.join("blind.idx"))?;
    for part in &parts {
        std::fs::remove_file(part)?;
    }
    let index = BlindIndex::open(&output.join("blind.idx"))?;
    println!("patterns={}\ntotal_ms={}", index.pattern_count(), start.elapsed().as_millis());
    Ok(())
}

const BANDS: usize = 8;

/// The declinations of band `i`, each band of the same area.
fn band(i: usize) -> (f32, f32) {
    let edge = |i: usize| if i == BANDS { 91.0 } else { (2.0 * i as f64 / BANDS as f64 - 1.0).asin().to_degrees() as f32 };
    (edge(i), edge(i + 1))
}

/// The stars that decide the patterns centred in a band: two pattern radii around it (6 degrees for the patterns of the
/// stars up to magnitude 7.6, 1.5 for the others; Seiza's TIERS).
struct Slice<'a> {
    catalog: &'a TileCatalog,
    from: f32,
    to: f32,
}

impl StarCatalog for Slice<'_> {
    fn cone_search(&self, ra: f64, dec: f64, radius_deg: f64, limit: usize) -> Vec<CatalogStar> {
        self.catalog.cone_search(ra, dec, radius_deg, limit)
    }
    fn star_count(&self) -> u64 {
        self.catalog.star_count()
    }
    fn all_brighter_than(&self, mag_limit: f32) -> Vec<CatalogStar> {
        let mut stars = self.catalog.all_brighter_than(mag_limit);
        stars.retain(|s| {
            let margin = if s.mag <= 7.6 { 12.1 } else { 3.1 };
            s.dec >= self.from as f64 - margin && s.dec <= self.to as f64 + margin
        });
        stars.shrink_to_fit();
        stars
    }
}

/// A band's index file (SEIZABI2: 64-byte header, 5-byte sorted keys, u32 starts, 44-byte patterns in key order).
struct Part {
    map: memmap2::Mmap,
    keys: usize,
    band: (f32, f32),
}

const HEADER: usize = 64;
const PATTERN: usize = 44;

impl Part {
    fn key(&self, i: usize) -> Option<u64> {
        (i < self.keys).then(|| {
            let mut key = [0u8; 8];
            key[..5].copy_from_slice(&self.map[HEADER + i * 5..][..5]);
            u64::from_le_bytes(key)
        })
    }
    fn start(&self, i: usize) -> usize {
        u32::from_le_bytes(self.map[HEADER + self.keys * 5 + i * 4..][..4].try_into().unwrap()) as usize
    }
    /// The patterns of key `i` centred in this band; the others belong to the next band.
    fn patterns(&self, i: usize) -> impl Iterator<Item = &[u8]> {
        let base = HEADER + self.keys * 5 + (self.keys + 1) * 4;
        self.map[base + self.start(i) * PATTERN..base + self.start(i + 1) * PATTERN].chunks_exact(PATTERN).filter(|p| {
            let dec = f32::from_le_bytes(p[36..40].try_into().unwrap());
            dec >= self.band.0 && dec < self.band.1
        })
    }
}

fn merge(files: &[std::path::PathBuf], output: &Path) -> Res<()> {
    let mut parts = Vec::new();
    for (i, file) in files.iter().enumerate() {
        // Safety: the files are this program's own and nothing else writes them.
        let map = unsafe { memmap2::Mmap::map(&std::fs::File::open(file)?)? };
        let keys = u64::from_le_bytes(map[8..16].try_into()?) as usize;
        parts.push(Part { map, keys, band: band(i) });
    }
    let walk = |visit: &mut dyn FnMut(u64, &[u8]) -> std::io::Result<()>| -> std::io::Result<()> {
        let mut at = vec![0usize; parts.len()];
        while let Some(key) = parts.iter().zip(&at).filter_map(|(p, &i)| p.key(i)).min() {
            for (part, i) in parts.iter().zip(&mut at) {
                if part.key(*i) == Some(key) {
                    for pattern in part.patterns(*i) {
                        visit(key, pattern)?;
                    }
                    *i += 1;
                }
            }
        }
        Ok(())
    };
    let (mut keys, mut starts, mut last, mut count) = (Vec::<u8>::new(), Vec::<u8>::new(), None, 0u32);
    walk(&mut |key, _| {
        if last != Some(key) {
            last = Some(key);
            keys.extend_from_slice(&key.to_le_bytes()[..5]);
            starts.extend_from_slice(&count.to_le_bytes());
        }
        count += 1;
        Ok(())
    })?;
    starts.extend_from_slice(&count.to_le_bytes());
    let mut header = parts[0].map[..HEADER].to_vec();
    header[8..16].copy_from_slice(&(keys.len() as u64 / 5).to_le_bytes());
    header[16..24].copy_from_slice(&(count as u64).to_le_bytes());
    header[24..32].copy_from_slice(&(count as u64).to_le_bytes());
    let mut out = std::io::BufWriter::with_capacity(1 << 20, std::fs::File::create(output)?);
    for section in [&header, &keys, &starts] {
        out.write_all(section)?;
    }
    walk(&mut |_, pattern| out.write_all(pattern))?;
    out.flush()?;
    Ok(())
}

struct Hint {
    center: Option<(f64, f64)>,
    radius: f64,
    scale: Option<f64>,
}

/// A hinted solve when the position and the scale are known, else (or after it failed) a blind one, refused when it is
/// far from the position given.
fn attempt(stars: &[DetectedStar], catalog: &TileCatalog, data: &Path, hint: &Hint, size: (u32, u32), hypotheses: usize, limits: &SolveLimits) -> Result<(Solution, &'static str), String> {
    if let (Some(center), Some(scale)) = (hint.center, hint.scale) {
        let near = SolveHint { center, radius_deg: hint.radius, scale_arcsec_px: scale, scale_tolerance: 0.25, sip_order: 0 };
        if let Ok(found) = solve_with_limits(stars, catalog, &near, size, limits) {
            return Ok((found, "hint"));
        }
    }
    let (min, max) = hint.scale.map_or((0.2, 100.0), |s| (s / 1.3, s * 1.3));
    let index = BlindIndex::open(&data.join("blind.idx")).map_err(|e| e.to_string())?;
    let params = BlindParams {
        min_scale_arcsec_px: min,
        max_scale_arcsec_px: max,
        index_mag_limit: index.index_mag_limit(),
        max_pattern_deg: index.max_pattern_deg(),
        max_hypotheses: hypotheses,
        ..Default::default()
    };
    let found = solve_blind_with_limits(stars, catalog, &index, &params, size, limits).map_err(|e| e.to_string())?;
    if let Some((r, d)) = hint.center {
        let (x, y) = seiza::image_center(size.0, size.1);
        let (ra, dec) = found.wcs.pixel_to_world(x, y);
        if seiza::catalog::angular_separation_deg(ra, dec, r, d) > hint.radius {
            return Err(format!("blind solution at {ra:.3} {dec:.3}, too far from the hint"));
        }
    }
    Ok((found, "blind"))
}

fn solve_file(path: &Path, data: &Path, hint: &Hint) -> Res<()> {
    let start = Instant::now();
    let config = DetectConfig { max_stars: 600, ..Default::default() };
    let catalog = TileCatalog::open(&data.join("stars.bin"))?;
    // Seiza's own order (image_solve.rs): a first detection, then a second one on float samples when that fails.
    let (size, first, retry): ((u32, u32), Vec<DetectedStar>, Box<dyn FnOnce() -> Vec<DetectedStar>>) = if is_astronomy(path) {
        let image = seiza_image_io::read_astronomy(path)?.image;
        let size = (image.width as u32, image.height as u32);
        let first = detect_on_stretch(&image, &config);
        (size, first, Box::new(move || {
            let config = DetectConfig { max_stars: 600, ..Default::default() };
            refine_on_linear_samples(&image, detect_stars_luma_f32(&image.to_luma_f32(), size.0, size.1, &config))
        }))
    } else {
        let image = seiza_image_io::open_raster(path)?.pixels;
        let size = (image.width(), image.height());
        let first = detect_stars(&image, &config);
        (size, first, Box::new(move || {
            detect_stars(&image, &DetectConfig { max_stars: 600, backend: DetectBackend::F32, ..Default::default() })
        }))
    };
    println!("read_detect_ms={}\nstars={}", start.elapsed().as_millis(), first.len());
    // 64 guesses for the first detection, then 400: Seiza's own numbers.
    let limits = SolveLimits::within(Duration::from_secs(60));
    let mut result = attempt(&first, &catalog, data, hint, size, 64, &limits);
    if result.is_err() {
        let second = retry();
        println!("retry_stars={}", second.len());
        result = attempt(&second, &catalog, data, hint, size, 400, &limits);
    }
    println!("total_ms={}", start.elapsed().as_millis());
    match result {
        Ok((s, how)) => {
            let (x, y) = seiza::image_center(size.0, size.1);
            let (ra, dec) = s.wcs.pixel_to_world(x, y);
            println!("solved=1\nhow={how}\nra={ra}\ndec={dec}\nscale={}\nrotation={}", s.wcs.scale_arcsec_per_px(), s.wcs.rotation_degrees());
            println!("matched={}\nrms_arcsec={}\nchance={:e}", s.matched_stars, s.rms_arcsec, s.false_match_probability);
        }
        Err(e) => println!("solved=0\nerror={}", e.replace('\n', " ")),
    }
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let number = |i: usize| args.get(i).and_then(|v| v.parse::<f64>().ok());
    let path = |i: usize| Path::new(args.get(i).map_or("", String::as_str));
    let result = match args.first().map(String::as_str) {
        Some("info") => info(path(1)),
        Some("prepare") => prepare(path(1), path(2)),
        Some("solve") => {
            let center = number(3).zip(number(4));
            solve_file(path(1), path(2), &Hint { center, radius: number(5).unwrap_or(5.0), scale: number(6) })
        }
        _ => Err("usage: info FILE | prepare D05_DIR OUT | solve FILE DATA RA DEC RADIUS SCALE".into()),
    };
    let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    if let Some(peak) = status.lines().find_map(|l| l.strip_prefix("VmHWM:")) {
        println!("peak_kb={}", peak.trim_end_matches("kB").trim());
    }
    if let Err(e) = result {
        println!("solved=0\nerror={}", e.to_string().replace('\n', " "));
        std::process::exit(1);
    }
}
