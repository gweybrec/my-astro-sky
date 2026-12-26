//! Our own star file, made by make-star-file.py from ESA's Gaia DR3 (credit: ESA/Gaia/DPAC).
//!
//! "GAIASET1", the number of stars of each of the 3,072 areas of the sky (u32), then area by area the places of its stars
//! (u32, the brightest first) and the magnitude of one star in 32 (a byte: (magnitude + 2) * 10).
use crate::Res;
use seiza::catalog::{TileSetBuilder, angular_separation_deg};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const AREAS: usize = 3072;
/// The HEALPix levels of the areas, and of the places of the stars in them (0.2 arcseconds).
const AREA_LEVEL: u32 = 4;
const PLACE_LEVEL: u32 = 20;
/// No point of an area is farther from its centre, in degrees.
const AREA_RADIUS: f64 = 4.3;
const STARS_PER_MAG: usize = 32;
/// Far more than an area holds (6,714): a larger number is that of a damaged file.
const MOST_PER_AREA: usize = 1_000_000;

pub struct StarFile {
    pub path: PathBuf,
    /// Where it starts in the file at `path`.
    pub offset: u64,
}

impl StarFile {
    /// Writes the stars within `radius` degrees of `center` as a star file of Seiza's, the `per_area` brightest of each
    /// area at most. Only the areas around are read. Gives the number of stars.
    pub fn write_around(
        &self,
        center: (f64, f64),
        radius: f64,
        per_area: usize,
        output: &Path,
    ) -> Res<usize> {
        let mut file = File::open(&self.path)?;
        file.seek(SeekFrom::Start(self.offset))?;
        let mut head = vec![0u8; 8 + AREAS * 4];
        file.read_exact(&mut head)?;
        if &head[..8] != b"GAIASET1" {
            return Err("not the star file".into());
        }
        let mut builder = TileSetBuilder::new(180, 2025.0, "Gaia DR3 (ESA/Gaia/DPAC)");
        let (mut at, mut kept) = (self.offset + head.len() as u64, 0);
        for (area, count) in head[8..].as_chunks::<4>().0.iter().enumerate() {
            let count = u32::from_le_bytes(*count) as usize;
            if count > MOST_PER_AREA {
                return Err("the star file is damaged".into());
            }
            let size = count * 4 + count.div_ceil(STARS_PER_MAG);
            let (ra, dec) = healpix_center(AREA_LEVEL, area as u64);
            if angular_separation_deg(ra, dec, center.0, center.1) < radius + AREA_RADIUS {
                let mut bytes = vec![0u8; size];
                file.seek(SeekFrom::Start(at))?;
                file.read_exact(&mut bytes)?;
                let (places, mags) = bytes.split_at(count * 4);
                for (i, place) in places.as_chunks::<4>().0.iter().take(per_area).enumerate() {
                    let (ra, dec) = healpix_center(
                        PLACE_LEVEL,
                        (area as u64) << (2 * (PLACE_LEVEL - AREA_LEVEL))
                            | u32::from_le_bytes(*place) as u64,
                    );
                    if angular_separation_deg(ra, dec, center.0, center.1) < radius {
                        let (from, to) = (
                            mags[i / STARS_PER_MAG] as f32,
                            mags[(i / STARS_PER_MAG + 1).min(mags.len() - 1)] as f32,
                        );
                        builder.add(
                            ra,
                            dec,
                            (from
                                + (to - from) * (i % STARS_PER_MAG) as f32 / STARS_PER_MAG as f32)
                                / 10.0
                                - 2.0,
                        );
                        kept += 1;
                    }
                }
            }
            at += size as u64;
        }
        builder.write_to(output)?;
        Ok(kept)
    }
}

/// The centre of a HEALPix pixel, from its nested number (Gorski et al. 2005).
fn healpix_center(level: u32, number: u64) -> (f64, f64) {
    let n = 1i64 << level;
    let face = (number >> (2 * level)) as i64;
    let (mut ix, mut iy) = (0i64, 0i64);
    for i in 0..level {
        ix |= ((number >> (2 * i)) as i64 & 1) << i;
        iy |= ((number >> (2 * i + 1)) as i64 & 1) << i;
    }
    let ring = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4][face as usize] * n - ix - iy - 1;
    let along = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7][face as usize];
    // `nr`: the pixels in a quarter of this ring.
    let (nr, dec) = if ring < n || ring > 3 * n {
        let nr = if ring < n { ring } else { 4 * n - ring };
        let from_pole = 2.0 * (nr as f64 / (n as f64 * 6f64.sqrt())).asin().to_degrees();
        (
            nr,
            if ring < n {
                90.0 - from_pole
            } else {
                from_pole - 90.0
            },
        )
    } else {
        (
            n,
            ((2 * n - ring) as f64 * 2.0 / (3 * n) as f64)
                .asin()
                .to_degrees(),
        )
    };
    let ra = 45.0 * (along as f64 + (ix - iy) as f64 / nr as f64);
    (ra.rem_euclid(360.0), dec)
}

