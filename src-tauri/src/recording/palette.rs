//! Chooses the few colours a GIF picture may have. Pure logic, with tests.
//!
//! Windows can do this too, but it rounds colours coarsely: a blue of 224 became 239, and a
//! dark grey of 30 became 25.
//!
//! The method: all colours start in one group. The group whose colours differ most from
//! their average is split in two, again and again, until there are as many groups as colours
//! allowed. Each group's average is one colour of the palette. A small area in a colour of
//! its own differs a lot, so it soon gets its own group.

/// Colours closer together than this are treated as one: 6 of 8 bits for each part.
const BITS: usize = 6;
const BUCKETS: usize = 1 << (3 * BITS);

/// A picture reduced to a palette.
pub struct Reduced {
    /// Blue, green, red.
    pub colours: Vec<[u8; 3]>,
    /// For every pixel its place in `colours`. See-through pixels get `colours.len()`.
    pub indexes: Vec<u8>,
}

/// Similar colours of a picture, taken together.
#[derive(Clone, Copy)]
struct Bucket {
    number: usize,
    pixels: f64,
    average: [f64; 3],
}

struct Group {
    buckets: Vec<Bucket>,
    average: [f64; 3],
    /// How far the colours are from the average, over all pixels.
    error: f64,
    /// The part (blue, green, or red) in which they differ most.
    widest: usize,
}

impl Group {
    fn new(buckets: Vec<Bucket>) -> Self {
        let pixels: f64 = buckets.iter().map(|bucket| bucket.pixels).sum();
        let average = [0, 1, 2].map(|part| buckets.iter().map(|b| b.average[part] * b.pixels).sum::<f64>() / pixels);
        let spread = [0, 1, 2]
            .map(|part| buckets.iter().map(|b| (b.average[part] - average[part]).powi(2) * b.pixels).sum::<f64>());
        let widest = (0..3).max_by(|&a, &b| spread[a].total_cmp(&spread[b])).unwrap_or(0);
        // One bucket cannot be split, even if rounding leaves a tiny error.
        let error = if buckets.len() > 1 { spread.iter().sum() } else { 0.0 };
        Group { buckets, average, error, widest }
    }

    fn split(self) -> (Group, Group) {
        let (part, middle) = (self.widest, self.average[self.widest]);
        let (low, high) = self.buckets.into_iter().partition(|bucket| bucket.average[part] <= middle);
        (Group::new(low), Group::new(high))
    }
}

/// Reduces a picture (blue, green, red, and 0 for see-through pixels) to at most
/// `max_colours` colours.
pub fn reduce(pixels: &[u8], max_colours: usize) -> Reduced {
    let mut groups = vec![Group::new(buckets_of(pixels))];
    while groups.len() < max_colours {
        let worst = (0..groups.len()).max_by(|&a, &b| groups[a].error.total_cmp(&groups[b].error)).unwrap_or(0);
        if groups[worst].error <= 0.0 {
            break;
        }
        let (low, high) = groups.swap_remove(worst).split();
        groups.extend([low, high]);
    }
    let colours: Vec<[u8; 3]> = groups.iter().map(|group| group.average.map(|value| value.round() as u8)).collect();

    // A neighbouring group's average can be closer than the own one, so look at all of them.
    let mut index_of = vec![0u8; BUCKETS];
    for bucket in groups.iter().flat_map(|group| &group.buckets) {
        let distance = |colour: &[u8; 3]| -> f64 {
            colour.iter().zip(bucket.average).map(|(value, wanted)| (*value as f64 - wanted).powi(2)).sum()
        };
        let nearest = (0..colours.len()).min_by(|&a, &b| distance(&colours[a]).total_cmp(&distance(&colours[b])));
        index_of[bucket.number] = nearest.unwrap_or(0) as u8;
    }
    let see_through = colours.len() as u8;
    let indexes = pixels
        .chunks_exact(4)
        .map(|pixel| if pixel[3] == 0 { see_through } else { index_of[bucket_number(pixel)] })
        .collect();
    Reduced { colours, indexes }
}

fn bucket_number(pixel: &[u8]) -> usize {
    pixel[..3].iter().fold(0, |number, value| number << BITS | (value >> (8 - BITS)) as usize)
}

fn buckets_of(pixels: &[u8]) -> Vec<Bucket> {
    let mut sums = vec![(0u32, [0u64; 3]); BUCKETS];
    for pixel in pixels.chunks_exact(4).filter(|pixel| pixel[3] != 0) {
        let (count, sum) = &mut sums[bucket_number(pixel)];
        *count += 1;
        for part in 0..3 {
            sum[part] += pixel[part] as u64;
        }
    }
    let used = sums.into_iter().enumerate().filter(|(_, (count, _))| *count > 0);
    used.map(|(number, (count, sum))| Bucket {
        number,
        pixels: count as f64,
        average: sum.map(|total| total as f64 / count as f64),
    })
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pixels(colours: &[([u8; 3], usize)]) -> Vec<u8> {
        colours.iter().flat_map(|([b, g, r], count)| [*b, *g, *r, 255].repeat(*count)).collect()
    }

    #[test]
    fn few_colours_are_kept_exactly() {
        let picture = pixels(&[([255, 255, 255], 1000), ([77, 72, 229], 3), ([224, 107, 43], 50)]);
        let reduced = reduce(&picture, 256);
        assert_eq!(reduced.colours.len(), 3);
        for (pixel, index) in picture.chunks_exact(4).zip(&reduced.indexes) {
            assert_eq!(pixel[..3], reduced.colours[*index as usize]);
        }
    }

    #[test]
    fn a_small_area_keeps_its_colour_among_many() {
        // A thousand shades of grey and blue, and twenty red pixels.
        let mut picture: Vec<u8> =
            (0..100_000u32).flat_map(|at| [(at % 256) as u8, (at / 400) as u8, (at / 400) as u8, 255]).collect();
        picture.extend(pixels(&[([30, 20, 230], 20)]));
        let reduced = reduce(&picture, 255);
        assert_eq!(reduced.colours.len(), 255);
        let red = reduced.colours[*reduced.indexes.last().unwrap() as usize];
        assert!(red[2] > 200 && red[1] < 50, "{red:?}");
    }

    #[test]
    fn colours_stay_close_to_the_picture() {
        let picture: Vec<u8> = (0..65_536u32).flat_map(|at| [(at % 256) as u8, (at / 256) as u8, 128, 255]).collect();
        let reduced = reduce(&picture, 255);
        assert_eq!(reduced.colours.len(), 255);
        let furthest = picture.chunks_exact(4).zip(&reduced.indexes).map(|(pixel, index)| {
            let colour = reduced.colours[*index as usize];
            (0..3).map(|part| pixel[part].abs_diff(colour[part])).max().unwrap()
        });
        assert!(furthest.max().unwrap() <= 16);
    }

    #[test]
    fn see_through_pixels_have_an_index_of_their_own() {
        let mut picture = pixels(&[([1, 2, 3], 2), ([200, 200, 200], 1)]);
        picture[3] = 0;
        let reduced = reduce(&picture, 255);
        assert_eq!(reduced.colours.len(), 2);
        assert_eq!(reduced.indexes[0], 2);
        assert!(reduced.indexes[1..].iter().all(|index| *index < 2));
    }
}
