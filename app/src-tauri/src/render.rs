//! Turns a key's look (background, picture, title overlay) into what the deck stores: one RGB565
//! image, or for an animated GIF a list of frames that each hold only the rectangle that changed.
//! This runs only when a key is edited, never while you play.
use crate::config::{Key, Look, Paths};
use image::codecs::{gif::GifDecoder, png::PngDecoder};
use image::imageops::{self, FilterType};
use image::{AnimationDecoder, Rgba, RgbaImage};
use sha2::{Digest, Sha256};
use std::io::BufReader;

/// The editor's own scale: titles are drawn on a 160x160 canvas and borders are given in its pixels.
const CANVAS: u32 = 160;
/// Size of one key on the deck's screen, in pixels.
pub type Tile = (u32, u32);
pub const MAX_FRAMES: usize = 150;

pub struct Frame {
    pub delay_ms: u16,
    pub x: u16,
    pub y: u16,
    pub w: u16,
    pub h: u16,
    pub pixels: Vec<u8>,
}

pub enum Rendered {
    Still(Vec<u8>),
    Anim(Vec<Frame>),
}

pub fn parse_color(s: &str) -> Rgba<u8> {
    let h = s.trim_start_matches('#');
    let v = u32::from_str_radix(h, 16).unwrap_or(0);
    if h.len() == 6 {
        Rgba([(v >> 16) as u8, (v >> 8) as u8, v as u8, 255])
    } else {
        Rgba([0, 0, 0, 255])
    }
}

/// Content hash of everything that affects how a key looks: decides whether to re-upload it. Six
/// characters, so the manifest of 64 full pages still fits the deck's 8 KB limit.
pub fn look_hash(key: &Key, tile: Tile) -> String {
    use base64::Engine as _;
    let mut h = Sha256::new();
    let mut add = |l: &Look| {
        h.update(format!("{}x{}|{}|{}|{}|", tile.0, tile.1, l.bg, l.fit, l.padding));
        if let Some(b) = &l.back {
            h.update(format!("back {b}|"));
        }
        for id in [&l.image, &l.overlay] {
            h.update(id.as_deref().unwrap_or("-")); // asset ids are themselves content hashes
            h.update("|");
        }
    };
    add(&key.look());
    if let Some(on) = &key.on {
        add(on);
    }
    if key.is_live() {
        h.update("live");
    }
    base64::engine::general_purpose::STANDARD_NO_PAD.encode(&h.finalize()[..4])
}

fn place(img: &RgbaImage, fit: &str, padding: u32, tile: Tile) -> (RgbaImage, i64, i64) {
    let inner = |side: u32| side.saturating_sub((padding * 2 * side + CANVAS / 2) / CANVAS).max(8);
    let (iw, ih) = (inner(tile.0), inner(tile.1));
    let (w, h) = img.dimensions();
    let scale = if fit == "cover" {
        (iw as f32 / w as f32).max(ih as f32 / h as f32)
    } else {
        (iw as f32 / w as f32).min(ih as f32 / h as f32)
    };
    let nw = ((w as f32 * scale).round() as u32).max(1);
    let nh = ((h as f32 * scale).round() as u32).max(1);
    let filter = if scale < 1.0 { FilterType::Lanczos3 } else { FilterType::CatmullRom };
    let mut r = imageops::resize(img, nw, nh, filter);
    if fit == "cover" && (nw > iw || nh > ih) {
        let cx = (nw - iw.min(nw)) / 2;
        let cy = (nh - ih.min(nh)) / 2;
        r = imageops::crop_imm(&r, cx, cy, iw.min(nw), ih.min(nh)).to_image();
    }
    let x = (tile.0 as i64 - r.width() as i64) / 2;
    let y = (tile.1 as i64 - r.height() as i64) / 2;
    (r, x, y)
}

