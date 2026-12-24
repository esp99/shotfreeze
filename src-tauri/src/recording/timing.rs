//! When each video frame is due and where each piece of sound belongs.
//!
//! Pure arithmetic without any Windows calls, so it can be unit tested.
//! Times are measured from the start of the recording.

use std::time::Duration;

pub const FRAMES_PER_SECOND: u32 = 30;
/// Sound moments per second. One moment ("sample frame") holds a left and a right value.
pub const SOUND_RATE: u32 = 48_000;
/// Windows' media functions count time in steps of 100 nanoseconds.
pub const TICKS_PER_SECOND: i64 = 10_000_000;

/// After a short stall the missed frames are still written, repeating the current picture.
/// Further behind than this, they are skipped, or the picture would trail the sound.
const MAX_CATCH_UP_FRAMES: u64 = 5;

/// Differences up to this size are left alone: timestamps jitter by a few milliseconds.
const SOUND_TOLERANCE: i64 = SOUND_RATE as i64 * 30 / 1000;
/// Sound arrives a little after it was played, so silence is only filled in up to this
/// long ago. Otherwise it could take the place of sound that is still on its way.
const SOUND_DELAY: i64 = SOUND_RATE as i64 * 200 / 1000;

/// Start of a frame, in Media Foundation ticks.
pub fn frame_ticks(index: u64) -> i64 {
    index as i64 * TICKS_PER_SECOND / FRAMES_PER_SECOND as i64
}

/// Start of a moment of sound, in Media Foundation ticks.
pub fn sound_ticks(position: u64) -> i64 {
    position as i64 * TICKS_PER_SECOND / SOUND_RATE as i64
}

/// How many moments of sound fit in `ticks` (negative before the recording started).
pub fn sound_position(ticks: i64) -> i64 {
    // i128 because the product no longer fits i64 after a few hours of clock time.
    (ticks as i128 * SOUND_RATE as i128 / TICKS_PER_SECOND as i128) as i64
}

/// Hands out the frame numbers of a constant 30 frames per second.
///
/// Windows only delivers a picture when the screen changes, so the recorder writes the
/// latest picture each time this clock says that a frame is due.
#[derive(Default)]
pub struct FrameClock {
    next: u64,
    /// Frames written more than one frame after their time.
    pub late: u64,
    /// Frames left out because the encoder could not keep up.
    pub dropped: u64,
}

impl FrameClock {
    /// When the next frame must be written.
    pub fn due(&self) -> Duration {
        Duration::from_nanos(self.next * 1_000_000_000 / FRAMES_PER_SECOND as u64)
    }

    /// The number of the frame to write at `now`, which must not be before `due()`.
    pub fn take(&mut self, now: Duration) -> u64 {
        let current = (now.as_nanos() * FRAMES_PER_SECOND as u128 / 1_000_000_000) as u64;
        if current > self.next + MAX_CATCH_UP_FRAMES {
            self.dropped += current - self.next;
            self.next = current;
        }
        if current > self.next {
            self.late += 1;
        }
        self.next += 1;
        self.next - 1
    }

    /// Length of the video so far, in Media Foundation ticks.
    pub fn length_ticks(&self) -> i64 {
        frame_ticks(self.next)
    }
}

/// What to do with a packet of sound, counted in moments of sound.
#[derive(Debug, PartialEq)]
pub struct Placement {
    /// Silence to write before the packet.
    pub silence: u64,
    /// How much of the packet's beginning to leave out.
    pub skip: u64,
}

/// Keeps the sound track in step with the clock.
///
/// Windows sends no packets at all while nothing plays, so simply joining the packets
/// would move every later sound forward. Each packet says when it was played; gaps
/// become silence and overlaps are cut.
#[derive(Default)]
pub struct SoundTrack {
    written: i64,
}

impl SoundTrack {
    /// Where the next sound will be written. The mixer counts for itself.
    #[cfg(test)]
    pub fn position(&self) -> u64 {
        self.written as u64
    }

