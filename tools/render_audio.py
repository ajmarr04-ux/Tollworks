#!/usr/bin/env python3
"""Offline modal audio sample generator for Tollworks.

Synthesizes all 17 mono 44.1 kHz 16-bit signed PCM `.wav` samples into
`App/Tollworks/Resources/Audio/` using pure Python 3 standard library only.
Output is 100% deterministic across repeated runs.
"""

from __future__ import annotations

import math
import struct
import wave
from pathlib import Path
from typing import Iterable, Sequence

SAMPLE_RATE = 44_100
NYQUIST_HZ = SAMPLE_RATE * 0.5
CHANNELS = 1
SAMPLE_WIDTH = 2
MAX_PCM16 = 32_767

BELL_PEAK_HEADROOM = 0.891  # -1.0 dBFS
UTILITY_PEAK_HEADROOM = 0.708  # -3.0 dBFS

# Spec Section 8 modal partial ratios: (0.5, 1.0, 1.2, 1.5, 2.0, 2.5, 3.0)
# Each entry is (ratio, weight, decay_rate_per_sec).
GREAT_BELL_PARTIALS: tuple[tuple[float, float, float], ...] = (
    (0.5, 0.55, 0.95),
    (1.0, 1.00, 1.15),
    (1.2, 0.48, 1.65),
    (1.5, 0.38, 2.20),
    (2.0, 0.52, 2.80),
    (2.5, 0.22, 3.80),
    (3.0, 0.16, 4.80),
)

# Brief clapper strike transients for Great Bell tactile onset.
GREAT_BELL_TRANSIENT_PARTIALS: tuple[tuple[float, float, float], ...] = (
    (4.2, 0.12, 35.0),
    (5.7, 0.08, 42.0),
)

SECONDARY_BELL_PARTIALS: tuple[tuple[float, float, float], ...] = (
    (0.5, 0.35, 1.35),
    (1.0, 1.00, 1.60),
    (1.2, 0.45, 2.20),
    (1.5, 0.36, 2.90),
    (2.0, 0.44, 3.70),
    (2.5, 0.20, 4.90),
    (3.0, 0.14, 6.20),
)

PING_PARTIALS: tuple[tuple[float, float, float], ...] = (
    (0.5, 0.05, 8.0),
    (1.0, 1.00, 6.5),
    (1.2, 0.20, 9.5),
    (1.5, 0.32, 11.0),
    (2.0, 0.48, 13.5),
    (2.5, 0.18, 17.0),
    (3.0, 0.14, 21.0),
)

# C-major pentatonic frequencies (equal temperament, A4 = 440.0 Hz).
GREAT_BELL_NOTES: tuple[tuple[str, float], ...] = (
    ("c", 65.41),
    ("d", 73.42),
    ("e", 82.41),
    ("g", 98.00),
    ("a", 110.00),
)

SECONDARY_BELL_NOTES: tuple[tuple[str, float], ...] = (
    ("c", 130.81),
    ("d", 146.83),
    ("e", 164.81),
    ("g", 196.00),
    ("a", 220.00),
)

PING_NOTES: tuple[tuple[str, float], ...] = (
    ("c", 523.25),
    ("d", 587.33),
    ("e", 659.25),
    ("g", 783.99),
    ("a", 880.00),
)


def synthesize_modal(
    fundamental_hz: float,
    duration_sec: float,
    partials: Sequence[tuple[float, float, float]],
    attack_sec: float,
    fade_out_sec: float,
    start_offset_sec: float = 0.0,
) -> list[float]:
    """Synthesize a deterministic modal tone with per-partial exponential decay."""
    total_samples = int(round(duration_sec * SAMPLE_RATE))
    start_sample = max(0, int(round(start_offset_sec * SAMPLE_RATE)))
    samples = [0.0] * total_samples

    # Filter partials against Nyquist to avoid aliasing.
    active_partials: list[tuple[float, float, float]] = []
    two_pi_over_sr = (2.0 * math.pi) / SAMPLE_RATE
    for ratio, weight, decay in partials:
        freq = fundamental_hz * ratio
        if freq <= 0.0 or freq >= NYQUIST_HZ:
            continue
        omega = freq * two_pi_over_sr
        decay_step = math.exp(-decay / SAMPLE_RATE)
        active_partials.append((omega, weight, decay_step))

    if not active_partials or start_sample >= total_samples:
        return samples

    # Accumulate each partial with multiplicative exponential envelope.
    for omega, weight, decay_step in active_partials:
        amp = weight
        phase = 0.0
        for idx in range(start_sample, total_samples):
            samples[idx] += amp * math.sin(phase)
            phase += omega
            amp *= decay_step

    apply_envelope(
        samples=samples,
        start_sample=start_sample,
        attack_sec=attack_sec,
        fade_out_sec=fade_out_sec,
    )
    return samples


def apply_envelope(
    samples: list[float],
    start_sample: int,
    attack_sec: float,
    fade_out_sec: float,
) -> None:
    """Apply smooth raised-cosine attack and tail fade-out envelopes in-place."""
    total = len(samples)
    attack_samples = max(1, int(round(attack_sec * SAMPLE_RATE)))
    fade_samples = max(1, int(round(fade_out_sec * SAMPLE_RATE)))

    attack_end = min(total, start_sample + attack_samples)
    for idx in range(start_sample, attack_end):
        progress = (idx - start_sample) / attack_samples
        gain = 0.5 * (1.0 - math.cos(math.pi * progress))
        samples[idx] *= gain

    fade_start = max(start_sample, total - fade_samples)
    denom = max(1, total - 1 - fade_start)
    for idx in range(fade_start, total):
        progress = (idx - fade_start) / denom
        gain = 0.5 * (1.0 + math.cos(math.pi * progress))
        samples[idx] *= gain


