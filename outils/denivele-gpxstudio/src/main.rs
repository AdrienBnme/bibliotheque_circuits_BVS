//! D+ « façon gpx.studio » : somme des dénivelés positifs lissés (Statistics::compute) de tous les segments du GPX.
use gpx_engine::{parse, Statistics, TrackpointCategories};

fn main() {
    let chemin = std::env::args().nth(1).expect("usage : denivele-gpxstudio fichier.gpx");
    let data = std::fs::read(&chemin).expect("lecture du GPX impossible");
    let mut categories = TrackpointCategories::default();
    let fichier = parse(&data, &mut categories).expect("GPX illisible");
    let mut dplus = 0.0;
    for rte in &fichier.rte {
        dplus += Statistics::compute(&rte.seg).global.elevation_gain;
    }
    for trk in &fichier.trk {
        for seg in &trk.trkseg {
            dplus += Statistics::compute(seg).global.elevation_gain;
        }
    }
    println!("{}", dplus.round() as i64);
}
