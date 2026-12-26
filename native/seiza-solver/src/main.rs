//! Finds where a photo is on the sky, with Seiza (https://github.com/theatrus/seiza) and our own file of Gaia stars.
//! The desktop's server and the phone app run it as a separate program:
//!
//!   seiza-solver PHOTO STARS TEMP RA DEC SCALES [OFFSET]
//!
//! PHOTO: FITS, XISF, TIFF, JPEG, PNG or WebP. STARS: the star file. TEMP: an empty folder to write in, removed by the
//! caller. RA DEC: the target object, in degrees. SCALES: arcseconds per pixel, the likeliest first ("1.04,2.08").
//! OFFSET: where the star file starts, when STARS is a file that holds it (the phone app's package).
//!
//! It prints key=value lines. solved=1 comes with the picture's size and its solution in the FITS convention (pixels from
//! 1, rows in the order of the file: the first row of a picture is its top, that of a FITS file its bottom). The
//! orientation tag of a JPEG is applied, so its pixels are those shown. solved=0: the photo was read and its place not found.
//! error=… alone, and an exit code of 1: a file could not be read.
mod stars;

use seiza::catalog::TileCatalog;
use seiza::detect::{
    DetectBackend, DetectConfig, DetectedStar, detect_stars, detect_stars_luma_f32,
};
use seiza::image_solve::{detect_on_stretch, refine_on_linear_samples};
use seiza::solve::{Solution, SolveHint, SolveLimits, solve_with_limits};
use stars::StarFile;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

type Res<T> = Result<T, Box<dyn std::error::Error>>;

/// The number of stars per area to try: all of them, then fewer, because in a cluster the faint ones mislead the solver.
const PER_AREA: [usize; 2] = [usize::MAX, 5000];
/// The searches, in degrees around the object, and the seconds each may take: close first, where the photo nearly always
/// is and which takes under a second.
const SEARCHES: [(f64, u64); 2] = [(0.5, 3), (5.0, 10)];
/// The longest the whole search takes.
const LONGEST: Duration = Duration::from_secs(20);

/// A detection of the stars, run only when it is needed.
type Detection = Box<dyn FnOnce() -> Vec<DetectedStar>>;

struct Hint {
    center: (f64, f64),
    /// The possible scales, the likeliest first.
    scales: Vec<f64>,
}

/// The numbers of stars tried with the position and the scale known. The brightest first: the catalogue holds only bright
/// stars, so in a cluster most of the faint stars of the photo are not in it.
const BRIGHTEST: [usize; 3] = [60, 150, 600];

fn hinted(
    stars: &[DetectedStar],
    catalog: &TileCatalog,
    hint: &Hint,
    radius_deg: f64,
    size: (u32, u32),
    limits: &SolveLimits,
) -> Result<Solution, String> {
    let mut error = "no star found".to_string();
    let mut tried = 0;
    for count in BRIGHTEST {
        let count = count.min(stars.len());
        if count == tried {
            continue;
        }
        tried = count;
        for &scale in &hint.scales {
            let near = SolveHint {
                center: hint.center,
                radius_deg,
                scale_arcsec_px: scale,
                scale_tolerance: 0.25,
                sip_order: 0,
            };
            match solve_with_limits(&stars[..count], catalog, &near, size, limits) {
                Ok(found) => return Ok(found),
                Err(e) => error = e.to_string(),
            }
        }
    }
    Err(error)
}

/// A greyscale TIFF of 32-bit decimal numbers, which the image library does not open and Siril writes.
fn grey_float_tiff(path: &Path) -> Option<image::DynamicImage> {
    use tiff::decoder::{Decoder, DecodingResult, Limits};
    let file = std::io::BufReader::new(std::fs::File::open(path).ok()?);
    let mut tiff = Decoder::new(file).ok()?.with_limits(Limits::unlimited());
    if tiff.colortype().ok()? != tiff::ColorType::Gray(32) {
        return None;
    }
    let (width, height) = tiff.dimensions().ok()?;
    let DecodingResult::F32(samples) = tiff.read_image().ok()? else {
        return None;
    };
    let rgb = samples
        .iter()
        .flat_map(|v| [if v.is_finite() { *v } else { 0.0 }; 3])
        .collect();
    image::Rgb32FImage::from_raw(width, height, rgb).map(image::DynamicImage::ImageRgb32F)
}

struct Answer {
    size: (u32, u32),
    /// The solution, or why its place was not found.
    found: Result<Solution, String>,
}