    /// Places a packet of `length` moments played at `start` (`None` if Windows did not
    /// know). The caller must then write exactly what the answer says.
    pub fn place(&mut self, start: Option<i64>, length: u64) -> Placement {
        let gap = start.map_or(0, |start| start - self.written);
        // The very first packet is placed exactly: it usually began before the recording.
        let tolerance = if self.written == 0 { 0 } else { SOUND_TOLERANCE };
        let placement = if gap > tolerance {
            Placement { silence: gap as u64, skip: 0 }
        } else if gap < -tolerance {
            Placement { silence: 0, skip: gap.unsigned_abs().min(length) }
        } else {
            Placement { silence: 0, skip: 0 }
        };
        self.written += (placement.silence + length - placement.skip) as i64;
        placement
    }

    /// Silence to write at time `now` because nothing has been playing.
    pub fn fill_quiet(&mut self, now: i64) -> u64 {
        self.fill_to(now - SOUND_DELAY)
    }

    /// Silence that makes the track last until `end`.
    pub fn fill_to(&mut self, end: i64) -> u64 {
        let silence = (end - self.written).max(0);
        self.written += silence;
        silence as u64
    }
}

/// Joins the computer's sound and the microphone into one track.
///
/// Every source has its own `SoundTrack`, which puts its packets where they belong in time.
/// Adding up what lies at the same place therefore keeps the sources in step, although their
/// packets arrive at different moments. Sound is 16-bit stereo in bytes, as Windows wants it.
pub struct SoundMixer {
    sources: Vec<SourceTrack>,
    /// Where the next mixed sound belongs.
    position: u64,
}

#[derive(Default)]
struct SourceTrack {
    track: SoundTrack,
    /// Placed, but not mixed yet, because another source is not that far.
    waiting: Vec<u8>,
}

/// 16-bit stereo: 4 bytes for one moment of sound.
pub const BYTES_PER_MOMENT: usize = 4;

impl SoundMixer {
    pub fn new(source_count: usize) -> Self {
        SoundMixer { sources: (0..source_count).map(|_| SourceTrack::default()).collect(), position: 0 }
    }

    /// Adds a packet of a source, played or heard at `start` (see `SoundTrack::place`).
    pub fn add(&mut self, source: usize, start: Option<i64>, sound: &[u8]) {
        let SourceTrack { track, waiting } = &mut self.sources[source];
        let placement = track.place(start, (sound.len() / BYTES_PER_MOMENT) as u64);
        add_silence(waiting, placement.silence);
        waiting.extend_from_slice(&sound[placement.skip as usize * BYTES_PER_MOMENT..]);
    }

    /// Adds silence to every source that has been quiet until `now`.
    pub fn fill_quiet(&mut self, now: i64) {
        for SourceTrack { track, waiting } in &mut self.sources {
            add_silence(waiting, track.fill_quiet(now));
        }
    }

    /// Makes every source last until `end`.
    pub fn fill_to(&mut self, end: i64) {
        for SourceTrack { track, waiting } in &mut self.sources {
            add_silence(waiting, track.fill_to(end));
        }
    }

    /// The mixed sound up to where all sources are, and where it belongs.
    pub fn take(&mut self) -> (Vec<u8>, u64) {
        let length = self.sources.iter().map(|source| source.waiting.len()).min().unwrap_or(0);
        let mut pieces = self.sources.iter_mut().map(|source| source.waiting.drain(..length).collect::<Vec<u8>>());
        let mut mixed = pieces.next().unwrap_or_default();
        for piece in pieces {
            for (sum, value) in mixed.chunks_exact_mut(2).zip(piece.chunks_exact(2)) {
                let added = i16::from_le_bytes([sum[0], sum[1]]).saturating_add(i16::from_le_bytes([value[0], value[1]]));
                sum.copy_from_slice(&added.to_le_bytes());
            }
        }
        let position = self.position;
        self.position += (length / BYTES_PER_MOMENT) as u64;
        (mixed, position)
    }
}