/// What is behind the key's own picture: its part of the page's picture, or its color if it has one.
fn ground(look: &Look, paths: &Paths, tile: Tile) -> RgbaImage {
    let part = look.back.as_ref().filter(|_| look.bg.eq_ignore_ascii_case("#000000")).and_then(|id| image::open(paths.asset(id)).ok());
    part.map_or_else(|| RgbaImage::from_pixel(tile.0, tile.1, parse_color(&look.bg)), |i| {
        let i = i.to_rgba8();
        if i.dimensions() == tile { i } else { imageops::resize(&i, tile.0, tile.1, FilterType::Lanczos3) }
    })
}

fn compose(ground: &RgbaImage, picture: Option<&(RgbaImage, i64, i64)>, overlay: Option<&RgbaImage>) -> RgbaImage {
    let mut c = ground.clone();
    if let Some((p, x, y)) = picture {
        imageops::overlay(&mut c, p, *x, *y);
    }
    if let Some(o) = overlay {
        imageops::overlay(&mut c, o, 0, 0);
    }
    c
}

pub fn to_rgb565(img: &RgbaImage, x: u32, y: u32, w: u32, h: u32) -> Vec<u8> {
    let mut out = Vec::with_capacity((w * h * 2) as usize);
    for yy in y..y + h {
        for xx in x..x + w {
            let p = img.get_pixel(xx, yy);
            let v = ((p[0] as u16 >> 3) << 11) | ((p[1] as u16 >> 2) << 5) | (p[2] as u16 >> 3);
            out.extend_from_slice(&v.to_be_bytes());
        }
    }
    out
}

/// Bounding box of pixels that differ once reduced to RGB565.
fn changed(a: &RgbaImage, b: &RgbaImage) -> Option<(u32, u32, u32, u32)> {
    let q = |p: &Rgba<u8>| (p[0] >> 3, p[1] >> 2, p[2] >> 3);
    let (mut x0, mut y0, mut x1, mut y1) = (u32::MAX, u32::MAX, 0, 0);
    for (x, y, p) in a.enumerate_pixels() {
        if q(p) != q(b.get_pixel(x, y)) {
            x0 = x0.min(x);
            y0 = y0.min(y);
            x1 = x1.max(x);
            y1 = y1.max(y);
        }
    }
    (x0 != u32::MAX).then(|| (x0, y0, x1 - x0 + 1, y1 - y0 + 1))
}

/// Cuts one picture into a part for each key, as if the keys were windows in front of it. `layout` is the
/// deck's: center of the first key, distance to the last column and row, size of a key.
pub fn split(img: &RgbaImage, layout: [i16; 6], grid: crate::config::Grid) -> Vec<RgbaImage> {
    let [_, _, sx, sy, w, h] = if layout[4] > 0 && layout[5] > 0 && layout[2] >= 0 && layout[3] >= 0 { layout } else { [0, 0, 609, 296, 100, 100] }.map(|v| v as u32);
    let (tw, th) = (sx + w, sy + h);
    let (iw, ih) = img.dimensions();
    let k = (tw as f32 / iw as f32).max(th as f32 / ih as f32);
    let (nw, nh) = (((iw as f32 * k).ceil() as u32).max(tw), ((ih as f32 * k).ceil() as u32).max(th));
    let big = imageops::resize(img, nw, nh, FilterType::Lanczos3);
    let (ox, oy) = ((nw - tw) / 2, (nh - th) / 2);
    let (cols, rows) = (grid.cols as u32, grid.rows as u32);
    (0..cols * rows).map(|i| imageops::crop_imm(&big, ox + (i % cols) * sx / (cols - 1).max(1), oy + (i / cols) * sy / (rows - 1).max(1), w, h).to_image()).collect()
}

/// The picture under live text.
pub fn still(look: &Look, paths: &Paths, tile: Tile) -> Result<RgbaImage, String> {
    let open = |id: &String| image::open(paths.asset(id)).map(|i| i.to_rgba8()).map_err(|e| e.to_string());
    let pic = look.image.as_ref().map(open).transpose()?.map(|p| place(&p, &look.fit, look.padding, tile));
    let over = look.overlay.as_ref().map(open).transpose()?.map(|o| if o.dimensions() == tile { o } else { imageops::resize(&o, tile.0, tile.1, FilterType::Lanczos3) });
    Ok(compose(&ground(look, paths, tile), pic.as_ref(), over.as_ref()))
}

