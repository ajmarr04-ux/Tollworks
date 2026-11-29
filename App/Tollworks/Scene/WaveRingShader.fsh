// Full-screen additive fragment shader for up to 64 active Tollworks wave rings (Spec Section 8).
// Expects a 64x3 RGBA8 data texture (nearest filtering, no mipmaps):
//   Row 0 (y = 0.1667): originX_hi, originX_lo, originY_hi, originY_lo  (normalized over u_world_size)
//   Row 1 (y = 0.5000): radius_hi,  radius_lo (0..2400 u), widthNorm (1.5..5.0 px), alpha (0..0.8)
//   Row 2 (y = 0.8333): colorR,     colorG,     colorB,     1.0

float decode16(float hi, float lo) {
    float h = floor(hi * 255.0 + 0.5);
    float l = floor(lo * 255.0 + 0.5);
    return (h * 256.0 + l) / 65535.0;
}

void main() {
    vec2 worldPos = v_tex_coord * u_world_size;
    int count = int(floor(u_wave_count + 0.5));
    vec3 accumColor = vec3(0.0);
    float accumAlpha = 0.0;

    for (int i = 0; i < 64; i++) {
        if (i >= count) {
            break;
        }
        float u = (float(i) + 0.5) / 64.0;
        vec4 row0 = texture2D(u_wave_data, vec2(u, 0.1666667));
        vec4 row1 = texture2D(u_wave_data, vec2(u, 0.5));
        vec4 row2 = texture2D(u_wave_data, vec2(u, 0.8333333));

        vec2 origin = vec2(
            decode16(row0.r, row0.g) * u_world_size.x,
            decode16(row0.b, row0.a) * u_world_size.y
        );
        float radius = decode16(row1.r, row1.g) * 2400.0;
        float ringWidth = 1.5 + row1.b * 3.5;
        float waveAlpha = row1.a;

        float dist = length(worldPos - origin);
        float delta = abs(dist - radius);

        // Crisp luminous core + soft outer glow
        float core = 1.0 - smoothstep(ringWidth * 0.35, ringWidth * 0.95, delta);
        float glow = (1.0 - smoothstep(ringWidth * 0.6, ringWidth * 2.8, delta)) * 0.35;
        float intensity = clamp(core + glow, 0.0, 1.0) * waveAlpha;

        accumColor += row2.rgb * intensity;
        accumAlpha = max(accumAlpha, intensity);
    }

    gl_FragColor = vec4(accumColor, clamp(accumAlpha, 0.0, 1.0));
}
