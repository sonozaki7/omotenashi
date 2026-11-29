# Judge film narration

## Ready to integrate

- `narration-174s.wav`: final combined narration, exactly **174 seconds**, PCM16 mono, 24 kHz.
- `voice-00.wav` through `voice-09.wav`: final independent scene tracks, padded to exactly **12,22,18,18,22,20,21,20,9,12 seconds**.
- `source-00.wav` through `source-09.wav`: unpadded original local synthesis, before normalization.
- `narration.json`: scene IDs, names, text, audio paths, start times, windows, actual source/speech durations and gain measurements.
- `durations.json`: actual durations and levels per scene.
- `captions.srt`, `captions.json`: readable captions containing the same words as the voice. Caption timing is sentence/word-weighted, not forced-aligned; review final visual synchronization.

## Voice, cost, evidence

Local **Kokoro-82M ONNX, af_heart**, female synthetic voice. No voice service, account change, paid API, or network synthesis. Existing Python environment and model assets in Pinpoint were read only; no Pinpoint files changed.

370 spoken words. Voice begins 0.45 seconds into each scene. All source clips fit their scenes at original **1.0 speed**; no speeding up or time stretching was necessary. Each speech clip is normalized to -21 dBFS RMS with peak protection. The combined track was measured at approximately -22.1 LUFS before final pronunciation adjustments. Final measured values are in `audio-qa.json`.

All WAV files fully decoded with FFmpeg. Local Whisper large-v3-turbo transcription checked the synthesized narration; brand names may be approximated by automatic transcription, so do not use its transcript as captions. The supplied captions preserve the intended spelling. No human listening or physical glasses test is claimed.

Omotenashi and omakase have explicit phonetic pronunciation in `pronunciation-job.json`. Claude's phonemes were inspected and are correctly /klɔːd/ (rhymes with “awed”), even though Whisper sometimes transcribes it as “cloud.”

## Reproduce

Run `./judge-film/voice/render-voice.sh` from the task folder. Requires the existing local Pinpoint Kokoro environment/models, NumPy, soundfile and FFmpeg. All writes stay inside this voice folder. For video integration, use the combined WAV as one audio track starting at zero; do not add another scene lead. Independent scene WAVs already include lead and tail padding.

## Story boundaries

Harbor Table and characters are fictional; account/cloud/assistant operations are presented as real captures to be supplied and verified by the main film producer. Practice inputs are typed, not microphone recordings. The Telegram shot is explicitly separate historical evidence, with the request delivered before recording and the owner acting as kitchen; its dietary question remains unresolved. No physical G2 behavior, self-service Notion OAuth, hosted one-click assistant, or API key in glasses is claimed. Even AI comparison is the exact restricted sentence provided by the main producer.