/// Any picture a plugin may send, also SVG.
pub fn any_picture(bytes: &[u8]) -> Option<RgbaImage> {
    let start = String::from_utf8_lossy(&bytes[..bytes.len().min(300)]).trim_start_matches('\u{feff}').trim_start().to_string();
    if !start.starts_with('<') {
        let (w, h) = image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().ok()?.into_dimensions().ok()?;
        return (w.max(h) <= 4096).then(|| image::load_from_memory(bytes).ok().map(|i| i.to_rgba8())).flatten();
    }
    use resvg::{tiny_skia, usvg};
    use std::sync::{Arc, OnceLock};
    static FONTS: OnceLock<Arc<usvg::fontdb::Database>> = OnceLock::new();
    let mut opt = usvg::Options { font_family: "Segoe UI".into(), ..Default::default() };
    if bytes.windows(5).any(|w| w == b"<text") {
        opt.fontdb = FONTS
            .get_or_init(|| {
                let mut db = usvg::fontdb::Database::new();
                db.load_system_fonts();
                Arc::new(db)
            })
            .clone();
    }
    // pictures inside may only be part of the SVG itself, not files of this computer
    opt.image_href_resolver.resolve_string = Box::new(|_, _| None);
    let t = usvg::Tree::from_data(bytes, &opt).ok()?;
    let size = t.size();
    let k = 200.0 / size.width().max(size.height());
    let mut p = tiny_skia::Pixmap::new((size.width() * k).round().max(1.0) as u32, (size.height() * k).round().max(1.0) as u32)?;
    resvg::render(&t, tiny_skia::Transform::from_scale(k, k), &mut p.as_mut());
    let px = p.pixels().iter().flat_map(|c| { let c = c.demultiply(); [c.red(), c.green(), c.blue(), c.alpha()] }).collect();
    RgbaImage::from_raw(p.width(), p.height(), px)
}

/// A plugin's key. The user's own picture and title go before the plugin's.
pub fn plugin_key(look: &Look, face: &crate::plugins::Face, font: Option<&ab_glyph::FontVec>, paths: &Paths, tile: Tile) -> Result<RgbaImage, String> {
    let mut img = match &face.image {
        Some(i) if look.image.is_none() => {
            let over = look.overlay.as_ref().map(|id| image::open(paths.asset(id)).map(|o| imageops::resize(&o.to_rgba8(), tile.0, tile.1, FilterType::Lanczos3)).map_err(|e| e.to_string())).transpose()?;
            compose(&ground(look, paths, tile), Some(&place(i, "contain", 0, tile)), over.as_ref())
        }
        _ => still(look, paths, tile)?,
    };
    if let (Some(f), None, false) = (font, &look.overlay, face.title.trim().is_empty()) {
        draw_lines(&mut img, f, &face.title, parse_color(&face.color), &face.pos, 0.9, face.size * 1.35);
    }
    Ok(img)
}

/// The system's own font, so the app does not have to ship one.
pub fn system_font() -> Option<ab_glyph::FontVec> {
    #[cfg(windows)]
    let files = {
        let dir = std::path::PathBuf::from(std::env::var_os("WINDIR").unwrap_or("C:\\Windows".into())).join("Fonts");
        [dir.join("seguisb.ttf"), dir.join("segoeui.ttf"), dir.join("arialbd.ttf")]
    };
    #[cfg(target_os = "macos")]
    let files = ["/System/Library/Fonts/Supplemental/Arial Bold.ttf"];
    // every Linux keeps its fonts somewhere else, but this always knows
    #[cfg(target_os = "linux")]
    let files = {
        let o = std::process::Command::new("fc-match").args(["-f", "%{file}", "sans:bold:fontformat=TrueType"]).output();
        [o.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default(), "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf".into()]
    };
    files.iter().find_map(|f| ab_glyph::FontVec::try_from_vec(std::fs::read(f).ok()?).ok())
}