fn solve(photo: &Path, star_file: &StarFile, temp: &Path, hint: &Hint) -> Res<Answer> {
    let config = DetectConfig {
        max_stars: 600,
        ..Default::default()
    };
    // Seiza's own order (image_solve.rs): a first detection, then a second one on float samples when that fails.
    let (size, first, retry): ((u32, u32), Vec<DetectedStar>, Detection) =
        if seiza_image_io::Format::from_path(photo)
            .is_some_and(seiza_image_io::Format::is_astronomy)
        {
            let image = seiza_image_io::read_astronomy(photo)?.image;
            let size = (image.width as u32, image.height as u32);
            let first = detect_on_stretch(&image, &config);
            (
                size,
                first,
                Box::new(move || {
                    refine_on_linear_samples(
                        &image,
                        detect_stars_luma_f32(&image.to_luma_f32(), size.0, size.1, &config),
                    )
                }),
            )
        } else {
            let image = match seiza_image_io::open_raster(photo) {
                Ok(raster) => raster.pixels,
                Err(e) => grey_float_tiff(photo).ok_or(e)?,
            };
            let size = (image.width(), image.height());
            let first = detect_stars(&image, &config);
            (
                size,
                first,
                Box::new(move || {
                    detect_stars(
                        &image,
                        &DetectConfig {
                            backend: DetectBackend::F32,
                            ..config
                        },
                    )
                }),
            )
        };
    let widest = hint.scales.iter().copied().fold(0.0, f64::max);
    let half_field = widest * (size.0 as f64).hypot(size.1 as f64) / 2.0 / 3600.0;
    let mut catalogs = Vec::new();
    for (i, per_area) in PER_AREA.into_iter().enumerate() {
        let near = temp.join(format!("stars{i}.bin"));
        let radius = SEARCHES[SEARCHES.len() - 1].0 + half_field * 1.3;
        star_file.write_around(hint.center, radius, per_area, &near)?;
        catalogs.push(TileCatalog::open(&near)?);
    }
    let start = Instant::now();
    let search = |stars: &[DetectedStar]| {
        let mut result = Err(String::new());
        for (radius, seconds) in SEARCHES {
            let left = LONGEST.saturating_sub(start.elapsed());
            let limits = SolveLimits::within(Duration::from_secs(seconds).min(left));
            for catalog in &catalogs {
                result = hinted(stars, catalog, hint, radius, size, &limits);
                if result.is_ok() {
                    return result;
                }
            }
        }
        result
    };
    let found = search(&first).or_else(|_| search(&retry()));
    Ok(Answer { size, found })
}

fn print(answer: &Answer) {
    let (size, found) = match answer {
        Answer {
            size,
            found: Ok(found),
        } => (size, found),
        Answer { found: Err(e), .. } => {
            return println!("solved=0\nerror={}", e.replace('\n', " "));
        }
    };
    let wcs = &found.wcs;
    println!("solved=1\nwidth={}\nheight={}", size.0, size.1);
    // Seiza counts pixels from 0.
    println!(
        "crpix1={}\ncrpix2={}\ncrval1={}\ncrval2={}",
        wcs.crpix.0 + 1.0,
        wcs.crpix.1 + 1.0,
        wcs.crval.0,
        wcs.crval.1
    );
    println!(
        "cd1_1={}\ncd1_2={}\ncd2_1={}\ncd2_2={}",
        wcs.cd[0][0], wcs.cd[0][1], wcs.cd[1][0], wcs.cd[1][1]
    );
    println!("stars={}", found.matched_stars);
}

struct Job {
    photo: PathBuf,
    star_file: StarFile,
    temp: PathBuf,
    hint: Hint,
}