def mix_buffers(buffers: Iterable[Sequence[float]]) -> list[float]:
    """Sum multiple equal-length float sample buffers."""
    buffer_list = list(buffers)
    if not buffer_list:
        return []
    length = max(len(buf) for buf in buffer_list)
    mixed = [0.0] * length
    for buf in buffer_list:
        for idx, value in enumerate(buf):
            mixed[idx] += value
    return mixed


def normalize_and_quantize(samples: Sequence[float], target_peak: float) -> bytes:
    """Normalize samples to `target_peak` headroom and pack as 16-bit signed PCM."""
    peak = max((abs(s) for s in samples), default=0.0)
    if peak <= 0.0:
        raise ValueError("Synthesized audio buffer is silent.")

    scale = (target_peak * MAX_PCM16) / peak
    pcm_values: list[int] = []
    for sample in samples:
        quantized = int(round(sample * scale))
        if quantized > MAX_PCM16 - 1:
            quantized = MAX_PCM16 - 1
        elif quantized < -(MAX_PCM16 - 1):
            quantized = -(MAX_PCM16 - 1)
        pcm_values.append(quantized)

    return struct.pack(f"<{len(pcm_values)}h", *pcm_values)


def write_wav(path: Path, pcm_bytes: bytes) -> None:
    """Write mono 44.1 kHz 16-bit PCM WAV file deterministically."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wav_file:
        wav_file.setnchannels(CHANNELS)
        wav_file.setsampwidth(SAMPLE_WIDTH)
        wav_file.setframerate(SAMPLE_RATE)
        wav_file.writeframes(pcm_bytes)


def render_striker_tick() -> bytes:
    """Render soft bronze/clockwork mechanical beat tick."""
    duration = 0.12
    modes = (
        (1.0, 0.55, 45.0),
        (1.4983, 0.35, 65.0),  # G6 relative to C6
        (2.9966, 0.20, 110.0),  # G7 metallic click
    )
    samples = synthesize_modal(
        fundamental_hz=1046.50,  # C6
        duration_sec=duration,
        partials=modes,
        attack_sec=0.0008,
        fade_out_sec=0.015,
    )
    return normalize_and_quantize(samples, UTILITY_PEAK_HEADROOM)


def render_chute_chime() -> bytes:
    """Render subtle two-note crystalline arpeggio for chute banking."""
    duration = 0.42
    note_partials = (
        (1.0, 1.00, 8.5),
        (2.0, 0.25, 15.0),
        (3.0, 0.10, 22.0),
    )
    first_note = synthesize_modal(
        fundamental_hz=783.99,  # G5
        duration_sec=duration,
        partials=note_partials,
        attack_sec=0.002,
        fade_out_sec=0.030,
        start_offset_sec=0.0,
    )
    second_note = synthesize_modal(
        fundamental_hz=1046.50,  # C6
        duration_sec=duration,
        partials=(
            (1.0, 0.85, 9.5),
            (2.0, 0.22, 16.0),
            (3.0, 0.08, 24.0),
        ),
        attack_sec=0.002,
        fade_out_sec=0.030,
        start_offset_sec=0.045,
    )
    mixed = mix_buffers((first_note, second_note))
    return normalize_and_quantize(mixed, UTILITY_PEAK_HEADROOM)


def render_all(output_dir: Path) -> list[Path]:
    """Generate all 17 audio samples into `output_dir`."""
    written: list[Path] = []

    great_partials = GREAT_BELL_PARTIALS + GREAT_BELL_TRANSIENT_PARTIALS
    for note, freq in GREAT_BELL_NOTES:
        samples = synthesize_modal(
            fundamental_hz=freq,
            duration_sec=3.2,
            partials=great_partials,
            attack_sec=0.003,
            fade_out_sec=0.080,
        )
        out_path = output_dir / f"bell_great_{note}.wav"
        write_wav(out_path, normalize_and_quantize(samples, BELL_PEAK_HEADROOM))
        written.append(out_path)

    for note, freq in SECONDARY_BELL_NOTES:
        samples = synthesize_modal(
            fundamental_hz=freq,
            duration_sec=2.2,
            partials=SECONDARY_BELL_PARTIALS,
            attack_sec=0.0025,
            fade_out_sec=0.060,
        )
        out_path = output_dir / f"bell_secondary_{note}.wav"
        write_wav(out_path, normalize_and_quantize(samples, BELL_PEAK_HEADROOM))
        written.append(out_path)

    for note, freq in PING_NOTES:
        samples = synthesize_modal(
            fundamental_hz=freq,
            duration_sec=0.65,
            partials=PING_PARTIALS,
            attack_sec=0.001,
            fade_out_sec=0.030,
        )
        out_path = output_dir / f"ping_{note}.wav"
        write_wav(out_path, normalize_and_quantize(samples, BELL_PEAK_HEADROOM))
        written.append(out_path)

    tick_path = output_dir / "striker_tick.wav"
    write_wav(tick_path, render_striker_tick())
    written.append(tick_path)

    chime_path = output_dir / "chute_chime.wav"
    write_wav(chime_path, render_chute_chime())
    written.append(chime_path)

    return written


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    output_dir = repo_root / "App" / "Tollworks" / "Resources" / "Audio"
    paths = render_all(output_dir)
    print(f"Rendered {len(paths)} audio samples into {output_dir}")


if __name__ == "__main__":
    main()