/// Writes up to a few short lines over a key, as large as fits. `pos` is where the key's own title sits:
/// the text moves out of its way.
pub fn draw_text(img: &mut RgbaImage, font: &ab_glyph::FontVec, text: &str, color: Rgba<u8>, title: Option<&str>) {
    let free = match title {
        Some("top") => "bottom",
        Some("bottom") => "top",
        _ => "middle",
    };
    draw_lines(img, font, text, color, free, if title.is_some() { 0.6 } else { 0.9 }, 0.5)
}

/// A frame around the whole key, for a timer or stopwatch that runs.
pub fn outline(img: &mut RgbaImage, color: Rgba<u8>) {
    let (w, h) = img.dimensions();
    let t = (w.min(h) / 20).max(3);
    for y in 0..h {
        for x in 0..w {
            if x < t || y < t || x + t >= w || y + t >= h {
                img.put_pixel(x, y, color);
            }
        }
    }
}

/// Cuts a text into at most `rows` lines of about `wide` characters.
pub fn wrap(text: &str, wide: usize, rows: usize) -> String {
    let mut out: Vec<String> = vec![String::new()];
    for w in text.split_whitespace() {
        let last = out.last_mut().unwrap();
        if last.is_empty() {
            *last = w.into();
        } else if last.chars().count() + 1 + w.chars().count() <= wide {
            *last = format!("{last} {w}");
        } else {
            out.push(w.into());
        }
    }
    let more = out.len() > rows;
    out.truncate(rows);
    for l in &mut out {
        if l.chars().count() > wide + 4 {
            *l = l.chars().take(wide + 3).chain(['…']).collect();
        }
    }
    if more && !out[rows - 1].ends_with('…') {
        out[rows - 1].push('…');
    }
    out.join("\n")
}

/// One text in the part of a key from `top` to `bottom`, as parts of its height.
fn text_at(img: &mut RgbaImage, font: &ab_glyph::FontVec, text: &str, color: Rgba<u8>, top: f32, bottom: f32) {
    let h = img.height() as f32;
    let (y, n) = ((h * top) as u32, (h * (bottom - top)) as u32);
    let mut part = imageops::crop_imm(img, 0, y, img.width(), n).to_image();
    draw_lines(&mut part, font, text, color, "middle", 1.0, 1.0);
    imageops::replace(img, &part, 0, y as i64);
}