fn add_silence(sound: &mut Vec<u8>, moments: u64) {
    sound.resize(sound.len() + moments as usize * BYTES_PER_MOMENT, 0);
}

#[cfg(test)]
mod tests {
    use super::*;

    const MS: i64 = SOUND_RATE as i64 / 1000;

    fn millis(value: u64) -> Duration {
        Duration::from_millis(value)
    }

    #[test]
    fn frames_on_time_are_numbered_without_gaps() {
        let mut clock = FrameClock::default();
        for expected in 0..300 {
            let now = clock.due() + millis(1);
            assert_eq!(clock.take(now), expected);
        }
        assert_eq!((clock.late, clock.dropped), (0, 0));
        assert_eq!(clock.length_ticks(), 10 * TICKS_PER_SECOND);
    }

    #[test]
    fn a_short_stall_is_caught_up_without_losing_frames() {
        let mut clock = FrameClock::default();
        clock.take(millis(0));
        // 110 ms is frame 3's time, so frames 1 and 2 are late and 3 is not.
        let numbers: Vec<u64> = (0..3).map(|_| clock.take(millis(110))).collect();
        assert_eq!(numbers, [1, 2, 3]);
        assert_eq!((clock.late, clock.dropped), (2, 0));
    }

    #[test]
    fn a_long_stall_skips_to_the_present() {
        let mut clock = FrameClock::default();
        clock.take(millis(0));
        assert_eq!(clock.take(millis(1010)), 30);
        assert_eq!((clock.late, clock.dropped), (0, 29));
        assert!(clock.due() > millis(1010));
    }

    #[test]
    fn an_encoder_at_half_speed_stays_close_to_the_clock() {
        let mut clock = FrameClock::default();
        let mut now = millis(0);
        while now < millis(10_000) {
            now = now.max(clock.due());
            clock.take(now);
            now += millis(66);
        }
        let behind = now.saturating_sub(clock.due());
        assert!(behind < millis(300), "{behind:?} behind");
        assert!(clock.dropped > 100);
    }

    #[test]
    fn joined_packets_are_kept_as_they_are() {
        let mut track = SoundTrack::default();
        for packet in 0..100 {
            // A jitter of 4 ms either way must not cut or stretch the sound.
            let jitter = if packet % 2 == 0 { 0 } else { 4 * MS };
            let placement = track.place(Some(packet * 10 * MS + jitter), 480);
            assert_eq!(placement, Placement { silence: 0, skip: 0 });
        }
        assert_eq!(track.position(), 48_000);
    }

    #[test]
    fn sound_from_before_the_start_is_cut() {
        let mut track = SoundTrack::default();
        assert_eq!(track.place(Some(-15 * MS), 480), Placement { silence: 0, skip: 480 });
        assert_eq!(track.position(), 0);
        assert_eq!(track.place(Some(-5 * MS), 480), Placement { silence: 0, skip: 240 });
        assert_eq!(track.position(), 240);
    }

    #[test]
    fn sound_after_a_quiet_stretch_lands_at_its_own_time() {
        let mut track = SoundTrack::default();
        track.place(Some(0), 480);
        // Two quiet seconds, looked at 30 times a second.
        for frame in 1..=60 {
            track.fill_quiet(frame * 1600);
        }
        assert_eq!(track.position() as i64, 2000 * MS - SOUND_DELAY);
        // The next sound was played at 1.95 s and arrives at 2 s.
        let placement = track.place(Some(1950 * MS), 480);
        assert_eq!(placement, Placement { silence: (150 * MS) as u64, skip: 0 });
        assert_eq!(track.position() as i64, 1960 * MS);
    }