#[cfg(test)]
mod tests {
    use super::*;
    use seiza::catalog::TileCatalog;

    /// Places given by make-star-file.py, which writes the file.
    #[test]
    fn finds_the_places_the_star_file_was_made_with() {
        for (ra, dec, number) in [
            (83.82208, -5.39111, 5755165246867),
            (10.6847, 41.26875, 727209143017),
            (0.0, 0.0, 4856176356010),
            (37.95456, 89.26411, 1099400800113),
            (317.195, -88.9565, 12094843879008),
            (359.99, -41.9, 12461130399264),
            (201.365, -43.019, 11613282480623),
        ] {
            let (r, d) = healpix_center(PLACE_LEVEL, number);
            assert!(
                angular_separation_deg(ra, dec, r, d) * 3600.0 < 0.2,
                "{ra} {dec}: {r} {d}"
            );
        }
    }

    #[test]
    fn no_point_of_an_area_is_farther_than_said() {
        for area in 0..AREAS as u64 {
            let (ra, dec) = healpix_center(AREA_LEVEL, area);
            for inside in 0..1 << 8 {
                let (r, d) = healpix_center(AREA_LEVEL + 4, area << 8 | inside);
                // The points inside are centres: their own area goes a sixteenth of the way further.
                let far = angular_separation_deg(ra, dec, r, d) + AREA_RADIUS / 16.0;
                assert!(far < AREA_RADIUS, "area {area}: {far}");
            }
        }
    }

    /// A star file with 40 stars in one area, after `before` other bytes.
    fn sample(name: &str, before: usize, area: usize, cut: usize) -> StarFile {
        let mut bytes = vec![7u8; before];
        bytes.extend(b"GAIASET1");
        for a in 0..AREAS {
            bytes.extend(if a == area { 40u32 } else { 0 }.to_le_bytes());
        }
        (0..40u32).for_each(|i| bytes.extend((i * 1000).to_le_bytes()));
        bytes.extend([70, 90]);
        bytes.truncate(bytes.len() - cut);
        let path =
            std::env::temp_dir().join(format!("seiza-solver-{}-{name}.bin", std::process::id()));
        std::fs::write(&path, bytes).unwrap();
        StarFile {
            path,
            offset: before as u64,
        }
    }

    fn around(file: &StarFile, center: (f64, f64), per_area: usize) -> Res<usize> {
        let output = file.path.with_extension("out");
        let kept = file.write_around(center, 5.0, per_area, &output);
        if kept.is_ok() {
            TileCatalog::open(&output)?;
        }
        std::fs::remove_file(&file.path)?;
        let _ = std::fs::remove_file(&output);
        kept
    }

    #[test]
    fn takes_the_stars_around_the_object_only() {
        let here = healpix_center(AREA_LEVEL, 1234);
        assert_eq!(
            around(&sample("all", 0, 1234, 0), here, usize::MAX).unwrap(),
            40
        );
        assert_eq!(
            around(&sample("inside", 500, 1234, 0), here, usize::MAX).unwrap(),
            40
        );
        assert_eq!(around(&sample("fewer", 0, 1234, 0), here, 10).unwrap(), 10);
        let away = ((here.0 + 180.0) % 360.0, -here.1);
        assert_eq!(
            around(&sample("away", 0, 1234, 0), away, usize::MAX).unwrap(),
            0
        );
    }

    #[test]
    fn refuses_a_file_that_is_not_the_star_file_or_is_cut_short() {
        let here = healpix_center(AREA_LEVEL, 1234);
        let mut other = sample("other", 100, 1234, 0);
        other.offset = 0;
        assert_eq!(
            around(&other, here, 10).unwrap_err().to_string(),
            "not the star file"
        );
        assert!(around(&sample("cut", 0, 1234, 20), here, 10).is_err());
    }
}
