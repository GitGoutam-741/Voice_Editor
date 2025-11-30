// granularPitchShift in a Web Worker (no UI thread blocking)

self.onmessage = (ev) => {
    const { channels, sampleRate, semitones } = ev.data;

    try {
        const sr = sampleRate;
        const grainMs = 80;
        const grainSize = Math.max(16, Math.floor((grainMs / 1000) * sr));
        const hop = Math.max(1, Math.floor(grainSize * 0.5));
        const rate = Math.pow(2, semitones / 12);

        const numChannels = channels.length;
        const inLen = channels[0].length;
        const outLen = inLen;

        const outChannels = new Array(numChannels)
            .fill(0)
            .map(() => new Float32Array(outLen + grainSize * 2));

        // Hann window
        const hann = new Float32Array(grainSize);
        for (let i = 0; i < grainSize; i++) {
            hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (grainSize - 1)));
        }

        // Process grains
        for (let pos = 0; pos < inLen; pos += hop) {
            for (let ch = 0; ch < numChannels; ch++) {
                const input = channels[ch];

                // extract grain
                const grain = new Float32Array(grainSize);
                for (let i = 0; i < grainSize; i++) {
                    const idx = pos + i;
                    grain[i] = (idx < input.length) ? input[idx] * hann[i] : 0;
                }

                // resample
                const resampledLength = Math.max(1, Math.floor(grainSize / rate));
                const resampled = new Float32Array(resampledLength);

                for (let i = 0; i < resampledLength; i++) {
                    const srcIdx = i * (grainSize / resampledLength);
                    const i0 = Math.floor(srcIdx);
                    const i1 = Math.min(grainSize - 1, i0 + 1);
                    const f = srcIdx - i0;
                    resampled[i] = grain[i0] * (1 - f) + grain[i1] * f;
                }

                // overlap-add
                for (let i = 0; i < resampled.length; i++) {
                    const widx = pos + i;
                    if (widx < outChannels[ch].length) {
                        const winIdx = Math.floor((i / resampled.length) * (hann.length - 1));
                        outChannels[ch][widx] += resampled[i] * hann[winIdx];
                    }
                }
            }
        }

        // Normalize
        let max = 0;
        for (let ch = 0; ch < numChannels; ch++) {
            for (let i = 0; i < outLen; i++) {
                max = Math.max(max, Math.abs(outChannels[ch][i]));
            }
        }
        if (max > 1) {
            for (let ch = 0; ch < numChannels; ch++) {
                for (let i = 0; i < outLen; i++) {
                    outChannels[ch][i] /= max;
                }
            }
        }

        // Send back
        self.postMessage(
            { ok: true, outChannels, outLen, sampleRate: sr },
            outChannels.map(a => a.buffer)
        );

    } catch (err) {
        self.postMessage({ ok: false, error: err.message });
    }
};