    #[test]
    fn a_drifting_sound_clock_is_corrected() {
        // The sound card runs 0.1% fast: it delivers 480 moments every 479.5.
        let mut track = SoundTrack::default();
        for packet in 0..60_000i64 {
            let start = packet * 959 / 2;
            track.place(Some(start), 480);
            let error = track.position() as i64 - (start + 480);
            assert!(error.abs() <= SOUND_TOLERANCE + 1, "off by {error} at packet {packet}");
        }
    }

    #[test]
    fn a_packet_without_a_time_follows_the_last_one() {
        let mut track = SoundTrack::default();
        track.place(Some(0), 480);
        assert_eq!(track.place(None, 480), Placement { silence: 0, skip: 0 });
        assert_eq!(track.position(), 960);
    }

    #[test]
    fn the_track_is_filled_to_the_end_of_the_video() {
        let mut track = SoundTrack::default();
        assert_eq!(track.fill_to(1000), 1000);
        assert_eq!(track.fill_to(900), 0);
        assert_eq!(track.position(), 1000);
    }

    /// `length` moments of sound with the same value everywhere.
    fn tone(value: i16, length: usize) -> Vec<u8> {
        value.to_le_bytes().repeat(length * 2)
    }

    /// The left values of 16-bit stereo sound.
    fn left(sound: &[u8]) -> Vec<i16> {
        sound.chunks_exact(BYTES_PER_MOMENT).map(|moment| i16::from_le_bytes([moment[0], moment[1]])).collect()
    }

    #[test]
    fn one_source_comes_out_as_it_went_in() {
        let mut mixer = SoundMixer::new(1);
        mixer.add(0, Some(0), &tone(7, 480));
        assert_eq!(mixer.take(), (tone(7, 480), 0));
        mixer.add(0, Some(480), &tone(9, 480));
        assert_eq!(mixer.take(), (tone(9, 480), 480));
        assert_eq!(mixer.take(), (Vec::new(), 960));
    }

    #[test]
    fn two_sources_are_added_up_where_they_belong() {
        let mut mixer = SoundMixer::new(2);
        mixer.add(0, Some(0), &tone(100, 4));
        // The microphone's packet arrives later and was heard two moments after the start.
        assert!(mixer.take().0.is_empty());
        mixer.add(1, Some(2), &tone(30, 4));
        let (sound, position) = mixer.take();
        assert_eq!((left(&sound), position), (vec![100, 100, 130, 130], 0));
        mixer.add(0, Some(4), &tone(100, 4));
        let (sound, position) = mixer.take();
        assert_eq!((left(&sound), position), (vec![130, 130], 4));
    }

    #[test]
    fn loud_sources_together_stay_within_the_limits() {
        let mut mixer = SoundMixer::new(2);
        mixer.add(0, Some(0), &tone(30_000, 1));
        mixer.add(1, Some(0), &tone(30_000, 1));
        assert_eq!(left(&mixer.take().0), [i16::MAX]);
    }

    #[test]
    fn a_silent_source_does_not_hold_up_the_other() {
        let mut mixer = SoundMixer::new(2);
        for packet in 0..100 {
            mixer.add(0, Some(packet * 480), &tone(5, 480));
        }
        mixer.fill_quiet(48_000);
        let (sound, _) = mixer.take();
        assert_eq!(left(&sound), vec![5; (48_000 - SOUND_DELAY) as usize]);
        mixer.fill_to(48_000);
        assert_eq!(left(&mixer.take().0).len() as i64, SOUND_DELAY);
    }

    #[test]
    fn times_stay_exact_in_long_recordings() {
        let day = 24 * 3600;
        assert_eq!(frame_ticks(day * 30), day as i64 * TICKS_PER_SECOND);
        assert_eq!(sound_ticks(day * SOUND_RATE as u64), day as i64 * TICKS_PER_SECOND);
        assert_eq!(sound_position(day as i64 * TICKS_PER_SECOND), day as i64 * SOUND_RATE as i64);
    }
}