/// Draws a value over a key. `title` is where the key's own title sits, which then is its label.
pub fn reading(img: &mut RgbaImage, font: &ab_glyph::FontVec, r: &crate::live::Reading, color: Rgba<u8>, title: Option<&str>) {
    let tone = ["#3d95ff", "#ffb020", "#ff4b4b"][r.warn.min(2) as usize];
    let mut art = r.art.clone();
    if r.graph.len() > 1 {
        let step = 100.0 / 29.0;
        let x0 = 100.0 - step * (r.graph.len() - 1) as f32;
        let line: String = r.graph.iter().enumerate().map(|(i, v)| format!("{:.1} {:.1} ", x0 + i as f32 * step, 97.0 - v * 50.0)).collect();
        art += &format!(r#"<polygon points="{x0:.1} 100 {line}100 100" fill="{tone}" fill-opacity=".38"/><polyline points="{line}" fill="none" stroke="{tone}" stroke-width="2.5"/>"#);
    }
    if let Some(v) = r.level {
        // a level meter: green, then amber and red near the end
        for i in 0..16 {
            let on = v * 16.0 > i as f32 + 0.3;
            let c = if i >= 15 { "#ff4b4b" } else if i >= 12 { "#ffb020" } else { "#2fd07a" };
            art += &format!(r#"<rect x="{:.1}" y="86" width="4.2" height="9" rx="1" fill="{}"/>"#, 6.0 + i as f32 * 5.6, if on { c } else { "#2a2f38" });
        }
    }
    if !art.is_empty() {
        if let Some(a) = any_picture(format!(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">{art}</svg>"#).as_bytes()) {
            let a = imageops::resize(&a, img.width(), img.height(), FilterType::Triangle);
            imageops::overlay(img, &a, 0, 0);
        }
    }
    let soft = Rgba([color[0] / 4 * 3 + 20, color[1] / 4 * 3 + 20, color[2] / 4 * 3 + 20, 255]);
    let label = title.is_none() && !r.label.is_empty();
    let below = title != Some("bottom") && !r.below.is_empty();
    let mut a: f32 = if label { 0.28 } else if title == Some("top") { 0.36 } else { 0.1 };
    let mut b: f32 = if title == Some("bottom") || below { 0.64 } else { 0.8 };
    if !label && !below && r.level.is_none() && title.is_none() {
        (a, b) = (0.12, 0.88);
    }
    if label {
        text_at(img, font, &wrap(&r.label, 13, 1), soft, 0.06, 0.25);
    }
    if !r.text.is_empty() {
        // large, but a short text does not fill the whole key
        let most = (b - a).min(0.4 * r.text.lines().count() as f32);
        let mid = (a + b) / 2.0;
        text_at(img, font, &r.text, if r.warn == 2 { parse_color("#ff8f8f") } else { color }, mid - most / 2.0, mid + most / 2.0);
    }
    if below {
        text_at(img, font, &wrap(&r.below, 14, 1), soft, 0.66, 0.82);
    }
}

/// A key with another picture than its own: an album cover.
pub fn with_picture(look: &Look, pic: &RgbaImage, paths: &Paths, tile: Tile) -> RgbaImage {
    let over = look.overlay.as_ref().and_then(|id| image::open(paths.asset(id)).ok()).map(|o| imageops::resize(&o.to_rgba8(), tile.0, tile.1, FilterType::Lanczos3));
    compose(&ground(look, paths, tile), Some(&place(pic, "cover", look.padding, tile)), over.as_ref())
}

/// The color that stands out most in a picture, dark enough to read white text on.
pub fn accent(img: &RgbaImage) -> String {
    let small = imageops::resize(img, 32, 32, FilterType::Triangle);
    let mut bins = [(0f32, [0f32; 3]); 12];
    let mut gray = [0f32; 3];
    for p in small.pixels() {
        let c = [p[0] as f32, p[1] as f32, p[2] as f32];
        let (max, min) = (c.iter().copied().fold(0.0, f32::max), c.iter().copied().fold(255.0, f32::min));
        (0..3).for_each(|i| gray[i] += c[i] / 1024.0);
        let d = max - min;
        if d < 24.0 {
            continue;
        }
        let hue = if max == c[0] { ((c[1] - c[2]) / d).rem_euclid(6.0) } else if max == c[1] { (c[2] - c[0]) / d + 2.0 } else { (c[0] - c[1]) / d + 4.0 };
        let b = &mut bins[(hue * 2.0) as usize % 12];
        let w = d / 255.0 * (0.3 + max / 255.0);
        b.0 += w;
        (0..3).for_each(|i| b.1[i] += c[i] * w);
    }
    let best = bins.iter().max_by(|a, b| a.0.total_cmp(&b.0)).unwrap();
    let c = if best.0 > 12.0 { best.1.map(|v| v / best.0) } else { gray };
    let light = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    let k = (62.0 / light.max(1.0)).min(1.6);
    let [r, g, b] = c.map(|v| (v * k).min(200.0) as u8);
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// `pos` is where the text goes, `room` and `max` the most height for all lines and for one, as parts of the key.
fn draw_lines(img: &mut RgbaImage, font: &ab_glyph::FontVec, text: &str, color: Rgba<u8>, pos: &str, room: f32, max: f32) {
    use ab_glyph::{Font, ScaleFont};
    let (w, h) = (img.width() as f32, img.height() as f32);
    let lines: Vec<&str> = text.lines().collect();
    let width = |s: &str, f: &ab_glyph::PxScaleFont<&ab_glyph::FontVec>| s.chars().map(|c| f.h_advance(f.glyph_id(c))).sum::<f32>();
    if lines.is_empty() {
        return;
    }
    let mut size = (h * max).min(room * h / lines.len() as f32);
    let widest = lines.iter().map(|l| width(l, &font.as_scaled(size))).fold(1.0, f32::max);
    size *= (w * 0.88 / widest).min(1.0);
    let f = font.as_scaled(size);
    let line = f.height();
    let total = line * lines.len() as f32;
    let top = match pos {
        "bottom" => h - total - h * 0.06,
        "top" => h * 0.06,
        _ => (h - total) / 2.0,
    };
    let mut cover = vec![0f32; (img.width() * img.height()) as usize];
    for (i, l) in lines.iter().enumerate() {
        let mut x = (w - width(l, &f)) / 2.0;
        let base = top + i as f32 * line + f.ascent();
        for c in l.chars() {
            let g = f.glyph_id(c).with_scale_and_position(size, ab_glyph::point(x, base));
            x += f.h_advance(g.id);
            let Some(o) = font.outline_glyph(g) else { continue };
            let b = o.px_bounds();
            o.draw(|gx, gy, v| {
                let (px, py) = (b.min.x as i32 + gx as i32, b.min.y as i32 + gy as i32);
                if px >= 0 && py >= 0 && px < w as i32 && py < h as i32 {
                    let c = &mut cover[(py as u32 * img.width() + px as u32) as usize];
                    *c = c.max(v);
                }
            });
        }
    }
    // a dark edge of 2 px keeps it readable on any picture
    let (iw, ih) = (img.width() as i32, img.height() as i32);
    for y in 0..ih {
        for x in 0..iw {
            let at = |dx: i32, dy: i32| {
                let (a, b) = (x + dx, y + dy);
                if a < 0 || b < 0 || a >= iw || b >= ih { 0.0 } else { cover[(b * iw + a) as usize] }
            };
            let mut edge = 0f32;
            for dy in -2..=2 {
                for dx in -2..=2 {
                    if dx * dx + dy * dy <= 5 {
                        edge = edge.max(at(dx, dy));
                    }
                }
            }
            if edge > 0.0 {
                let (p, v) = (img.get_pixel_mut(x as u32, y as u32), at(0, 0));
                for c in 0..3 {
                    let under = p[c] as f32 * (1.0 - edge * 0.85);
                    p[c] = (under + (color[c] as f32 - under) * v) as u8;
                }
            }
        }
    }
}

/// Whether a picture may be animated: a GIF, or what the icon editor makes.
pub fn moves(id: &str) -> bool {
    let id = id.to_ascii_lowercase();
    id.ends_with(".gif") || id.ends_with(".apng")
}

/// Puts frames of the same size into one animated PNG that repeats. Each frame only holds what changed.
pub fn animation(frames: &[RgbaImage], delay_ms: u16) -> Result<Vec<u8>, String> {
    let (w, h) = frames.first().ok_or("no frames")?.dimensions();
    let mut parts: Vec<(u32, u32, RgbaImage, u16)> = Vec::new();
    for (i, f) in frames.iter().enumerate() {
        if f.dimensions() != (w, h) {
            return Err("the frames have different sizes".into());
        }
        let rect = if i == 0 { Some((0, 0, w, h)) } else {
            let diff = |x: u32, y: u32| f.get_pixel(x, y) != frames[i - 1].get_pixel(x, y);
            let (mut a, mut b, mut c, mut d) = (w, h, 0, 0);
            for (x, y) in (0..h).flat_map(|y| (0..w).map(move |x| (x, y))).filter(|(x, y)| diff(*x, *y)) {
                (a, b, c, d) = (a.min(x), b.min(y), c.max(x), d.max(y));
            }
            (a < w).then(|| (a, b, c - a + 1, d - b + 1))
        };
        match (rect, parts.last_mut()) {
            (Some((x, y, w, h)), _) => parts.push((x, y, imageops::crop_imm(f, x, y, w, h).to_image(), delay_ms)),
            (None, Some(last)) => last.3 = last.3.saturating_add(delay_ms),
            _ => {}
        }
    }
    let mut out = Vec::new();
    let mut write = || -> Result<(), png::EncodingError> {
        let mut e = png::Encoder::new(&mut out, w, h);
        e.set_color(png::ColorType::Rgba);
        e.set_depth(png::BitDepth::Eight);
        e.set_compression(png::Compression::High);
        e.set_animated(parts.len() as u32, 0)?;
        e.set_blend_op(png::BlendOp::Source)?;
        let mut o = e.write_header()?;
        for (x, y, p, delay) in &parts {
            o.reset_frame_position()?;
            o.set_frame_dimension(p.width(), p.height())?;
            o.set_frame_position(*x, *y)?;
            o.set_frame_delay(*delay, 1000)?;
            o.write_image_data(p)?;
        }
        o.finish()
    };
    write().map_err(|e| e.to_string())?;
    Ok(out)
}

fn frames_of(path: &std::path::Path) -> Result<Vec<image::Frame>, String> {
    let file = BufReader::new(std::fs::File::open(path).map_err(|e| e.to_string())?);
    let frames = if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("gif")) {
        GifDecoder::new(file).map(|d| d.into_frames())
    } else {
        PngDecoder::new(file).and_then(|d| d.apng()).map(|d| d.into_frames())
    };
    Ok(frames.map_err(|e| e.to_string())?.take(MAX_FRAMES).filter_map(Result::ok).collect())
}

/// `moving` is false for keys with live text: those keep the first frame of an animation.
pub fn render(key: &Look, moving: bool, paths: &Paths, tile: Tile) -> Result<Rendered, String> {
    if !moving {
        return still(key, paths, tile).map(|c| Rendered::Still(to_rgb565(&c, 0, 0, tile.0, tile.1)));
    }
    let bg = ground(key, paths, tile);
    let overlay = match &key.overlay {
        Some(id) => Some(image::open(paths.asset(id)).map_err(|e| e.to_string())?.to_rgba8()),
        None => None,
    };
    let overlay = overlay.map(|o| if o.dimensions() == tile { o } else { imageops::resize(&o, tile.0, tile.1, FilterType::Lanczos3) });

    let Some(id) = &key.image else {
        let c = compose(&bg, None, overlay.as_ref());
        return Ok(Rendered::Still(to_rgb565(&c, 0, 0, tile.0, tile.1)));
    };
    let path = paths.asset(id);
    if moves(id) {
        let frames = frames_of(&path)?;
        if frames.len() > 1 {
            let mut out: Vec<Frame> = Vec::new();
            let mut prev: Option<RgbaImage> = None;
            let mut first: Option<(RgbaImage, u16)> = None;
            for f in frames {
                let (n, d) = f.delay().numer_denom_ms();
                let delay = (n / d.max(1)).clamp(20, 10_000) as u16;
                let pic = place(f.buffer(), &key.fit, key.padding, tile);
                let img = compose(&bg, Some(&pic), overlay.as_ref());
                let rect = match &prev {
                    None => Some((0, 0, tile.0, tile.1)),
                    Some(p) => changed(p, &img),
                };
                match rect {
                    Some((x, y, w, h)) => out.push(Frame {
                        delay_ms: delay,
                        x: x as u16,
                        y: y as u16,
                        w: w as u16,
                        h: h as u16,
                        pixels: to_rgb565(&img, x, y, w, h),
                    }),
                    // nothing changed: just hold the previous frame longer
                    None => {
                        if let Some(last) = out.last_mut() {
                            last.delay_ms = last.delay_ms.saturating_add(delay);
                        }
                    }
                }
                if first.is_none() {
                    first = Some((img.clone(), delay));
                }
                prev = Some(img);
            }
            // The deck loops back to frame 1, so end with the step from the last frame to frame 0.
            // Without it, whatever moved would stay behind where it was in the last frame.
            if let (Some(last), Some((img, delay_ms)), true) = (&prev, &first, out.len() > 1) {
                if let Some((x, y, w, h)) = changed(last, img) {
                    let pixels = to_rgb565(img, x, y, w, h);
                    out.push(Frame { delay_ms: *delay_ms, x: x as u16, y: y as u16, w: w as u16, h: h as u16, pixels });
                }
            }
            if out.len() > 1 {
                return Ok(Rendered::Anim(out));
            }
            let first = prev.unwrap();
            return Ok(Rendered::Still(to_rgb565(&first, 0, 0, tile.0, tile.1)));
        }
    }
    let pic = image::open(&path).map_err(|e| e.to_string())?.to_rgba8();
    let placed = place(&pic, &key.fit, key.padding, tile);
    let c = compose(&bg, Some(&placed), overlay.as_ref());
    Ok(Rendered::Still(to_rgb565(&c, 0, 0, tile.0, tile.1)))
}

#[cfg(test)]
mod tests {
    use super::*;
    const TILE: u32 = 100;

    /// Plays a GIF the way the deck does (frame 0 once, then 1..n forever) and checks every picture.
    #[test]
    fn animations_keep_every_frame() {
        let frame = |i: u32| RgbaImage::from_fn(160, 160, |x, y| if x / 16 == i && y / 16 == 4 { Rgba([255, 80, 0, 255]) } else { Rgba([0, 0, 0, 0]) });
        // the third frame is the same as the second
        let frames: Vec<_> = [0, 1, 1, 2, 3].map(frame).into();
        let bytes = animation(&frames, 50).unwrap();
        let dir = std::env::temp_dir().join(format!("macdeck-apng-{}", std::process::id()));
        let paths = Paths::new(&dir);
        std::fs::write(paths.asset("ab.apng"), &bytes).unwrap();
        let back = frames_of(&paths.asset("ab.apng")).unwrap();
        assert_eq!(back.len(), 4);
        assert!(back.iter().zip([0, 1, 2, 3]).all(|(f, i)| *f.buffer() == frame(i)));
        assert_eq!(back[1].delay().numer_denom_ms(), (100, 1));
        let key = Key { image: Some("ab.apng".into()), bg: "#102030".into(), ..Default::default() };
        let Rendered::Anim(f) = render(&key.look(), true, &paths, (100, 100)).unwrap() else { panic!("it stands still") };
        assert_eq!(f.len(), 5); // and one back to the start
        assert!(f[1].pixels.len() < 2500, "{}", f[1].pixels.len());
        assert!(matches!(render(&key.look(), false, &paths, (100, 100)).unwrap(), Rendered::Still(_)));
        assert!(bytes.len() < 3000, "{}", bytes.len());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn gif_loops_without_leftovers() {
        let dir = std::env::temp_dir().join(format!("macdeck-test-{}", std::process::id()));
        let paths = Paths::new(&dir);
        let picture = |i: u32| RgbaImage::from_fn(TILE, TILE, |x, y| if x / 20 == i && y / 20 == 3 { Rgba([255, 255, 255, 255]) } else { Rgba([0, 0, 0, 255]) });
        {
            let mut e = image::codecs::gif::GifEncoder::new(std::fs::File::create(paths.asset("t.gif")).unwrap());
            for i in 0..5 {
                e.encode_frame(image::Frame::from_parts(picture(i), 0, 0, image::Delay::from_numer_denom_ms(50, 1))).unwrap();
            }
        }
        let key = Look { image: Some("t.gif".into()), ..Default::default() };
        let Rendered::Anim(frames) = render(&key, true, &paths, (TILE, TILE)).unwrap() else { panic!("not animated") };
        std::fs::remove_dir_all(&dir).unwrap();
        let mut screen = vec![0xAAu8; (TILE * TILE * 2) as usize];
        let order = (0..frames.len()).chain(1..frames.len()).chain(1..frames.len());
        for (n, i) in order.enumerate() {
            let f = &frames[i];
            for row in 0..f.h as usize {
                let (at, len) = (((f.y as usize + row) * TILE as usize + f.x as usize) * 2, f.w as usize * 2);
                screen[at..at + len].copy_from_slice(&f.pixels[row * len..][..len]);
            }
            assert!(screen == to_rgb565(&picture(n as u32 % 5), 0, 0, TILE, TILE), "step {n}");
        }
    }
}