fn read_args(args: &[String]) -> Res<Job> {
    let [photo, stars, temp, ra, dec, scales, rest @ ..] = args else {
        return Err("usage: seiza-solver PHOTO STARS TEMP RA DEC SCALES [OFFSET]".into());
    };
    let offset = rest.first().map_or(Ok(0), |v| v.parse())?;
    let center: (f64, f64) = (ra.parse()?, dec.parse()?);
    if !center.0.is_finite() || !(-90.0..=90.0).contains(&center.1) {
        return Err(format!("not a position: {ra} {dec}").into());
    }
    let scales = scales
        .split(',')
        .map(str::parse)
        .collect::<Result<Vec<f64>, _>>()?;
    if !scales.iter().all(|s| s.is_finite() && *s > 0.0) {
        return Err(format!("not a scale: {scales:?}").into());
    }
    Ok(Job {
        photo: photo.into(),
        star_file: StarFile {
            path: stars.into(),
            offset,
        },
        temp: temp.into(),
        hint: Hint { center, scales },
    })
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let answer =
        read_args(&args).and_then(|job| solve(&job.photo, &job.star_file, &job.temp, &job.hint));
    match answer {
        Ok(answer) => print(&answer),
        Err(e) => {
            println!("error={}", e.to_string().replace('\n', " "));
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(line: &str) -> Vec<String> {
        line.split(' ').map(String::from).collect()
    }

    #[test]
    fn reads_its_arguments() {
        let job = read_args(&args("a.fit stars.bin tmp 83.6 -5.4 1.04,2.08 4096")).unwrap();
        assert_eq!(job.hint.center, (83.6, -5.4));
        assert_eq!(job.hint.scales, [1.04, 2.08]);
        assert_eq!(job.star_file.offset, 4096);
        assert_eq!(
            read_args(&args("a.fit stars.bin tmp 83.6 -5.4 1.04"))
                .unwrap()
                .star_file
                .offset,
            0
        );
    }

    #[test]
    fn refuses_values_that_mean_nothing() {
        for line in [
            "a.fit stars.bin tmp 83.6 -5.4",
            "a.fit stars.bin tmp 83.6 -95 1.04",
            "a.fit stars.bin tmp NaN 5 1.04",
            "a.fit stars.bin tmp 83.6 -5.4 0",
            "a.fit stars.bin tmp 83.6 -5.4 1.04,inf",
            "a.fit stars.bin tmp 83.6 -5.4 1.04 here",
        ] {
            assert!(read_args(&args(line)).is_err(), "{line}");
        }
    }

    #[test]
    fn opens_a_grey_tiff_of_decimal_numbers() {
        use tiff::encoder::{TiffEncoder, colortype::Gray32Float};
        let path = std::env::temp_dir().join(format!("seiza-solver-{}.tif", std::process::id()));
        let file = std::fs::File::create(&path).unwrap();
        TiffEncoder::new(file)
            .unwrap()
            .write_image::<Gray32Float>(2, 1, &[0.5, f32::NAN])
            .unwrap();
        let image = grey_float_tiff(&path).map(|i| i.into_rgb32f().into_raw());
        std::fs::remove_file(&path).unwrap();
        assert_eq!(image.unwrap(), [0.5, 0.5, 0.5, 0.0, 0.0, 0.0]);
    }

    /// Draws the stars of the star file around M35 as a camera would, turned by 30 degrees, then finds where that is
    /// from a hint 0.2 degrees away. Run by `cargo test -- --include-ignored`.
    #[test]
    #[ignore = "needs the star file in build/solver"]
    fn finds_a_drawn_sky() {
        use seiza::catalog::{StarCatalog, angular_separation_deg};
        use tiff::encoder::{TiffEncoder, colortype::Gray8};
        const SIZE: (u32, u32) = (1600, 1200);
        const SCALE: f64 = 2.0;
        let (ra0, dec0) = (92.27f64, 24.34f64);
        let temp = std::env::temp_dir().join(format!("seiza-solver-sky-{}", std::process::id()));
        std::fs::create_dir_all(&temp).unwrap();
        let star_file = StarFile {
            path: Path::new(env!("CARGO_MANIFEST_DIR")).join("../../build/solver/gaia-stars.bin"),
            offset: 0,
        };
        let near = temp.join("near.bin");
        star_file
            .write_around((ra0, dec0), 1.0, usize::MAX, &near)
            .unwrap();

        let mut sky = vec![20f64; (SIZE.0 * SIZE.1) as usize];
        let (sin0, cos0) = dec0.to_radians().sin_cos();
        let (turn_sin, turn_cos) = 30f64.to_radians().sin_cos();
        for star in TileCatalog::open(&near)
            .unwrap()
            .cone_search(ra0, dec0, 0.8, 1500)
        {
            let (sin, cos) = star.dec.to_radians().sin_cos();
            let (ra_sin, ra_cos) = (star.ra - ra0).to_radians().sin_cos();
            let depth = sin0 * sin + cos0 * cos * ra_cos;
            let pixels = |v: f64| (v / depth).to_degrees() * 3600.0 / SCALE;
            let (east, north) = (
                pixels(cos * ra_sin),
                pixels(cos0 * sin - sin0 * cos * ra_cos),
            );
            let x = f64::from(SIZE.0) / 2.0 - (east * turn_cos - north * turn_sin);
            let y = f64::from(SIZE.1) / 2.0 - (east * turn_sin + north * turn_cos);
            let light = 200.0 * 10f64.powf(-0.4 * (f64::from(star.mag) - 11.0));
            for py in (y as i64 - 6)..=(y as i64 + 6) {
                for px in (x as i64 - 6)..=(x as i64 + 6) {
                    if (0..i64::from(SIZE.0)).contains(&px) && (0..i64::from(SIZE.1)).contains(&py)
                    {
                        let far = (px as f64 - x).powi(2) + (py as f64 - y).powi(2);
                        sky[(py * i64::from(SIZE.0) + px) as usize] += light * (-far / 4.0).exp();
                    }
                }
            }
        }
        let photo = temp.join("sky.tif");
        let bytes: Vec<u8> = sky.iter().map(|v| v.min(255.0) as u8).collect();
        TiffEncoder::new(std::fs::File::create(&photo).unwrap())
            .unwrap()
            .write_image::<Gray8>(SIZE.0, SIZE.1, &bytes)
            .unwrap();

        let hint = Hint {
            center: (ra0, dec0 + 0.2),
            scales: vec![SCALE * 1.05],
        };
        let answer = solve(&photo, &star_file, &temp, &hint).unwrap();
        std::fs::remove_dir_all(&temp).unwrap();
        let wcs = answer.found.unwrap().wcs;
        let (ra, dec) = wcs.pixel_to_world(f64::from(SIZE.0) / 2.0, f64::from(SIZE.1) / 2.0);
        let away = angular_separation_deg(ra, dec, ra0, dec0) * 3600.0;
        assert!(away < SCALE, "{away} arcseconds away");
        let scale = wcs.cd[0][0].hypot(wcs.cd[1][0]) * 3600.0;
        assert!(
            (scale - SCALE).abs() < 0.005,
            "{scale} arcseconds per pixel"
        );
    }
}
